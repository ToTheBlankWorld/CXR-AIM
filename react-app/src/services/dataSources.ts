/**
 * Data sources — ports of DevicesDataSource, AuditDataSource and
 * DiagnosticsDataSource, plus registryLoadErrorMessage copy parity.
 */
import { getAiVerifier, getAuditLogs, getCameraPing, getDevices, revokeDevice } from './api';
import { AiVerifierConfig, AuditLogDto, CameraPing, DeviceRegistryResponse } from './models';
import { PilssErrorKind } from './result';
import { WorkstationAddress } from './workstation';

export interface DevicesState {
  loading: boolean;
  error: { kind: PilssErrorKind; message: string } | null;
  devices: DeviceRegistryResponse | null;
}

export interface AuditState {
  loading: boolean;
  error: { kind: PilssErrorKind; message: string } | null;
  entries: AuditLogDto[];
}

export interface DiagnosticsState {
  loading: boolean;
  health: { status: string; version: string | null; protocolVersion: number } | null;
  healthUnknown: boolean;
  camera: CameraPing | 'unknown' | 'loading' | 'offline';
  aiVerifier: AiVerifierConfig | 'unknown' | 'loading';
}

/** registryLoadErrorMessage — exact copy from DevicesContent.kt. */
export function registryLoadErrorMessage(kind: PilssErrorKind | null, resource: 'mobile device registry' | 'audit log'): string {
  switch (kind) {
    case 'UNAUTHORIZED':
      return 'Your session has expired. Please sign in again.';
    case 'FORBIDDEN':
      return `You do not have permission to view the ${resource}.`;
    case 'INVALID_SERVER':
      return `The ${resource} is unavailable on this workstation.`;
    case 'NETWORK_UNREACHABLE':
    case 'CONNECTION_TIMEOUT':
      return 'Unable to reach TARIS workstation.';
    default:
      return `Unable to load the ${resource} right now.`;
  }
}

export async function loadDevices(address: WorkstationAddress): Promise<{ ok: true; data: DeviceRegistryResponse } | { ok: false; kind: PilssErrorKind }> {
  const res = await getDevices(address);
  if (res.ok) return { ok: true, data: res.value };
  return { ok: false, kind: res.kind };
}

export async function revokeDeviceById(address: WorkstationAddress, deviceId: string): Promise<{ ok: true } | { ok: false; kind: PilssErrorKind }> {
  const res = await revokeDevice(address, deviceId);
  if (res.ok) return { ok: true };
  return { ok: false, kind: res.kind };
}

export async function loadAudit(address: WorkstationAddress): Promise<{ ok: true; entries: AuditLogDto[] } | { ok: false; kind: PilssErrorKind }> {
  const res = await getAuditLogs(address);
  if (res.ok) return { ok: true, entries: res.value };
  return { ok: false, kind: res.kind };
}

export type DiagnosticsSnapshot = {
  health: Awaited<ReturnType<typeof loadDiagnostics>>['health'];
  camera: Awaited<ReturnType<typeof loadDiagnostics>>['camera'];
  aiVerifier: Awaited<ReturnType<typeof loadDiagnostics>>['aiVerifier'];
};

export async function loadDiagnostics(address: WorkstationAddress): Promise<{
  health: { status: string; version: string | null; protocolVersion: number } | null;
  camera: CameraPing | 'unknown' | 'offline';
  aiVerifier: AiVerifierConfig | 'unknown';
}> {
  const [health, camera, ai] = await Promise.all([
    import('./api').then((m) => m.getHealth(address)),
    getCameraPing(address),
    getAiVerifier(address),
  ]);
  return {
    health: health.ok
      ? { status: health.value.status, version: health.value.version ?? null, protocolVersion: health.value.protocol_version }
      : null,
    camera: camera.ok ? camera.value : camera.kind === 'FORBIDDEN' || camera.kind === 'UNAUTHORIZED' ? 'unknown' : 'offline',
    aiVerifier: ai.ok ? ai.value : 'unknown',
  };
}
