/**
 * PilssApi — full REST surface, port of PilssApi.kt + AuthInterceptor +
 * the 5s/5s/8s timeout discipline. fetch with AbortController implements
 * the call timeout; read/connect granularity is approximated by one 8s
 * budget per call, except the health check which uses the 5s connect feel.
 */
import {
  AiVerifierConfig,
  AuditLogDto,
  AuthenticatedUser,
  CameraPing,
  DeviceRegistryResponse,
  HeartbeatResponse,
  PLATFORM,
  ServerHealth,
  SessionDto,
  SessionImageDto,
  ShotDto,
  StatisticsDto,
  TargetDefinitionDto,
  UserRole,
  APP_VERSION,
} from './models';
import {
  PilssErrorKind,
  PilssResult,
  classifyFailure,
  failure,
  httpStatusToErrorKind,
  success,
  transportError,
} from './result';
import { WorkstationAddress, baseUrl, isTarisService } from './workstation';

const CONNECT_TIMEOUT_MS = 8000; // call timeout (8s) — Kotlin callTimeout
const HEALTH_TIMEOUT_MS = 8000;

/** Token provider — AuthInterceptor reads the same store. */
let tokenProvider: () => Promise<string | null> = async () => null;

export function setTokenProvider(provider: () => Promise<string | null>) {
  tokenProvider = provider;
}

export interface ApiRequest {
  path: string;
  method?: 'GET' | 'POST';
  body?: unknown;
  address: WorkstationAddress;
  /** Authorization header supplied explicitly (never merged twice). */
  authHeader?: string | null;
  timeoutMs?: number;
}

interface RawResponse<T = unknown> {
  status: number;
  bodyText: string;
  json?: T;
}

async function rawRequest(req: ApiRequest): Promise<RawResponse> {
  const url = baseUrl(req.address) + req.path.replace(/^\//, '');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  let auth = req.authHeader ?? null;
  if (auth === null) {
    const token = await tokenProvider();
    auth = token ? `Bearer ${token}` : null;
  }
  if (auth) headers.Authorization = auth; // never logged

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), req.timeoutMs ?? CONNECT_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: req.method ?? 'GET',
      headers,
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
      signal: controller.signal,
    });
    const bodyText = await response.text();
    let json: unknown;
    try {
      json = bodyText.length > 0 ? JSON.parse(bodyText) : undefined;
    } catch {
      json = undefined;
    }
    return { status: response.status, bodyText, json };
  } finally {
    clearTimeout(timer);
  }
}

function mapResponse<T>(raw: RawResponse, guard?: (json: unknown) => boolean): PilssResult<T> {
  if (raw.status >= 200 && raw.status < 300) {
    if (guard && raw.json !== undefined && !guard(raw.json)) {
      return failure<T>('INVALID_SERVER', 'Unexpected response shape');
    }
    if (raw.json === undefined && raw.bodyText.length > 0) {
      return failure<T>('MALFORMED_RESPONSE', 'Non-JSON response body');
    }
    return success(raw.json as T);
  }
  const kind = classifyFailure(httpStatusToErrorKind(raw.status), raw.bodyText);
  return failure<T>(kind, raw.bodyText.slice(0, 200));
}

function mapThrown<T>(e: unknown): PilssResult<T> {
  return failure<T>(transportError(e), e instanceof Error ? e.message : String(e));
}

export async function request<T>(req: ApiRequest, guard?: (json: unknown) => boolean): Promise<PilssResult<T>> {
  try {
    const raw = await rawRequest(req);
    return mapResponse<T>(raw, guard);
  } catch (e) {
    return mapThrown<T>(e);
  }
}

// ---------------------------------------------------------------------------
// Typed endpoint wrappers (1:1 with PilssApi.kt)
// ---------------------------------------------------------------------------

const isObject = (v: unknown): boolean => typeof v === 'object' && v !== null;

/** GET api/v1/mobile/health — unauthenticated by design. */
export async function getHealth(address: WorkstationAddress): Promise<PilssResult<ServerHealth>> {
  try {
    const raw = await rawRequest({
      path: 'api/v1/mobile/health',
      address,
      timeoutMs: HEALTH_TIMEOUT_MS,
    });
    if (raw.status >= 200 && raw.status < 300 && isObject(raw.json)) {
      const health = raw.json as ServerHealth;
      if (isTarisService(health.service)) return success(health);
      return failure<ServerHealth>('INVALID_SERVER', 'Not a TARIS service');
    }
    return failure<ServerHealth>(httpStatusToErrorKind(raw.status), raw.bodyText.slice(0, 200));
  } catch (e) {
    return mapThrown<ServerHealth>(e);
  }
}

export interface PairingCompleteResponse {
  status: string;
  device_id: string;
  server: { host: string; port: number };
  protocol_version: number;
}

export async function completePairing(
  address: WorkstationAddress,
  body: {
    pairing_id: string;
    pairing_token: string;
    device_id: string;
    platform: string;
    app_version?: string | null;
    protocol_version: number;
  },
): Promise<PilssResult<PairingCompleteResponse>> {
  return request<PairingCompleteResponse>({ path: 'api/v1/mobile/pairing/complete', method: 'POST', body, address });
}

export interface LoginResponse {
  authenticated: boolean;
  access_token: string;
  token_type: string;
  expires_at?: string | null;
  user: { id: string; username: string; role: string; is_active: boolean };
}

export async function mobileLogin(
  address: WorkstationAddress,
  body: { username: string; password: string; device_id: string; platform: string; app_version?: string },
): Promise<PilssResult<LoginResponse>> {
  return request<LoginResponse>({ path: 'api/v1/mobile/auth/login', method: 'POST', body, address });
}

export async function mobileManualLogin(
  address: WorkstationAddress,
  body: { username: string; password: string; platform: string; app_version?: string },
): Promise<PilssResult<LoginResponse>> {
  return request<LoginResponse>({ path: 'api/v1/mobile/auth/manual-login', method: 'POST', body, address });
}

export async function logout(address: WorkstationAddress): Promise<PilssResult<null>> {
  return request<null>({ path: 'api/v1/mobile/auth/logout', method: 'POST', address });
}

export async function getMe(address: WorkstationAddress): Promise<PilssResult<AuthenticatedUser>> {
  const res = await request<{ id: string; username: string; role: string; is_active: boolean }>(
    { path: 'api/v1/auth/me', address },
  );
  if (!res.ok) return res;
  const u = res.value;
  return success<AuthenticatedUser>({
    id: u.id,
    username: u.username,
    role: UserRole.fromRaw(u.role),
    isActive: u.is_active,
  });
}

export async function sendHeartbeat(
  address: WorkstationAddress,
  appVersion: string = APP_VERSION,
): Promise<PilssResult<HeartbeatResponse>> {
  return request<HeartbeatResponse>({
    path: 'api/v1/mobile/devices/heartbeat',
    method: 'POST',
    body: { app_version: appVersion },
    address,
  });
}

export async function getActiveSessions(address: WorkstationAddress): Promise<PilssResult<SessionDto[]>> {
  return request<SessionDto[]>({ path: 'api/v1/sessions/active/all', address }, Array.isArray);
}

export async function getSessions(
  address: WorkstationAddress,
  limit = 50,
  offset = 0,
): Promise<PilssResult<SessionDto[]>> {
  return request<SessionDto[]>(
    { path: `api/v1/sessions?limit=${limit}&offset=${offset}`, address },
    Array.isArray,
  );
}

export async function getSession(
  address: WorkstationAddress,
  sessionId: string,
): Promise<PilssResult<SessionDto>> {
  return request<SessionDto>({ path: `api/v1/sessions/${encodeURIComponent(sessionId)}`, address }, isObject);
}

export async function getShots(
  address: WorkstationAddress,
  sessionId: string,
  limit?: number | null,
  offset?: number | null,
): Promise<PilssResult<ShotDto[]>> {
  const parts: string[] = [];
  if (limit !== undefined && limit !== null) parts.push(`limit=${limit}`);
  if (offset !== undefined && offset !== null) parts.push(`offset=${offset}`);
  const qs = parts.length > 0 ? `?${parts.join('&')}` : '';
  return request<ShotDto[]>(
    { path: `api/v1/sessions/${encodeURIComponent(sessionId)}/shots${qs}`, address },
    Array.isArray,
  );
}

export async function getStatistics(
  address: WorkstationAddress,
  sessionId: string,
): Promise<PilssResult<StatisticsDto>> {
  return request<StatisticsDto>(
    { path: `api/v1/sessions/${encodeURIComponent(sessionId)}/statistics`, address },
    isObject,
  );
}

export async function getTargetDefinition(
  address: WorkstationAddress,
  targetId: string,
): Promise<PilssResult<TargetDefinitionDto>> {
  return request<TargetDefinitionDto>(
    { path: `api/v1/targets/${encodeURIComponent(targetId)}`, address },
    isObject,
  );
}

export async function getDevices(
  address: WorkstationAddress,
  limit = 200,
  offset = 0,
): Promise<PilssResult<DeviceRegistryResponse>> {
  return request<DeviceRegistryResponse>(
    { path: `api/v1/mobile/devices?limit=${limit}&offset=${offset}`, address },
    isObject,
  );
}

export async function revokeDevice(
  address: WorkstationAddress,
  deviceId: string,
): Promise<PilssResult<null>> {
  return request<null>({ path: `api/v1/mobile/devices/${encodeURIComponent(deviceId)}/revoke`, method: 'POST', address });
}

export async function getCameraPing(address: WorkstationAddress): Promise<PilssResult<CameraPing>> {
  return request<CameraPing>({ path: 'api/v1/camera/ping', address }, isObject);
}

export interface BeforeFireResponse {
  success: boolean;
  method?: string | null;
  file_path?: string | null;
}

/** POST api/v1/camera/before_fire — capture + calibrate the round baseline. */
export async function captureBeforeFire(
  address: WorkstationAddress,
  sessionId: string,
): Promise<PilssResult<BeforeFireResponse>> {
  return request<BeforeFireResponse>({
    path: `api/v1/camera/before_fire?session_id=${encodeURIComponent(sessionId)}`,
    method: 'POST',
    address,
    timeoutMs: 60000,
  });
}

/**
 * POST api/v1/camera/trigger — capture a fresh frame and run shot detection.
 * The backend returns the created shot records; the authoritative state is
 * re-read with a REST resync afterwards, so the payload is not parsed here.
 */
export async function triggerShot(
  address: WorkstationAddress,
  sessionId: string,
): Promise<PilssResult<unknown>> {
  return request<unknown>({
    path: `api/v1/camera/trigger?session_id=${encodeURIComponent(sessionId)}`,
    method: 'POST',
    address,
    timeoutMs: 90000,
  });
}

/** GET api/v1/sessions/{id}/baseline — null when the session has no baseline. */
export async function getSessionBaseline(
  address: WorkstationAddress,
  sessionId: string,
): Promise<PilssResult<SessionImageDto | null>> {
  try {
    const raw = await rawRequest({
      path: `api/v1/sessions/${encodeURIComponent(sessionId)}/baseline`,
      address,
    });
    if (raw.status === 404) return success<SessionImageDto | null>(null);
    if (raw.status >= 200 && raw.status < 300) {
      return success<SessionImageDto | null>((raw.json ?? null) as SessionImageDto | null);
    }
    return failure<SessionImageDto | null>(httpStatusToErrorKind(raw.status), raw.bodyText.slice(0, 200));
  } catch (e) {
    return mapThrown<SessionImageDto | null>(e);
  }
}

export async function getAiVerifier(address: WorkstationAddress): Promise<PilssResult<AiVerifierConfig>> {
  return request<AiVerifierConfig>({ path: 'api/v1/config/ai-verifier', address }, isObject);
}

export async function getAuditLogs(
  address: WorkstationAddress,
  limit = 100,
): Promise<PilssResult<AuditLogDto[]>> {
  return request<AuditLogDto[]>({ path: `api/v1/admin/audit-logs?limit=${limit}`, address }, Array.isArray);
}
