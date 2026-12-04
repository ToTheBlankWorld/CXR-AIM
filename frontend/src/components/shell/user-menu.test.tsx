import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { AuthUser } from "@/store/useStore";

import { UserMenu } from "./user-menu";

/**
 * Account menu coverage: the real signed-in identity is shown, sign-out
 * goes through the existing handler, and the developer-only workspace
 * view switcher is not exposed to any other account role.
 */

const INSTRUCTOR: AuthUser = {
  id: "u-1",
  username: "alice",
  role: "instructor",
  is_active: true,
  created_at: "2026-01-01T00:00:00Z",
};

const DEVELOPER: AuthUser = {
  ...INSTRUCTOR,
  id: "u-2",
  username: "devops",
  role: "developer",
};

function openAccountMenu(username: string) {
  fireEvent.pointerDown(screen.getByRole("button", { name: `Account menu for ${username}` }));
}

describe("UserMenu", () => {
  afterEach(cleanup);

  it("shows the real identity and signs out through the existing handler", () => {
    const onLogout = vi.fn();
    render(
      <UserMenu
        user={INSTRUCTOR}
        userRole="instructor"
        onUserRoleChange={vi.fn()}
        onLogout={onLogout}
      />
    );

    openAccountMenu("alice");

    expect(screen.getByText("Signed in")).toBeTruthy();
    expect(screen.getAllByText("alice").length).toBeGreaterThan(0);
    expect(screen.getByText("Instructor account")).toBeTruthy();

    fireEvent.click(screen.getByRole("menuitem", { name: /sign out/i }));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("does not expose a workspace switcher to non-developer accounts", () => {
    render(
      <UserMenu
        user={INSTRUCTOR}
        userRole="instructor"
        onUserRoleChange={vi.fn()}
        onLogout={vi.fn()}
      />
    );

    openAccountMenu("alice");
    expect(screen.getByText("Instructor account")).toBeTruthy();
    expect(screen.queryByText("Workspace view")).toBeNull();
    expect(screen.queryByRole("menuitemradio")).toBeNull();
  });

  it("lets a developer switch the rendered workspace view", () => {
    const onUserRoleChange = vi.fn();
    render(
      <UserMenu
        user={DEVELOPER}
        userRole="instructor"
        onUserRoleChange={onUserRoleChange}
        onLogout={vi.fn()}
      />
    );

    openAccountMenu("devops");
    expect(screen.getByText("Administrator account")).toBeTruthy();
    expect(screen.getByText("Workspace view")).toBeTruthy();

    fireEvent.click(screen.getByRole("menuitemradio", { name: "TECHNICIAN" }));
    expect(onUserRoleChange).toHaveBeenCalledWith("technician");
  });
});
