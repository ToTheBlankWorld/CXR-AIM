import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";

import { OperationsMenu } from "./operations-menu";

/**
 * Operations menu coverage: every operational action the previous header
 * offered is present with the same role gating (view picker when
 * unsigned-in, technician tools, session actions for
 * technician/instructor) and no dead trigger for shooter/developer
 * views.
 */

type MenuProps = ComponentProps<typeof OperationsMenu>;

function baseProps(): MenuProps {
  return {
    isAuthenticated: false,
    userRole: "instructor",
    hasActiveSession: true,
    aiVerifierEnabled: true,
    onToggleAiVerifier: vi.fn(),
    onSelectViewRole: vi.fn(),
    onCreateTarget: vi.fn(),
    onManageTargets: vi.fn(),
    onImportCsv: vi.fn(),
    onNewSession: vi.fn(),
    onCloseSession: vi.fn(),
  };
}

function renderMenu(overrides: Partial<MenuProps> = {}) {
  const props = { ...baseProps(), ...overrides };
  render(<OperationsMenu {...props} />);
  return props;
}

function openOperationsMenu() {
  fireEvent.pointerDown(screen.getByRole("button", { name: "Operations menu" }));
}

describe("OperationsMenu", () => {
  afterEach(cleanup);

  it("offers the workspace view picker to an unsigned-in workstation", () => {
    const props = renderMenu({ userRole: "instructor" });
    openOperationsMenu();

    expect(screen.getByText("Select workspace view")).toBeTruthy();
    expect(screen.getByRole("menuitemradio", { name: /technician/i })).toBeTruthy();
    expect(screen.getByRole("menuitemradio", { name: /instructor/i })).toBeTruthy();

    const link = screen.getByRole("menuitem", { name: /sign in \/ request access/i });
    expect(link.getAttribute("href")).toBe("/login");

    fireEvent.click(screen.getByRole("menuitemradio", { name: /shooter/i }));
    expect(props.onSelectViewRole).toHaveBeenCalledWith("shooter");
  });

  it("reflects the real AI-verifier state and offers create-target to a technician", () => {
    const props = renderMenu({
      isAuthenticated: true,
      userRole: "technician",
      aiVerifierEnabled: false,
      hasActiveSession: false,
    });
    openOperationsMenu();

    expect(screen.getByRole("menuitem", { name: /AI VERIFIER: BYPASSED/ })).toBeTruthy();
    // No live session: closing one must not be offered.
    expect(screen.queryByRole("menuitem", { name: /close session/i })).toBeNull();

    fireEvent.click(screen.getByRole("menuitem", { name: /create target/i }));
    expect(props.onCreateTarget).toHaveBeenCalledTimes(1);
  });

  it("keeps the CSV import wired to the hidden file picker for technicians", () => {
    const props = renderMenu({
      isAuthenticated: true,
      userRole: "technician",
      aiVerifierEnabled: true,
    });
    openOperationsMenu();

    expect(screen.getByRole("menuitem", { name: /AI VERIFIER: ACTIVE/ })).toBeTruthy();

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();
    expect(fileInput.getAttribute("accept")).toBe(".csv");

    fireEvent.click(screen.getByRole("menuitem", { name: /manage targets/i }));
    expect(props.onManageTargets).toHaveBeenCalledTimes(1);
  });

  it("gates session actions to a live session and routes them unchanged", () => {
    const props = renderMenu({
      isAuthenticated: true,
      userRole: "instructor",
      hasActiveSession: true,
    });
    openOperationsMenu();

    // Instructor view: no technician tools.
    expect(screen.queryByText(/AI VERIFIER/)).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /create target/i })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /manage targets/i })).toBeNull();

    fireEvent.click(screen.getByRole("menuitem", { name: /close session/i }));
    expect(props.onCloseSession).toHaveBeenCalledTimes(1);
  });

  it("routes New session through the workspace handler for instructors", () => {
    const props = renderMenu({
      isAuthenticated: true,
      userRole: "instructor",
      hasActiveSession: false,
    });
    openOperationsMenu();

    expect(screen.getByRole("menuitem", { name: /new session/i })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: /new session/i }));
    expect(props.onNewSession).toHaveBeenCalledTimes(1);
  });

  it("renders no dead operations trigger for shooter/developer views", () => {
    renderMenu({ isAuthenticated: true, userRole: "shooter" });
    expect(screen.queryByRole("button", { name: "Operations menu" })).toBeNull();

    cleanup();

    renderMenu({ isAuthenticated: true, userRole: "developer" });
    expect(screen.queryByRole("button", { name: "Operations menu" })).toBeNull();
  });
});
