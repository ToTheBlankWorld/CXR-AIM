import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";

import OverviewCards from "./OverviewCards";
import { useStore, type Session, type Shot } from "@/store/useStore";

/**
 * Stage 4-M regression coverage for the instructor overview cards.
 *
 * InstructorDashboard rendered `<OverviewCards />` without `selectedShooter`
 * while the session-details ShotTable got the candidate. Combined with an
 * early return of `[]` for the no-selection instructor case, every card
 * silently read 0/N even when the server had shots. The attribution rules
 * below now mirror ShotTable exactly:
 *   - instructor with no shooter selected aggregates the whole session;
 *   - real shooter_id attribution when the server sets it;
 *   - otherwise the legacy positional fallback including P001–P003.
 */

const sessionFixture: Session = {
  id: "sess-1",
  name: "Test Session",
  description: null,
  status: "active",
  target_type: "standard",
  bullet_caliber: 5.56,
  session_range: null,
  drill_type: null,
  bullets_per_drill: 5,
  unit_number: "1A",
  session_date: null,
  target_count: 1,
  created_at: "2026-07-22 09:00:00",
  updated_at: "2026-07-22 09:00:00",
};

function makeShot(overrides: Partial<Shot> = {}): Shot {
  return {
    id: "shot-1",
    session_id: "sess-1",
    image_id: null,
    shot_number: 1,
    x_raw: 10,
    y_raw: 10,
    x_calibrated: 10,
    y_calibrated: 10,
    diameter_px: 5,
    diameter_mm: 5.56,
    confidence: 0.9,
    is_valid: true,
    score: 5,
    decimal_score: 5.0,
    created_at: "2026-07-22 10:00:00",
    ...overrides,
  };
}

/** The card root that owns a given card title. */
function card(title: string): HTMLElement {
  return screen.getByText(title).closest(".glass-panel") as HTMLElement;
}

describe("OverviewCards shot attribution", () => {
  let baseline: ReturnType<typeof useStore.getState>;

  beforeEach(() => {
    baseline = useStore.getState();
  });

  afterEach(() => {
    cleanup();
    useStore.setState(baseline, true);
  });

  it("aggregates the whole session for an instructor with no shooter selected", () => {
    useStore.setState({
      activeSession: sessionFixture,
      userRole: "instructor",
      shots: [
        makeShot({ id: "s1", shot_number: 1, shooter_id: "P001", score: 5 }),
        makeShot({ id: "s2", shot_number: 2, shooter_id: "P002", score: 0 }),
      ],
    });

    render(<OverviewCards />);

    // Previously every card read 0/N because the unselected instructor
    // case returned an empty list.
    expect(within(card("Shots")).getByText("2/5")).toBeTruthy();
    expect(within(card("Missed Shots")).getByText("1")).toBeTruthy();
  });

  it("filters by real shooter_id attribution when the server sets it", () => {
    useStore.setState({
      activeSession: sessionFixture,
      userRole: "instructor",
      shots: [
        makeShot({ id: "s1", shot_number: 1, shooter_id: "P001" }),
        makeShot({ id: "s2", shot_number: 2, shooter_id: "P001" }),
        makeShot({ id: "s3", shot_number: 3, shooter_id: "P002" }),
      ],
    });

    render(<OverviewCards selectedShooter={{ id: "P001", name: "Pvt One" }} />);

    expect(within(card("Shots")).getByText("2/5")).toBeTruthy();
  });

  it("uses the positional fallback (including P-series ids) when shots carry no shooter_id", () => {
    useStore.setState({
      activeSession: sessionFixture,
      userRole: "instructor",
      shots: [1, 2, 3, 4, 5, 6].map((n) =>
        makeShot({ id: `s${n}`, shot_number: n, shooter_id: null })
      ),
    });

    render(<OverviewCards selectedShooter={{ id: "P002", name: "Pvt Two" }} />);

    // shot_number % 3 === 2 → shots 2 and 5.
    expect(within(card("Shots")).getByText("2/5")).toBeTruthy();
  });

  it("shows honest empty values when there is no session or no shots", () => {
    useStore.setState({
      activeSession: sessionFixture,
      userRole: "instructor",
      shots: [],
    });

    render(<OverviewCards />);

    expect(within(card("Shots")).getByText("0/5")).toBeTruthy();
    expect(within(card("Grouping")).getByText("N/A")).toBeTruthy();
    // The removed mock factory's fabricated data must never appear.
    expect(document.body.textContent).not.toContain("mock-shot");
  });
});
