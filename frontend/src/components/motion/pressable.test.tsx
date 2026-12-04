import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { Pressable } from "./pressable";

afterEach(cleanup);

describe("Pressable", () => {
  it("renders a button and fires onClick", () => {
    const onClick = vi.fn();
    render(<Pressable onClick={onClick}>Retry</Pressable>);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("does not fire while disabled", () => {
    const onClick = vi.fn();
    render(
      <Pressable disabled onClick={onClick}>
        Retry
      </Pressable>
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("defaults to type=button", () => {
    render(<Pressable>Neutral</Pressable>);
    expect(screen.getByRole("button", { name: "Neutral" }).getAttribute("type")).toBe("button");
  });
});
