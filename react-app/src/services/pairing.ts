/**
 * Pairing — port of PairingQr.kt + PairingManager.kt. Strict QR JSON
 * (unknown keys rejected), one-time token flow, replay guard, and the
 * complete PairingAttempt state vocabulary.
 */
import { completePairing } from './api';
import { PLATFORM, APP_VERSION } from './models';
import {
  PairedWorkstation,
  getLastConsumedPairingId,
  setLastConsumedPairingId,
  setPairedWorkstation,
  unpair,
} from './stores/pairingStore';
import { getDeviceId, resetDeviceId } from './stores/deviceIdentityStore';
import { WorkstationAddress, validateHost } from './workstation';

// ---------------------------------------------------------------------------
// QR contract (strict — unknown keys rejected like kotlinx ignoreUnknownKeys=false)
// ---------------------------------------------------------------------------

export interface PairingQrPayload {
  type: string;
  protocol_version: number;
  host: string;
  port: number;
  pairing_id: string;
  pairing_token: string;
  expires_at: string;
}

export type QrError =
  | 'MALFORMED'
  | 'WRONG_TYPE'
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_ENDPOINT'
  | 'EXPIRED';

const QR_KEYS = ['type', 'protocol_version', 'host', 'port', 'pairing_id', 'pairing_token', 'expires_at'];

export function parsePairingQr(raw: string, nowMs: number = Date.now()): { ok: true; payload: PairingQrPayload } | { ok: false; error: QrError } {
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'MALFORMED' };
  }
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
    return { ok: false, error: 'MALFORMED' };
  }
  // strict: every key must be known
  for (const key of Object.keys(obj)) {
    if (!QR_KEYS.includes(key)) return { ok: false, error: 'MALFORMED' };
  }
  if (obj.type !== 'PILSS_PAIRING') return { ok: false, error: 'WRONG_TYPE' };
  if (obj.protocol_version !== 1) return { ok: false, error: 'UNSUPPORTED_VERSION' };
  if (
    typeof obj.host !== 'string' ||
    typeof obj.port !== 'number' ||
    typeof obj.pairing_id !== 'string' ||
    typeof obj.pairing_token !== 'string' ||
    typeof obj.expires_at !== 'string'
  ) {
    return { ok: false, error: 'INVALID_ENDPOINT' };
  }
  if (validateHost(obj.host) !== null || obj.port < 1 || obj.port > 65535) {
    return { ok: false, error: 'INVALID_ENDPOINT' };
  }
  const expires = Date.parse(obj.expires_at);
  if (!Number.isFinite(expires) || expires <= nowMs) {
    return { ok: false, error: 'EXPIRED' };
  }
  return {
    ok: true,
    payload: {
      type: obj.type,
      protocol_version: obj.protocol_version,
      host: obj.host,
      port: obj.port,
      pairing_id: obj.pairing_id,
      pairing_token: obj.pairing_token,
      expires_at: obj.expires_at,
    },
  };
}

// ---------------------------------------------------------------------------
// Pairing attempt state machine
// ---------------------------------------------------------------------------

export type PairingAttempt =
  | 'IDLE'
  | 'IN_PROGRESS'
  | 'PAIRED'
  | 'QR_MALFORMED'
  | 'QR_WRONG_TYPE'
  | 'QR_UNSUPPORTED_VERSION'
  | 'QR_INVALID_ENDPOINT'
  | 'QR_EXPIRED'
  | 'QR_ALREADY_USED'
  | 'REJECTED_BY_SERVER'
  | 'DEVICE_LIMIT'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR'
  | 'TIMEOUT';

function qrErrorToAttempt(e: QrError): PairingAttempt {
  switch (e) {
    case 'MALFORMED':
      return 'QR_MALFORMED';
    case 'WRONG_TYPE':
      return 'QR_WRONG_TYPE';
    case 'UNSUPPORTED_VERSION':
      return 'QR_UNSUPPORTED_VERSION';
    case 'INVALID_ENDPOINT':
      return 'QR_INVALID_ENDPOINT';
    case 'EXPIRED':
      return 'QR_EXPIRED';
  }
}

/** PairingManager.pairFromQr — full flow incl. the local replay guard. */
export async function pairFromQr(
  raw: string,
  listeners: { onAttempt: (a: PairingAttempt) => void; onPaired: (p: PairedWorkstation) => void },
): Promise<void> {
  listeners.onAttempt('IN_PROGRESS');
  const parsed = parsePairingQr(raw);
  if (!parsed.ok) {
    listeners.onAttempt(qrErrorToAttempt(parsed.error));
    return;
  }
  const qr = parsed.payload;

  // replay guard — consumed pairing ids are rejected locally, forever
  const lastConsumed = await getLastConsumedPairingId();
  if (lastConsumed === qr.pairing_id) {
    listeners.onAttempt('QR_ALREADY_USED');
    return;
  }

  const deviceId = await getDeviceId();
  const address: WorkstationAddress = { host: qr.host, port: qr.port };
  const res = await completePairing(address, {
    pairing_id: qr.pairing_id,
    pairing_token: qr.pairing_token,
    device_id: deviceId,
    platform: PLATFORM,
    app_version: APP_VERSION,
    protocol_version: qr.protocol_version,
  });

  if (!res.ok) {
    switch (res.kind) {
      case 'UNAUTHORIZED':
      case 'DEVICE_REVOKED': // 403 + "Device revoked" body → identity was revoked
        listeners.onAttempt('REJECTED_BY_SERVER');
        break;
      case 'FORBIDDEN':
        listeners.onAttempt('DEVICE_LIMIT');
        break;
      case 'SERVER_UNAVAILABLE':
        listeners.onAttempt('SERVER_ERROR');
        break;
      case 'CONNECTION_TIMEOUT':
        listeners.onAttempt('TIMEOUT');
        break;
      case 'NETWORK_UNREACHABLE':
        listeners.onAttempt('NETWORK_ERROR');
        break;
      default:
        listeners.onAttempt('SERVER_ERROR');
    }
    return;
  }

  const body = res.value;
  if (body.status !== 'paired') {
    listeners.onAttempt('REJECTED_BY_SERVER');
    return;
  }

  // the raw token is never persisted — only the coordinates + ids
  const paired: PairedWorkstation = {
    host: body.server.host,
    port: body.server.port,
    deviceId: body.device_id,
    pairedAtEpochMs: Date.now(),
    protocolVersion: body.protocol_version,
  };
  await setPairedWorkstation(paired);
  await setLastConsumedPairingId(qr.pairing_id);
  listeners.onAttempt('PAIRED');
  listeners.onPaired(paired);
}

/** unpair(resetIdentity=true) — revoked devices get a fresh identity. */
export async function unpairAndReset(resetIdentity: boolean): Promise<void> {
  await unpair();
  if (resetIdentity) {
    await resetDeviceId();
  }
}
