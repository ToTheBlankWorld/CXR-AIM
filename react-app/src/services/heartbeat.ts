/**
 * HeartbeatManager — port of domain/auth/HeartbeatManager.kt: one beat on
 * authenticated startup, one per foreground return, plus a 5-minute
 * periodic tick while foregrounded. QR-paired sessions only (manual
 * sessions would be rejected server-side). Nothing runs in background.
 * Connectivity lost/restored edges fire exactly once per edge.
 */
import { sendHeartbeat } from './api';
import { LoginMode } from './models';
import { WorkstationAddress } from './workstation';

const PERIOD_MS = 5 * 60_000; // 5 minutes

export interface HeartbeatHandlers {
  onDeviceRevoked: () => void;
  onSessionExpired: () => void;
  onLost: () => void;
  onRestored: (host: string) => void;
}

export class HeartbeatManager {
  private periodic: ReturnType<typeof setInterval> | null = null;
  private connected = true; // optimistic, first failure fires "lost"
  private handlers: HeartbeatHandlers | null = null;
  private mode: LoginMode | null = null;

  constructor(private readonly addressProvider: () => Promise<WorkstationAddress | null>) {}

  setHandlers(h: HeartbeatHandlers) {
    this.handlers = h;
  }

  setLoginMode(mode: LoginMode | null) {
    this.mode = mode;
  }

  /** beatNow — startup/foreground heartbeat. */
  async beatNow(): Promise<void> {
    if (this.mode !== 'QR_PAIRED') return; // MANUAL sessions never heartbeat
    const address = await this.addressProvider();
    if (!address) return;
    try {
      const res = await sendHeartbeat(address);
      if (res.ok) {
        this.markReachable(address);
        return;
      }
      switch (res.kind) {
        case 'DEVICE_REVOKED':
          this.handlers?.onDeviceRevoked();
          return;
        case 'UNAUTHORIZED':
          this.handlers?.onSessionExpired();
          return;
        case 'NETWORK_UNREACHABLE':
        case 'CONNECTION_TIMEOUT':
        case 'SERVER_UNAVAILABLE':
          this.markLost(address);
          return;
        default:
          return; // other errors don't flip connectivity state
      }
    } catch {
      this.markLost(await this.addressProvider());
    }
  }

  /** onForeground — beat + ensure the periodic tick runs. */
  onForeground(): void {
    void this.beatNow();
    this.startPeriodic();
  }

  /** onBackground — cancel the periodic job; no background loops. */
  onBackground(): void {
    if (this.periodic) {
      clearInterval(this.periodic);
      this.periodic = null;
    }
  }

  private startPeriodic(): void {
    if (this.periodic) return;
    this.periodic = setInterval(() => {
      void this.beatNow();
    }, PERIOD_MS);
  }

  private markLost(address: WorkstationAddress | null): void {
    if (this.connected) {
      this.connected = false;
      this.handlers?.onLost();
    }
    void address;
  }

  private markReachable(address: WorkstationAddress): void {
    if (!this.connected) {
      this.connected = true;
      this.handlers?.onRestored(`${address.host}:${address.port}`);
    }
  }
}
