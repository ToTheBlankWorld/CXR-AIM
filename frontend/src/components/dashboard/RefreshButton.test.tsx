import { describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import RefreshButton from "./RefreshButton";

describe("RefreshButton", () => {
  it("renders the label and fires onRefresh on click", () => {
    const onRefresh = vi.fn();
    render(<RefreshButton onRefresh={onRefresh} />);
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
    cleanup();
  });

  it("shows a refreshing state and ignores clicks while loading", () => {
    const onRefresh = vi.fn();
    render(<RefreshButton onRefresh={onRefresh} loading />);
    const button = screen.getByRole("button", { name: /refreshing/i });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(onRefresh).not.toHaveBeenCalled();
    cleanup();
  });

  it("renders icon-only with an accessible name in compact mode", () => {
    const onRefresh = vi.fn();
    render(<RefreshButton onRefresh={onRefresh} compact title="Refresh devices" />);
    const button = screen.getByRole("button", { name: "Refresh devices" });
    expect(button.getAttribute("title")).toBe("Refresh devices");
    fireEvent.click(button);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    cleanup();
  });
});
