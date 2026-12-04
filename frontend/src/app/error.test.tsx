import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import AppError from "./error";

describe("app error boundary", () => {
  let consoleSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleSpy.mockRestore();
    cleanup();
  });

  it("renders a generic recovery message and never the raw error", () => {
    const error = Object.assign(new Error("secret internal detail"), { digest: "digest-42" });
    render(<AppError error={error} reset={() => {}} />);
    expect(screen.getByText(/unexpected error/i)).toBeDefined();
    expect(screen.getByText(/digest-42/)).toBeDefined();
    expect(screen.queryByText(/secret internal detail/)).toBeNull();
    expect(screen.queryByText(/stack/i)).toBeNull();
  });

  it("invokes reset from the Try again action", () => {
    const reset = vi.fn();
    render(<AppError error={new Error("x")} reset={reset} />);
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(reset).toHaveBeenCalledTimes(1);
  });

  it("does not render a digest reference when none is provided", () => {
    render(<AppError error={new Error("x")} reset={() => {}} />);
    expect(screen.queryByText(/Reference:/)).toBeNull();
  });
});
