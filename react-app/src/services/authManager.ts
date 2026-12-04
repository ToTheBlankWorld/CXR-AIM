/**
 * AuthManager — port of domain/auth/AuthManager.kt. Login (paired vs
 * manual endpoint), restore via /auth/me, refresh, logout, and the exact
 * state transitions. The password only ever lives inside the request.
 */
import { getMe, logout, mobileLogin, mobileManualLogin } from './api';
import {
  AuthState,
  AuthenticatedUser,
  LoginMode,
  RestoreResult,
  UserRole,
  APP_VERSION,
} from './models';
import { PilssErrorKind } from './result';
import { saveToken, clearToken, loadToken } from './stores/secureSession';
import { getPairedWorkstation } from './stores/pairingStore';
import { RememberedLogin, disableRemember, isRememberEnabled, loadRemembered, saveRemembered } from './stores/rememberMeStore';
import { WorkstationAddress } from './workstation';

export type LoginFailureKind = PilssErrorKind;

/** loginFailureMessage — exact copy from LoginMessages.kt. */
export function loginFailureMessage(kind: LoginFailureKind | null): string {
  switch (kind) {
    case 'UNAUTHORIZED':
      return 'Invalid username or password.';
    case 'FORBIDDEN':
      return 'This device is not paired with the workstation. Scan the workstation QR code to pair it.';
    case 'SERVER_UNAVAILABLE':
      return 'TARIS is temporarily unavailable. Please try again.';
    case 'CONNECTION_TIMEOUT':
    case 'NETWORK_UNREACHABLE':
      return 'Unable to reach the TARIS workstation.';
    case 'MALFORMED_RESPONSE':
      return 'INVALID SERVER RESPONSE from the workstation.';
    default:
      return 'TARIS is temporarily unavailable. Please try again.';
  }
}

interface AuthSnapshot {
  state: AuthState;
  user: AuthenticatedUser | null;
  mode: LoginMode | null;
}

export class AuthManager {
  private state: AuthState = 'LOGGED_OUT';
  private user: AuthenticatedUser | null = null;
  private loginMode: LoginMode | null = null;
  private listeners = new Set<(snapshot: AuthSnapshot) => void>();

  /** addListener — multiple consumers subscribe to state changes. */
  addListener(l: (snapshot: AuthSnapshot) => void): () => void {
    this.listeners.add(l);
    l(this.snapshot());
    return () => this.listeners.delete(l);
  }

  snapshot(): AuthSnapshot {
    return { state: this.state, user: this.user, mode: this.loginMode };
  }

  private emit() {
    const snap = this.snapshot();
    for (const l of this.listeners) {
      l(snap);
    }
  }

  getState(): AuthState {
    return this.state;
  }
  getUser(): AuthenticatedUser | null {
    return this.user;
  }
  getLoginMode(): LoginMode | null {
    return this.loginMode;
  }

  private transition(state: AuthState, user: AuthenticatedUser | null = this.user, mode: LoginMode | null = this.loginMode) {
    this.state = state;
    this.user = user;
    this.loginMode = mode;
    this.emit();
  }

  /** workstationAddress resolution — paired wins, else manual config. */
  static async resolveWorkstation(): Promise<WorkstationAddress | null> {
    const paired = await getPairedWorkstation();
    if (paired) return { host: paired.host, port: paired.port };
    const { getManualWorkstation } = await import('./stores/workstationConfigStore');
    return getManualWorkstation();
  }

  /**
   * login — paired → /mobile/auth/login with device_id; else manual-login.
   * rememberMe persists only non-sensitive values.
   */
  async login(
    address: WorkstationAddress,
    username: string,
    password: string,
    remember: boolean,
    onNotice: (n: { kind: 'success' | 'error'; name?: string }) => void,
  ): Promise<{ ok: boolean; kind: LoginFailureKind | null }> {
    this.transition('AUTHENTICATING');
    const paired = await getPairedWorkstation();
    const res = paired
      ? await mobileLogin(address, { username, password, device_id: paired.deviceId, platform: 'android', app_version: APP_VERSION })
      : await mobileManualLogin(address, { username, password, platform: 'android', app_version: APP_VERSION });

    if (!res.ok) {
      this.transition('LOGGED_OUT', null, null);
      onNotice({ kind: 'error' });
      return { ok: false, kind: res.kind };
    }
    const body = res.value;
    if (!body.authenticated || !body.access_token) {
      this.transition('LOGGED_OUT', null, null);
      onNotice({ kind: 'error' });
      return { ok: false, kind: 'UNAUTHORIZED' };
    }

    await saveToken(body.access_token);
    const user: AuthenticatedUser = {
      id: body.user.id,
      username: body.user.username,
      role: UserRole.fromRaw(body.user.role),
      isActive: body.user.is_active,
    };
    const mode: LoginMode = paired ? 'QR_PAIRED' : 'MANUAL';
    this.transition('AUTHENTICATED', user, mode);

    if (remember) {
      await saveRemembered({ username, host: address.host, port: address.port, mode });
    } else if (await isRememberEnabled()) {
      await disableRemember();
    }
    onNotice({ kind: 'success', name: user.username });
    return { ok: true, kind: null };
  }

  /** restoreStartup — validates the stored token via /auth/me. */
  async restoreStartup(): Promise<RestoreResult> {
    const token = await loadToken();
    if (!token) return 'NO_SESSION';
    const address = await AuthManager.resolveWorkstation();
    if (!address) {
      // token exists but no workstation — treat as no session
      return 'NO_SESSION';
    }
    const res = await getMe(address);
    if (res.ok) {
      const mode: LoginMode = (await getPairedWorkstation()) ? 'QR_PAIRED' : 'MANUAL';
      this.transition('AUTHENTICATED', res.value, mode);
      return 'AUTHENTICATED';
    }
    switch (res.kind) {
      case 'UNAUTHORIZED':
        await clearToken();
        this.transition('SESSION_EXPIRED', null, null);
        return 'SESSION_EXPIRED';
      case 'DEVICE_REVOKED':
        await clearToken();
        this.transition('DEVICE_REVOKED', null, this.loginMode);
        return 'DEVICE_REVOKED';
      case 'NETWORK_UNREACHABLE':
      case 'CONNECTION_TIMEOUT':
        // workstation may be offline — keep the token and pairing
        this.transition('AUTH_ERROR', null, this.loginMode);
        return 'WORKSTATION_UNREACHABLE';
      default:
        this.transition('AUTH_ERROR', null, this.loginMode);
        return 'AUTH_ERROR';
    }
  }

  /** refreshCurrentUser — profile refresh button / auth re-check. */
  async refreshCurrentUser(address: WorkstationAddress): Promise<{ ok: boolean; kind: LoginFailureKind | null }> {
    const res = await getMe(address);
    if (res.ok) {
      this.transition('AUTHENTICATED', res.value);
      return { ok: true, kind: null };
    }
    if (res.kind === 'UNAUTHORIZED') {
      await clearToken();
      this.transition('SESSION_EXPIRED', null, null);
      return { ok: false, kind: 'UNAUTHORIZED' };
    }
    if (res.kind === 'DEVICE_REVOKED') {
      await clearToken();
      this.transition('DEVICE_REVOKED', null, this.loginMode);
      return { ok: false, kind: 'DEVICE_REVOKED' };
    }
    return { ok: false, kind: res.kind };
  }

  /** onSessionExpired / onDeviceRevoked — driven by heartbeat + WS codes. */
  async onSessionExpired() {
    await clearToken();
    this.transition('SESSION_EXPIRED', null, null);
  }

  async onDeviceRevoked() {
    await clearToken();
    this.transition('DEVICE_REVOKED', null, this.loginMode);
  }

  /** logout — local state clears immediately; device REMAINS paired. */
  async logout(address: WorkstationAddress): Promise<void> {
    this.transition('LOGGED_OUT', null, null);
    try {
      await logout(address);
    } catch {
      // best-effort
    }
    await clearToken();
  }

  async loadRememberedLogin(): Promise<RememberedLogin | null> {
    return loadRemembered();
  }

  async setRememberedFromSession(username: string, address: WorkstationAddress) {
    if (await isRememberEnabled()) {
      await saveRemembered({ username, host: address.host, port: address.port, mode: this.loginMode ?? 'MANUAL' });
    }
  }
}
