/**
 * AppNotificationManager — port of ui/notify: AppNotice model, FIFO queue
 * (max 3, 4500ms auto-dismiss), master + per-category gates, sounds, and
 * system-tray posting for revocation/connectivity edges only. Copy strings
 * are fixed/pre-approved — never raw backend text.
 */
import {
  NoticeCategory,
  NotificationSettings,
  loadNotificationSettings,
  noticeCategoryLabel,
  setCategoryEnabled,
  setMasterEnabled,
  setSoundEnabled,
} from './stores/notificationSettingsStore';
import { Notify, Sound } from './native';

export type NoticeSeverity = 'success' | 'error' | 'warning' | 'info';

export interface AppNotice {
  id: string;
  severity: NoticeSeverity;
  title: string;
  message: string;
  category: NoticeCategory;
  system: boolean;
}

const MAX_VISIBLE = 3;
const AUTO_DISMISS_MS = 4500;

type Listener = (notices: AppNotice[]) => void;

let noticeSeq = 0;

function nextId(): string {
  noticeSeq += 1;
  return `notice_${Date.now()}_${noticeSeq}`;
}

export class AppNotificationManager {
  private queue: AppNotice[] = [];
  private settings: NotificationSettings | null = null;
  private listeners = new Set<Listener>();
  private dismissTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    void this.reloadSettings();
  }

  async reloadSettings(): Promise<NotificationSettings> {
    this.settings = await loadNotificationSettings();
    return this.settings;
  }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    l([...this.queue]);
    return () => this.listeners.delete(l);
  }

  getSettings(): NotificationSettings | null {
    return this.settings;
  }

  async setMaster(enabled: boolean) {
    await setMasterEnabled(enabled);
    this.settings = await this.reloadSettings();
  }

  async setSound(enabled: boolean) {
    await setSoundEnabled(enabled);
    this.settings = await this.reloadSettings();
  }

  async setCategory(category: NoticeCategory, enabled: boolean) {
    await setCategoryEnabled(category, enabled);
    this.settings = await this.reloadSettings();
  }

  /** post — the single entry point used by all producers. */
  post(severity: NoticeSeverity, title: string, message: string, category: NoticeCategory, system = false) {
    const s = this.settings;
    if (!s || !s.masterEnabled || !s.categories[category]) {
      // gated notices still reach the system tray when marked system
      if (system && s?.masterEnabled) {
        Notify.post(severity, title, message, category);
      }
      return;
    }
    if (s.soundEnabled) {
      Sound.play(severity); // native side respects ringer mode
    }
    if (system) {
      Notify.post(severity, title, message, category);
    }

    const notice: AppNotice = { id: nextId(), severity, title, message, category, system };
    this.queue = [notice, ...this.queue].slice(0, MAX_VISIBLE);
    this.emit();

    const timer = setTimeout(() => this.dismiss(notice.id), AUTO_DISMISS_MS);
    this.dismissTimers.set(notice.id, timer);
  }

  dismiss(id: string) {
    const timer = this.dismissTimers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.dismissTimers.delete(id);
    }
    this.queue = this.queue.filter((n) => n.id !== id);
    this.emit();
  }

  private emit() {
    const snapshot = [...this.queue];
    for (const l of this.listeners) {
      l(snapshot);
    }
  }
}

// ---------------------------------------------------------------------------
// Fixed pre-approved copy (parity with the Compose app)
// ---------------------------------------------------------------------------

export function loginSuccessNotice(name: string): Omit<AppNotice, 'id'> {
  return { severity: 'success', title: 'Login successful', message: `Welcome back, ${name}.`, category: 'LOGIN_SECURITY', system: false };
}

export function loginFailedNotice(): Omit<AppNotice, 'id'> {
  return { severity: 'error', title: 'Login failed', message: 'Please check your credentials and try again.', category: 'LOGIN_SECURITY', system: false };
}

export function deviceRevokedNotice(): Omit<AppNotice, 'id'> {
  return { severity: 'error', title: 'Device revoked', message: 'This device was revoked by the workstation.', category: 'LOGIN_SECURITY', system: true };
}

export function pairedNotice(): Omit<AppNotice, 'id'> {
  return { severity: 'success', title: 'TARIS workstation paired', message: 'This device is now registered.', category: 'LOGIN_SECURITY', system: false };
}

export function pairingCodeUsedNotice(): Omit<AppNotice, 'id'> {
  return { severity: 'warning', title: 'Pairing code already used', message: 'Generate a new code.', category: 'LOGIN_SECURITY', system: false };
}

export function pairingRejectedNotice(): Omit<AppNotice, 'id'> {
  return { severity: 'error', title: 'Pairing rejected', message: 'Device identity was revoked.', category: 'LOGIN_SECURITY', system: false };
}

export function heartbeatRestoredNotice(host: string): Omit<AppNotice, 'id'> {
  return {
    severity: 'success',
    title: 'TARIS workstation connection restored',
    message: host.length > 0 ? host : 'workstation',
    category: 'CONNECTION',
    system: true,
  };
}

export function heartbeatLostNotice(host: string): Omit<AppNotice, 'id'> {
  return {
    severity: 'warning',
    title: 'TARIS workstation disconnected',
    message: host.length > 0 ? host : 'workstation',
    category: 'CONNECTION',
    system: true,
  };
}

export { noticeCategoryLabel };
export type { NotificationSettings, NoticeCategory };
