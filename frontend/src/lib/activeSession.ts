import { BACKEND_URL } from "@/config";
import { apiErrorMessage, type ApiErrorData } from "@/lib/apiError";
import type { Session } from "@/store/useStore";

/**
 * Session-bootstrap access to the active session(s), Stage 1 workaround,
 * normalized in Stage 4-K.
 *
 * Defect (verified in Stage 0, documented in
 * docs/frontend-modernization/API-INVENTORY.md §3.1): the backend registers
 * `GET /api/v1/sessions/{session_id}` *before* `GET /api/v1/sessions/active`,
 * so the literal path is shadowed and always answers
 * 404 {"detail":"Session not found"}. Fixing the route order is backend work
 * and remains out of scope for the frontend; do not re-point this helper at
 * the shadowed path until the backend route order is fixed and verified.
 *
 * This helper reaches the same data — every session with status == "active"
 * (`get_active_session` and `get_all_active_sessions` apply the identical
 * `status == "active"` filter) — through `GET /api/v1/sessions/active/all`,
 * a distinct two-segment path that is registered before the parameterized
 * route and was verified reachable in the Stage 0 probe (`200 []`).
 *
 * Semantics preserved: callers that used to receive "one active session or
 * null" take `sessions[0] ?? null`; callers that must confirm a specific
 * session find it by id in the list.
 *
 * Stage 4-K normalization (frontend-only):
 *  - the response body must be an array of session-shaped records before it
 *    is exposed to components; a malformed payload is a failed request, not
 *    a successful empty result;
 *  - failures carry a safe operator-facing `error` message built by the
 *    shared apiError mapping (network, 401/403/…), so callers can tell
 *    "request failed" and "no session is active" apart without inventing
 *    fallback state.
 */

export type ActiveSessionsResult =
  | { ok: true; sessions: Session[]; error: null }
  | { ok: false; sessions: []; error: string };

/**
 * Minimal structural check for one session list entry: a non-null object with
 * a non-empty string `id`. The id is the field every consumer dereferences
 * immediately (store key, `/sessions/{id}/…` detail fetches, WebSocket topic)
 * and is non-nullable in the backend SessionResponse contract, so an entry
 * without one would surface as a broken session. Only this structural
 * minimum is verified — the remaining Session fields are trusted from the
 * contract and are not re-validated field by field.
 */
function isSessionRecord(entry: unknown): entry is Session {
  return (
    typeof entry === "object" &&
    entry !== null &&
    typeof (entry as { id?: unknown }).id === "string" &&
    (entry as { id: string }).id.length > 0
  );
}

export async function fetchActiveSessions(): Promise<ActiveSessionsResult> {
  let res: Response;
  try {
    res = await fetch(`${BACKEND_URL}/api/v1/sessions/active/all`, { credentials: "include" });
  } catch {
    // Network failure / unreachable workstation (status 0 mapping).
    return {
      ok: false,
      sessions: [],
      error: apiErrorMessage(0, null, "Could not load active sessions."),
    };
  }

  if (!res.ok) {
    // Preserve meaningful HTTP/authentication errors (401/403/5xx …) through
    // the shared error mapping instead of collapsing them into silence.
    let data: ApiErrorData | null = null;
    try {
      data = (await res.json()) as ApiErrorData;
    } catch {
      data = null;
    }
    return {
      ok: false,
      sessions: [],
      error: apiErrorMessage(res.status, data, "Could not load active sessions."),
    };
  }

  let data: unknown;
  try {
    data = await res.json();
  } catch {
    return {
      ok: false,
      sessions: [],
      error: "The active-session response could not be read.",
    };
  }

  if (!Array.isArray(data) || !data.every(isSessionRecord)) {
    return {
      ok: false,
      sessions: [],
      error: "The active-session response did not match the expected session list format.",
    };
  }

  return { ok: true, sessions: data as Session[], error: null };
}
