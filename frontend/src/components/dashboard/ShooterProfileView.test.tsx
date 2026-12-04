import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ShooterProfileView } from "./ShooterProfileView";

/**
 * Stage 4-A coverage for the shooter profile: the demo-profile fallback
 * map is gone, so every failure is rendered as the failure it is, and a
 * retry re-runs the real request. Radar/trend sections only render real
 * server series; otherwise they show an honest empty state.
 */

function profilePayload(name: string) {
  return {
    profile: {
      shooter_id: "4471",
      name,
      rank: "Pvt",
      badge_number: "4471",
      unit_number: "Delta-3",
      current_weapon: "INSAS",
      joined_date: "Feb 2026",
      status: "Active",
    },
    stats: {
      overall_avg_score: 78.4,
      sessions_conducted: 22,
      sessions_present: 20,
      sessions_absent: 2,
      trend_delta: 4.2,
      unit_rank: 3,
      total_unit_shooters: 5,
    },
    radar: {
      shooter_scores: [88, 74, 69, 80],
      unit_avg_scores: [76, 70, 65, 71],
      labels: ["Grouping", "Application", "Moving", "Snap"],
    },
    trend: [58, 64, 60, 68, 72],
    metrics: {
      consistency_sigma: 6.2,
      best_session_score: 92,
      worst_session_score: 61,
      best_session_date: "Jul 22",
      worst_session_date: "Jun 30",
    },
    session_log: [],
  };
}

function emptyChartsPayload(name: string) {
  const payload = profilePayload(name);
  payload.radar = { shooter_scores: [], unit_avg_scores: [], labels: [] };
  payload.trend = [];
  return payload;
}

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

describe("ShooterProfileView", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders the real server profile and never a fabricated demo person", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse(profilePayload("Real Shooter One"))));

    render(<ShooterProfileView shooterId="4471" onBack={vi.fn()} />);

    expect(await screen.findByText("Real Shooter One")).toBeTruthy();
    expect(screen.queryByText(/VENKATESHWARAN/)).toBeNull();
    expect(screen.queryByText(/Demo Shooter/)).toBeNull();
    // Real series present → no empty-state, and no fake footer copy.
    expect(screen.queryByText(/No drill-breakdown data/)).toBeNull();
    expect(screen.queryByText(/No session trend data/)).toBeNull();
    expect(screen.queryByText(/days ago/)).toBeNull();
    expect(screen.queryByText(/top 10%/)).toBeNull();
  });

  it("shows a not-found state for an unknown shooter instead of a fallback profile", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ detail: "Shooter not found" }, 404))
    );

    render(<ShooterProfileView shooterId="nope-1" onBack={vi.fn()} />);

    expect(await screen.findByText(/No shooter profile was found for "nope-1"/)).toBeTruthy();
    expect(screen.queryByText(/VENKATESHWARAN/)).toBeNull();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });

  it("distinguishes an unreachable workstation and retries the real request", async () => {
    const fetchMock = vi.fn();
    fetchMock
      .mockImplementationOnce(async () => {
        throw new TypeError("Failed to fetch");
      })
      .mockImplementation(async () => jsonResponse(profilePayload("Recovered Shooter")));
    vi.stubGlobal("fetch", fetchMock);

    render(<ShooterProfileView shooterId="4471" onBack={vi.fn()} />);

    expect(await screen.findByText(/workstation could not be reached/)).toBeTruthy();
    expect(screen.queryByText(/VENKATESHWARAN/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Recovered Shooter")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("surfaces a server failure as a server failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({}, 500)));

    render(<ShooterProfileView shooterId="4471" onBack={vi.fn()} />);

    expect(await screen.findByText(/profile request failed on the server/)).toBeTruthy();
  });

  it("renders honest chart empty states when the server has no series", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse(emptyChartsPayload("Real Shooter Two")))
    );

    render(<ShooterProfileView shooterId="4471" onBack={vi.fn()} />);

    expect(await screen.findByText("Real Shooter Two")).toBeTruthy();
    expect(screen.getByText(/No drill-breakdown data is available for this shooter/)).toBeTruthy();
    expect(screen.getByText(/No session trend data is available yet/)).toBeTruthy();
    // The hardcoded demo series must never appear.
    expect(screen.queryByText("Feb")).toBeNull();
    expect(screen.queryByText(/Jul \(latest\)/)).toBeNull();
  });

  it("lets the user go back from an error state", async () => {
    const onBack = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ detail: "unauthorized" }, 401))
    );

    render(<ShooterProfileView shooterId="4471" onBack={onBack} />);

    expect(await screen.findByText(/not authorized to view the profile/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Back to Roster" }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
