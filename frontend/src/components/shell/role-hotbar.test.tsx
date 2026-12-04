import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";

import { RoleHotbar } from "./role-hotbar";

/**
 * Stage 4-A role hotbar coverage (roadmap A6 / matrix A1). The tests pin:
 *   - fail-closed rendering (no role → no bar);
 *   - the role → shortcut matrix against real destinations/actions;
 *   - active-route indication (aria-current) and the AI-verify pressed
 *     state (aria-pressed);
 *   - the real pending-review count on the instructor Review item;
 *   - disabled actions with an explanatory title when the state does not
 *     support them (no session);
 *   - keyboard focus behavior (enabled items focusable, disabled items
 *     not).
 */

function renderBar(overrides: Partial<ComponentProps<typeof RoleHotbar>> = {}) {
  const props: ComponentProps<typeof RoleHotbar> = {
    role: "technician",
    hasActiveSession: false,
    onNewSession: vi.fn(),
    onEndSession: vi.fn(),
    onInstructorTab: vi.fn(),
    onShooterTab: vi.fn(),
    onAdminTab: vi.fn(),
    onManageTargets: vi.fn(),
    onToggleAiVerifier: vi.fn(),
    onImportCsv: vi.fn(),
    onScrollTo: vi.fn(),
    ...overrides,
  };
  const view = render(<RoleHotbar {...props} />);
  return { props, view };
}

describe("RoleHotbar", () => {
  afterEach(cleanup);

  it("renders nothing when no role is recognized (fail closed)", () => {
    const { view } = renderBar({ role: null });
    expect(view.container.querySelector("nav")).toBeNull();
    expect(view.container.querySelectorAll("button").length).toBe(0);
  });

  it("technician: idle shows Session and opens the wizard", () => {
    const { props } = renderBar({ role: "technician", hasActiveSession: false });

    for (const label of ["Session", "Cameras", "Targets", "Import", "AI Verify"]) {
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
    }

    fireEvent.click(screen.getByRole("button", { name: "Session" }));
    expect(props.onNewSession).toHaveBeenCalledTimes(1);
    expect(props.onEndSession).not.toHaveBeenCalled();
  });

  it("technician: an active session morphs the single session item to Close", () => {
    const { props } = renderBar({ role: "technician", hasActiveSession: true });

    expect(screen.queryByRole("button", { name: "Session" })).toBeNull();
    const close = screen.getByRole("button", { name: "Close" });
    fireEvent.click(close);
    expect(props.onEndSession).toHaveBeenCalledTimes(1);
  });

  it("technician: Cameras/Targets/Import/AI Verify act on the real surfaces", () => {
    const { props, view } = renderBar({ role: "technician" });

    fireEvent.click(screen.getByRole("button", { name: "Cameras" }));
    expect(props.onScrollTo).toHaveBeenCalledWith("technician-cameras");

    fireEvent.click(screen.getByRole("button", { name: "Targets" }));
    expect(props.onManageTargets).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "AI Verify" }));
    expect(props.onToggleAiVerifier).toHaveBeenCalledTimes(1);

    const fileInput = view.container.querySelector<HTMLInputElement>('input[type="file"]');
    expect(fileInput).toBeTruthy();
    fireEvent.change(fileInput as HTMLInputElement, {
      target: { files: [new File(["a,b"], "unit.csv", { type: "text/csv" })] },
    });
    expect(props.onImportCsv).toHaveBeenCalledTimes(1);
  });

  it("technician: AI Verify reflects the real verifier state with aria-pressed", () => {
    renderBar({ role: "technician", aiVerifierEnabled: false });
    expect(screen.getByRole("button", { name: "AI Verify" }).getAttribute("aria-pressed")).toBe(
      "false"
    );

    cleanup();

    renderBar({ role: "technician", aiVerifierEnabled: true });
    expect(screen.getByRole("button", { name: "AI Verify" }).getAttribute("aria-pressed")).toBe(
      "true"
    );
  });

  it("instructor: tabs, roster, wizard and end-session follow the session state", () => {
    const { props } = renderBar({
      role: "instructor",
      hasActiveSession: true,
      instructorTab: "review",
      reviewCount: 3,
    });

    expect(screen.getByRole("button", { name: "Live" }).getAttribute("aria-current")).toBeNull();
    const review = screen.getByRole("button", { name: "Review, 3 pending" });
    expect(review.getAttribute("aria-current")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Live" }));
    expect(props.onInstructorTab).toHaveBeenCalledWith("session");
    fireEvent.click(review);
    expect(props.onInstructorTab).toHaveBeenCalledWith("review");

    fireEvent.click(screen.getByRole("button", { name: "New Session" }));
    expect(props.onNewSession).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "End Session" }));
    expect(props.onEndSession).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Roster" }));
    expect(props.onScrollTo).toHaveBeenCalledWith("instructor-roster");
  });

  it("instructor: without a session the session-dependent items are disabled with a reason", () => {
    renderBar({ role: "instructor", hasActiveSession: false });

    const roster = screen.getByRole("button", { name: "Roster" }) as HTMLButtonElement;
    const end = screen.getByRole("button", { name: "End Session" }) as HTMLButtonElement;
    expect(roster.disabled).toBe(true);
    expect(roster.title).toMatch(/start a session/i);
    expect(end.disabled).toBe(true);
    expect(end.title).toMatch(/no active session/i);

    expect((screen.getByRole("button", { name: "New Session" }) as HTMLButtonElement).disabled).toBe(
      false
    );
  });

  it("shooter: no-session home marks Profile current and keeps Session routable", () => {
    const { props } = renderBar({ role: "shooter", hasActiveSession: false });

    expect(
      screen.getByRole("button", { name: "Profile" }).getAttribute("aria-current")
    ).toBe("true");
    const shots = screen.getByRole("button", { name: "Shots" }) as HTMLButtonElement;
    expect(shots.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Session" }));
    expect(props.onScrollTo).toHaveBeenCalledWith("top");
  });

  it("shooter: an active session exposes Shots/Metrics and disables Profile", () => {
    const { props } = renderBar({
      role: "shooter",
      hasActiveSession: true,
      sessionDetailsTab: "stats",
    });

    expect(
      screen.getByRole("button", { name: "Metrics" }).getAttribute("aria-current")
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Shots" }));
    expect(props.onShooterTab).toHaveBeenCalledWith("shots");

    const profile = screen.getByRole("button", { name: "Profile" }) as HTMLButtonElement;
    expect(profile.disabled).toBe(true);
    expect(profile.title).toMatch(/when no session is active/i);
  });

  it("administrator: panel tabs drive the real AdminPanel and Pairing is a real route", () => {
    const { props } = renderBar({ role: "developer", adminTab: "devices" });

    expect(
      screen.getByRole("button", { name: "Devices" }).getAttribute("aria-current")
    ).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Users" }));
    expect(props.onAdminTab).toHaveBeenCalledWith("users");

    const pairing = screen.getByRole("link", { name: "Pairing" });
    expect(pairing.getAttribute("href")).toBe("/app-config");
  });

  it("keeps enabled items keyboard-focusable and disabled items out of reach", () => {
    renderBar({ role: "instructor", hasActiveSession: false });

    const live = screen.getByRole("button", { name: "Live" });
    live.focus();
    expect(document.activeElement).toBe(live);

    const roster = screen.getByRole("button", { name: "Roster" }) as HTMLButtonElement;
    roster.focus();
    expect(document.activeElement).not.toBe(roster);
  });
});
