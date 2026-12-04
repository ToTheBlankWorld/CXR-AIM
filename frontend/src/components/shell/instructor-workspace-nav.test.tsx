import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";

import { InstructorWorkspaceNav } from "./instructor-workspace-nav";

/**
 * Instructor workspace navigation coverage: the two instructor views,
 * the live active state, the real pending-review count and the End
 * Session action. The role-reset behavior itself lives in the caller
 * (page.tsx) — these tests pin the navigation contract it relies on.
 */

function renderNav(overrides: Partial<ComponentProps<typeof InstructorWorkspaceNav>> = {}) {
  const props = {
    activeTab: "session" as const,
    onTabChange: vi.fn(),
    reviewCount: 0,
    hasActiveSession: true,
    onEndSession: vi.fn(),
    ...overrides,
  };
  render(<InstructorWorkspaceNav {...props} />);
  return props;
}

describe("InstructorWorkspaceNav", () => {
  afterEach(cleanup);

  it("marks the active view and switches on click", () => {
    const props = renderNav({ activeTab: "session" });

    const sessionTab = screen.getByRole("tab", { name: /shooter details/i });
    const reviewTab = screen.getByRole("tab", { name: /review queue/i });
    expect(sessionTab.getAttribute("aria-selected")).toBe("true");
    expect(reviewTab.getAttribute("aria-selected")).toBe("false");

    fireEvent.click(reviewTab);
    expect(props.onTabChange).toHaveBeenCalledWith("review");
  });

  it("shows the real pending-review count on the review tab", () => {
    renderNav({ reviewCount: 3 });
    expect(screen.getByLabelText("3 pending")).toBeTruthy();

    cleanup();

    renderNav({ reviewCount: 0 });
    expect(screen.queryByLabelText(/pending/)).toBeNull();
  });

  it("supports arrow-key navigation inside the tablist", () => {
    const props = renderNav({ activeTab: "session" });
    const tablist = screen.getByRole("tablist", { name: "Instructor workspace views" });

    fireEvent.keyDown(tablist, { key: "ArrowRight" });
    expect(props.onTabChange).toHaveBeenCalledWith("review");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: /review queue/i }));

    cleanup();

    const back = renderNav({ activeTab: "review" });
    fireEvent.keyDown(screen.getByRole("tablist", { name: "Instructor workspace views" }), {
      key: "ArrowLeft",
    });
    expect(back.onTabChange).toHaveBeenCalledWith("session");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: /shooter details/i }));
  });

  it("offers End Session only while a session is live", () => {
    const props = renderNav({ hasActiveSession: true });
    fireEvent.click(screen.getByRole("button", { name: /end session/i }));
    expect(props.onEndSession).toHaveBeenCalledTimes(1);

    cleanup();

    renderNav({ hasActiveSession: false });
    expect(screen.queryByRole("button", { name: /end session/i })).toBeNull();
    expect(screen.getByText("No session active")).toBeTruthy();
  });
});
