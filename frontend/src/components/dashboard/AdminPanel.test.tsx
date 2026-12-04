import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import AdminPanel from "./AdminPanel";

/**
 * Stage 4-M regression coverage for the developer administration panel.
 *
 * The four section loaders used to have no `try/catch` and `refresh()` had no
 * error path: an unreachable workstation (fetch rejects) or a failed section
 * request produced silent empty tables, an unhandled rejection, and — when a
 * loader rejected — a refresh spinner that never stopped. The panel must now
 * surface the failure and always end the spinner, while keeping whatever
 * already loaded (the error flash is what marks it stale).
 */

const USER_ALICE = {
  id: "u1",
  username: "alice",
  role: "shooter",
  is_active: true,
  last_active_at: null,
  created_at: "2026-07-01 10:00:00",
};

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/** All four admin sections answer (empty lists, or the given users list). */
function healthyFetch(users: unknown[] = []) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("/admin/users")) return jsonResponse(users);
    if (url.includes("/admin/account-requests")) return jsonResponse([]);
    if (url.includes("/admin/audit-logs")) return jsonResponse([]);
    if (url.includes("/api/v1/mobile/devices")) {
      return jsonResponse({
        devices: [],
        total: 0,
        limit: 500,
        offset: 0,
        stale_after_minutes: 2,
        max_active_devices: 0,
      });
    }
    return jsonResponse([]);
  });
}

function headerRefreshButton(): HTMLButtonElement {
  return screen.getByTitle("Refresh all sections") as HTMLButtonElement;
}

describe("AdminPanel refresh failure handling", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("surfaces a failed initial load instead of four silent empty sections, and ends the spinner", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ detail: "boom" }, 500)));

    render(<AdminPanel />);

    // Previously: no message at all, just empty tables forever.
    expect(await screen.findByText("Some sections could not be refreshed.")).toBeTruthy();

    // The spinner must end (the old code could leave it spinning forever).
    const refresh = headerRefreshButton();
    await waitFor(() => expect(refresh.disabled).toBe(false));
    expect(refresh.textContent).not.toContain("Refreshing");
  });

  it("handles an unreachable workstation (fetch rejects) with a visible error and no stuck spinner", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      })
    );

    render(<AdminPanel />);

    expect(await screen.findByText("Some sections could not be refreshed.")).toBeTruthy();

    const refresh = headerRefreshButton();
    await waitFor(() => expect(refresh.disabled).toBe(false));
    expect(screen.getByText("No users found.")).toBeTruthy();
    expect(screen.queryByText("Refreshing…")).toBeNull();
  });

  it("flashes a section-specific error when a per-tab refresh fails, and keeps the loaded rows", async () => {
    let usersFail = false;
    const healthy = healthyFetch([USER_ALICE]);
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/admin/users")) {
        if (usersFail) return jsonResponse({ detail: "boom" }, 500);
        return jsonResponse([USER_ALICE]);
      }
      return healthy(input);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<AdminPanel />);

    // Healthy initial load: the real row is shown, no error flash.
    expect(await screen.findByText("alice")).toBeTruthy();
    expect(screen.queryByText(/could not be refreshed/)).toBeNull();

    // The users section starts failing; per-tab refresh must say so.
    usersFail = true;
    fireEvent.click(screen.getByTitle("Refresh users"));

    expect(
      await screen.findByText("Refresh failed — the section could not be updated.")
    ).toBeTruthy();

    // The already-loaded row is still there (visible failure marks it stale),
    // and the per-tab spinner ended.
    expect(screen.getByText("alice")).toBeTruthy();
    const usersRefresh = screen.getByTitle("Refresh users") as HTMLButtonElement;
    await waitFor(() => expect(usersRefresh.disabled).toBe(false));
  });

  it("shows data and no error flash on a healthy refresh", async () => {
    vi.stubGlobal("fetch", healthyFetch([USER_ALICE]));

    render(<AdminPanel />);

    expect(await screen.findByText("alice")).toBeTruthy();
    expect(screen.queryByText(/could not be refreshed/)).toBeNull();
    expect(screen.queryByText("Refresh failed.")).toBeNull();

    // A full manual refresh also succeeds silently.
    fireEvent.click(headerRefreshButton());
    await waitFor(() => expect(headerRefreshButton().disabled).toBe(false));
    expect(screen.queryByText(/could not be refreshed/)).toBeNull();
  });
});
