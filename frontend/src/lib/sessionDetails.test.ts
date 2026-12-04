import { describe, expect, it, vi } from "vitest";
import { createLatestOnlyGuard } from "./latestOnlyGuard";
import { loadSessionDetails, type SessionDetailsCallbacks } from "./sessionDetails";
import type { Shot } from "@/store/useStore";

/**
 * Stage 4-N regression coverage for the guarded session-detail loader.
 *
 * Verified defects (Stage 4-M audit, F4/F5): overlapping detail loads for
 * two sessions raced — an older session's late responses could overwrite
 * the newer session's shots/statistics/baseline — and failures were
 * silent, letting the previous session's data stay on screen (or a failed
 * baseline fetch masquerade as "no baseline").
 *
 * The loader must: apply results only while its request is the newest one,
 * stop a superseded load before it applies anything, associate shots and
 * baselines with the requested session, report failures per resource
 * without applying anything for them, and treat an empty shots list as a
 * valid empty session.
 */

const shotOf = (sessionId: string, id = "shot-1", shotNumber = 1): Shot =>
  ({ id, session_id: sessionId, shot_number: shotNumber } as Shot);

const jsonRes = (body: unknown): Response =>
  ({ ok: true, status: 200, json: async () => body }) as Response;

const errRes = (status: number): Response =>
  ({ ok: false, status, json: async () => ({ detail: "nope" }) }) as Response;

const badJsonRes = (): Response =>
  ({
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError("Unexpected token < in JSON");
    },
  }) as unknown as Response;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function recorder() {
  const calls: string[] = [];
  const callbacks: SessionDetailsCallbacks = {
    onShots: (shots) => calls.push(`shots:${shots.map((s) => s.session_id).join(",")}`),
    onStatistics: (stats) => calls.push(`statistics:${stats.total_shots}`),
    onBaseline: (filePath) => calls.push(`baseline:${filePath ?? "none"}`),
    onFailure: (resource, status) =>
      calls.push(`failure:${resource}:${status === null ? "null" : status}`),
  };
  return { calls, callbacks };
}

type Route = [string, Response | (() => Promise<Response>)];

/** fetch stub: routes by URL suffix to a fixed response or a factory. */
function stubFetch(routes: Route[]) {
  return vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    const route = routes.find(([suffix]) => url.endsWith(suffix));
    if (!route) throw new Error(`unexpected fetch: ${url}`);
    const value = route[1];
    return typeof value === "function" ? value() : value;
  });
}

const happyRoutes = (sessionId: string): Route[] => [
  [`/sessions/${sessionId}/shots`, jsonRes([shotOf(sessionId)])],
  [`/sessions/${sessionId}/statistics`, jsonRes({ total_shots: 3 })],
  [`/sessions/${sessionId}/baseline`, jsonRes(null)],
];

describe("loadSessionDetails", () => {
  it("applies a full load in order and reads the documented endpoints", async () => {
    const { calls, callbacks } = recorder();
    const fetchMock = stubFetch(happyRoutes("sess-1"));

    await loadSessionDetails("sess-1", createLatestOnlyGuard(), callbacks, fetchMock);

    expect(calls).toEqual(["shots:sess-1", "statistics:3", "baseline:none"]);
    const urls = fetchMock.mock.calls.map((c) => String(c[0]));
    expect(urls).toEqual([
      expect.stringContaining("/api/v1/sessions/sess-1/shots"),
      expect.stringContaining("/api/v1/sessions/sess-1/statistics"),
      expect.stringContaining("/api/v1/sessions/sess-1/baseline"),
    ]);
  });

  it("never lets an older session's late shots response overwrite the newer session's load (A → B)", async () => {
    const guard = createLatestOnlyGuard();
    const { calls, callbacks } = recorder();
    const lateShots = deferred<Response>();
    const fetchMock = stubFetch([
      ["/sessions/sess-a/shots", () => lateShots.promise],
      ...happyRoutes("sess-b"),
    ]);

    const loadA = loadSessionDetails("sess-a", guard, callbacks, fetchMock);
    await loadSessionDetails("sess-b", guard, callbacks, fetchMock);

    // B (the newer session) completed first; A's shots response arrives late.
    lateShots.resolve(jsonRes([shotOf("sess-a")]));
    await loadA;

    expect(calls).toEqual(["shots:sess-b", "statistics:3", "baseline:none"]);
    // The superseded load stopped before requesting its remaining resources.
    const obsoleteRequests = fetchMock.mock.calls.filter((c) =>
      String(c[0]).includes("sess-a")
    );
    expect(obsoleteRequests).toHaveLength(1);
  });

  it("keeps only the newest reload of the same session when responses complete out of order", async () => {
    const guard = createLatestOnlyGuard();
    const older = recorder();
    const newer = recorder();
    const firstShots = deferred<Response>();
    let shotsCalls = 0;
    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.endsWith("/sessions/sess-1/shots")) {
        shotsCalls += 1;
        return shotsCalls === 1
          ? firstShots.promise
          : jsonRes([shotOf("sess-1", "fresh", 2)]);
      }
      if (url.endsWith("/sessions/sess-1/statistics")) return jsonRes({ total_shots: 5 });
      if (url.endsWith("/sessions/sess-1/baseline")) return jsonRes(null);
      throw new Error(`unexpected fetch: ${url}`);
    });

    const olderLoad = loadSessionDetails("sess-1", guard, older.callbacks, fetchMock);
    await loadSessionDetails("sess-1", guard, newer.callbacks, fetchMock);

    firstShots.resolve(jsonRes([shotOf("sess-1", "stale")]));
    await olderLoad;

    expect(newer.calls).toEqual(["shots:sess-1", "statistics:5", "baseline:none"]);
    expect(older.calls).toEqual([]);
    expect(
      fetchMock.mock.calls.filter((c) => String(c[0]).includes("/statistics"))
    ).toHaveLength(1);
  });

  it("applies an empty shots list as an empty session, not a failure", async () => {
    const { calls, callbacks } = recorder();
    const fetchMock = stubFetch([
      ["/sessions/sess-1/shots", jsonRes([])],
      ...[
        ["/sessions/sess-1/statistics", jsonRes({ total_shots: 0 })],
        ["/sessions/sess-1/baseline", jsonRes(null)],
      ] as Route[],
    ]);

    await loadSessionDetails("sess-1", createLatestOnlyGuard(), callbacks, fetchMock);

    expect(calls).toEqual(["shots:", "statistics:0", "baseline:none"]);
  });

  it("reports a failed shots request (HTTP 500) and still loads the other resources", async () => {
    const { calls, callbacks } = recorder();
    const fetchMock = stubFetch([
      ["/sessions/sess-1/shots", errRes(500)],
      ...[
        ["/sessions/sess-1/statistics", jsonRes({ total_shots: 3 })],
        ["/sessions/sess-1/baseline", jsonRes(null)],
      ] as Route[],
    ]);

    await loadSessionDetails("sess-1", createLatestOnlyGuard(), callbacks, fetchMock);

    expect(calls).toEqual(["failure:shots:500", "statistics:3", "baseline:none"]);
  });

  it("reports an unreachable workstation per resource without applying anything", async () => {
    const { calls, callbacks } = recorder();
    const fetchMock = stubFetch([
      ["/sessions/sess-1/shots", () => Promise.reject(new TypeError("fetch failed"))],
      ...[
        ["/sessions/sess-1/statistics", jsonRes({ total_shots: 3 })],
        ["/sessions/sess-1/baseline", jsonRes(null)],
      ] as Route[],
    ]);

    await loadSessionDetails("sess-1", createLatestOnlyGuard(), callbacks, fetchMock);

    expect(calls).toEqual(["failure:shots:null", "statistics:3", "baseline:none"]);
  });

  it("rejects a shots payload that belongs to a different session", async () => {
    const { calls, callbacks } = recorder();
    const fetchMock = stubFetch([
      ["/sessions/sess-1/shots", jsonRes([shotOf("sess-other")])],
      ...[
        ["/sessions/sess-1/statistics", jsonRes({ total_shots: 3 })],
        ["/sessions/sess-1/baseline", jsonRes(null)],
      ] as Route[],
    ]);

    await loadSessionDetails("sess-1", createLatestOnlyGuard(), callbacks, fetchMock);

    expect(calls).toContain("failure:shots:null");
    expect(calls.some((c) => c.startsWith("shots:"))).toBe(false);
  });

  it("rejects a malformed shots payload", async () => {
    const { calls, callbacks } = recorder();
    const fetchMock = stubFetch([
      ["/sessions/sess-1/shots", jsonRes([{ session_id: "sess-1" }])],
      ...[
        ["/sessions/sess-1/statistics", jsonRes({ total_shots: 3 })],
        ["/sessions/sess-1/baseline", jsonRes(null)],
      ] as Route[],
    ]);

    await loadSessionDetails("sess-1", createLatestOnlyGuard(), callbacks, fetchMock);

    expect(calls).toContain("failure:shots:null");
  });

  it("reports a malformed statistics body and still loads the baseline", async () => {
    const { calls, callbacks } = recorder();
    const fetchMock = stubFetch([
      ["/sessions/sess-1/shots", jsonRes([shotOf("sess-1")])],
      ["/sessions/sess-1/statistics", badJsonRes()],
      ...[["/sessions/sess-1/baseline", jsonRes(null)]] as Route[],
    ]);

    await loadSessionDetails("sess-1", createLatestOnlyGuard(), callbacks, fetchMock);

    expect(calls).toEqual(["shots:sess-1", "failure:statistics:null", "baseline:none"]);
  });

  it("preserves the statistics HTTP status (404) instead of presenting it as data", async () => {
    const { calls, callbacks } = recorder();
    const fetchMock = stubFetch([
      ["/sessions/sess-1/shots", jsonRes([shotOf("sess-1")])],
      ["/sessions/sess-1/statistics", errRes(404)],
      ...[["/sessions/sess-1/baseline", jsonRes(null)]] as Route[],
    ]);

    await loadSessionDetails("sess-1", createLatestOnlyGuard(), callbacks, fetchMock);

    expect(calls).toEqual(["shots:sess-1", "failure:statistics:404", "baseline:none"]);
  });

  it("applies an existing baseline path", async () => {
    const { calls, callbacks } = recorder();
    const fetchMock = stubFetch([
      ...([["/sessions/sess-1/shots", jsonRes([shotOf("sess-1")])]] as Route[]),
      ["/sessions/sess-1/statistics", jsonRes({ total_shots: 3 })],
      [
        "/sessions/sess-1/baseline",
        jsonRes({ session_id: "sess-1", file_path: "/static/uploads/baseline.png" }),
      ],
    ]);

    await loadSessionDetails("sess-1", createLatestOnlyGuard(), callbacks, fetchMock);

    expect(calls).toEqual(["shots:sess-1", "statistics:3", "baseline:/static/uploads/baseline.png"]);
  });

  it("does not present a failed baseline request as 'no baseline'", async () => {
    const { calls, callbacks } = recorder();
    const fetchMock = stubFetch([
      ...[
        ["/sessions/sess-1/shots", jsonRes([shotOf("sess-1")])],
        ["/sessions/sess-1/statistics", jsonRes({ total_shots: 3 })],
      ] as Route[],
      ["/sessions/sess-1/baseline", errRes(500)],
    ]);

    await loadSessionDetails("sess-1", createLatestOnlyGuard(), callbacks, fetchMock);

    expect(calls).toEqual(["shots:sess-1", "statistics:3", "failure:baseline:500"]);
    expect(calls).not.toContain("baseline:none");
  });

  it("rejects a baseline payload that belongs to a different session", async () => {
    const { calls, callbacks } = recorder();
    const fetchMock = stubFetch([
      ...[
        ["/sessions/sess-1/shots", jsonRes([shotOf("sess-1")])],
        ["/sessions/sess-1/statistics", jsonRes({ total_shots: 3 })],
      ] as Route[],
      ["/sessions/sess-1/baseline", jsonRes({ session_id: "sess-other", file_path: "/x.png" })],
    ]);

    await loadSessionDetails("sess-1", createLatestOnlyGuard(), callbacks, fetchMock);

    expect(calls).toEqual(["shots:sess-1", "statistics:3", "failure:baseline:null"]);
    expect(calls).not.toContain("baseline:none");
    expect(calls).not.toContain("baseline:/x.png");
  });

  it("treats a baseline entry without a file path as 'no baseline' (previous behavior)", async () => {
    const { calls, callbacks } = recorder();
    const fetchMock = stubFetch([
      ...[
        ["/sessions/sess-1/shots", jsonRes([shotOf("sess-1")])],
        ["/sessions/sess-1/statistics", jsonRes({ total_shots: 3 })],
      ] as Route[],
      ["/sessions/sess-1/baseline", jsonRes({ session_id: "sess-1" })],
    ]);

    await loadSessionDetails("sess-1", createLatestOnlyGuard(), callbacks, fetchMock);

    expect(calls).toEqual(["shots:sess-1", "statistics:3", "baseline:none"]);
  });
});
