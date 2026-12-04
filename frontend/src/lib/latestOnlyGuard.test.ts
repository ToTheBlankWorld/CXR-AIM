import { describe, expect, it } from "vitest";
import { createLatestOnlyGuard } from "./latestOnlyGuard";

/**
 * Stage 4-K regression coverage for the latest-request-wins gate used by the
 * dashboard's active-session discovery (page.tsx). The gate must let only the
 * newest started request apply its result; an older response arriving later
 * stays stale.
 */
describe("createLatestOnlyGuard", () => {
  it("issues strictly increasing tokens and treats the newest one as current", () => {
    const guard = createLatestOnlyGuard();
    const first = guard.begin();
    const second = guard.begin();

    expect(first).toBeGreaterThan(0);
    expect(second).toBeGreaterThan(first);
    expect(guard.isCurrent(second)).toBe(true);
  });

  it("supersedes earlier tokens as soon as a newer attempt begins", () => {
    const guard = createLatestOnlyGuard();
    const first = guard.begin();
    expect(guard.isCurrent(first)).toBe(true);

    const second = guard.begin();
    expect(guard.isCurrent(first)).toBe(false);
    expect(guard.isCurrent(second)).toBe(true);
  });

  it("keeps an older in-flight request stale when the newer one finishes first", () => {
    // Simulates: refresh A starts, refresh B starts, B applies, A resolves
    // late. A must be rejected so it cannot overwrite B's newer result.
    const guard = createLatestOnlyGuard();
    const older = guard.begin();
    const newer = guard.begin();

    expect(guard.isCurrent(newer)).toBe(true);
    expect(guard.isCurrent(older)).toBe(false);
  });

  it("never treats the candidate token 0 as current", () => {
    const guard = createLatestOnlyGuard();
    expect(guard.isCurrent(0)).toBe(false);
    const token = guard.begin();
    expect(guard.isCurrent(0)).toBe(false);
    expect(guard.isCurrent(token)).toBe(true);
  });

  it("keeps separate guards independent", () => {
    const a = createLatestOnlyGuard();
    const b = createLatestOnlyGuard();
    const aToken = a.begin();
    const bToken = b.begin();

    expect(aToken).toBe(bToken);
    expect(a.isCurrent(aToken)).toBe(true);
    expect(b.isCurrent(bToken)).toBe(true);
  });
});
