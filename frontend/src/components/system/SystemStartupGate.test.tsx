import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import SystemStartupGate from "./SystemStartupGate";

describe("SystemStartupGate", () => {
  beforeEach(() => {
    (window as any).__TEST_SYSTEM_STARTUP_GATE__ = true;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    delete (window as any).__TEST_SYSTEM_STARTUP_GATE__;
  });

  it("renders children when system health check reports ready=true", async () => {
    const mockHealth = {
      ready: true,
      status: "ready",
      service: "TARIS Platform",
      subsystems: {
        api: { status: "healthy", message: "FastAPI runtime online" },
        database: { status: "healthy", type: "postgresql", latency_ms: 12.5 },
        blueprints: { status: "healthy", count: 3 },
        cv_engine: { status: "healthy", yolo_loaded: true },
        camera: { status: "ready" },
      },
    };

    vi.spyOn(global, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => mockHealth,
    } as any);

    render(
      <SystemStartupGate>
        <div data-testid="protected-app">TARIS Main Dashboard</div>
      </SystemStartupGate>
    );

    await waitFor(() => {
      expect(screen.getByTestId("protected-app")).toBeDefined();
      expect(screen.getByText("TARIS Main Dashboard")).toBeDefined();
    });
  });

  it("blocks children and displays startup screen when ready=false", async () => {
    const mockStartingHealth = {
      ready: false,
      status: "starting",
      service: "TARIS Platform",
      subsystems: {
        api: { status: "starting", message: "FastAPI initializing" },
        database: { status: "starting", message: "Connecting to database" },
      },
    };

    vi.spyOn(global, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 503,
      json: async () => mockStartingHealth,
    } as any);

    render(
      <SystemStartupGate>
        <div data-testid="protected-app">TARIS Main Dashboard</div>
      </SystemStartupGate>
    );

    await waitFor(() => {
      expect(screen.getByText("TARIS System is Starting Up")).toBeDefined();
      expect(screen.getByText("STARTUP IN PROGRESS")).toBeDefined();
    });

    // Protected app must NOT be rendered
    expect(screen.queryByTestId("protected-app")).toBeNull();
  });

  it("handles offline / connection refused gracefully without rendering children", async () => {
    vi.spyOn(global, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));

    render(
      <SystemStartupGate>
        <div data-testid="protected-app">TARIS Main Dashboard</div>
      </SystemStartupGate>
    );

    await waitFor(() => {
      expect(screen.getByText("TARIS System is Starting Up")).toBeDefined();
      expect(screen.getByText(/Client Request Protection Active:/i)).toBeDefined();
    });

    expect(screen.queryByTestId("protected-app")).toBeNull();
  });

  it("re-checks health when manual retry button is clicked", async () => {
    const fetchSpy = vi.spyOn(global, "fetch")
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          ready: true,
          status: "ready",
          service: "TARIS Platform",
          subsystems: {},
        }),
      } as any);

    render(
      <SystemStartupGate>
        <div data-testid="protected-app">TARIS Main Dashboard</div>
      </SystemStartupGate>
    );

    await waitFor(() => {
      expect(screen.getByText("Check System Health Now")).toBeDefined();
    });

    const retryBtn = screen.getByText("Check System Health Now");
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getByTestId("protected-app")).toBeDefined();
    });

    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });
});
