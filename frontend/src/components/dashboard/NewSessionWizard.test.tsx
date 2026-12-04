import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { DialogHost, resetDialogs } from "@/components/ui/confirm-dialog";

import NewSessionWizard from "./NewSessionWizard";
import type { TargetDefinition } from "./targetTypes";
import type { Session } from "@/store/useStore";

/**
 * Stage 3B regression coverage for the extracted New Session wizard.
 *
 * The wizard used to live inline in page.tsx. These tests pin the behaviour
 * that must survive the extraction:
 *
 *  - visibility is still page-owned through `open` (nothing renders closed)
 *  - unit dropdown: server units merge in, custom units can be added
 *  - step 1: draft POST body comes from the controlled draft props and the
 *    flow advances to step 2 with normalized personnel
 *  - step 2: attendance toggle patches the server and reports the new status
 *    to the page through onShooterStatusChange
 *  - step 3: START requires an assignment, saves lane assignments, starts the
 *    session, hands the session to onSessionActivated, closes and resets
 *  - CANCEL closes, resets to step 1 but keeps the wizard mounted
 *  - offline draft creation keeps the previous alert/log wording
 *  - target select: server definitions win, built-in fallback options fill an
 *    empty list, focus triggers onSyncTargets
 */

type FetchCall = { url: string; init?: RequestInit };

const PERSONNEL = [
  { shooter_id: "p1", shooter_name: "Alpha", rank: "Sgt", badge_number: "11", status: "Ready" },
  { shooter_id: "p2", shooter_name: "Bravo", rank: "Cpl", badge_number: "22", status: "Ready" },
];

const ACTIVE_SESSION: Session = {
  id: "sess-1",
  name: "Unit 1A",
  description: null,
  status: "active",
  target_type: "figure_eleven",
  bullet_caliber: 5.56,
  session_range: "100m",
  drill_type: "Stationary",
  bullets_per_drill: 5,
  unit_number: "1A",
  session_date: null,
  target_count: 20,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

const CUSTOM_TARGET: TargetDefinition = {
  id: "custom-1",
  name: "Hostage",
  width_mm: 80,
  height_mm: 80,
  bullseyes: [],
  bullet_compatibility: ["5.56"],
  decimal_scoring_supported: false,
};

const spies = {
  onClose: vi.fn(),
  onLog: vi.fn(),
  onSyncTargets: vi.fn(),
  onShooterStatusChange: vi.fn(),
  onSessionActivated: vi.fn(async () => {}),
};

let calls: FetchCall[] = [];
let failDraftCreation = false;
let failActiveCheck = false;

function jsonOk(body: unknown) {
  return {
    ok: true,
    status: 200,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

function jsonError(status: number, body: unknown) {
  return {
    ok: false,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

/**
 * Mirrors the page contract: the draft fields are controlled state owned by
 * the parent and passed into the wizard as props.
 */
function Harness({
  open = true,
  targetDefinitions = [],
  closeOnRequest = false,
  trigger = false,
}: {
  open?: boolean;
  targetDefinitions?: TargetDefinition[];
  closeOnRequest?: boolean;
  trigger?: boolean;
}) {
  const [unitNumber, setUnitNumber] = useState("");
  // The page seeds this on mount with the current local datetime
  // (`toISOString().slice(0, 16)`); the field is `required`, so the value
  // must be present for the browser/jsdom submit path to run.
  const [date, setDate] = useState("2026-10-17T10:00");
  const [targetType, setTargetType] = useState("figure_eleven");
  const [range, setRange] = useState("100m");
  const [drillType, setDrillType] = useState("Stationary");
  const [rounds, setRounds] = useState<number>(5);
  const [caliber, setCaliber] = useState<number>(5.56);
  const [isOpen, setIsOpen] = useState(open);

  const requestClose = () => {
    spies.onClose();
    if (closeOnRequest) setIsOpen(false);
  };

  return (
    <>
      <DialogHost />
      {trigger && (
        <button type="button" onClick={() => setIsOpen(true)}>
          Open wizard
        </button>
      )}
      <NewSessionWizard
        open={isOpen}
        onClose={requestClose}
        onLog={spies.onLog}
        onSyncTargets={spies.onSyncTargets}
        onShooterStatusChange={spies.onShooterStatusChange}
        onSessionActivated={spies.onSessionActivated}
        targetDefinitions={targetDefinitions}
        newSessionUnitNumber={unitNumber}
        setNewSessionUnitNumber={setUnitNumber}
        newSessionDate={date}
        setNewSessionDate={setDate}
        newSessionTargetType={targetType}
        setNewSessionTargetType={setTargetType}
        newSessionRange={range}
        setNewSessionRange={setRange}
        newSessionDrillType={drillType}
        setNewSessionDrillType={setDrillType}
        newSessionBulletsPerDrill={rounds}
        setNewSessionBulletsPerDrill={setRounds}
        newSessionBulletCaliber={caliber}
        setNewSessionBulletCaliber={setCaliber}
      />
    </>
  );
}

async function reachStepTwo() {
  fireEvent.click(screen.getByRole("button", { name: /Select or Search Unit/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Unit 1A" }));
  fireEvent.click(screen.getByRole("button", { name: "CONTINUE" }));
  await screen.findByText("Step 2: Unit Personnel Loaded");
}

describe("NewSessionWizard (Stage 3B extraction)", () => {
  beforeEach(() => {
    calls = [];
    failDraftCreation = false;
    failActiveCheck = false;
    Object.values(spies).forEach((spy) => spy.mockClear());

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith("/api/v1/units")) return jsonOk([{ unit_number: "7C" }]);
      if (url.endsWith("/api/v1/sessions/setup") || url.endsWith("/api/v1/sessions") || url.endsWith("/api/sessions")) {
        if (failDraftCreation) throw new TypeError("fetch failed");
        return jsonOk({ sessionId: "sess-1", unitNumber: "1A" });
      }
      if (url.includes("/api/v1/units/personnel?")) return jsonOk(PERSONNEL);
      if (url.includes("/api/v1/units/shooters/status?")) return jsonOk({});
      if (url.endsWith("/lane-assignments")) return jsonOk({});
      if (url.endsWith("/start")) return jsonOk({});
      if (url.endsWith("/api/v1/sessions/active/all")) {
        if (failActiveCheck) return jsonError(503, { detail: "Workstation unavailable" });
        return jsonOk([ACTIVE_SESSION]);
      }
      return jsonOk({});
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    resetDialogs();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("renders nothing while closed and does not fetch units", () => {
    render(<Harness open={false} />);
    expect(screen.queryByText("Step 1: Session Details")).toBeNull();
    expect(screen.queryByText("Select or Search Unit...")).toBeNull();
    expect(calls.length).toBe(0);
  });

  it("exposes modal dialog semantics with an accessible name", () => {
    render(<Harness />);

    const dialog = screen.getByRole("dialog", { name: "Step 1: Session Details" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(dialog.getAttribute("aria-labelledby")).toBe("new-session-wizard-title");
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it("moves focus into the dialog and restores the opener on Escape", async () => {
    render(<Harness open={false} closeOnRequest trigger />);

    const opener = screen.getByRole("button", { name: "Open wizard" });
    opener.focus();
    fireEvent.click(opener);

    const dialog = screen.getByRole("dialog", { name: "Step 1: Session Details" });
    await waitFor(() => expect(document.activeElement).toBe(dialog));

    fireEvent.keyDown(dialog, { key: "Escape" });

    expect(spies.onClose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(opener);
  });

  it("keeps Tab focus inside the dialog", () => {
    render(<Harness />);

    const dialog = screen.getByRole("dialog", { name: "Step 1: Session Details" });
    expect(document.activeElement).toBe(dialog);

    // Shift+Tab from the container wraps to the last focusable control.
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).not.toBe(dialog);
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Tab from the last control wraps back to the first.
    fireEvent.keyDown(document.activeElement as Element, { key: "Tab" });
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: /Select or Search Unit/ })
    );
  });

  it("merges server units into the dropdown and supports custom unit entry", async () => {
    render(<Harness />);

    await waitFor(() =>
      expect(calls.some((c) => c.url.endsWith("/api/v1/units"))).toBe(true)
    );

    fireEvent.click(screen.getByRole("button", { name: /Select or Search Unit/ }));

    // default units plus the unit merged from the server list
    await screen.findByRole("button", { name: "Unit 7C" });
    expect(screen.getByRole("button", { name: "Unit 1A" })).toBeTruthy();

    // custom unit entry through the search input
    fireEvent.change(screen.getByPlaceholderText("Search unit name..."), {
      target: { value: "ZZ" },
    });
    fireEvent.click(screen.getByText('+ Add New Unit "ZZ"'));

    // selection round-trips through the controlled draft props
    expect(screen.getByRole("button", { name: "Unit ZZ" })).toBeTruthy();
  });

  it("creates the draft session from the controlled draft fields and loads personnel", async () => {
    render(<Harness />);
    await reachStepTwo();

    const draftCall = calls.find((c) => c.url.endsWith("/api/v1/sessions/setup") || c.url.endsWith("/api/v1/sessions") || c.url.endsWith("/api/sessions"));
    expect(draftCall).toBeTruthy();
    const body = JSON.parse(String(draftCall?.init?.body));
    expect(body.unitNumber).toBe("1A");
    expect(body.targetType).toBe("figure_eleven");
    expect(body.range).toBe("100m");
    expect(body.drillType).toBe("Stationary");
    expect(body.roundsPerShooter).toBe(5);
    expect(body.caliber).toBe("5.56");
    expect(body.targetCount).toBe(20);
    // the ISO "T" is converted to the space-separated wire format
    expect(body.sessionDate).toBe("2026-10-17 10:00");

    expect(spies.onLog).toHaveBeenCalledWith('Creating draft session for Unit "1A"...');

    // normalized personnel rendered with PRESENT badges
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.getByText("Bravo")).toBeTruthy();
    expect(screen.getAllByText("PRESENT").length).toBe(2);
  });

  it("attendance toggle patches the server and reports the new status to the page", async () => {
    render(<Harness />);
    await reachStepTwo();

    fireEvent.click(screen.getAllByRole("checkbox")[0]);

    await waitFor(() =>
      expect(spies.onShooterStatusChange).toHaveBeenCalledWith("p1", "Absent")
    );

    const patch = calls.find((c) => c.init?.method === "PATCH");
    expect(patch).toBeTruthy();
    expect(String(patch?.url)).toContain(
      "/api/v1/units/shooters/status?unit_number=1A&shooter_id=p1"
    );
    expect(JSON.parse(String(patch?.init?.body)).status).toBe("Absent");

    expect(screen.getByText("ABSENT")).toBeTruthy();
    expect(screen.getAllByText("PRESENT").length).toBe(1);
  });

  it("step 3 START requires an assignment, then saves, starts and activates the session", async () => {
    render(<Harness />);
    await reachStepTwo();

    fireEvent.click(screen.getByRole("button", { name: "CONTINUE TO LANE ASSIGNMENT" }));
    await screen.findByText("Step 3: Lane Assignments");

    const startBefore = screen.getByRole("button", {
      name: "START SESSION",
    }) as HTMLButtonElement;
    expect(startBefore.disabled).toBe(true);

    // assign Alpha to lane 1 through the overlay (overlay row renders last)
    fireEvent.click(screen.getAllByRole("button", { name: "ASSIGN" })[0]);
    await screen.findByText("Assign Shooter (Lane 01)");
    const alphas = screen.getAllByText("Alpha");
    fireEvent.click(alphas[alphas.length - 1]);

    await screen.findByRole("button", { name: "ADD SECOND" });
    const startAfter = screen.getByRole("button", {
      name: "START SESSION",
    }) as HTMLButtonElement;
    expect(startAfter.disabled).toBe(false);

    fireEvent.click(startAfter);

    await waitFor(() => expect(spies.onSessionActivated).toHaveBeenCalledTimes(1));
    expect(spies.onSessionActivated).toHaveBeenCalledWith(ACTIVE_SESSION);

    const laneCall = calls.find((c) => c.url.endsWith("/lane-assignments"));
    expect(laneCall).toBeTruthy();
    expect(JSON.parse(String(laneCall?.init?.body))).toEqual([
      { lane: 1, targetId: "T01", shooterId: "p1" },
    ]);
    expect(
      calls.some((c) => c.url.endsWith("/start") && c.init?.method === "POST")
    ).toBe(true);

    // the page-side close was requested and the wizard reset to step 1
    expect(spies.onClose).toHaveBeenCalledTimes(1);
    await screen.findByText("Step 1: Session Details");
  });

  it("stays open and logs the reason when the post-start confirmation request fails", async () => {
    render(<Harness />);
    await reachStepTwo();

    fireEvent.click(screen.getByRole("button", { name: "CONTINUE TO LANE ASSIGNMENT" }));
    await screen.findByText("Step 3: Lane Assignments");

    // assign Alpha to lane 1 through the overlay (overlay row renders last)
    fireEvent.click(screen.getAllByRole("button", { name: "ASSIGN" })[0]);
    await screen.findByText("Assign Shooter (Lane 01)");
    const alphas = screen.getAllByText("Alpha");
    fireEvent.click(alphas[alphas.length - 1]);
    await screen.findByRole("button", { name: "ADD SECOND" });

    // Stage 4-K: the post-start active-session confirmation fails (503)
    failActiveCheck = true;
    fireEvent.click(screen.getByRole("button", { name: "START SESSION" }));

    await waitFor(() =>
      expect(spies.onLog).toHaveBeenCalledWith(
        "Session started, but the active-session confirmation failed: TARIS workstation encountered an error. Try again."
      )
    );
    // the failure is not presented as an empty result: no activation, no
    // close, and the wizard stays open on step 3
    expect(spies.onSessionActivated).not.toHaveBeenCalled();
    expect(spies.onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "START SESSION" })).toBeTruthy();
  });

  it("cancel from step 3 closes and resets the wizard to step 1", async () => {
    render(<Harness />);
    await reachStepTwo();

    fireEvent.click(screen.getByRole("button", { name: "CONTINUE TO LANE ASSIGNMENT" }));
    await screen.findByText("Step 3: Lane Assignments");

    fireEvent.click(screen.getByRole("button", { name: "CANCEL" }));

    expect(spies.onClose).toHaveBeenCalledTimes(1);
    await screen.findByText("Step 1: Session Details");
  });

  it("keeps the offline alert branch when draft creation cannot reach the backend", async () => {
    failDraftCreation = true;
    render(<Harness />);
    await reachStepTwoWithoutAdvance();

    await waitFor(() =>
      expect(screen.getByText("Unable to reach the backend.")).toBeTruthy()
    );
    expect(spies.onLog).toHaveBeenCalledWith("Unable to reach the backend.");
    // the wizard stays on step 1
    expect(screen.getByText("Step 1: Session Details")).toBeTruthy();
  });

  async function reachStepTwoWithoutAdvance() {
    fireEvent.click(screen.getByRole("button", { name: /Select or Search Unit/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Unit 1A" }));
    fireEvent.click(screen.getByRole("button", { name: "CONTINUE" }));
  }

  it("target select falls back to built-in options and syncs on focus", () => {
    render(<Harness />);

    const option = screen.getByText("Authored Target Blueprint (415x1138 mm)");
    const targetSelect = option.closest("select") as HTMLSelectElement;
    expect(targetSelect).toBeTruthy();

    fireEvent.focus(targetSelect);
    expect(spies.onSyncTargets).toHaveBeenCalledTimes(1);
  });

  it("target select lists server definitions instead of the fallback when present", () => {
    render(<Harness targetDefinitions={[CUSTOM_TARGET]} />);

    expect(screen.getByRole("option", { name: "Hostage (80x80 mm)" })).toBeTruthy();
    expect(screen.queryByText("Authored Target Blueprint (415x1138 mm)")).toBeNull();
  });
});
