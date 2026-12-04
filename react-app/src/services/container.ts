/**
 * AppContainer — port of PilssApplication's manual DI: one set of
 * singletons (auth, heartbeat, connection, session repo, notification
 * stack) resolved once at app start.
 */
import { AuthManager } from './authManager';
import { ConnectionManager } from './connection';
import { HeartbeatManager } from './heartbeat';
import { SessionRepository } from './sessionRepository';
import {
  AppNotificationManager,
  deviceRevokedNotice,
  heartbeatLostNotice,
  heartbeatRestoredNotice,
  pairedNotice,
  pairingCodeUsedNotice,
  pairingRejectedNotice,
} from './notifications';
import { type PairingAttempt } from './pairing';
import { loadToken } from './stores/secureSession';
import { setTokenProvider } from './api';
import { Haptics, Notify } from './native';
import { WorkstationAddress } from './workstation';

/** Tiny bus so the QR scanner's progress reaches the Connect screen. */
class PairingEventBus {
  private listeners = new Set<(attempt: PairingAttempt) => void>();
  emit(attempt: PairingAttempt) {
    for (const l of this.listeners) l(attempt);
  }
  subscribe(l: (attempt: PairingAttempt) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

class Container {
  readonly auth = new AuthManager();
  readonly connection = new ConnectionManager();
  readonly notifications = new AppNotificationManager();
  readonly sessionRepository = new SessionRepository();
  readonly pairingEvents = new PairingEventBus();
  readonly heartbeat: HeartbeatManager;

  constructor() {
    setTokenProvider(() => loadToken());
    this.heartbeat = new HeartbeatManager(() => AuthManager.resolveWorkstation());
    // the live-session repository needs the same token source for its WS bridge
    this.sessionRepository.setTokenProvider(() => loadToken());

    this.auth.addListener((snap) => {
      this.heartbeat.setLoginMode(snap.mode);
      if (snap.state === 'AUTHENTICATED') {
        void this.heartbeat.beatNow();
        this.heartbeat.onForeground();
      } else {
        this.heartbeat.onBackground();
      }
      if (snap.state === 'DEVICE_REVOKED') {
        const n = deviceRevokedNotice();
        this.notifications.post(n.severity, n.title, n.message, n.category, n.system);
      }
    });

    this.heartbeat.setHandlers({
      onDeviceRevoked: () => void this.auth.onDeviceRevoked(),
      onSessionExpired: () => void this.auth.onSessionExpired(),
      onLost: () => {
        const n = heartbeatLostNotice('');
        this.notifications.post(n.severity, n.title, n.message, n.category, n.system);
      },
      onRestored: (host) => {
        const n = heartbeatRestoredNotice(host);
        this.notifications.post(n.severity, n.title, n.message, n.category, n.system);
      },
    });

    this.sessionRepository.addListener({
      onUiState: () => undefined, // consumed via React subscription
      onShotTick: () => Haptics.tick(),
      onSessionClosed: () => Haptics.confirm(),
      onRevoked: () => void this.auth.onDeviceRevoked(),
      onAuthFailed: () => void this.auth.onSessionExpired(),
    });
  }

  init() {
    Notify.ensureChannels();
    void this.notifications.reloadSettings();
  }

  /** pairing attempt → notice mapping (used by Connect/Scan screens) */
  pairingNoticeFor(attempt: PairingAttempt) {
    switch (attempt) {
      case 'PAIRED': {
        const n = pairedNotice();
        return { severity: n.severity, title: n.title, message: n.message, category: n.category as 'LOGIN_SECURITY', system: false };
      }
      case 'QR_ALREADY_USED': {
        const n = pairingCodeUsedNotice();
        return { severity: n.severity, title: n.title, message: n.message, category: n.category as 'LOGIN_SECURITY', system: false };
      }
      case 'REJECTED_BY_SERVER': {
        const n = pairingRejectedNotice();
        return { severity: n.severity, title: n.title, message: n.message, category: n.category as 'LOGIN_SECURITY', system: false };
      }
      default:
        return null;
    }
  }
}

export const container = new Container();

/** Single active-workstation resolution — paired wins over manual. */
export async function resolveWorkstation(): Promise<WorkstationAddress | null> {
  return AuthManager.resolveWorkstation();
}
