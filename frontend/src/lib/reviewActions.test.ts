import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchReviewQueue, submitShotValidity } from "./reviewActions";
import type { Shot } from "@/store/useStore";

/**
 * Stage 4-A review request coverage. These helpers replace the old page
 * handlers that sent a `boundary_status` payload the backend ignores
 * (REQUIREMENT-GAP-ANALYSIS D2/D4) and then reported success anyway. The
 * tests pin:
 *   - the exact request shape (PATCH .../shots/{id}, only is_valid);
 *   - that no unpersisted field is ever sent;
 *   - resolved outcomes for HTTP failures and network failures (no
 *     throwing, no fabricated success).
 */

function stubFetch(response: unknown, ok = true, status = ok ? 200 : 500) {
  const fetchMock = vi.fn<
    (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>
  >(async () => ({ ok, status, json: async () => response }));
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function makeShot(overrides: Partial<Shot> = {}): Shot {
  return {
    id: "shot-1",
    session_id: "sess-1",
    image_id: null,
    shot_number: 1,
    x_raw: 0,
    y_raw: 0,
    x_calibrated: 10,
    y_calibrated: 10,
    diameter_px: 5,
    diameter_mm: 5.56,
    confidence: 0.9,
    is_valid: false,
    created_at: "2026-07-22 10:00:00",
    ...overrides,
  };
}

describe("submitShotValidity", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("PATCHes only the is_valid field — never the ignored boundary_status", async () => {
    const fetchMock = stubFetch({});
    const outcome = await submitShotValidity("shot-42", true);

    expect(outcome).toEqual({ ok: true, status: 200 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain("/api/v1/shots/shot-42");
    expect(String(url)).not.toContain("review");
    expect(init?.method).toBe("PATCH");
    const body = JSON.parse(String(init?.body ?? "{}"));
    expect(body).toEqual({ is_valid: true });
    expect("boundary_status" in body).toBe(false);
  });

  it("resolves a failed HTTP response as a failure outcome, not a success", async () => {
    stubFetch({}, false, 500);
    await expect(submitShotValidity("shot-1", false)).resolves.toEqual({
      ok: false,
      status: 500,
    });
  });

  it("resolves a network failure as status null instead of throwing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      })
    );
    await expect(submitShotValidity("shot-1", true)).resolves.toEqual({
      ok: false,
      status: null,
    });
  });
});

describe("fetchReviewQueue", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads /api/v1/shots/review and returns the server list", async () => {
    const shots = [makeShot({ id: "a" }), makeShot({ id: "b" })];
    const fetchMock = stubFetch(shots);
    const result = await fetchReviewQueue();

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.shots.map((s) => s.id)).toEqual(["a", "b"]);
    }
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/v1/shots/review");
  });

  it("surfaces an unauthorized/failed status honestly", async () => {
    stubFetch([], false, 401);
    await expect(fetchReviewQueue()).resolves.toEqual({ ok: false, status: 401 });
  });

  it("surfaces a network failure honestly", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("offline");
      })
    );
    await expect(fetchReviewQueue()).resolves.toEqual({ ok: false, status: null });
  });
});
