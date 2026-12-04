import { BACKEND_URL } from "@/config";
import type { Shot } from "@/store/useStore";

/**
 * Review-queue request helpers (Stage 4-A).
 *
 * These wrap the ONLY review transitions the backend contract verifies
 * today:
 *
 * - shot validity is persisted by `PATCH /api/v1/shots/{id}` with an
 *   `is_valid` payload (the same contract the ShotTable toggle uses);
 * - the review queue is `GET /api/v1/shots/review`.
 *
 * The previously sent `boundary_status` payload is deliberately gone:
 * the backend ignores that field entirely (see REQUIREMENT-GAP-ANALYSIS
 * D2/D4), so sending it only produced false success states.
 *
 * Every helper resolves to a value — expected HTTP/network failures are
 * outcomes, not throws — so callers can keep UI state honest without
 * wrapping everything in try/catch.
 */

export type RequestOutcome =
  | { ok: true; status: number }
  | { ok: false; status: number | null };

/** Persist a shot's validity (is_valid) — the verified review transition. */
export async function submitShotValidity(
  shotId: string,
  isValid: boolean
): Promise<RequestOutcome> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/shots/${shotId}`, {
      credentials: "include",
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ is_valid: isValid }),
    });
    return res.ok ? { ok: true, status: res.status } : { ok: false, status: res.status };
  } catch {
    return { ok: false, status: null };
  }
}

export type ReviewQueueResult =
  | { ok: true; shots: Shot[] }
  | { ok: false; status: number | null };

/** Read the server's review queue. Never throws. */
export async function fetchReviewQueue(): Promise<ReviewQueueResult> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/v1/shots/review`, { credentials: "include" });
    if (!res.ok) return { ok: false, status: res.status };
    const shots = (await res.json()) as Shot[];
    return { ok: true, shots };
  } catch {
    return { ok: false, status: null };
  }
}
