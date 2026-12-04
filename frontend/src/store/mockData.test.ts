import { describe, expect, it } from "vitest";
import { getTargetNumber } from "./mockData";

/**
 * Stage 4-M regression: the shared `getTargetNumber` must resolve both the
 * legacy suffix ids (-01/-A, -02/-B, …) and the P001–P010 roster ids, and
 * reach the dynamic trailing-token matcher.
 *
 * page.tsx previously carried a local copy of this helper whose dynamic
 * matcher was double-escaped (`/(\\d+|[A-Z])$/i`) — it could never match a
 * trailing digit, so every P-series shooter silently fell back to "All"
 * (wrong target filtering in the mobile/live views). The local copy is
 * gone; these cases pin the shared helper's contract for shooter objects
 * (the shape every call site actually passes).
 */
describe("getTargetNumber", () => {
  it("maps P-series roster ids to their target numbers", () => {
    expect(getTargetNumber({ shooter_id: "P001" })).toBe("1");
    expect(getTargetNumber({ shooter_id: "P006" })).toBe("1");
    expect(getTargetNumber({ shooter_id: "P002" })).toBe("2");
    expect(getTargetNumber({ shooter_id: "P007" })).toBe("2");
    expect(getTargetNumber({ shooter_id: "P003" })).toBe("3");
    expect(getTargetNumber({ shooter_id: "P008" })).toBe("3");
    expect(getTargetNumber({ shooter_id: "P004" })).toBe("4");
    expect(getTargetNumber({ shooter_id: "P009" })).toBe("4");
    expect(getTargetNumber({ shooter_id: "P005" })).toBe("5");
    expect(getTargetNumber({ shooter_id: "P010" })).toBe("5");
  });

  it("matches legacy suffix ids with letters and numbers", () => {
    expect(getTargetNumber({ id: "shooter-01" })).toBe("1");
    expect(getTargetNumber({ id: "squad-A" })).toBe("1");
    expect(getTargetNumber({ id: "squad-B" })).toBe("2");
    expect(getTargetNumber({ id: "lane-04" })).toBe("4");
  });

  it("extracts a trailing digit dynamically when no fixed suffix matches", () => {
    // This is exactly the branch the double-escaped regex could never reach.
    expect(getTargetNumber({ id: "shooter-12" })).toBe("12");
    expect(getTargetNumber({ id: "post-X" })).toBe("X");
  });

  it("returns 'All' when no target can be derived", () => {
    expect(getTargetNumber(null)).toBe("All");
    expect(getTargetNumber(undefined)).toBe("All");
    expect(getTargetNumber({})).toBe("All");
  });
});
