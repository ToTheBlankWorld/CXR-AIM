import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { ErrorBoundary } from "./error-boundary";

function Bomb({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error("boom");
  return <div>Recovered content</div>;
}

function Harness() {
  const [shouldThrow, setShouldThrow] = React.useState(true);
  return (
    <>
      <button type="button" onClick={() => setShouldThrow(false)}>
        fix cause
      </button>
      <ErrorBoundary>
        <Bomb shouldThrow={shouldThrow} />
      </ErrorBoundary>
    </>
  );
}

describe("ErrorBoundary", () => {
  let consoleSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // React logs boundary-caught errors; keep test output clean.
    consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleSpy.mockRestore();
    cleanup();
  });

  it("renders children untouched while healthy", () => {
    render(
      <ErrorBoundary>
        <div>Healthy content</div>
      </ErrorBoundary>
    );
    expect(screen.getByText("Healthy content")).toBeDefined();
  });

  it("shows the recovery panel when a child throws, and Retry restores the subtree afterwards", () => {
    render(<Harness />);

    // Child crashed → recovery panel, original content unmounted.
    expect(screen.getByText("This section ran into a problem")).toBeDefined();
    expect(screen.queryByText("Recovered content")).toBeNull();

    // Fix the cause (outside the boundary), then retry.
    fireEvent.click(screen.getByRole("button", { name: "fix cause" }));
    expect(screen.queryByText("Recovered content")).toBeNull(); // boundary still latched

    fireEvent.click(screen.getByRole("button", { name: "Retry section" }));
    expect(screen.getByText("Recovered content")).toBeDefined();
    expect(screen.queryByText("This section ran into a problem")).toBeNull();
  });

  it("logs the error details to the console instead of rendering them", () => {
    render(<Harness />);
    expect(consoleSpy).toHaveBeenCalled();
    expect(screen.queryByText(/boom/)).toBeNull();
  });
});
