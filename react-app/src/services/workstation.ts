/**
 * WorkstationAddress — port of WorkstationAddress.kt: host/port validation
 * with the exact error strings, input sanitization, and base URL building.
 */
export interface WorkstationAddress {
  host: string;
  port: number;
}

export const DEFAULT_PORT = 8000;

/**
 * The workstation health endpoint identifies itself by service name. The
 * legacy mobile parity build expected "PILSS"; the TARIS backend reports
 * "TARIS". Both are the same platform, so both are accepted.
 */
const SERVICE_NAMES = ['PILSS', 'TARIS'];

export function isTarisService(service: string | null | undefined): boolean {
  return typeof service === 'string' && SERVICE_NAMES.includes(service.trim().toUpperCase());
}

export function hostAndPort(a: WorkstationAddress): string {
  return `${a.host}:${a.port}`;
}

export function baseUrl(a: WorkstationAddress): string {
  return `http://${a.host}:${a.port}/`;
}

export function wsUrl(a: WorkstationAddress, sessionId: string): string {
  return `ws://${a.host}:${a.port}/ws/session/${sessionId}`;
}

export function mjpegUrl(a: WorkstationAddress): string {
  return `http://${a.host}:${a.port}/api/v1/camera/stream`;
}

export type HostError =
  | 'EMPTY'
  | 'TOO_LONG'
  | 'BAD_CHARS'
  | 'BAD_ENDING';

const HOST_PATTERN = /^[A-Za-z0-9.-]+$/;

/** validateHost — exact parity incl. the '<last char>' error text path. */
export function validateHost(host: string): HostError | null {
  if (!host) return 'EMPTY';
  if (host.length > 253) return 'TOO_LONG';
  if (!HOST_PATTERN.test(host)) return 'BAD_CHARS';
  const last = host.charAt(host.length - 1);
  if (last === '-' || last === '.') return 'BAD_ENDING';
  return null;
}

export function hostErrorText(error: HostError | null, host = ''): string {
  switch (error) {
    case 'EMPTY':
      return 'Enter the workstation IP or hostname.';
    case 'TOO_LONG':
      return 'Address is too long.';
    case 'BAD_CHARS':
      return 'Use digits, letters, dots or hyphens only.';
    case 'BAD_ENDING':
      return `Address cannot end with '${host.charAt(host.length - 1)}'.`;
    default:
      return '';
  }
}

export function validatePort(port: number | null): string | null {
  if (port === null || !Number.isFinite(port)) return 'Port must be a number.';
  if (port < 1 || port > 65535) return 'Port must be between 1 and 65535.';
  return null;
}

/**
 * sanitizeHostInput — trims, strips scheme, cuts at path/port, strips
 * brackets; empty → null (port of WorkstationAddress.sanitizeHostInput).
 */
export function sanitizeHostInput(raw: string): string | null {
  let s = raw.trim();
  if (/^https?:\/\//i.test(s)) s = s.replace(/^https?:\/\//i, '');
  const slash = s.indexOf('/');
  if (slash >= 0) s = s.slice(0, slash);
  const colon = s.indexOf(':');
  if (colon >= 0) s = s.slice(0, colon);
  s = s.replace(/^\[|\]$/g, '').trim();
  return s.length > 0 ? s : null;
}

/** parsePort — empty string → default 8000; invalid → null. */
export function parsePort(raw: string): number | null {
  const s = raw.trim();
  if (s.length === 0) return DEFAULT_PORT;
  if (!/^\d+$/.test(s)) return null;
  const n = Number.parseInt(s, 10);
  if (!Number.isFinite(n)) return null;
  return n;
}
