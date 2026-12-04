import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import ShotTable from "./ShotTable";
import { useStore, type Session, type Shot } from "@/store/useStore";

/**
 * Stage 4-A ShotTable hygiene coverage:
 *   - the validity toggle no longer reports silent success: a failed
 *     PATCH reverts the optimistic flip and surfaces the failure;
 *   - a successful PATCH keeps the flip and reports the real outcome;
 *   - while a shot's request is in flight its button is disabled and
 *     repeat clicks cannot submit the request twice;
 *   - the shooter "mark for review" control stays visibly unavailable
 *     (the backend never persisted boundary_status — D4/C7).
 */

vi.mock("@/lib/notify", () => ({
  notify: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
  },
}));

import { notify } from "@/lib/notify";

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
    score: 87,
    decimal_score: 8.7,
    boundary_status: "certain",
    created_at: "2026-07-22 10:00:00",
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

describe("ShotTable validity toggle", () => {
  let baseline: ReturnType<typeof useStore.getState>;

  beforeEach(() => {
    baseline = useStore.getState();
    vi.mocked(notify.success).mockClear();
    vi.mocked(notify.error).mockClear();
    useStore.setState({
      shots: [makeShot()],
      candidates: [],
      selectedShotId: null,
      userRole: "instructor",
      activeSession: sessionFixture,
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    useStore.setState(baseline, true);
  });

  it("keeps the flip and reports the real success after the server confirms", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);

    render(<ShotTable forceMode="shots" />);
    fireEvent.click(screen.getByTitle("Exclude Shot"));

    await waitFor(() => {
      expect(useStore.getState().shots[0].is_valid).toBe(false);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(String(init.body))).toEqual({ is_valid: false });
    await waitFor(() => {
      expect(notify.success).toHaveBeenCalledTimes(1);
    });
    expect(notify.error).not.toHaveBeenCalled();
  });

  it("reverts the optimistic flip and surfaces the failure when the PATCH fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => jsonResponse({ detail: "nope" }, 500)));

    render(<ShotTable forceMode="shots" />);
    fireEvent.click(screen.getByTitle("Exclude Shot"));

    // The row must be restored to the last server-confirmed value.
    await waitFor(() => {
      expect(useStore.getState().shots[0].is_valid).toBe(true);
    });
    await waitFor(() => {
      expect(notify.error).toHaveBeenCalledTimes(1);
    });
    expect(notify.success).not.toHaveBeenCalled();
  });

  it("blocks duplicate submissions while the request is in flight", async () => {
    let releaseFetch!: (value: unknown) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise((resolve) => {
          releaseFetch = resolve;
        })
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<ShotTable forceMode="shots" />);
    const button = screen.getByTitle("Exclude Shot") as HTMLButtonElement;

    fireEvent.click(button);
    expect(button.disabled).toBe(true);

    // A second click while pending must not send another request.
    fireEvent.click(button);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    releaseFetch(jsonResponse({}));
    await waitFor(() => {
      expect(useStore.getState().shots[0].is_valid).toBe(false);
    });
    await waitFor(() => {
      expect((screen.getByTitle("Include Shot") as HTMLButtonElement).disabled).toBe(false);
    });
  });

  it("keeps shooter-side mark-for-review visibly unavailable (never a fake action)", () => {
    useStore.setState({ userRole: "shooter" });
    const fetchMock = vi.fn(async () => jsonResponse({}));
    vi.stubGlobal("fetch", fetchMock);

    render(<ShotTable forceMode="shots" />);

    const button = screen.getByTitle(/unavailable until the backend stores review state/i) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
