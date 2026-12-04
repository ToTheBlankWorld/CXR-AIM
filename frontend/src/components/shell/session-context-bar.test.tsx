import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import type { Session } from "@/store/useStore";

import { SessionContextBar } from "./session-context-bar";

/**
 * Session context bar coverage: only real, backend-derived context is
 * shown (the live session with its unit, or an honest "No active
 * session"), and the shooter/target profile selector feeds the existing
 * shooter-candidate state for shooter and instructor views.
 */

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

const SHOOTERS = [
  { id: "s-1", shooter_name: "Pte. One" },
  { id: "s-2", shooter_name: "Pte. Two" },
];

describe("SessionContextBar", () => {
  afterEach(cleanup);

  it("renders the live session with its short id and unit", () => {
    render(
      <SessionContextBar
        userRole="instructor"
        activeSession={SESSION}
        shooters={SHOOTERS}
        activeShooter={null}
        onShooterChange={vi.fn()}
      />
    );

    expect(screen.getByText("Live session")).toBeTruthy();
    expect(screen.getByText("Range Day A")).toBeTruthy();
    expect(screen.getByText("#3f6a1e9c")).toBeTruthy();
    expect(screen.getByText("Unit A-12")).toBeTruthy();
  });

  it("honestly reports an idle workstation", () => {
    render(
      <SessionContextBar
        userRole="instructor"
        activeSession={null}
        shooters={[]}
        activeShooter={null}
        onShooterChange={vi.fn()}
      />
    );

    expect(screen.getByText("No active session")).toBeTruthy();
    expect(screen.queryByText("Live session")).toBeNull();
  });

  it("feeds profile selection through the existing shooter-candidate state", () => {
    const onShooterChange = vi.fn();
    render(
      <SessionContextBar
        userRole="instructor"
        activeSession={SESSION}
        shooters={SHOOTERS}
        activeShooter={null}
        onShooterChange={onShooterChange}
      />
    );

    const select = screen.getByLabelText("Shooter / target profile") as HTMLSelectElement;
    expect(select.value).toBe("");
    fireEvent.change(select, { target: { value: "s-2" } });
    expect(onShooterChange).toHaveBeenCalledWith(SHOOTERS[1]);
  });

  it("keeps the profile selector out of the technician view", () => {
    render(
      <SessionContextBar
        userRole="technician"
        activeSession={SESSION}
        shooters={SHOOTERS}
        activeShooter={null}
        onShooterChange={vi.fn()}
      />
    );

    expect(screen.queryByLabelText("Shooter / target profile")).toBeNull();
  });
});
