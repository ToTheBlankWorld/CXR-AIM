import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ComponentProps } from "react";

import InstructorDashboard from "./InstructorDashboard";
import { useStore, type Session, type Shot } from "@/store/useStore";

/**
 * Stage 4-A instructor coverage:
 *   - review tab: real queue data only, per-shot pending guard (no
 *     duplicate submissions, no false success), the queue failure state
 *     with a working retry, and the disabled Exclude control;
 *   - session tab roster: exactly the real unit shooters, real last-shot
 *     values from the store, honest empty/error states — never the
 *     removed mock candidates or the fabricated "9.8 pts".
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
    id: "shot-7",
    session_id: "sess-1",
    image_id: null,
    shot_number: 7,
    x_raw: 10,
    y_raw: 10,
    x_calibrated: 10,
    y_calibrated: 10,
    diameter_px: 5,
    diameter_mm: 5.56,
    confidence: 0.9,
    is_valid: false,
    score: 9,
    decimal_score: 9.0,
    distance_to_nearest_ring_mm: 0.42,
    nearest_ring_value: 10,
    localization_error_mm: 0.3,
    boundary_status: "review_required",
    created_at: "2026-07-22 10:00:00",
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

/**
 * The session view embeds LiveTargetView, which loads the session's
 * calibration adjustments and projected zones on mount; route those to
 * benign shapes and everything else to an empty list.
 */
function stubSessionFetch() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes("calibration-adjustments")) return jsonResponse({});
    if (url.includes("projected-zones")) return jsonResponse([]);
    return jsonResponse([]);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderInstructor(overrides: Partial<ComponentProps<typeof InstructorDashboard>> = {}) {
  const props: ComponentProps<typeof InstructorDashboard> = {
    userRole: "instructor",
    activeSession: sessionFixture,
    instructorTab: "review",
    setInstructorTab: vi.fn(),
    reviewShots: [],
    fetchReviewShots: vi.fn(async () => {}),
    handleViewReviewShot: vi.fn(),
    handleApproveReviewShot: vi.fn(async () => {}),
    isCameraActive: false,
    isCapturingBeforeFire: false,
    baselineUrl: null,
    isDetecting: false,
    cameraOnline: false,
    pingCooldown: 0,
    handlePingCamera: vi.fn(async () => {}),
    cameraSource: "",
    setCameraSource: vi.fn(),
    cameraResolution: "",
    setCameraResolution: vi.fn(),
    toggleCamera: vi.fn(),
    zoomFactor: 1,
    handleZoomChange: vi.fn(),
    isCalibrating: false,
    handleCalibrate: vi.fn(async () => {}),
    handleBeforeFire: vi.fn(async () => {}),
    handleFire: vi.fn(async () => {}),
    handleBaselineUpload: vi.fn(async () => {}),
    handleDetectUpload: vi.fn(async () => {}),
    sessionDetailsTab: "stats",
    setSessionDetailsTab: vi.fn(),
    activeShooterCandidate: null,
    setActiveShooterCandidate: vi.fn(),
    activeUnitShooters: [],
    handleCloseSession: vi.fn(),
    ...overrides,
  };
  render(<InstructorDashboard {...props} />);
  return props;
}

describe("InstructorDashboard review tab", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders real review shots and keeps Exclude clearly unavailable", () => {
    renderInstructor({ instructorTab: "review", reviewShots: [makeShot()] });

    expect(screen.getByText("Shot #7")).toBeTruthy();
    expect(
      screen.getByText(/Exclude is unavailable until the backend stores review state/)
    ).toBeTruthy();

    const exclude = screen.getByRole("button", { name: "Exclude" }) as HTMLButtonElement;
    expect(exclude.disabled).toBe(true);
    expect(exclude.title).toMatch(/Unavailable until the backend stores review state/);

    expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(
      false
    );
    expect(
      (screen.getByRole("button", { name: "View on Target" }) as HTMLButtonElement).disabled
    ).toBe(false);
  });

  it("shows an honest empty state when the server reports no pending shots", () => {
    renderInstructor({ instructorTab: "review", reviewShots: [] });
    expect(screen.getByText("Review Queue Empty")).toBeTruthy();
  });

  it("shows the queue failure state and retries the real fetch", async () => {
    const props = renderInstructor({
      instructorTab: "review",
      reviewShots: [],
      reviewQueueError: "The review queue request failed (server returned 500).",
    });

    expect(screen.getByText("Review Queue Unavailable")).toBeTruthy();
    expect(
      screen.getByText("The review queue request failed (server returned 500).")
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(props.fetchReviewShots).toHaveBeenCalledTimes(1);
    });
  });

  it("guards Approve with a real pending state and blocks duplicate submissions", async () => {
    let releaseApprove!: () => void;
    const approveMock = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseApprove = resolve;
        })
    );

    renderInstructor({
      instructorTab: "review",
      reviewShots: [makeShot()],
      handleApproveReviewShot: approveMock,
    });

    fireEvent.click(screen.getByRole("button", { name: "Approve" }));

    await waitFor(() => {
      const pending = screen.getByRole("button", { name: /Approving/ }) as HTMLButtonElement;
      expect(pending.disabled).toBe(true);
    });

    // Repeat clicks while pending must not submit twice.
    fireEvent.click(screen.getByRole("button", { name: /Approving/ }));
    expect(approveMock).toHaveBeenCalledTimes(1);

    releaseApprove();
    await waitFor(() => {
      expect((screen.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled).toBe(
        false
      );
    });
  });

  it("renders the review queue even when no session is active", () => {
    renderInstructor({
      activeSession: null,
      instructorTab: "review",
      reviewShots: [makeShot({ shot_number: 12 })],
    });

    expect(screen.getByText("Shot #12")).toBeTruthy();
    expect(screen.getByText("Shots Pending Boundary Verification")).toBeTruthy();
  });
});

describe("InstructorDashboard session roster", () => {
  let baseline: ReturnType<typeof useStore.getState>;

  beforeEach(() => {
    baseline = useStore.getState();
    stubSessionFetch();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    useStore.setState(baseline, true);
  });

  it("lists the real unit shooters with real last-shot values only", async () => {
    useStore.setState({
      shots: [makeShot({ id: "s1", shooter_id: "P1", shot_number: 3, score: 87 })],
      activeSession: sessionFixture,
      userRole: "instructor",
    });

    renderInstructor({
      instructorTab: "session",
      activeUnitShooters: [
        { id: "P1", name: "Pvt Real One", status: "Active" },
        { id: "P2", name: "Pvt Real Two", status: "Ready" },
      ],
      rosterError: false,
    });

    const panel = await waitFor(() => {
      const el = document.getElementById("instructor-roster-panel");
      if (!el) throw new Error("roster panel not rendered yet");
      return el;
    });

    expect(within(panel).getByText("Pvt Real One")).toBeTruthy();
    expect(within(panel).getByText("Pvt Real Two")).toBeTruthy();
    // Real store value for the shooter with attributed shots…
    expect(within(panel).getByText("87 pts")).toBeTruthy();
    // …and an honest "—" for the shooter without any.
    expect(within(panel).getAllByText("—").length).toBeGreaterThanOrEqual(1);
    // The fabricated values/people are gone for good.
    expect(within(panel).queryByText(/9\.8/)).toBeNull();
    expect(within(panel).queryByText("Demo Shooter")).toBeNull();
    expect(within(panel).queryByText("Pvt Kumar")).toBeNull();
    expect(within(panel).queryByText("Pvt Singh")).toBeNull();
  });

  it("shows an honest empty state instead of mock candidates", async () => {
    useStore.setState({ activeSession: sessionFixture, userRole: "instructor", shots: [] });

    renderInstructor({
      instructorTab: "session",
      activeUnitShooters: [],
      rosterError: false,
    });

    const panel = document.getElementById("instructor-roster-panel") as HTMLElement;
    expect(panel).toBeTruthy();
    expect(
      within(panel).getByText(/No shooters are assigned to this session's unit/)
    ).toBeTruthy();
    expect(within(panel).queryByText("Demo Shooter")).toBeNull();
  });

  it("distinguishes a failed roster request from an empty roster", async () => {
    useStore.setState({ activeSession: sessionFixture, userRole: "instructor", shots: [] });

    renderInstructor({
      instructorTab: "session",
      activeUnitShooters: [],
      rosterError: true,
    });

    const panel = document.getElementById("instructor-roster-panel") as HTMLElement;
    expect(panel).toBeTruthy();
    expect(within(panel).getByText(/Could not load shooters for unit 1A/)).toBeTruthy();
    expect(
      within(panel).queryByText(/No shooters are assigned to this session's unit/)
    ).toBeNull();
  });
});

/**
 * Stage 4-M regression coverage for the Range Workflow Controls.
 *
 * The workflow monitor fabricated a placeholder shooter ("Shooter 1", lane
 * 01) whenever no candidate was selected and the roster was empty, so the
 * instructor saw an operational lane that did not exist. It must now render
 * an honest placeholder in that case and only derive the monitor state from
 * real roster/candidate identities.
 */
describe("InstructorDashboard honest range workflow", () => {
  let baseline: ReturnType<typeof useStore.getState>;

  beforeEach(() => {
    baseline = useStore.getState();
    stubSessionFetch();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    useStore.setState(baseline, true);
  });

  it("shows the honest no-shooter placeholder instead of fabricating Shooter 1 on Lane 01", async () => {
    useStore.setState({ activeSession: sessionFixture, userRole: "instructor", shots: [] });

    renderInstructor({
      instructorTab: "session",
      activeShooterCandidate: null,
      activeUnitShooters: [],
    });

    await waitFor(() =>
      expect(screen.getByText(/Range Workflow Controls/)).toBeTruthy()
    );
    expect(
      screen.getByText(
        /No shooter is selected and the unit roster is empty — select a shooter to monitor a lane's range workflow\./
      )
    ).toBeTruthy();

    // The fabricated placeholder lane/shooter is gone for good.
    expect(screen.queryByText(/Range Workflow Controls \(Lane/)).toBeNull();
    expect(screen.queryByText("Shooter 1")).toBeNull();
    expect(document.body.textContent).not.toContain("Lane 01");
  });

  it("monitors the real first roster shooter and never invents a buddy", async () => {
    useStore.setState({ activeSession: sessionFixture, userRole: "instructor", shots: [] });

    renderInstructor({
      instructorTab: "session",
      activeShooterCandidate: null,
      activeUnitShooters: [{ id: "P5", name: "Pvt Lane Five", status: "Active", lane: 5 }],
    });

    await waitFor(() =>
      expect(screen.getByText("Range Workflow Controls (Lane 05)")).toBeTruthy()
    );

    const controls = screen
      .getByText("Range Workflow Controls (Lane 05)")
      .closest("div.space-y-4") as HTMLElement;
    expect(controls).toBeTruthy();
    expect(within(controls).getByText("Current Shooter")).toBeTruthy();
    expect(within(controls).getByText("Pvt Lane Five")).toBeTruthy();

    // No second real shooter exists, so the buddy cell is honestly "N/A"
    // rather than the old invented "Shooter 2".
    const buddyCell = within(controls).getByText("Current Buddy").parentElement as HTMLElement;
    expect(buddyCell.textContent).toContain("N/A");
    expect(buddyCell.textContent).not.toContain("Shooter 2");
    expect(screen.queryByText("Shooter 2")).toBeNull();
  });
});

/**
 * Stage 4-M regression coverage for the review card's localization row.
 *
 * A shot with no `localization_error_mm` used to render a fabricated
 * "0.30 mm"; it must now render an honest "N/A".
 */
describe("InstructorDashboard review shot localization uncertainty", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders ± N/A (never a fabricated 0.30 mm) when the value is missing", () => {
    renderInstructor({
      instructorTab: "review",
      reviewShots: [makeShot({ localization_error_mm: null })],
    });

    expect(screen.getByText("± N/A")).toBeTruthy();
    expect(document.body.textContent).not.toContain("0.30 mm");
  });

  it("renders the real millimeter value when the server reports one", () => {
    renderInstructor({
      instructorTab: "review",
      reviewShots: [makeShot({ localization_error_mm: 0.42 })],
    });

    expect(screen.getByText("± 0.42 mm")).toBeTruthy();
  });
});
