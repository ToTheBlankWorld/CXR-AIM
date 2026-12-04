/**
 * SESSION_CLOSED event validation (Stage 4-N).
 *
 * Contract (backend `close_session_endpoint`): when a session is closed the
 * server broadcasts `{"event": "SESSION_CLOSED", "data": {"session_id": <id>}}`
 * to that session's WebSocket subscribers. The web client ignored the event
 * entirely (Stage 4-M audit, F7), so a session closed from another
 * workstation stayed on screen as active with its live data.
 *
 * These helpers keep the decision testable outside the page component
 * (`page.tsx` has no component test harness):
 *
 * - a frame is only acted on when it matches the documented payload shape —
 *   anything else is logged and ignored, never guessed at;
 * - an event may only clear the workspace when it belongs to the session
 *   currently displayed. The socket is per-session so a mismatch should not
 *   occur; if it does, this fails closed (no clear).
 */

export interface SessionClosedEvent {
  sessionId: string;
}

/** Parses a raw WS frame for the documented SESSION_CLOSED shape; null = do not act. */
export function parseSessionClosedEvent(payload: unknown): SessionClosedEvent | null {
  if (typeof payload !== "object" || payload === null) return null;
  const frame = payload as { event?: unknown; data?: unknown };
  if (frame.event !== "SESSION_CLOSED") return null;
  if (typeof frame.data !== "object" || frame.data === null) return null;
  const sessionId = (frame.data as { session_id?: unknown }).session_id;
  if (typeof sessionId !== "string" || sessionId.length === 0) return null;
  return { sessionId };
}

/** True only for the session on screen: a close for any other session never clears this workspace. */
export function sessionClosedAppliesTo(
  event: SessionClosedEvent,
  activeSessionId: string | null
): boolean {
  return activeSessionId !== null && event.sessionId === activeSessionId;
}
