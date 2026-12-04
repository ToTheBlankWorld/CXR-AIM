"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { QRCodeSVG } from "qrcode.react";
import { apiErrorMessage } from "@/lib/apiError";
import { apiFetch, fetchMe } from "@/lib/auth";
import { useStore, type AuthUser } from "@/store/useStore";

/**
 * PILSS APP CONFIGURATION (Stage 3)
 *
 * Authenticated web page that renders a short-lived, one-time-use pairing
 * QR for the PILSS Mobile app. The pairing token in the QR is a bootstrap
 * authorization ONLY — it is never a credential and never stored anywhere
 * on the web side; a fresh one is generated on demand and expires quickly.
 *
 * Session handling (Stage 3A) resolves into four explicit states:
 *
 *   checking     — the session lookup is in flight;
 *   signed-in    — a real user answered: the QR flow runs;
 *   signed-out   — the backend explicitly answered "no session": show sign-in;
 *   offline      — the backend could not be reached: honest retry panel, the
 *                  stored auth state is left untouched (an unreachable
 *                  workstation never means "logged out").
 *
 * Every async answer is guarded by a monotonic request id, so a stale
 * response can never overwrite a newer one, and unmounting invalidates
 * in-flight work. Transport failures are caught — no unhandled rejections.
 */

type PairingData = {
  pairing_id: string;
  host: string;
  port: number;
  token: string;
  expires_at: string;
  expires_in: number;
  protocol_version: number;
  qr_payload: string;
};

/** Session resolution state for this page. */
type SessionState = "checking" | "signed-in" | "signed-out" | "offline";

/** One session lookup result — expected failures are values, not throws. */
type SessionLookup = { ok: true; user: AuthUser | null } | { ok: false };

/**
 * A single `/auth/me` lookup that never throws: `{ ok: false }` means the
 * workstation could not be reached, while `{ ok: true, user: null }` is an
 * explicit "no session" answer from the backend. Module-level, so the
 * initial effect below keeps its state updates behind an await boundary.
 */
async function lookupSession(): Promise<SessionLookup> {
  try {
    return { ok: true, user: await fetchMe() };
  } catch {
    return { ok: false };
  }
}

const OFFLINE_MESSAGE = apiErrorMessage(0, null, "Pairing is unavailable.");

export default function AppConfigurationPage() {
  const user = useStore((s) => s.user);
  const setAuth = useStore((s) => s.setAuth);
  const [sessionState, setSessionState] = useState<SessionState>("checking");
  const [pairing, setPairing] = useState<PairingData | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const expiryRef = useRef<number>(0);
  // Monotonic request ids: only the newest session/QR response may apply.
  const sessionRequestRef = useRef(0);
  const qrRequestRef = useRef(0);

  const generateQr = useCallback(async () => {
    const requestId = ++qrRequestRef.current;
    setLoading(true);
    setError("");
    setPairing(null);
    try {
      const { res, body } = await apiFetch("/api/v1/mobile/pairing/create", {
        method: "POST",
      });
      if (qrRequestRef.current !== requestId) return; // superseded
      setLoading(false);
      if (res.ok && body) {
        const data = body as unknown as PairingData;
        setPairing(data);
        expiryRef.current = Date.now() + data.expires_in * 1000;
        setRemainingSeconds(data.expires_in);
      } else {
        setError(String(body?.detail || "Could not create a pairing code."));
      }
    } catch {
      if (qrRequestRef.current !== requestId) return;
      setLoading(false);
      setError(OFFLINE_MESSAGE);
    }
  }, []);

  const applySession = useCallback(
    (result: SessionLookup, requestId: number) => {
      if (sessionRequestRef.current !== requestId) return; // superseded / unmounted
      if (!result.ok) {
        // Unreachable backend — the session may still be valid, so the
        // stored auth state is deliberately left untouched.
        setSessionState("offline");
        return;
      }
      setAuth(result.user);
      setSessionState(result.user ? "signed-in" : "signed-out");
      // A confirmed session yields the first pairing QR right away; later
      // regenerations run from their own buttons/handlers.
      if (result.user) void generateQr();
    },
    [setAuth, generateQr]
  );

  /** Session check for the Retry action (event path). */
  const checkSession = useCallback(async () => {
    const requestId = ++sessionRequestRef.current;
    const result = await lookupSession();
    applySession(result, requestId);
  }, [applySession]);

  useEffect(() => {
    // Initial session resolution. The updates all happen after
    // `lookupSession`'s await boundary — nothing runs synchronously here.
    const requestId = ++sessionRequestRef.current;
    (async () => {
      const result = await lookupSession();
      applySession(result, requestId);
    })();
  }, [applySession]);

  // Invalidate in-flight responses on unmount so a late answer can never
  // overwrite newer state or fire after teardown.
  useEffect(
    () => () => {
      sessionRequestRef.current += 1;
      qrRequestRef.current += 1;
    },
    []
  );

  // Expiry countdown.
  useEffect(() => {
    if (!pairing) return;
    const timer = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((expiryRef.current - Date.now()) / 1000));
      setRemainingSeconds(remaining);
      if (remaining === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [pairing]);

  const expired = pairing !== null && remainingSeconds <= 0;
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;

  if (sessionState === "checking") {
    return (
      <main className="min-h-screen flex items-center justify-center p-4 bg-surface text-text-primary">
        <p role="status" className="text-sm tracking-widest uppercase">
          Checking session…
        </p>
      </main>
    );
  }

  if (sessionState === "offline") {
    return (
      <main className="min-h-screen flex items-center justify-center p-4 bg-surface text-text-primary">
        <div className="glass-panel w-full max-w-sm p-8 rounded-2xl border border-border-custom text-center">
          <h1 className="text-lg font-bold tracking-widest uppercase mb-2">
            TARIS APP CONFIGURATION
          </h1>
          <p role="status" className="text-sm text-text-secondary mb-2">
            {OFFLINE_MESSAGE}
          </p>
          <p className="text-xs text-text-secondary mb-4">
            Pairing codes can&apos;t be generated until it&apos;s back online.
            Retry to check the connection again.
          </p>
          <button
            type="button"
            onClick={() => {
              setSessionState("checking");
              void checkSession();
            }}
            className="w-full px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover active:bg-primary-active text-white text-sm font-semibold tracking-wide uppercase transition-colors"
          >
            Retry
          </button>
          <p className="mt-4 text-center text-xs">
            <Link href="/" className="text-text-secondary underline">
              Back to dashboard
            </Link>
          </p>
        </div>
      </main>
    );
  }

  if (!user) {
    return (
      <main className="min-h-screen flex items-center justify-center p-4 bg-surface text-text-primary">
        <div className="glass-panel w-full max-w-sm p-8 rounded-2xl border border-border-custom text-center">
          <h1 className="text-lg font-bold tracking-widest uppercase mb-2">
            TARIS APP CONFIGURATION
          </h1>
          <p className="text-sm text-text-secondary mb-4">
            Sign in on the TARIS workstation to generate a mobile pairing code.
          </p>
          <Link
            href="/login"
            className="inline-block px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover active:bg-primary-active text-white text-sm font-semibold tracking-wide uppercase transition-colors"
          >
            Sign In
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center p-4 bg-surface text-text-primary">
      <div className="glass-panel w-full max-w-sm p-8 rounded-2xl border border-border-custom shadow-2xl">
        <h1 className="text-lg font-bold tracking-widest uppercase text-center mb-1">
          TARIS APP CONFIGURATION
        </h1>
        <p className="text-[11px] tracking-[0.12em] uppercase text-text-secondary text-center mb-6">
          Mobile App Pairing
        </p>

        <p className="text-sm text-text-secondary text-center mb-5">
          Scan this QR code with the TARIS Mobile application.
        </p>

        <div className="flex flex-col items-center gap-4">
          {loading && (
            <p className="text-xs tracking-widest uppercase text-text-secondary py-16">
              Generating pairing code…
            </p>
          )}

          {!loading && pairing && !expired && (
            <>
              <div className="bg-white p-4 rounded-xl">
                <QRCodeSVG value={pairing.qr_payload} size={208} level="M" />
              </div>
              <p className="font-mono text-2xl font-bold tabular-nums">
                {minutes.toString().padStart(2, "0")}:{seconds.toString().padStart(2, "0")}
              </p>
              <dl className="w-full text-xs font-mono uppercase tracking-wider text-text-secondary space-y-1">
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
                onClick={() => void generateQr()}
                className="w-full mt-2 px-4 py-2 rounded-lg border border-border-custom text-sm font-semibold tracking-wide uppercase hover:bg-white/5"
              >
                Generate New QR
              </button>
            </>
          )}

          {!loading && expired && (
            <>
              <p className="text-sm tracking-widest uppercase text-center py-10 text-amber-400">
                PAIRING CODE EXPIRED
              </p>
              <button
                type="button"
                onClick={() => void generateQr()}
                className="w-full px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover active:bg-primary-active text-white text-sm font-semibold tracking-wide uppercase transition-colors"
              >
                Generate New QR
              </button>
            </>
          )}

          {!loading && error && (
            <>
              <p className="text-sm text-red-400 text-center">{error}</p>
              <button
                type="button"
                onClick={() => void generateQr()}
                className="w-full px-4 py-2 rounded-lg border border-border-custom text-sm font-semibold tracking-wide uppercase"
              >
                Try Again
              </button>
            </>
          )}
        </div>

        <p className="mt-6 text-[11px] text-text-secondary text-center">
          The code is one-time use and expires quickly. It grants device
          pairing only — no credentials are ever included.
        </p>
        <p className="mt-2 text-center text-xs">
          <Link href="/" className="text-text-secondary underline">
            Back to dashboard
          </Link>
        </p>
      </div>
    </main>
  );
}
