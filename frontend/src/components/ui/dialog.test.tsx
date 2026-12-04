import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "./dialog";

afterEach(cleanup);

describe("Dialog", () => {
  it("is closed until the trigger is clicked, then renders the content", () => {
    render(
      <Dialog>
        <DialogTrigger>Open settings</DialogTrigger>
        <DialogContent>
          <DialogTitle>Session settings</DialogTitle>
          <DialogDescription>Adjust the lane configuration.</DialogDescription>
        </DialogContent>
      </Dialog>
    );
    expect(screen.queryByText("Session settings")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open settings" }));
    expect(screen.getByRole("dialog")).toBeDefined();
    expect(screen.getByText("Session settings")).toBeDefined();
    expect(screen.getByText("Adjust the lane configuration.")).toBeDefined();
  });

  it("closes on Escape and reports the state change", () => {
    const onOpenChange = vi.fn();
    render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogTitle>Confirm</DialogTitle>
          <DialogDescription>Really close the session?</DialogDescription>
        </DialogContent>
      </Dialog>
    );
    expect(screen.getByRole("dialog")).toBeDefined();
    fireEvent.keyDown(document, { key: "Escape", code: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("exposes an accessible close action", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Confirm</DialogTitle>
          <DialogDescription>Details</DialogDescription>
        </DialogContent>
      </Dialog>
    );
    expect(screen.getByRole("button", { name: "Close dialog" })).toBeDefined();
  });
});
