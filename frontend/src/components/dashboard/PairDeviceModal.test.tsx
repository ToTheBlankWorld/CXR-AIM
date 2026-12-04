import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import PairDeviceModal from "./PairDeviceModal";

/**
 * Multi-device pairing regression coverage (web side of the Stage 3 flow).
 *
 * The original defect: the dialog diffed the device registry against a
 * baseline that was NEVER captured, so as soon as ONE device existed every
 * later QR reported "paired" instantly and the second device could never
 * scan it. These tests pin the real lifecycle:
 *
 *   QR #1 -> device A registers -> QR #2 -> device B registers
 *
 * with a fresh pairing credential for every attempt and no stale state
 * left behind after a successful pairing.
 */

interface DeviceRow {
  device_id: string;
  display_name?: string | null;
  status: string;
}

interface PairingSession {
  pairing_id: string;
  host: string;
  port: number;
  token: string;
  expires_at: string;
  expires_in: number;
  protocol_version: number;
  qr_payload: string;
}

const DEVICE_A = "device-aaaaaaaaaaaa";
const DEVICE_B = "device-bbbbbbbbbbbb";

function makeSession(n: number): PairingSession {
  const pairingId = `pairing-id-${n}-xxxxxxxxxxxxxxxx`;
  const token = `token-${n}-yyyyyyyyyyyyyyyyyyyy`;
  return {
    pairing_id: pairingId,
    host: "192.168.1.105",
    port: 8000,
    token,
    expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    expires_in: 300,
    protocol_version: 1,
    qr_payload: JSON.stringify({ type: "TARIS_PAIRING", pairing_id: pairingId, pairing_token: token }),
  };
}

const ok = (data: unknown) =>
  ({ ok: true, status: 200, json: async () => data }) as Response;

const fail = (status: number, detail: string) =>
  ({ ok: false, status, json: async () => ({ detail }) }) as Response;

describe("PairDeviceModal — repeated pairing lifecycle", () => {
  let devices: DeviceRow[];
  let sessionsIssued: PairingSession[];
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    devices = [];
    sessionsIssued = [];
    fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/v1/mobile/devices")) {
        return ok({ devices: [...devices] });
      }
      if (url.includes("/api/v1/mobile/pairing/create")) {
        const session = makeSession(sessionsIssued.length + 1);
        sessionsIssued.push(session);
        return ok(session);
      }
      throw new Error(`unexpected request: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows a usable QR #1, detects device A, then issues a fresh QR #2 that survives the already-paired device", async () => {
    const onPaired = vi.fn();
    const onClose = vi.fn();

    // ---- QR #1: no devices registered yet -------------------------------
    const first = render(
      <PairDeviceModal open={true} onClose={onClose} onPaired={onPaired} />
    );
    await screen.findByTestId("pairing-qr");

    // Baseline (device registry) is captured BEFORE the QR is shown.
    const baselineRequests = fetchMock.mock.calls.filter((call) =>
      String(call[0]).includes("/api/v1/mobile/devices")
    );
    expect(baselineRequests.length).toBeGreaterThan(0);
    expect(sessionsIssued).toHaveLength(1);

    // ---- device A scans QR #1 -------------------------------------------
    devices = [{ device_id: DEVICE_A, display_name: "Device A", status: "active" }];
    await waitFor(() => expect(onPaired).toHaveBeenCalledTimes(1), {
      timeout: 6000,
    });
    expect(await screen.findByText("Device Paired")).toBeTruthy();
    expect(screen.getByText("Device A")).toBeTruthy();

    // ---- QR #2: the developer pairs a SECOND device ----------------------
    first.unmount();

    devices.push({ device_id: DEVICE_B, display_name: "Device B", status: "active" });
    const second = render(
      <PairDeviceModal open={true} onClose={onClose} onPaired={onPaired} />
    );
    await screen.findByTestId("pairing-qr");

    // A completely fresh pairing credential is issued for the second attempt.
    expect(sessionsIssued).toHaveLength(2);
    expect(sessionsIssued[1].pairing_id).not.toBe(sessionsIssued[0].pairing_id);
    expect(sessionsIssued[1].token).not.toBe(sessionsIssued[0].token);

    // Regression: an already-registered device (A) is part of the baseline,
    // so the dialog must NOT declare itself paired. It keeps waiting for
    // device B to scan.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByText("Device Paired")).toBeNull();
    expect(screen.getByText(/Waiting for device/i)).toBeTruthy();

    second.unmount();
  });

  it("detects device B only after it registers against a QR that was generated with device A already present", async () => {
    const onPaired = vi.fn();
    const onClose = vi.fn();

    devices = [{ device_id: DEVICE_A, display_name: "Device A", status: "active" }];

    render(<PairDeviceModal open={true} onClose={onClose} onPaired={onPaired} />);
    await screen.findByTestId("pairing-qr");

    // Still waiting: device A was in the baseline, nothing new yet.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByText("Device Paired")).toBeNull();
    expect(onPaired).not.toHaveBeenCalled();

    // Device B pairs with this (second) QR.
    devices.push({ device_id: DEVICE_B, display_name: "Device B", status: "active" });
    await waitFor(() => expect(onPaired).toHaveBeenCalledTimes(1), {
      timeout: 6000,
    });
    expect(await screen.findByText("Device Paired")).toBeTruthy();
    expect(screen.getByText("Device B")).toBeTruthy();
  });

  it("resets all pairing state so a NEW create request is issued after a successful pairing", async () => {
    const onPaired = vi.fn();
    const onClose = vi.fn();

    devices = [];
    const first = render(
      <PairDeviceModal open={true} onClose={onClose} onPaired={onPaired} />
    );
    await screen.findByTestId("pairing-qr");

    devices = [{ device_id: DEVICE_A, display_name: "Device A", status: "active" }];
    await waitFor(() => expect(onPaired).toHaveBeenCalledTimes(1), {
      timeout: 6000,
    });
    expect(await screen.findByText("Device Paired")).toBeTruthy();

    // Done closes the dialog; the parent re-opens it for the next device.
    const done = screen.getByRole("button", { name: /done/i });
    done.click();
    expect(onClose).toHaveBeenCalledTimes(1);

    first.unmount();
    devices.push({ device_id: DEVICE_B, display_name: "Device B", status: "active" });

    render(<PairDeviceModal open={true} onClose={onClose} onPaired={onPaired} />);
    await screen.findByTestId("pairing-qr");

    // Fresh session requested; no stale "paired" state carried over.
    expect(sessionsIssued).toHaveLength(2);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.queryByText("Device Paired")).toBeNull();
    expect(screen.getByText(/Waiting for device/i)).toBeTruthy();
  });

  it("surfaces DEVICE LIMIT REACHED instead of pretending a QR was generated", async () => {
    const onPaired = vi.fn();
    fetchMock.mockImplementation(async () => fail(403, "Device limit reached."));

    render(
      <PairDeviceModal
        open={true}
        onClose={() => {}}
        onPaired={onPaired}
        limitReached={true}
      />
    );

    expect(await screen.findByText(/DEVICE LIMIT REACHED/i)).toBeTruthy();
    expect(screen.queryByTestId("pairing-qr")).toBeNull();
    // The pre-check must not even request a session.
    expect(
      fetchMock.mock.calls.filter((call) => String(call[0]).includes("/pairing/create"))
    ).toHaveLength(0);
  });
});
