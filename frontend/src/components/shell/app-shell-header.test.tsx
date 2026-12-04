import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";

import type { AuthUser, Session } from "@/store/useStore";

import { AppShellHeader } from "./app-shell-header";

/**
 * Application shell header coverage: composition of the real status,
 * account and operations affordances; auth-state gating (nothing is
 * shown before authentication state is known); the live session context
 * and the theme/refresh controls routed through their existing handlers.
 */

const ALICE: AuthUser = {
  id: "u-1",
  username: "alice",
  role: "instructor",
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
};

const SESSION: Session = {
  id: "3f6a1e9c-0000-4000-8000-123456789abc",
  name: "Range Day A",
  description: null,
  status: "active",
  target_type: "ISSF-10m",
  bullet_caliber: 5.6,
  session_range: "25m",
  drill_type: null,
  bullets_per_drill: null,
  unit_number: "A-12",
  session_date: "2026-10-17",
  target_count: 4,
  created_at: "2026-10-17T08:00:00Z",
  updated_at: "2026-10-17T08:30:00Z",
};

type HeaderProps = ComponentProps<typeof AppShellHeader>;

function baseProps(): HeaderProps {
  return {
    user: null,
    isAuthenticated: false,
    authInitialized: true,
    userRole: "instructor",
    theme: "dark",
    onCycleTheme: vi.fn(),
    onRefresh: vi.fn(),
    refreshing: false,
    onUserRoleChange: vi.fn(),
    onLogout: vi.fn(),
    activeSession: null,
    shooters: [],
    activeShooter: null,
    onShooterChange: vi.fn(),
    aiVerifierEnabled: true,
    onToggleAiVerifier: vi.fn(),
    onCreateTarget: vi.fn(),
    onManageTargets: vi.fn(),
    onImportCsv: vi.fn(),
    onNewSession: vi.fn(),
    onCloseSession: vi.fn(),
  };
}

function renderHeader(overrides: Partial<HeaderProps> = {}) {
  const props = { ...baseProps(), ...overrides };
  render(<AppShellHeader {...props} />);
  return props;
}

describe("AppShellHeader", () => {
  afterEach(cleanup);

  it("offers sign-in and the operations menu to an unsigned-in workstation", () => {
    renderHeader();

    const signIn = screen.getByRole("link", { name: "Sign in" });
    expect(signIn.getAttribute("href")).toBe("/login");
    expect(screen.queryByRole("button", { name: /account menu/i })).toBeNull();
    expect(screen.getByRole("button", { name: "Operations menu" })).toBeTruthy();
  });

  it("shows no auth affordance until the authentication state is known", () => {
    renderHeader({ authInitialized: false });
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
    expect(screen.queryByRole("button", { name: /account menu/i })).toBeNull();
  });

  it("shows the signed-in identity and the live session context", () => {
    renderHeader({ user: ALICE, isAuthenticated: true, activeSession: SESSION });

    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
    expect(screen.getByRole("button", { name: "Account menu for alice" })).toBeTruthy();
    expect(screen.getByText("Live session")).toBeTruthy();
    expect(screen.getByText("Range Day A")).toBeTruthy();
    expect(screen.getByText("Unit A-12")).toBeTruthy();
  });

  it("cycles the theme through the real handler and keeps the current pref visible", () => {
    const props = renderHeader({ theme: "light" });

    const button = screen.getByRole("button", { name: "Cycle theme mode (dark, light, system)" });
    expect(button.getAttribute("title")).toBe("Theme: light — switch theme");
    fireEvent.click(button);
    expect(props.onCycleTheme).toHaveBeenCalledTimes(1);
  });

  it("refreshes through the existing dashboard refresh handler", () => {
    const props = renderHeader();
    fireEvent.click(screen.getByRole("button", { name: /refresh dashboard/i }));
    expect(props.onRefresh).toHaveBeenCalledTimes(1);
  });

  it("fires sign-out from the account menu", () => {
    const props = renderHeader({ user: ALICE, isAuthenticated: true });

    fireEvent.pointerDown(screen.getByRole("button", { name: "Account menu for alice" }));
    fireEvent.click(screen.getByRole("menuitem", { name: /sign out/i }));
    expect(props.onLogout).toHaveBeenCalledTimes(1);
  });
});
