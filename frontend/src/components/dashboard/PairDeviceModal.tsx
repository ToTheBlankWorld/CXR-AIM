"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { X, Smartphone, Loader2, CheckCircle2, AlertTriangle, RefreshCw } from "lucide-react";
import { BACKEND_URL } from "@/config";

/**
 * PAIR MOBILE DEVICE modal.
 *
 * Requests a short-lived, one-time pairing session from the existing
 * backend (`POST /api/v1/mobile/pairing/create`, Stage 3 contract) and
 * renders the returned `qr_payload` as a QR code for the PILSS Android app.
 *
 * Security: the pairing token exists only in React state for the lifetime
 * of the dialog. It is never persisted, never logged, never sent anywhere
 * except rendered into the QR image. Backend sessions self-expire (5 min
 * TTL) and are one-time-use; there is no backend cancel endpoint, so
 * closing the dialog simply abandons the session to natural expiry.
 *
 * PAIRING COMPLETION DETECTION (multi-device aware):
 * the backend has no pairing-status endpoint, so a newly registered device
 * is detected by diffing `GET /mobile/devices` against a BASELINE snapshot
 * taken when this QR is generated — BEFORE the QR becomes visible. A
 * completed session is `used` and permanently inert; it can never block a
 * later `+ ADD DEVICE`, and every open of this dialog starts a completely
 * fresh session with a fresh baseline (a previously paired device is part
 * of the baseline, so it is never mistaken for a new pairing).
 */

interface PairingData {
  pairing_id: string;
  host: string;
  port: number;
  token: string;
  expires_at: string;
  expires_in: number;
  protocol_version: number;
  qr_payload: string;
}

interface DeviceRow {
  device_id: string;
  display_name?: string | null;
  status: string;
}

type ModalPhase = "creating" | "showing" | "paired" | "expired" | "error";

interface PairDeviceModalProps {
  open: boolean;
  onClose: () => void;
  /** Called after a device successfully pairs, so the parent can refresh. */
  onPaired: () => void;
  /**
   * Server-reported active-device limit already reached (the parent owns
   * `max_active_devices`). When true no QR is requested at all, so the UI
   * can never claim a code was generated the backend would reject.
   */
  limitReached?: boolean;
}

const POLL_INTERVAL_MS = 3000;

/** Maps a failed pairing-create response to an explicit, honest message. */
function createErrorMessage(status: number, detail: string): string {
  const text = detail.toLowerCase();
  if (text.includes("limit") || (status === 403 && !text.includes("session"))) {
    return "DEVICE LIMIT REACHED — the workstation is at its active-device limit.";
  }
  if (status === 401) return "Session expired. Please sign in again.";
  if (status === 429) return "Too many pairing attempts. Please try again shortly.";
  if (status === 503) return detail || "No LAN address available for pairing.";
  if (detail) return detail;
  return "Could not create a pairing code. Please try again.";
}

export default function PairDeviceModal({
  open,
  onClose,
  onPaired,
  limitReached = false,
}: PairDeviceModalProps) {
  const [phase, setPhase] = useState<ModalPhase>("creating");
  const [pairing, setPairing] = useState<PairingData | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [remaining, setRemaining] = useState(0);
  const [paired, setPaired] = useState(false);
  const [pairedDevice, setPairedDevice] = useState<DeviceRow | null>(null);
  const expiryRef = useRef<number>(0);
  /** Baseline of already-registered devices when THIS QR was generated. */
  const knownDeviceIdsRef = useRef<Set<string> | null>(null);
  // Mirrored into a ref so `createPairing` keeps a stable identity: the
  // parent's limit flag can flip while a QR is on screen (e.g. right after
  // a pairing completes) and must never restart this dialog's session.
  const limitReachedRef = useRef(limitReached);

  useEffect(() => {
    limitReachedRef.current = limitReached;
  }, [limitReached]);

  const snapshotKnownDevices = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/mobile/devices?limit=200`, {
        credentials: "include",
      });
      if (!res.ok) return false;
      const list = (await res.json()) as { devices: DeviceRow[] };
      knownDeviceIdsRef.current = new Set(
        list.devices.filter((d) => d.status === "active").map((d) => d.device_id)
      );
      return true;
    } catch {
      return false;
    }
  }, []);

  const createPairing = useCallback(async () => {
    // A new attempt always starts from a clean slate: no stale QR payload,
    // no stale countdown, no stale "already paired" state, no stale
    // baseline — so `+ ADD DEVICE` can be repeated indefinitely.
    setPhase("creating");
    setPairing(null);
    setErrorMsg("");
    setPaired(false);
    setPairedDevice(null);
    setRemaining(0);
    knownDeviceIdsRef.current = null;

    if (limitReachedRef.current) {
      setErrorMsg("DEVICE LIMIT REACHED — revoke or unpair a device to pair another.");
      setPhase("error");
      return;
    }

    // Baseline BEFORE the QR exists: everything registered right now is
    // pre-existing, so only a device that appears afterwards is "new".
    await snapshotKnownDevices();

    try {
      const res = await fetch(`${BACKEND_URL}/api/v1/mobile/pairing/create`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        let detail = "";
        try {
          const body = (await res.json()) as { detail?: unknown };
          detail = typeof body?.detail === "string" ? body.detail : "";
        } catch {
          // Empty/non-JSON body — generic message below.
        }
        setErrorMsg(createErrorMessage(res.status, detail));
        setPhase("error");
        return;
      }
      const data = (await res.json()) as PairingData;
      if (!data?.qr_payload || !data?.pairing_id) {
        setErrorMsg("Unexpected pairing response from the workstation.");
        setPhase("error");
        return;
      }
      setPairing(data);
      expiryRef.current = Date.now() + data.expires_in * 1000;
      setRemaining(data.expires_in);
      setPhase("showing");
    } catch {
      setErrorMsg("Could not reach the TARIS workstation.");
      setPhase("error");
    }
  }, [snapshotKnownDevices]);

  // Create the pairing session when the dialog opens. Deferred via timeout
  // so state resets don't run synchronously inside the effect body.
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => void createPairing(), 0);
    return () => clearTimeout(t);
  }, [open, createPairing]);

  // Countdown timer.
  useEffect(() => {
    if (!pairing || phase !== "showing") return;
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((expiryRef.current - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [pairing, phase]);

  const expired = pairing !== null && (phase === "showing" || phase === "paired") && remaining <= 0;

  // Bounded polling: detect a NEWLY registered device by diffing against
  // the baseline captured for this QR. Only runs while a live QR is on
  // screen; devices already present in the baseline (device A from a
  // previous pairing) are never mistaken for a fresh pairing.
  useEffect(() => {
    if (phase !== "showing" || expired || !pairing) return;

    let cancelled = false;

    const poll = async () => {
      try {
        if (knownDeviceIdsRef.current === null && !(await snapshotKnownDevices())) return;
        const res = await fetch(`${BACKEND_URL}/api/v1/mobile/devices?limit=200`, {
          credentials: "include",
        });
        if (!res.ok || cancelled) return;
        const list = (await res.json()) as { devices: DeviceRow[] };
        if (cancelled) return;
        const baseline = knownDeviceIdsRef.current;
        if (baseline === null) return;
        const newDevice = list.devices.find(
          (d) => d.status === "active" && !baseline.has(d.device_id)
        );
        if (newDevice) {
          baseline.add(newDevice.device_id); // idempotent even if re-run
          setPairedDevice(newDevice);
          setPaired(true);
          setPhase("paired");
          onPaired();
        }
      } catch {
        // transient network error while polling — ignore, next tick retries
      }
    };

    const timer = setInterval(poll, POLL_INTERVAL_MS);
    void poll();
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [phase, expired, pairing, onPaired, snapshotKnownDevices]);

  // ESC closes the dialog.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const minutes = Math.floor(remaining / 60);
  const seconds = remaining % 60;
  const pairedLabel = pairedDevice
    ? pairedDevice.display_name || `${pairedDevice.device_id.slice(0, 8)}…`
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Pair mobile device"
    >
      <div className="glass-panel border border-border-custom rounded-2xl w-full max-w-md p-6 relative animate-in fade-in duration-200">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close pairing dialog"
          className="absolute top-3 right-3 p-1 rounded-md text-text-secondary hover:text-text-primary hover:bg-white/5 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2 mb-1">
          <Smartphone className="w-4 h-4 text-purple-400" />
          <h3 className="text-sm font-bold uppercase tracking-widest text-text-primary">
            PAIR MOBILE DEVICE
          </h3>
        </div>
        <p className="text-xs text-text-secondary mb-5">
          Scan this QR code using the TARIS Mobile application.
        </p>

        {phase === "creating" && (
          <div className="flex flex-col items-center gap-3 py-12" aria-live="polite">
            <Loader2 className="w-6 h-6 text-text-secondary animate-spin" />
            <span className="text-xs uppercase tracking-wider text-text-secondary">
              Generating…
            </span>
          </div>
        )}

        {phase === "error" && (
          <div className="flex flex-col items-center gap-4 py-6" aria-live="assertive">
            <AlertTriangle className="w-8 h-8 text-error-val" />
            <p
              className={`text-sm text-center ${
                errorMsg.includes("DEVICE LIMIT") ? "text-amber-400 uppercase tracking-wider" : "text-error-val"
              }`}
            >
              {errorMsg}
            </p>
            <button
              type="button"
              onClick={onClose}
              className="w-full px-4 py-2 rounded-lg bg-surface-secondary border border-border-custom text-xs font-bold uppercase tracking-wider text-text-secondary hover:text-text-primary transition cursor-pointer"
            >
              Close
            </button>
            {!errorMsg.includes("DEVICE LIMIT") && (
              <button
                type="button"
                onClick={() => void createPairing()}
                className="px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-bold uppercase tracking-wider transition cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />
                Try Again
              </button>
            )}
          </div>
        )}

        {phase === "paired" && (
          <div className="flex flex-col items-center gap-4 py-6" aria-live="assertive">
            <CheckCircle2 className="w-10 h-10 text-success-val" />
            <p className="text-sm text-success-val text-center uppercase tracking-wider">
              Device Paired
            </p>
            {pairedLabel && (
              <p className="text-xs font-mono text-text-secondary text-center break-all">
                {pairedLabel}
              </p>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-full px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-bold uppercase tracking-wider transition cursor-pointer"
            >
              Done
            </button>
          </div>
        )}

        {phase === "showing" && pairing && !expired && (
          <div className="flex flex-col items-center gap-4">
            <div className="bg-white p-4 rounded-xl" data-testid="pairing-qr">
              <QRCodeSVG value={pairing.qr_payload} size={264} level="M" />
            </div>

            <p
              className="text-sm text-text-secondary flex items-center gap-2"
              aria-live="polite"
            >
              {paired ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-success-val" />
                  Device paired successfully.
                </>
              ) : (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-text-secondary" />
                  Waiting for device…
                </>
              )}
            </p>

            <p
              className={`font-mono text-2xl font-bold tabular-nums ${
                remaining <= 30 ? "text-error-val" : "text-text-primary"
              }`}
              aria-label={`Pairing code expires in ${minutes} minutes ${seconds} seconds`}
            >
              {minutes.toString().padStart(2, "0")}:{seconds.toString().padStart(2, "0")}
            </p>
            <span className="-mt-3 text-[11px] uppercase tracking-widest text-text-disabled">
              Expires in
            </span>

            <dl className="w-full text-[11px] font-mono uppercase tracking-wider text-text-secondary space-y-1">
              <div className="flex justify-between">
                <dt>Workstation</dt>
                <dd className="text-text-primary">
                  {pairing.host}:{pairing.port}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt>Protocol</dt>
                <dd className="text-text-primary">v{pairing.protocol_version}</dd>
              </div>
            </dl>

            <button
              type="button"
              onClick={onClose}
              className="w-full mt-2 px-4 py-2 rounded-lg bg-surface-secondary border border-border-custom text-xs font-bold uppercase tracking-wider text-text-secondary hover:text-text-primary transition cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}

        {expired && phase === "showing" && (
          <div className="flex flex-col items-center gap-4 py-6" aria-live="assertive">
            <AlertTriangle className="w-8 h-8 text-amber-400" />
            <p className="text-sm text-amber-400 text-center uppercase tracking-wider">
              Pairing code expired.
            </p>
            <button
              type="button"
              onClick={() => void createPairing()}
              className="w-full px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-bold uppercase tracking-wider transition cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 inline mr-1.5 -mt-0.5" />
              Generate New Code
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
