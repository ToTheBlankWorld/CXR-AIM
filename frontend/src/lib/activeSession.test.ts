import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchActiveSessions } from "./activeSession";

/**
 * Stage 4-K regression coverage for the active-session discovery helper.
 *
 * The helper must:
 *   - call the reachable `/api/v1/sessions/active/all` endpoint (frontend-only
 *     workaround for the shadowed `/api/v1/sessions/active` route; the
 *     backend route order is still unfixed — the shadowed path is never
 *     fetched),
 *   - distinguish "no active session" ({ok:true, sessions:[]}) from a failed
 *     or malformed request ({ok:false} with a safe error message),
 *   - never turn a failed/malformed request into a successful empty result,
 *   - preserve meaningful HTTP/authentication errors through apiError.ts.
 */

const SESSION_A = { id: "s1", name: "Alpha", status: "active" };
const SESSION_B = { id: "s2", name: "Bravo", status: "active" };

function stubFetch(
  response: unknown,
  init: { ok?: boolean; status?: number; throwsOnJson?: boolean } = {}
) {
  const ok = init.ok ?? true;
  const status = init.status ?? (ok ? 200 : 500);
  const fetchMock = vi.fn<(input: RequestInfo | URL) => Promise<unknown>>(async () => ({
    ok,
    status,
    json: async () => {
      if (init.throwsOnJson) throw new SyntaxError("Unexpected token < in JSON");
      return response;
    },
  }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("fetchActiveSessions", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("requests the reachable /sessions/active/all endpoint, never the shadowed path", async () => {
    const fetchMock = stubFetch([]);
    await fetchActiveSessions();
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain("/api/v1/sessions/active/all");
    expect(url.endsWith("/api/v1/sessions/active")).toBe(false);
  });

  it("returns the parsed sessions when the endpoint succeeds", async () => {
    stubFetch([SESSION_A, SESSION_B]);
    const result = await fetchActiveSessions();
    expect(result.ok).toBe(true);
    expect(result.sessions).toHaveLength(2);
    expect(result.sessions[0].id).toBe("s1");
    expect(result.error).toBeNull();
  });

  it("returns ok with an empty list when no session is active", async () => {
    stubFetch([]);
    const result = await fetchActiveSessions();
    expect(result.ok).toBe(true);
    expect(result.sessions).toEqual([]);
    expect(result.error).toBeNull();
  });

  it("reports failure (not empty success) on a non-OK response and keeps the 403 detail", async () => {
    stubFetch({ detail: "Developer role required." }, { ok: false, status: 403 });
    const result = await fetchActiveSessions();
    expect(result.ok).toBe(false);
    expect(result.sessions).toEqual([]);
    expect(result.error).toBe("Developer role required.");
  });

  it("maps a 401 to the shared session-expired message instead of silence", async () => {
    stubFetch({ detail: "Not authenticated" }, { ok: false, status: 401 });
    const result = await fetchActiveSessions();
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Session expired — sign in again.");
  });

  it("maps a 500 to the shared workstation-error message", async () => {
    stubFetch({ detail: "boom" }, { ok: false, status: 500 });
    const result = await fetchActiveSessions();
    expect(result.ok).toBe(false);
    expect(result.error).toBe("TARIS workstation encountered an error. Try again.");
  });

  it("reports a network error as a failure with the shared unreachable message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      })
    );
    const result = await fetchActiveSessions();
    expect(result.ok).toBe(false);
    expect(result.sessions).toEqual([]);
    expect(result.error).toBe("Could not reach the TARIS workstation.");
  });

  it("rejects a non-array response body instead of reporting an empty success", async () => {
    stubFetch({ unexpected: "shape" });
    const result = await fetchActiveSessions();
    expect(result.ok).toBe(false);
    expect(result.sessions).toEqual([]);
    expect(result.error).toBe(
      "The active-session response did not match the expected session list format."
    );
  });

  it("rejects an array whose entries are not session-shaped records", async () => {
    stubFetch([1, null, "s1", { name: "no id" }, { id: "" }]);
    const result = await fetchActiveSessions();
    expect(result.ok).toBe(false);
    expect(result.sessions).toEqual([]);
    expect(result.error).toBe(
      "The active-session response did not match the expected session list format."
    );
  });

  it("rejects a mixed payload rather than silently dropping malformed entries", async () => {
    stubFetch([SESSION_A, { bogus: true }]);
    const result = await fetchActiveSessions();
    expect(result.ok).toBe(false);
    expect(result.sessions).toEqual([]);
  });

  it("reports an unreadable JSON body as a failure", async () => {
    stubFetch(null, { throwsOnJson: true });
    const result = await fetchActiveSessions();
    expect(result.ok).toBe(false);
    expect(result.sessions).toEqual([]);
    expect(result.error).toBe("The active-session response could not be read.");
  });
});
