import { BACKEND_URL } from "@/config";
import type { LatestOnlyGuard } from "@/lib/latestOnlyGuard";
import type { Shot, Statistics } from "@/store/useStore";

/**
 * Guarded session-detail loader (Stage 4-N).
 *
 * The dashboard loads three session-scoped resources for the displayed
 * session: shots, statistics and the calibration baseline. Two verified
 * defects (Stage 4-M audit, F4/F5) lived in that flow:
 *
 * - overlapping loads for different sessions raced: only the active-session
 *   *discovery* was guarded, so an older session's late responses could
 *   overwrite the newer session's freshly loaded shots/statistics/baseline;
 * - failures were silent: a failed shots/statistics fetch kept the previous
 *   session's data on screen with no signal, and a failed baseline fetch
 *   was presented as "no baseline".
 *
 * Every load invalidates the previous one through the shared
 * LatestOnlyGuard, and each result is applied only while its token is still
 * the newest — once a newer load starts (or a workspace is cleared), an
 * obsolete load stops without applying anything. Results are reported per
 * resource through callbacks so the page keeps ownership of store writes
 * and logging.
 *
 * Result semantics:
 * - `onShots` receives the session's shots; an empty list is a valid empty
 *   session, not a failure. The payload carries `session_id` per shot and
 *   is checked against the requested session before it is applied.
 * - `onStatistics` receives the parsed statistics. The backend
 *   StatisticsResponse has **no session identity field** — association
 *   relies on the requested URL and this loader's freshness guard only
 *   (documented limitation; minimal shape is still verified).
 * - `onBaseline(filePath)` — a path when a baseline exists, `null` when the
 *   backend answered that none exists yet (200 + null body, or an entry
 *   without a file path).
 * - `onFailure(resource, status)` — the request/response could not be
 *   applied: HTTP status, or null for transport/parse/identity failures.
 *   Nothing is applied for that resource, so callers keep existing data
 *   (or their cleared state) and surface the failure honestly.
 */

export type SessionDetailResource = "shots" | "statistics" | "baseline";

export interface SessionDetailsCallbacks {
  onShots(shots: Shot[]): void;
  onStatistics(statistics: Statistics): void;
  onBaseline(filePath: string | null): void;
  onFailure(resource: SessionDetailResource, status: number | null): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isShotOfSession(value: unknown, sessionId: string): value is Shot {
  return isRecord(value) && typeof value.id === "string" && value.session_id === sessionId;
}

function isStatisticsRecord(value: unknown): value is Statistics {
  return isRecord(value) && typeof value.total_shots === "number";
}

export async function loadSessionDetails(
  sessionId: string,
  guard: LatestOnlyGuard,
  callbacks: SessionDetailsCallbacks,
  fetchFn: typeof fetch = fetch
): Promise<void> {
  const token = guard.begin();
  const isCurrent = () => guard.isCurrent(token);

  // 1. Shots — foreign or broken payloads are a failure, never a
  // half-applied list.
  try {
    const res = await fetchFn(`${BACKEND_URL}/api/v1/sessions/${sessionId}/shots`, {
      credentials: "include",
    });
    if (!isCurrent()) return;
    if (!res.ok) {
      callbacks.onFailure("shots", res.status);
    } else {
      const data: unknown = await res.json();
      if (!isCurrent()) return;
      if (Array.isArray(data) && data.every((s) => isShotOfSession(s, sessionId))) {
        callbacks.onShots(data as Shot[]);
      } else {
        callbacks.onFailure("shots", null);
      }
    }
  } catch {
    if (isCurrent()) callbacks.onFailure("shots", null);
  }

  // 2. Statistics — no identity field in the contract (see module doc).
  try {
    const res = await fetchFn(`${BACKEND_URL}/api/v1/sessions/${sessionId}/statistics`, {
      credentials: "include",
    });
    if (!isCurrent()) return;
    if (!res.ok) {
      callbacks.onFailure("statistics", res.status);
    } else {
      const data: unknown = await res.json();
      if (!isCurrent()) return;
      if (isStatisticsRecord(data)) {
        callbacks.onStatistics(data);
      } else {
        callbacks.onFailure("statistics", null);
      }
    }
  } catch {
    if (isCurrent()) callbacks.onFailure("statistics", null);
  }

  // 3. Baseline — 200 + null body means "no baseline yet" (a real answer,
  // applied as null); an error response or a foreign payload is a failure
  // and must not be presented as "no baseline".
  try {
    const res = await fetchFn(`${BACKEND_URL}/api/v1/sessions/${sessionId}/baseline`, {
      credentials: "include",
    });
    if (!isCurrent()) return;
    if (!res.ok) {
      callbacks.onFailure("baseline", res.status);
    } else {
      const data: unknown = await res.json();
      if (!isCurrent()) return;
      if (data === null) {
        callbacks.onBaseline(null);
      } else if (isRecord(data) && data.session_id === sessionId) {
        const filePath =
          typeof data.file_path === "string" && data.file_path.length > 0
            ? data.file_path
            : null;
        callbacks.onBaseline(filePath);
      } else {
        callbacks.onFailure("baseline", null);
      }
    }
  } catch {
    if (isCurrent()) callbacks.onFailure("baseline", null);
  }
}
