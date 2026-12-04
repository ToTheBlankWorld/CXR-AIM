/**
 * Native bridges — JS side of the four custom Kotlin modules:
 * PilssMjpeg (MJPEG stream), PilssSound (bundled notice WAVs),
 * PilssHaptics (confirm/tick/reject), PilssNotify (system channels).
 * Events arrive over the global DeviceEventEmitter (RCTDeviceEventEmitter
 * from the classic modules), which is the interop-safe path on the
 * New Architecture.
 */
import { DeviceEventEmitter, EmitterSubscription, NativeModules } from 'react-native';

type MjpegState = 'STOPPED' | 'CONNECTING' | 'NO_FRAME' | 'STREAMING' | 'OFFLINE' | 'ERROR';

interface PilssMjpegModule {
  start(url: string, authorization: string | null): void;
  stop(): void;
}
interface PilssSoundModule {
  play(severity: 'success' | 'error' | 'warning' | 'info'): void;
  stop(): void;
}
interface PilssHapticsModule {
  confirm(): void;
  tick(): void;
  reject(): void;
}
interface PilssNotifyModule {
  ensureChannels(): void;
  post(severity: string, title: string, message: string, category: string): void;
  areNotificationsEnabled(): boolean;
}
interface PilssWsModule {
  connect(url: string, bearer: string | null): void;
  disconnect(): void;
}

const modules = NativeModules as {
  PilssMjpeg?: PilssMjpegModule;
  PilssSound?: PilssSoundModule;
  PilssHaptics?: PilssHapticsModule;
  PilssNotify?: PilssNotifyModule;
  PilssWs?: PilssWsModule;
};

/** Ws — authenticated WebSocket bridge (Bearer rides the handshake header
 * via OkHttp; RN's JS WebSocket drops custom headers on Android). */
export const Ws = {
  connect(url: string, bearer: string | null) {
    modules.PilssWs?.connect(url, bearer);
  },
  disconnect() {
    modules.PilssWs?.disconnect();
  },
  /**
   * Persistent listeners. A session socket emits many messages (one per
   * detected shot), so these MUST stay subscribed for the lifetime of the
   * client instead of removing themselves after the first frame — an
   * auto-unsubscribing listener silently drops every event after the first.
   */
  onOpen(handler: () => void): EmitterSubscription {
    return DeviceEventEmitter.addListener('PilssWsOpen', () => handler());
  },
  onMessage(handler: (text: string) => void): EmitterSubscription {
    return DeviceEventEmitter.addListener('PilssWsMessage', (e: { text?: string }) => {
      if (e && typeof e.text === 'string') handler(e.text);
    });
  },
  onClose(handler: (code: number, reason: string) => void): EmitterSubscription {
    return DeviceEventEmitter.addListener('PilssWsClose', (e: { code?: number; reason?: string }) => {
      if (e && typeof e.code === 'number') handler(e.code, e.reason ?? '');
    });
  },
};

// The modules may be undefined while running under a pure-JS test harness —
// every helper degrades silently to a no-op, exactly like SoundPlayer.kt's
// "never crashes" rule.

export const Mjpeg = {
  start(url: string, authorization: string | null) {
    modules.PilssMjpeg?.start(url, authorization);
  },
  stop() {
    modules.PilssMjpeg?.stop();
  },
  onState(handler: (state: MjpegState) => void): EmitterSubscription {
    // the native side emits {state: '...'} — unwrap before handing over
    return DeviceEventEmitter.addListener('PilssMjpegState', (e: { state?: string }) => {
      if (e && typeof e.state === 'string') {
        handler(e.state as MjpegState);
      }
    });
  },
  onFrame(handler: (base64: string) => void): EmitterSubscription {
    return DeviceEventEmitter.addListener('PilssMjpegFrame', (e: { data?: string }) => {
      if (e && typeof e.data === 'string') {
        handler(e.data);
      }
    });
  },
};

export const Sound = {
  play(severity: 'success' | 'error' | 'warning' | 'info') {
    modules.PilssSound?.play(severity);
  },
};

export const Haptics = {
  confirm() {
    modules.PilssHaptics?.confirm();
  },
  tick() {
    modules.PilssHaptics?.tick();
  },
  reject() {
    modules.PilssHaptics?.reject();
  },
};

export const Notify = {
  ensureChannels() {
    modules.PilssNotify?.ensureChannels();
  },
  post(severity: 'success' | 'error' | 'warning' | 'info', title: string, message: string, category: string) {
    modules.PilssNotify?.post(severity, title, message, category);
  },
  areNotificationsEnabled(): boolean {
    return modules.PilssNotify?.areNotificationsEnabled() ?? false;
  },
};

export type { MjpegState };
