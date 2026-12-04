import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { FadeIn } from "./fade-in";

afterEach(cleanup);

/**
 * Minimal matchMedia stub; the app never evaluates media queries in
 * jsdom, but Motion's `useReducedMotion` reads this interface.
 */
function stubReducedMotion(matches: boolean) {
  vi.stubGlobal(
    "matchMedia",
    (query: string): MediaQueryList =>
      ({
        matches: query.includes("prefers-reduced-motion") ? matches : false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(() => false),
      }) as unknown as MediaQueryList
  );
}

describe("FadeIn", () => {
  it("honours prefers-reduced-motion by rendering the final state immediately", () => {
    stubReducedMotion(true);
    // Motion prints a device-level warning when reduced motion is on; the
    // warning is expected here and would only add noise to test output.
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { container } = render(
        <FadeIn>
          <p>Instant content</p>
        </FadeIn>
      );
      const wrapper = container.firstElementChild as HTMLElement;
      // Reduced motion: no initial opacity-0 frame is applied.
      expect(wrapper.style.opacity).not.toBe("0");
      expect(screen.getByText("Instant content")).toBeDefined();
    } finally {
      warnSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it("renders its children", () => {
    render(
      <FadeIn>
        <p>Panel content</p>
      </FadeIn>
    );
    expect(screen.getByText("Panel content")).toBeDefined();
  });

  it("applies the caller className", () => {
    render(
      <FadeIn className="max-w-md">
        <p>Panel content</p>
      </FadeIn>
    );
    expect(screen.getByText("Panel content").parentElement?.className).toContain("max-w-md");
  });
});
