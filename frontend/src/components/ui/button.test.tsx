import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import { Button } from "./button";

afterEach(cleanup);

describe("Button", () => {
  it("renders a button and fires onClick", () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>Start session</Button>);
    fireEvent.click(screen.getByRole("button", { name: "Start session" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("defaults to type=button so it cannot submit forms accidentally", () => {
    render(<Button>Neutral</Button>);
    expect(screen.getByRole("button", { name: "Neutral" }).getAttribute("type")).toBe("button");
  });

  it("does not fire onClick while disabled", () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Saving
      </Button>
    );
    fireEvent.click(screen.getByRole("button", { name: "Saving" }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("applies TARIS token variant classes", () => {
    render(<Button variant="destructive">Delete</Button>);
    expect(screen.getByRole("button", { name: "Delete" }).className).toContain("bg-error-val");
  });

  it("merges a caller className over the variant default", () => {
    render(<Button className="bg-success-val">Custom</Button>);
    const classes = screen.getByRole("button", { name: "Custom" }).className.split(" ");
    expect(classes).toContain("bg-success-val");
    expect(classes).not.toContain("bg-primary");
  });

  it("supports asChild for link-style actions", () => {
    render(
      <Button asChild>
        <a href="/login">Sign in</a>
      </Button>
    );
    const link = screen.getByRole("link", { name: "Sign in" });
    expect(link.getAttribute("href")).toBe("/login");
  });
});
