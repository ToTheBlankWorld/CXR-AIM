import { afterEach, describe, expect, it, vi } from "vitest";
import { clearSessionShotsRequest, closeSessionRequest } from "./sessionActions";

/**
 * Stage 4-M regression: both session-lifecycle requests must report their
 * real outcome. The previous call sites discarded non-ok responses and
 * swallowed transport errors, which let the UI clear a live session's
 * shots/statistics (or claim the marks were cleared) as if the backend had
 * confirmed it.
 */

const okRes = () => ({ ok: true, status: 200, json: async () => ({}) }) as Response;
const errRes = (status: number) =>
  ({ ok: false, status, json: async () => ({ detail: "nope" }) }) as Response;

describe("closeSessionRequest", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reports a confirmed close with its status and uses POST", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => okRes());
    vi.stubGlobal("fetch", fetchMock);

    const outcome = await closeSessionRequest("sess-1");

    expect(outcome).toEqual({ ok: true, status: 200 });
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/v1/sessions/sess-1/close");
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe("POST");
  });

  it("reports a rejected close with its HTTP status — never a success", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => errRes(500)));

    expect(await closeSessionRequest("sess-1")).toEqual({ ok: false, status: 500 });
  });

  it("reports an unreachable workstation as status null and never throws", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      })
    );

    expect(await closeSessionRequest("sess-1")).toEqual({ ok: false, status: null });
  });
});

describe("clearSessionShotsRequest", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reports a confirmed clear and uses DELETE on the session shots endpoint", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => okRes());
    vi.stubGlobal("fetch", fetchMock);

    const outcome = await clearSessionShotsRequest("sess-1");

    expect(outcome).toEqual({ ok: true, status: 200 });
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/v1/sessions/sess-1/shots");
    expect((fetchMock.mock.calls[0][1] as RequestInit).method).toBe("DELETE");
  });

  it("reports a failed clear with its status (the marks were not cleared)", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => errRes(403)));

    expect(await clearSessionShotsRequest("sess-1")).toEqual({ ok: false, status: 403 });
  });

  it("reports a transport failure as status null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("down");
      })
    );

    expect(await clearSessionShotsRequest("sess-1")).toEqual({ ok: false, status: null });
  });
});
