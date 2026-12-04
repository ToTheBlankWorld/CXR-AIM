import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";

import { THEME_CHANGE_EVENT } from "@/lib/theme";
import { Toaster } from "./toaster";

afterEach(() => {
  act(() => {
    toast.dismiss();
  });
  document.documentElement.classList.remove("light");
  cleanup();
});

function toasterHost(): HTMLElement | null {
  return document.querySelector("[data-sonner-toaster]");
}

describe("Toaster", () => {
  it("mounts the notification region for the app", () => {
    render(<Toaster />);
    expect(document.querySelector("section[aria-label]")).not.toBeNull();
  });

  it("renders a real toast through the host", async () => {
    render(<Toaster />);
    act(() => {
      toast.success("Session saved");
    });
    expect(await screen.findByText("Session saved")).toBeDefined();
    expect(toasterHost()).not.toBeNull();
  });

  it("defaults to the TARIS dark theme and follows theme-change events", async () => {
    render(<Toaster />);
    act(() => {
      toast.info("Theme probe");
    });
    await waitFor(() => expect(toasterHost()?.getAttribute("data-sonner-theme")).toBe("dark"));

    act(() => {
      document.documentElement.classList.add("light");
      window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
    });
    await waitFor(() => expect(toasterHost()?.getAttribute("data-sonner-theme")).toBe("light"));

    act(() => {
      document.documentElement.classList.remove("light");
      window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
    });
    await waitFor(() => expect(toasterHost()?.getAttribute("data-sonner-theme")).toBe("dark"));
  });
});
