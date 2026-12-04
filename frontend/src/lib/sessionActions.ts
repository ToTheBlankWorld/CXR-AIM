import { BACKEND_URL } from "@/config";

/**
 * Session lifecycle request helpers (Stage 4-M).
 *
 * The session close and "clear shot markings" buttons previously fired
 * their requests and discarded the outcome: any failure was invisible and
 * the UI cleared session state as if the backend had confirmed it. These
 * helpers make the request outcome a value so callers can gate state
 * clearing on a confirmed success and surface honest failures.
 *
 * Every helper resolves to a value — expected HTTP/network failures are
 * outcomes, not throws — so callers can keep UI state honest without
 * wrapping everything in try/catch.
 */

export type SessionActionResult =
  | { ok: true; status: number }
  | { ok: false; status: number | null };

/** Close a session (`POST /api/v1/sessions/{id}/close`). Never throws. */
export async function closeSessionRequest(sessionId: string): Promise<SessionActionResult> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/sessions/${sessionId}/close`, {
      credentials: "include",
      method: "POST",
    });
    return res.ok ? { ok: true, status: res.status } : { ok: false, status: res.status };
  } catch {
    return { ok: false, status: null };
  }
}

/** Clear all shot markings of a session (`DELETE /api/v1/sessions/{id}/shots`). Never throws. */
export async function clearSessionShotsRequest(sessionId: string): Promise<SessionActionResult> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/sessions/${sessionId}/shots`, {
      credentials: "include",
      method: "DELETE",
    });
    return res.ok ? { ok: true, status: res.status } : { ok: false, status: res.status };
  } catch {
    return { ok: false, status: null };
  }
}
