import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { AuthUser } from "@/store/useStore";
import { useStore } from "@/store/useStore";

import AppConfigurationPage from "./page";

/**
 * /app-config regression coverage (Stage 3A).
 *
 * Pins the two fixed defects and the preserved pairing lifecycle:
 * - the primary actions use the design system's `bg-primary` token family
 *   (the page previously referenced an undefined `--accent` variable);
 * - the session check resolves into explicit checking / signed-in /
 *   signed-out / offline states — an unreachable backend shows a retry
 *   panel instead of an endless "Checking session…", never clears the
 *   stored auth state and never leaks an unhandled rejection;
 * - retries reflect the real request state and stale (or post-unmount)
 *   responses can not overwrite newer state;
 * - a valid session still auto-generates the real pairing QR, and a
 *   transport failure while generating one is recoverable.
 */

const INSTRUCTOR: AuthUser = {
  id: "u-1",
  username: "alice",
  role: "instructor",
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
};

const PAIRING = {
  pairing_id: "p-1",
  host: "192.168.0.5",
  port: 8000,
  token: "tok",
  expires_at: "2026-10-17T10:05:00Z",
  expires_in: 300,
  protocol_version: 1,
  qr_payload: "taris://pair?token=tok",
};

const ok = (data: unknown) => ({ ok: true, status: 200, json: async () => data }) as Response;
const fail = (status: number, body: unknown) =>
  ({ ok: false, status, json: async () => body }) as Response;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * Fetch stub routed by URL: `/auth/me` for the session check and
 * `/api/v1/mobile/pairing/create` for QR generation.
 */
function fetchStub(
  me: () => Promise<Response>,
  create?: () => Promise<Response>
) {
  const mock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes("/auth/me")) return me();
    if (url.includes("/api/v1/mobile/pairing/create")) {
      if (!create) throw new Error(`unexpected pairing call: ${url}`);
      return create();
    }
    throw new Error(`unexpected fetch: ${url} with ${init?.method ?? "GET"}`);
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

const pairingCalls = (mock: ReturnType<typeof fetchStub>) =>
  mock.mock.calls.filter((call) => String(call[0]).includes("pairing/create"));

describe("AppConfigurationPage", () => {
  beforeEach(() => {
    useStore.getState().reset();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders the signed-out state with the primary token on the sign-in action", async () => {
    const mock = fetchStub(async () => fail(401, { detail: "Not authenticated" }));

    render(<AppConfigurationPage />);

    const link = await screen.findByRole("link", { name: "Sign In" });
    expect(link.getAttribute("href")).toBe("/login");
    expect(link.className).toContain("bg-primary");
    expect(link.className).toContain("hover:bg-primary-hover");
    expect(link.className).not.toContain("--accent");

    // No session: no pairing code is requested.
    expect(pairingCalls(mock)).toHaveLength(0);
  });

  it("shows the initial loading state until the session check resolves", async () => {
    const pendingMe = deferred<Response>();
    fetchStub(() => pendingMe.promise);

    render(<AppConfigurationPage />);
    expect(screen.getByText("Checking session…")).toBeTruthy();

    pendingMe.resolve(fail(401, { detail: "Not authenticated" }));
    await screen.findByRole("link", { name: "Sign In" });
  });

  it("stores the real user and auto-generates a pairing code for a valid session", async () => {
    const mock = fetchStub(
      async () => ok(INSTRUCTOR),
      async () => ok(PAIRING)
    );

    render(<AppConfigurationPage />);

    await waitFor(() => expect(useStore.getState().user).toEqual(INSTRUCTOR));
    expect(useStore.getState().isAuthenticated).toBe(true);

    // Real pairing data rendered from the backend answer.
    expect(await screen.findByText("05:00")).toBeTruthy();
    expect(screen.getByText("192.168.0.5:8000")).toBeTruthy();
    expect(screen.getByText("v1")).toBeTruthy();
    expect(document.querySelector("svg")).toBeTruthy();

    const create = pairingCalls(mock);
    expect(create).toHaveLength(1);
    expect((create[0][1] as RequestInit | undefined)?.method).toBe("POST");
  });

  it("treats a non-ok session lookup as signed out without generating a code", async () => {
    const mock = fetchStub(async () => fail(401, { detail: "Not authenticated" }));

    render(<AppConfigurationPage />);
    await screen.findByRole("link", { name: "Sign In" });

    expect(useStore.getState().user).toBeNull();
    expect(useStore.getState().isAuthenticated).toBe(false);
    expect(pairingCalls(mock)).toHaveLength(0);
  });

  it("treats a non-401 session lookup failure as offline — never as 'signed out'", async () => {
    // A workstation error (HTTP 500) is not a "no session" answer: showing
    // the sign-in flow would claim the user is logged out while their
    // session may still be perfectly valid (Stage 4-M).
    fetchStub(async () => fail(500, { detail: "boom" }));

    render(<AppConfigurationPage />);

    expect(await screen.findByText("Could not reach the TARIS workstation.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sign In" })).toBeNull();
  });

  it("treats a malformed session payload as offline, not as signed out", async () => {
    // HTTP 200 without a user object is a lookup failure, not "no session".
    fetchStub(async () => ok({ nothing: "useful" }));

    render(<AppConfigurationPage />);

    expect(await screen.findByText("Could not reach the TARIS workstation.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Sign In" })).toBeNull();
  });

  it("reports an unreachable backend with a Retry panel — never 'signed out', never an unhandled rejection", async () => {
    const onUnhandled = vi.fn();
    window.addEventListener("unhandledrejection", onUnhandled);

    fetchStub(async () => {
      throw new TypeError("fetch failed");
    });

    render(<AppConfigurationPage />);

    expect(await screen.findByText("Could not reach the TARIS workstation.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    // The workstation being unreachable must not be presented as "signed out".
    expect(screen.queryByRole("link", { name: "Sign In" })).toBeNull();

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onUnhandled).not.toHaveBeenCalled();
    window.removeEventListener("unhandledrejection", onUnhandled);
  });

  it("recovers through Retry and reflects the in-flight retry state", async () => {
    const retryResponse = deferred<Response>();
    let meCalls = 0;
    const mock = fetchStub(
      async () => {
        meCalls += 1;
        if (meCalls === 1) throw new TypeError("fetch failed");
        return retryResponse.promise;
      },
      async () => ok(PAIRING)
    );

    render(<AppConfigurationPage />);
    await screen.findByText("Could not reach the TARIS workstation.");

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    // Retry feedback reflects the real request: back to the checking state.
    expect(screen.getByText("Checking session…")).toBeTruthy();
    expect(pairingCalls(mock)).toHaveLength(0);

    retryResponse.resolve(ok(INSTRUCTOR));
    await waitFor(() => expect(useStore.getState().user).toEqual(INSTRUCTOR));
    expect(await screen.findByText("05:00")).toBeTruthy();
    expect(pairingCalls(mock)).toHaveLength(1);
  });

  it("does not apply a session response that arrives after unmount", async () => {
    const pendingMe = deferred<Response>();
    fetchStub(() => pendingMe.promise);

    const { unmount } = render(<AppConfigurationPage />);
    expect(screen.getByText("Checking session…")).toBeTruthy();

    unmount();
    pendingMe.resolve(ok(INSTRUCTOR));
    await new Promise((resolve) => setTimeout(resolve, 0));

    // The stale answer is dropped: the store was never touched.
    expect(useStore.getState().user).toBeNull();
    expect(useStore.getState().isAuthenticated).toBe(false);
  });

  it("survives a transport failure while generating a code and recovers on Try Again", async () => {
    const onUnhandled = vi.fn();
    window.addEventListener("unhandledrejection", onUnhandled);

    let createCalls = 0;
    fetchStub(
      async () => ok(INSTRUCTOR),
      async () => {
        createCalls += 1;
        if (createCalls === 1) throw new TypeError("fetch failed");
        return ok(PAIRING);
      }
    );

    render(<AppConfigurationPage />);

    expect(await screen.findByText("Could not reach the TARIS workstation.")).toBeTruthy();
    const retry = screen.getByRole("button", { name: "Try Again" });
    fireEvent.click(retry);

    expect(await screen.findByText("05:00")).toBeTruthy();

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(onUnhandled).not.toHaveBeenCalled();
    window.removeEventListener("unhandledrejection", onUnhandled);
  });

  it("offers an expired-code regeneration action with the primary token", async () => {
    fetchStub(
      async () => ok(INSTRUCTOR),
      async () => ok({ ...PAIRING, expires_in: 0 })
    );

    render(<AppConfigurationPage />);

    expect(await screen.findByText(/PAIRING CODE EXPIRED/i)).toBeTruthy();
    const button = screen.getByRole("button", { name: "Generate New QR" });
    expect(button.className).toContain("bg-primary");
    expect(button.className).toContain("hover:bg-primary-hover");
    expect(button.className).not.toContain("--accent");
  });
});
