/**
 * Monotonic "latest request wins" gate for overlapping async refreshes
 * (Stage 4-K).
 *
 * The dashboard's active-session discovery can run from the mount bootstrap
 * and the header refresh at the same time. This gate makes sure only the most
 * recently started request is allowed to apply its result, so a slower older
 * response can never overwrite a newer one. It is pure and framework-free so
 * the race rule is unit-testable outside the page component (page.tsx has no
 * component test harness).
 */
export interface LatestOnlyGuard {
  /** Starts a new attempt; invalidates every previously issued token. */
  begin(): number;
  /** True only for the token of the most recently started attempt. */
  isCurrent(token: number): boolean;
}

export function createLatestOnlyGuard(): LatestOnlyGuard {
  let latest = 0;
  return {
    begin() {
      latest += 1;
      return latest;
    },
    isCurrent(token) {
      // Token 0 is never issued by begin(), so it is never current.
      return token > 0 && token === latest;
    },
  };
}
