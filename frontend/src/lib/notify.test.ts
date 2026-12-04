import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The notification layer must forward every call to Sonner with the
 * correct type, and `resolve` must carry the original toast id so an
 * in-flight (loading) notification can be moved to its REAL outcome.
 * Nothing in this module may fire a success on its own.
 */
const { toastMock } = vi.hoisted(() => ({
  toastMock: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
  },
}));

vi.mock("sonner", () => ({ toast: toastMock }));

import { notify } from "./notify";

describe("notify", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("forwards success with message and optional description", () => {
    notify.success("Session started", "Lane 3 is live");
    expect(toastMock.success).toHaveBeenCalledWith("Session started", {
      description: "Lane 3 is live",
    });
  });

  it("forwards error with a longer visibility duration", () => {
    notify.error("Upload failed");
    expect(toastMock.error).toHaveBeenCalledWith("Upload failed", {
      description: undefined,
      duration: 6000,
    });
  });

  it("forwards warning and info", () => {
    notify.warning("Low confidence candidate");
    notify.info("Baseline loaded");
    expect(toastMock.warning).toHaveBeenCalledWith("Low confidence candidate", {
      description: undefined,
    });
    expect(toastMock.info).toHaveBeenCalledWith("Baseline loaded", { description: undefined });
  });

  it("returns the id from loading so callers can resolve the real outcome", () => {
    notify.loading("Saving…");
    expect(toastMock.loading).toHaveBeenCalledWith("Saving…", { description: undefined });

    notify.resolve("toast-1", "error", "Save failed", "Network unreachable");
    expect(toastMock.error).toHaveBeenCalledWith("Save failed", {
      id: "toast-1",
      description: "Network unreachable",
    });
  });

  it("resolves to success only when the caller reports success", () => {
    notify.resolve("toast-2", "success", "Saved");
    expect(toastMock.success).toHaveBeenCalledWith("Saved", {
      id: "toast-2",
      description: undefined,
    });
    expect(toastMock.error).not.toHaveBeenCalled();
  });

  it("dismisses by id and globally", () => {
    notify.dismiss("toast-3");
    expect(toastMock.dismiss).toHaveBeenCalledWith("toast-3");
    notify.dismiss();
    expect(toastMock.dismiss).toHaveBeenCalledWith(undefined);
  });
});
