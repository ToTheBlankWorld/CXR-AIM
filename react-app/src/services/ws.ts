/**
 * PilssWebSocketClient — port of core/websocket: Bearer in the handshake
 * header (never the URL), envelope {event,data}, tolerant parsing, close
 * code classification (4401/4403/4404/4407 terminal, 1000 clean), and the
 * exponential backoff ladder 1→2→4→8→16s capped at 30s + ≤500ms jitter,
 * resetting on a stable open.
 */
import { RealtimeState, ShotDto } from './models';
import { Ws } from './native';
import { WorkstationAddress, wsUrl } from './workstation';

export type RealtimeEvent =
  | { type: 'SHOT_DETECTED'; shot: ShotDto }
  | { type: 'SHOT_UPDATED'; shot: ShotDto }
  | { type: 'BASELINE_UPLOADED'; filePath: string | null }
  | { type: 'ROUND_STARTED'; filePath: string | null }
  | { type: 'SHOTS_CLEARED' }
  | { type: 'SESSION_CLOSED'; sessionId: string | null }
  | { type: 'Unknown'; raw: string }
  | { type: 'Malformed'; reason: string };

export const TERMINAL_CLOSE_STATES: RealtimeState[] = ['AUTH_FAILED', 'FORBIDDEN', 'DEVICE_REVOKED', 'CLOSED'];

function classifyClose(code: number): RealtimeState {
  switch (code) {
    case 4401:
      return 'AUTH_FAILED';
    case 4403:
      return 'FORBIDDEN';
    case 4404:
      return 'CLOSED';
    case 1000:
      return 'CLOSED';
    case 4407:
      return 'DEVICE_REVOKED';
    default:
      return 'SERVER_UNAVAILABLE';
  }
}

function backoffDelayMs(attempt: number): number {
  const base = 1000 * Math.pow(2, Math.min(attempt, 5)); // 1,2,4,8,16(,32→30) s
  const capped = Math.min(base, 30000);
  return capped + Math.floor(Math.random() * 500);
}

interface Envelope {
  event?: string;
  data?: unknown;
}

function parseFrame(text: string): RealtimeEvent {
  let env: Envelope;
  try {
    env = JSON.parse(text);
  } catch {
    return { type: 'Malformed', reason: 'not JSON' };
  }
  if (typeof env !== 'object' || env === null || typeof env.event !== 'string') {
    // server text pings ("heartbeat: ...") land here and are ignored
    return { type: 'Malformed', reason: 'missing event' };
  }
  const data = env.data;
  switch (env.event) {
    case 'SHOT_DETECTED':
    case 'SHOT_UPDATED': {
      if (typeof data === 'object' && data !== null && typeof (data as ShotDto).id === 'string') {
        return { type: env.event, shot: data as ShotDto };
      }
      return { type: 'Malformed', reason: 'bad shot payload' };
    }
    case 'BASELINE_UPLOADED':
    case 'ROUND_STARTED': {
      const filePath = typeof data === 'object' && data !== null && typeof (data as { file_path?: unknown }).file_path === 'string'
        ? (data as { file_path: string }).file_path
        : null;
      return { type: env.event, filePath };
    }
    case 'SHOTS_CLEARED':
      return { type: 'SHOTS_CLEARED' };
    case 'SESSION_CLOSED': {
      const sessionId = typeof data === 'object' && data !== null && typeof (data as { session_id?: unknown }).session_id === 'string'
        ? (data as { session_id: string }).session_id
        : null;
      return { type: 'SESSION_CLOSED', sessionId };
    }
    default:
      return { type: 'Unknown', raw: env.event };
  }
}

export interface WsCallbacks {
  onState: (state: RealtimeState) => void;
  onEvent: (event: RealtimeEvent) => void;
}

export class PilssWebSocketClient {
  private socket: { connected: boolean } | null = null;
  private wantConnected = false;
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private address: WorkstationAddress | null = null;
  private sessionId: string | null = null;
  private token: string | null = null;
  private openedStable = false;
  private readonly subscriptions: Array<{ remove: () => void }> = [];

  constructor(private readonly callbacks: WsCallbacks) {
    // Subscribe once for the lifetime of the client. The native bridge emits
    // one PilssWsMessage per detected shot; re-arming one-shot listeners on
    // every reconnect would drop every event after the first.
    this.subscriptions.push(
      Ws.onOpen(() => {
        if (!this.wantConnected) return;
        this.openedStable = true;
        this.attempt = 0; // ladder resets on stable open
        this.callbacks.onState('CONNECTED');
      }),
      Ws.onMessage((text) => {
        if (!this.wantConnected) return;
        this.callbacks.onEvent(parseFrame(text));
      }),
      Ws.onClose((code) => {
        this.socket = null;
        if (!this.wantConnected) return;
        const wasStable = this.openedStable;
        const mapped = classifyClose(code);
        if (TERMINAL_CLOSE_STATES.includes(mapped)) {
          this.wantConnected = false;
          this.callbacks.onState(mapped);
          return;
        }
        // SERVER_UNAVAILABLE (or unexpected code) → retry with backoff
        this.callbacks.onState('SERVER_UNAVAILABLE');
        this.scheduleReconnect(wasStable ? 0 : this.attempt);
      }),
    );
  }

  /** Release the native listeners (call when the owning repository is torn down). */
  dispose() {
    this.disconnect();
    for (const sub of this.subscriptions) sub.remove();
    this.subscriptions.length = 0;
  }

  connect(address: WorkstationAddress, sessionId: string, token: string | null) {
    this.disconnect(true);
    this.address = address;
    this.sessionId = sessionId;
    this.token = token;
    this.wantConnected = true;
    this.attempt = 0;
    this.openSocket();
  }

  private openSocket() {
    if (!this.address || !this.sessionId || !this.wantConnected) return;
    this.callbacks.onState(this.attempt === 0 ? 'CONNECTING' : 'RECONNECTING');
    const url = wsUrl(this.address, this.sessionId);
    // Bearer rides the handshake header via the native OkHttp bridge —
    // never the query string (RN's JS WebSocket drops headers on Android)
    Ws.connect(url, this.token);
    this.socket = { connected: true };
    this.openedStable = false;
  }

  private scheduleReconnect(afterAttempt: number) {
    if (!this.wantConnected) return;
    this.attempt = afterAttempt + 1;
    const delay = backoffDelayMs(afterAttempt);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, delay);
  }

  /** disconnect(cancelPending=true) — close 1000 semantics, stops reconnection. */
  disconnect(silent = false) {
    this.wantConnected = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.socket = null;
    this.openedStable = false;
    try {
      Ws.disconnect();
    } catch {
      // already closed
    }
    if (!silent) {
      this.callbacks.onState('DISCONNECTED');
    }
  }

  get connected(): boolean {
    return this.socket !== null && this.wantConnected;
  }
}
