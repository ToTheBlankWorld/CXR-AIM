/**
 * ConnectionManager — port of domain/pairing/ConnectionManager.kt:
 * user-triggered workstation health checks with the exact ConnectionState
 * vocabulary. No polling.
 */
import { getHealth } from './api';
import { ConnectionState } from './models';
import { WorkstationAddress } from './workstation';

export class ConnectionManager {
  private state: ConnectionState = 'DISCONNECTED';
  private checkSeq = 0;
  private listeners = new Set<(s: ConnectionState) => void>();

  getState(): ConnectionState {
    return this.state;
  }

  subscribe(listener: (s: ConnectionState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private setState(state: ConnectionState) {
    this.state = state;
    for (const l of this.listeners) {
      l(state);
    }
  }

  /** testConnection cancels any in-flight check by sequence bump. */
  async testConnection(address: WorkstationAddress): Promise<ConnectionState> {
    const seq = ++this.checkSeq;
    this.setState('CHECKING');
    const res = await getHealth(address);
    if (seq !== this.checkSeq) return this.state; // superseded
    if (res.ok) {
      this.setState('CONNECTED');
    } else {
      this.setState(mapFailure(res.kind));
    }
    return this.state;
  }

  cancel() {
    this.checkSeq++;
    this.setState('DISCONNECTED');
  }
}

function mapFailure(kind: string): ConnectionState {
  switch (kind) {
    case 'NETWORK_UNREACHABLE':
      return 'UNREACHABLE';
    case 'CONNECTION_TIMEOUT':
      return 'TIMEOUT';
    case 'INVALID_SERVER':
    case 'MALFORMED_RESPONSE':
      return 'INVALID_SERVER';
    default:
      return 'SERVER_ERROR';
  }
}
