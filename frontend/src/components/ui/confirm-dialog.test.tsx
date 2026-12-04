import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import {
  alertDialog,
  confirmDialog,
  DialogHost,
  promptDialog,
  resetDialogs,
} from "./confirm-dialog";

afterEach(() => {
  cleanup();
  resetDialogs();
});

describe("TARIS dialogs", () => {
  it("renders a themed alert and resolves when acknowledged", async () => {
    render(<DialogHost />);

    let acknowledged = false;
    act(() => {
      void alertDialog({
        title: "Saved",
        description: "The mapping was stored.",
        tone: "success",
      }).then(() => {
        acknowledged = true;
      });
    });

    expect(await screen.findByRole("dialog")).toBeTruthy();
    expect(screen.getByText("Saved")).toBeTruthy();
    expect(screen.getByText("The mapping was stored.")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "OK" }));

    await waitFor(() => expect(acknowledged).toBe(true));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("resolves confirm as false when cancelled and true when confirmed", async () => {
    render(<DialogHost />);

    let result: boolean | null = null;
    act(() => {
      void confirmDialog({
        title: "Delete target?",
        description: "This cannot be undone.",
        confirmLabel: "Delete",
        tone: "danger",
      }).then((value) => {
        result = value;
      });
    });

    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(result).toBe(false));

    let confirmed: boolean | null = null;
    act(() => {
      void confirmDialog({
        title: "End session?",
        description: "Close every lane.",
        confirmLabel: "End session",
        tone: "danger",
      }).then((value) => {
        confirmed = value;
      });
    });

    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "End session" }));
    await waitFor(() => expect(confirmed).toBe(true));
  });

  it("validates prompt input before resolving", async () => {
    render(<DialogHost />);

    let result: string | null = "pending";
    act(() => {
      void promptDialog({
        title: "Reset password",
        label: "New password",
        inputType: "password",
        validate: (value) => (value.length < 8 ? "Use at least 8 characters." : null),
      }).then((value) => {
        result = value;
      });
    });

    const input = await screen.findByLabelText("New password");
    fireEvent.change(input, { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Use at least 8 characters.")).toBeTruthy();
    expect(result).toBe("pending");

    fireEvent.change(input, { target: { value: "longenough" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(result).toBe("longenough"));
  });

  it("returns null when a prompt is cancelled", async () => {
    render(<DialogHost />);

    let result: string | null = "pending";
    act(() => {
      void promptDialog({ title: "Reason", label: "Reason" }).then((value) => {
        result = value;
      });
    });

    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(result).toBeNull());
  });

  it("queues overlapping requests instead of stacking dialogs", async () => {
    render(<DialogHost />);

    act(() => {
      void alertDialog({ title: "First", description: "One" });
      void alertDialog({ title: "Second", description: "Two" });
    });

    expect(await screen.findByText("First")).toBeTruthy();
    expect(screen.queryByText("Second")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "OK" }));

    expect(await screen.findByText("Second")).toBeTruthy();
    expect(screen.queryByText("First")).toBeNull();
  });

  it("is dismissible with the close control", async () => {
    render(<DialogHost />);

    let result: boolean | null = null;
    act(() => {
      void confirmDialog({ title: "Proceed?", description: "Think twice." }).then((value) => {
        result = value;
      });
    });

    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));

    await waitFor(() => expect(result).toBe(false));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
