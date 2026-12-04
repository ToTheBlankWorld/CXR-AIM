/**
 * Result vocabulary — port of PilssResult.kt / NetworkMappers.kt.
 */
export type PilssErrorKind =
  | 'NETWORK_UNREACHABLE'
  | 'CONNECTION_TIMEOUT'
  | 'SERVER_UNAVAILABLE'
  | 'INVALID_SERVER'
  | 'HTTP_ERROR'
  | 'MALFORMED_RESPONSE'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'DEVICE_REVOKED'
  | 'UNKNOWN';

export type PilssResult<T> =
  | { ok: true; value: T }
  | { ok: false; kind: PilssErrorKind; message?: string };

export const success = <T>(value: T): PilssResult<T> => ({ ok: true, value });
export const failure = <T>(kind: PilssErrorKind, message?: string): PilssResult<T> => ({
  ok: false,
  kind,
  message,
});

/** httpStatusToErrorKind — 401/403/429/5xx mapping. */
export function httpStatusToErrorKind(status: number): PilssErrorKind {
  if (status === 401) return 'UNAUTHORIZED';
  if (status === 403) return 'FORBIDDEN';
  if (status === 429 || (status >= 500 && status <= 599)) return 'SERVER_UNAVAILABLE';
  return 'HTTP_ERROR';
}

/** transportError — maps thrown JS/React Native network errors. */
export function transportError(e: unknown): PilssErrorKind {
  const message = e instanceof Error ? `${e.message}` : `${e ?? ''}`;
  if (/timeout|timed out/i.test(message)) return 'CONNECTION_TIMEOUT';
  if (/network request failed|failed to fetch|network.*error|socket|connect/i.test(message)) {
    return 'NETWORK_UNREACHABLE';
  }
  if (/json|parse|unexpected token|syntax/i.test(message)) return 'MALFORMED_RESPONSE';
  if (/invalid|abort/i.test(message)) return 'INVALID_SERVER';
  return 'UNKNOWN';
}

/**
 * classifyFailure — 403 with a "Device revoked" body is the revocation
 * signal everywhere in the client (login, restore, heartbeat, WS).
 */
export function classifyFailure(kind: PilssErrorKind, body?: string): PilssErrorKind {
  if (kind === 'FORBIDDEN' && body && /device revoked/i.test(body)) {
    return 'DEVICE_REVOKED';
  }
  return kind;
}
