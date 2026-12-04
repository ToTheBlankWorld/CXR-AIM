/**
 * SessionRepository — port of data/repository/SessionRepository.kt:
 * REST is authoritative, the WebSocket is notification-only; every
 * DISCONNECTED→CONNECTED edge triggers a full REST resync; shots are
 * upserted by id and sorted by shot_number; completed sessions never open
 * a socket. Foreground resyncs or reconnects, background disconnects.
 */
import { getSession, getShots, getStatistics, getTargetDefinition, getActiveSessions, getSessionBaseline } from './api';
import { RealtimeState, SessionDto, SessionUiState, ShotDto, normalizeTargetDefinition } from './models';
import { PilssErrorKind } from './result';
import { PilssWebSocketClient, RealtimeEvent } from './ws';
import { WorkstationAddress } from './workstation';

const SHOT_LIMIT_FULL = 500;

export interface SessionRepositoryHandlers {
  onUiState: (state: SessionUiState) => void;
  onShotTick: () => void; // haptic tick — shot count increased
  onSessionClosed: () => void; // haptic confirm
  onRevoked: () => void;
  onAuthFailed: () => void;
}

function initialState(): SessionUiState {
  return {
    session: null,
    shots: [],
    statistics: null,
    baselineFilePath: null,
    targetGeometry: null,
    connectionState: 'DISCONNECTED',
    loading: false,
    lastSyncEpochMs: null,
    sessionClosed: false,
  };
}

export class SessionRepository {
  private ui: SessionUiState = initialState();
  private ws: PilssWebSocketClient;
  private openSessionId: string | null = null;
  private address: WorkstationAddress | null = null;
  private listeners = new Set<SessionRepositoryHandlers>();
  private tokenProvider: () => Promise<string | null> = async () => null;

  constructor() {
    this.ws = new PilssWebSocketClient({
      onState: (s) => this.onRealtimeState(s),
      onEvent: (e) => this.onRealtimeEvent(e),
    });
  }

  /** addListener — multiple consumers (container + React contexts). */
  addListener(h: SessionRepositoryHandlers): () => void {
    this.listeners.add(h);
    return () => this.listeners.delete(h);
  }

  setTokenProvider(p: () => Promise<string | null>) {
    this.tokenProvider = p;
  }

  getState(): SessionUiState {
    return this.ui;
  }

  private emit() {
    for (const l of this.listeners) {
      l.onUiState(this.ui);
    }
  }

  private setState(patch: Partial<SessionUiState>) {
    this.ui = { ...this.ui, ...patch };
    this.emit();
  }

  // -------------------------------------------------------------------------
  // Open / close
  // -------------------------------------------------------------------------

  async openSession(address: WorkstationAddress, session: SessionDto, loadTargets = true): Promise<void> {
    this.address = address;
    const sameSession = this.openSessionId === session.id && (this.ui.connectionState === 'CONNECTED' || this.ui.connectionState === 'CONNECTING');
    this.openSessionId = session.id;
    this.setState({ session, loading: this.ui.shots.length === 0, sessionClosed: false, baselineFilePath: null });

    if (session.status === 'completed') {
      // completed sessions are REST-only — never open a WebSocket
      this.ws.disconnect();
      this.setState({ connectionState: 'CLOSED' });
      await this.fullResync();
      return;
    }
    if (sameSession) {
      // healthy socket — only resync, never tear it down
      await this.fullResync();
      return;
    }
    const token = await this.tokenProvider();
    this.ws.connect(address, session.id, token);
    await this.fullResync();
    if (loadTargets && session.target_type) {
      void this.loadTargetGeometry(session.target_type);
    }
  }

  /** Refresh the open session's geometry (called when target_type known). */
  async loadTargetGeometry(targetId: string): Promise<void> {
    if (!this.address) return;
    const res = await getTargetDefinition(this.address, targetId);
    if (res.ok && this.openSessionId) {
      this.setState({ targetGeometry: normalizeTargetDefinition(res.value) });
    } else if (!res.ok) {
      this.setState({ targetGeometry: null });
    }
  }

  closeSessionView() {
    this.openSessionId = null;
    this.ws.disconnect();
    this.ui = initialState();
    this.emit();
  }

  // -------------------------------------------------------------------------
  // REST sync
  // -------------------------------------------------------------------------

  async fullResync(): Promise<void> {
    const sessionId = this.openSessionId;
    if (!sessionId || !this.address) return;
    const [sessionRes, shotsRes, statsRes, baselineRes] = await Promise.all([
      getSession(this.address, sessionId),
      getShots(this.address, sessionId, SHOT_LIMIT_FULL, null),
      getStatistics(this.address, sessionId),
      getSessionBaseline(this.address, sessionId),
    ]);
    if (this.openSessionId !== sessionId) return; // closed meanwhile

    const prevCount = this.ui.shots.length;
    const shots = shotsRes.ok ? shotsRes.value : this.ui.shots;
    const session = sessionRes.ok ? sessionRes.value : this.ui.session;
    const statistics = statsRes.ok ? statsRes.value : this.ui.statistics;
    const baselineFilePath = baselineRes.ok
      ? baselineRes.value?.file_path ?? null
      : this.ui.baselineFilePath;

    this.setState({
      session,
      shots: this.sortedShots(shots),
      statistics,
      baselineFilePath,
      loading: false,
      lastSyncEpochMs: Date.now(),
    });
    if (this.ui.shots.length > prevCount) {
      for (const l of this.listeners) l.onShotTick();
    }
  }

  private sortedShots(shots: ShotDto[]): ShotDto[] {
    return [...shots].sort((a, b) => a.shot_number - b.shot_number);
  }

  // -------------------------------------------------------------------------
  // Realtime
  // -------------------------------------------------------------------------

  private onRealtimeState(state: RealtimeState) {
    this.setState({ connectionState: state });
    if (state === 'CONNECTED') {
      void this.fullResync(); // reconciliation after every open edge
    } else if (state === 'AUTH_FAILED') {
      for (const l of this.listeners) l.onAuthFailed();
    } else if (state === 'DEVICE_REVOKED') {
      for (const l of this.listeners) l.onRevoked();
    } else if (state === 'CLOSED' && this.ui.session && this.ui.session.status !== 'completed') {
      // 4404 (session gone) or clean close while session still open
    }
  }

  private onRealtimeEvent(event: RealtimeEvent) {
    switch (event.type) {
      case 'SHOT_DETECTED':
      case 'SHOT_UPDATED': {
        const shot = event.shot;
        const without = this.ui.shots.filter((s) => s.id !== shot.id);
        const nextShots = this.sortedShots([...without, shot]);
        // Keep the statistics total (valid shots, as `/statistics` defines it)
        // in step with the shot list so the dashboard tile never shows a count
        // older than the shots on screen. REST still wins on the next resync.
        this.setState({
          shots: nextShots,
          statistics: this.ui.statistics
            ? { ...this.ui.statistics, total_shots: nextShots.filter((s) => s.is_valid).length }
            : this.ui.statistics,
        });
        if (event.type === 'SHOT_DETECTED') {
          for (const l of this.listeners) l.onShotTick();
        }
        break;
      }
      case 'BASELINE_UPLOADED':
      case 'ROUND_STARTED':
        this.setState({ baselineFilePath: event.filePath });
        break;
      case 'SHOTS_CLEARED':
        this.setState({ shots: [], statistics: null });
        break;
      case 'SESSION_CLOSED':
        this.ws.disconnect();
        this.setState({
          sessionClosed: true,
          connectionState: 'CLOSED',
          session: this.ui.session ? { ...this.ui.session, status: 'completed' } : null,
        });
        for (const l of this.listeners) l.onSessionClosed();
        break;
      default:
        break; // Unknown/Malformed ignored
    }
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  onAppForeground() {
    if (!this.openSessionId || !this.address) return;
    if (this.ui.connectionState === 'CONNECTED' || this.ui.connectionState === 'CONNECTING') {
      void this.fullResync();
    } else {
      void (async () => {
        const token = await this.tokenProvider();
        if (this.openSessionId && this.address) {
          this.ws.connect(this.address, this.openSessionId, token);
        }
      })();
    }
  }

  onAppBackground() {
    this.ws.disconnect();
  }
}

/** Session picker data source (module-level). */
export async function listActiveSessions(
  address: WorkstationAddress,
): Promise<{ ok: true; sessions: SessionDto[] } | { ok: false; kind: PilssErrorKind }> {
  const res = await getActiveSessions(address);
  if (res.ok) return { ok: true, sessions: res.value };
  return { ok: false, kind: res.kind };
}
