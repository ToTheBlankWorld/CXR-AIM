import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetch, fetchMe, handleSessionExpired, logout, redirectToLogin } from "./auth";
import { useStore } from "@/store/useStore";

/**
 * Stage 4-N regression coverage for the reload auth probe used by the
 * workspace-view restore.
 *
 * `/auth/me` must distinguish the backend's authoritative "no session"
 * answer (401 → null) from every other outcome. A server error, an
 * unreachable workstation or a malformed payload is a failed lookup and
 * must reject — the page then keeps its stored auth state instead of
 * treating a transient failure as a sign-out (and the role restore never
 * runs from a failed lookup).
 */

const res = (status: number, body: unknown): Response =>
  ({ ok: status >= 200 && status < 300, status, json: async () => body }) as Response;

describe("fetchMe", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns null only for the backend's explicit 401 no-session answer", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => res(401, { detail: "Not authenticated" })));

    expect(await fetchMe()).toBeNull();
  });

  it("returns the confirmed authenticated user", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        res(200, {
          id: "u1",
          username: "dev",
          role: "developer",
          is_active: true,
          created_at: "2026-01-01T00:00:00Z",
        })
      )
    );

    await expect(fetchMe()).resolves.toMatchObject({ id: "u1", role: "developer" });
  });

  it("rejects on a server error instead of reporting a sign-out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => res(500, { detail: "boom" })));

    await expect(fetchMe()).rejects.toThrow(/HTTP 500/);
  });

  it("rejects on a malformed success payload instead of reporting a sign-out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => res(200, { username: "no-id" })));

    await expect(fetchMe()).rejects.toThrow(/invalid payload/);
  });

  it("rejects when the workstation is unreachable instead of reporting a sign-out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("fetch failed");
      })
    );

    await expect(fetchMe()).rejects.toThrow();
  });
});

describe("redirectToLogin & handleSessionExpired", () => {
  let originalLocation: Location;

  beforeEach(() => {
    originalLocation = window.location;
    delete (window as any).location;
    window.location = {
      ...originalLocation,
      pathname: "/",
      href: "http://localhost:3000/",
      assign: vi.fn(),
    } as unknown as Location;
  });

  afterEach(() => {
    window.location = originalLocation;
    useStore.getState().setAuth(null);
    vi.unstubAllGlobals();
  });

  it("clears user from store and redirects to /login", () => {
    useStore.getState().setAuth({
      id: "u1",
      username: "alice",
      role: "instructor",
      is_active: true,
    });
    expect(useStore.getState().user).not.toBeNull();

    redirectToLogin();

    expect(useStore.getState().user).toBeNull();
    expect(window.location.href).toBe("/login");
  });

  it("preserves return url when provided", () => {
    redirectToLogin("/app-config");
    expect(window.location.href).toBe("/login?redirect=%2Fapp-config");
  });

  it("does nothing if already on /login or /signup", () => {
    (window.location as any).pathname = "/login";
    window.location.href = "http://localhost:3000/login";

    redirectToLogin();

    expect(window.location.href).toBe("http://localhost:3000/login");
  });

  it("handleSessionExpired delegates to redirectToLogin", () => {
    useStore.getState().setAuth({
      id: "u2",
      username: "bob",
      role: "technician",
      is_active: true,
    });

    handleSessionExpired();

    expect(useStore.getState().user).toBeNull();
    expect(window.location.href).toBe("/login");
  });

  it("apiFetch triggers session expiration redirect on 401 for authenticated routes", async () => {
    useStore.getState().setAuth({
      id: "u3",
      username: "charlie",
      role: "instructor",
      is_active: true,
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => res(401, { detail: "Session expired" }))
    );

    const { res: apiRes } = await apiFetch("/api/v1/sessions/active");
    expect(apiRes.status).toBe(401);
    expect(useStore.getState().user).toBeNull();
    expect(window.location.href).toBe("/login");
  });

  it("apiFetch does NOT trigger session expiration redirect on 401 for /auth/login or /api/v1/auth/login", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => res(401, { detail: "Invalid username or password" }))
    );

    const { res: apiRes1 } = await apiFetch("/auth/login", { method: "POST" });
    expect(apiRes1.status).toBe(401);
    expect(window.location.href).toBe("http://localhost:3000/");

    const { res: apiRes2 } = await apiFetch("/api/v1/auth/login", { method: "POST" });
    expect(apiRes2.status).toBe(401);
    expect(window.location.href).toBe("http://localhost:3000/");
  });
});
