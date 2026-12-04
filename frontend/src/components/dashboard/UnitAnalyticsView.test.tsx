import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import { UnitAnalyticsView } from "./UnitAnalyticsView";

/**
 * Regression: UnitAnalyticsView used its own
 * `process.env.NEXT_PUBLIC_BACKEND_URL` copy instead of the canonical
 * hostname-based "@/config" client. After any workstation IP change the
 * baked-in env IP went stale and every units fetch died with
 * "TypeError: Failed to fetch", while the rest of the app (which derives
 * the host from window.location) kept working.
 */
const STALE_ENV_URL = "http://10.9.9.9:8000";

describe("UnitAnalyticsView backend URL", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_BACKEND_URL", STALE_ENV_URL);
    fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => [],
    }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("fetches units from the canonical hostname-based URL, never a stale env IP", async () => {
    const { UnitAnalyticsView } = await import("./UnitAnalyticsView");
    render(
      <UnitAnalyticsView onSelectShooter={() => {}} onOpenCreateSession={() => {}} />
    );
    await waitFor(() => {
      const calls = fetchMock.mock.calls.filter((call) =>
        String(call[0]).includes("/api/v1/units")
      );
      expect(calls.length).toBeGreaterThan(0);
    });
    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    expect(urls.some((u) => u.startsWith("http://localhost:8000/api/v1/units"))).toBe(true);
    expect(urls.some((u) => u.includes("10.9.9.9"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Stage 4-I — honest analytics: no demo units, no fabricated KPIs, and real
// loading / empty / error / retry states. All fixture values below are the
// "server truth" the component may render; anything else must never appear.
// ---------------------------------------------------------------------------

const UNIT_1A = {
  unit_number: "1A",
  personnel_count: 3,
  active_count: 2,
  unit_avg_score: 84.0,
  attendance_rate: "91%",
  top_shooter_name: "Sgt Real",
  top_shooter_score: 90.5,
  unit_trend_delta: 1.5,
};

const UNIT_1B = {
  unit_number: "1B",
  personnel_count: 2,
  active_count: 2,
  unit_avg_score: 80.0,
  attendance_rate: "85%",
  top_shooter_name: "Cpl Realer",
  top_shooter_score: 81.0,
  unit_trend_delta: -0.5,
};

const SHOOTER_ALPHA = {
  id: "p1",
  shooter_id: "p1",
  shooter_name: "Alpha Real",
  rank: "Sgt",
  badge_number: "B-100",
  status: "Active",
  current_weapon: "INSAS",
  joined_date: "Jan 2026",
  overall_avg_score: 90.5,
  sessions_conducted: 4,
  sessions_present: 4,
  sessions_absent: 0,
};

const SHOOTER_BRAVO = {
  id: "p2",
  shooter_id: "p2",
  shooter_name: "Bravo Real",
  status: "Absent",
  overall_avg_score: 78.0,
  sessions_conducted: 4,
  sessions_present: 3,
  sessions_absent: 1,
};

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

function tile(label: string): HTMLElement {
  return screen.getByText(label).parentElement as HTMLElement;
}

function renderView() {
  render(<UnitAnalyticsView onSelectShooter={() => {}} onOpenCreateSession={() => {}} />);
}

describe("UnitAnalyticsView honest analytics", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders real unit summaries and all-or-nothing aggregates", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/units/personnel")) {
          return jsonResponse([SHOOTER_ALPHA, SHOOTER_BRAVO]);
        }
        if (url.includes("/api/v1/units")) return jsonResponse([UNIT_1A, UNIT_1B]);
        return jsonResponse([]);
      })
    );

    renderView();
    await waitFor(() => expect(screen.getByText("Unit 1A")).toBeTruthy());
    expect(screen.getByText("Unit 1B")).toBeTruthy();

    expect(within(tile("Registered Units")).getByText("2")).toBeTruthy();
    expect(within(tile("Total System Personnel")).getByText("5")).toBeTruthy();
    expect(within(tile("Range Qualification Avg")).getByText("82.0")).toBeTruthy();
    expect(within(tile("Range Attendance Rate")).getByText("88.0%")).toBeTruthy();

    fireEvent.click(screen.getByText("Unit 1A"));
    await waitFor(() => expect(screen.getAllByText("Alpha Real").length).toBeGreaterThan(0));

    expect(within(tile("Total Personnel")).getByText("2")).toBeTruthy();
    expect(within(tile("Total Personnel")).getByText("1 Active / Ready")).toBeTruthy();
    expect(within(tile("Unit Avg Score")).getByText("84.0")).toBeTruthy();
    expect(within(tile("Unit Avg Score")).getByText(/↑ 1\.5 vs last month/)).toBeTruthy();
    expect(within(tile("Attendance Rate")).getByText("91%")).toBeTruthy();
    expect(within(tile("Top Marksman")).getByText("Alpha Real")).toBeTruthy();
    expect(within(tile("Top Marksman")).getByText("90.5 avg score")).toBeTruthy();

    expect(screen.getByText("Bravo Real")).toBeTruthy();
    expect(screen.getByText("Absent")).toBeTruthy();
    expect(screen.getByText("INSAS")).toBeTruthy();
    expect(screen.getByText("Jan 2026")).toBeTruthy();
  });

  it("never falls back to demo units or fabricated values when the server reports no units", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse([])));

    renderView();
    await waitFor(() =>
      expect(screen.getByText(/No units reported by the server yet/)).toBeTruthy()
    );

    const body = document.body.textContent || "";
    expect(body).not.toContain("Delta-3");
    expect(body).not.toContain("Demo Unit");
    expect(body).not.toContain("Unit 1A");
    expect(body).not.toContain("85.0");
    expect(body).not.toContain("82.4");
    expect(body).not.toContain("83.2");
    expect(body).not.toContain("94.8");
    expect(body).not.toContain("82.5");
    expect(screen.queryByText(/Could not load unit summaries/)).toBeNull();
  });

  it("shows an error state (not an empty one) when the units request fails, and RETRY refetches", async () => {
    let unitsCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/units")) {
          unitsCalls += 1;
          return unitsCalls === 1
            ? jsonResponse({ detail: "boom" }, 500)
            : jsonResponse([UNIT_1A]);
        }
        return jsonResponse([]);
      })
    );

    renderView();
    await waitFor(() =>
      expect(screen.getByText("Could not load unit summaries from the server.")).toBeTruthy()
    );
    expect(screen.queryByText(/No units reported by the server yet/)).toBeNull();

    const body = document.body.textContent || "";
    expect(body).not.toContain("Delta-3");
    expect(body).not.toContain("Demo Unit");

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => expect(screen.getByText("Unit 1A")).toBeTruthy());
    expect(unitsCalls).toBe(2);
    expect(screen.queryByText(/Could not load unit summaries/)).toBeNull();
  });

  it("treats a malformed units payload as an error, never as an empty success", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ not: "an array" })));

    renderView();
    await waitFor(() =>
      expect(screen.getByText("Could not load unit summaries from the server.")).toBeTruthy()
    );
    expect(screen.queryByText(/No units reported by the server yet/)).toBeNull();
  });
});

describe("UnitAnalyticsView honest roster states", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders '—' for unreported summary values and computes averages from real roster scores only", async () => {
    const unitSparse = { unit_number: "1A", personnel_count: 4, active_count: 3 };
    const shooterOne = { ...SHOOTER_ALPHA, overall_avg_score: 90.0 };
    const shooterTwo = { ...SHOOTER_BRAVO, overall_avg_score: 78.0 };

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/units/personnel")) return jsonResponse([shooterOne, shooterTwo]);
        if (url.includes("/api/v1/units")) return jsonResponse([unitSparse]);
        return jsonResponse([]);
      })
    );

    renderView();
    await waitFor(() => expect(screen.getByText("Unit 1A")).toBeTruthy());
    expect(screen.getByText("4 Personnel Enrolled")).toBeTruthy();

    // Overview aggregates require every unit to report the value.
    expect(within(tile("Range Qualification Avg")).getByText("—")).toBeTruthy();
    expect(within(tile("Range Attendance Rate")).getByText("—")).toBeTruthy();

    fireEvent.click(screen.getByText("Unit 1A"));
    await waitFor(() => expect(screen.getAllByText("Alpha Real").length).toBeGreaterThan(0));

    expect(within(tile("Unit Avg Score")).getByText("84.0")).toBeTruthy();
    expect(within(tile("Unit Avg Score")).getByText("No trend data reported")).toBeTruthy();
    expect(within(tile("Attendance Rate")).getByText("—")).toBeTruthy();
    expect(within(tile("Top Marksman")).getByText("Alpha Real")).toBeTruthy();
    expect(within(tile("Top Marksman")).getByText("90.0 avg score")).toBeTruthy();

    const body = document.body.textContent || "";
    expect(body).not.toContain("85.0");
    expect(body).not.toContain("82.4");
    expect(body).not.toContain("91%");
    expect(body).not.toContain("82.5");
    expect(body).not.toContain("83.2");
    expect(body).not.toContain("94.8");
  });

  it("distinguishes a failed roster request from an empty roster and retries it", async () => {
    let personnelAttempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/units/personnel")) {
          personnelAttempts += 1;
          return personnelAttempts >= 2
            ? jsonResponse([SHOOTER_ALPHA])
            : jsonResponse({ detail: "boom" }, 500);
        }
        if (url.includes("/api/v1/units/1A/personnel")) {
          return jsonResponse({ detail: "boom" }, 500);
        }
        if (url.includes("/api/v1/units")) return jsonResponse([UNIT_1A]);
        return jsonResponse([]);
      })
    );

    renderView();
    await waitFor(() => expect(screen.getByText("Unit 1A")).toBeTruthy());
    fireEvent.click(screen.getByText("Unit 1A"));

    await waitFor(() =>
      expect(screen.getByText("Could not load personnel for Unit 1A.")).toBeTruthy()
    );
    expect(screen.queryByText(/No personnel are reported for Unit 1A/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    await waitFor(() => expect(screen.getAllByText("Alpha Real").length).toBeGreaterThan(0));
    expect(personnelAttempts).toBe(2);
  });

  it("renders an honest empty roster state when the server returns no personnel", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/units/personnel")) return jsonResponse([]);
        if (url.includes("/api/v1/units")) return jsonResponse([UNIT_1A]);
        return jsonResponse([]);
      })
    );

    renderView();
    await waitFor(() => expect(screen.getByText("Unit 1A")).toBeTruthy());
    fireEvent.click(screen.getByText("Unit 1A"));

    await waitFor(() =>
      expect(screen.getByText(/No personnel are reported for Unit 1A yet/)).toBeTruthy()
    );
    expect(screen.queryByText(/Could not load personnel/)).toBeNull();
    expect(screen.getByText(/Unit 1A Personnel Roster \(0 Members\)/)).toBeTruthy();
  });

  it("renders '—' for absent roster fields instead of invented defaults", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/units/personnel")) return jsonResponse([{ id: "p9" }]);
        if (url.includes("/api/v1/units")) return jsonResponse([UNIT_1A]);
        return jsonResponse([]);
      })
    );

    renderView();
    await waitFor(() => expect(screen.getByText("Unit 1A")).toBeTruthy());
    fireEvent.click(screen.getByText("Unit 1A"));

    await waitFor(() => expect(screen.getAllByText("Shooter p9").length).toBeGreaterThan(0));

    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(2);
    const body = document.body.textContent || "";
    expect(body).not.toContain("Pvt");
    expect(body).not.toContain("AK");
    expect(body).not.toContain("Jun 2026");
    expect(screen.queryByText("Ready")).toBeNull();
  });
});

/**
 * Stage 4-M regression coverage for overlapping roster requests.
 *
 * The unit dropdown used to set the selected unit directly, bypassing the
 * shared selection logic: an in-flight roster request for the previous unit
 * could resolve later and overwrite the newly selected unit's roster with
 * the wrong shooter list, and no loader was shown while switching.
 */
describe("UnitAnalyticsView latest-only roster guard", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("ignores a late roster response from a previously selected unit", async () => {
    let releaseSlow!: (res: unknown) => void;
    const slowResponse = new Promise<unknown>((resolve) => {
      releaseSlow = resolve;
    });
    const personnelCalls: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/api/v1/units/personnel")) {
          const unit = new URL(url).searchParams.get("unit_number") || "";
          personnelCalls.push(unit);
          if (unit === "1A") return slowResponse; // deferred: resolves last
          if (unit === "1B") return jsonResponse([SHOOTER_BRAVO]);
        }
        if (url.includes("/api/v1/units")) return jsonResponse([UNIT_1A, UNIT_1B]);
        return jsonResponse([]);
      })
    );

    renderView();
    await waitFor(() => expect(screen.getByText("Unit 1A")).toBeTruthy());

    // Select 1A (its roster request hangs), then switch to 1B through the
    // dropdown — the control that used to bypass the shared selection path.
    fireEvent.click(screen.getByText("Unit 1A"));
    await waitFor(() =>
      expect(screen.getByText("Loading personnel cards for Unit 1A...")).toBeTruthy()
    );

    fireEvent.click(screen.getByRole("button", { name: /^Unit:/ }));
    const item1B = screen
      .getAllByText("Unit 1B")
      .find((el) => el.tagName === "SPAN");
    expect(item1B).toBeTruthy();
    fireEvent.click(item1B as HTMLElement);

    // 1B's roster resolves normally.
    await waitFor(() => expect(screen.getAllByText("Bravo Real").length).toBeGreaterThan(0));
    expect(personnelCalls).toEqual(["1A", "1B"]);

    // Now the stale 1A request finally resolves; it must not overwrite 1B.
    releaseSlow({
      ok: true,
      status: 200,
      json: async () => [SHOOTER_ALPHA],
    });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(screen.getAllByText("Bravo Real").length).toBeGreaterThan(0);
    expect(screen.queryAllByText("Alpha Real")).toHaveLength(0);
    expect(screen.queryByText(/Could not load personnel/)).toBeNull();
  });
});
