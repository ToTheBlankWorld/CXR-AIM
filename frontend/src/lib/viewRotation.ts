"use client";

import { useCallback, useSyncExternalStore } from "react";

/**
 * Display rotation for the live views, kept **per scope**: the Live Target Visualizer
 * ("target") and the live camera integration preview ("camera") each own their own
 * angle, so rotating one never moves the other. Two mounts of the *same* scope (the
 * sidebar and main camera preview, say) do stay in step.
 *
 * It is a pure display transform: stored shot coordinates and the calibration
 * homography are untouched. Each scope's value is persisted to localStorage under its
 * own key, so a camera mounted sideways stays corrected across reloads and restarts,
 * and a custom event keeps same-scope components in sync within the tab (the native
 * `storage` event only fires in *other* tabs).
 */

export type ViewRotation = 0 | 90 | 180 | 270;

/** Legacy single shared key, still read once so existing users keep their setting. */
export const VIEW_ROTATION_KEY = "cxr-view-rotation";
const VIEW_ROTATION_EVENT = "cxr-view-rotation-change";

export type ViewRotationScope = "target" | "camera";

const VALID: ViewRotation[] = [0, 90, 180, 270];

function storageKey(scope: ViewRotationScope): string {
  return `${VIEW_ROTATION_KEY}:${scope}`;
}

function parseRotation(raw: string | null): ViewRotation | null {
  if (raw === null) return null;
  const parsed = parseInt(raw, 10);
  return (VALID as number[]).includes(parsed) ? (parsed as ViewRotation) : null;
}

export function readViewRotation(scope: ViewRotationScope = "target"): ViewRotation {
  if (typeof window === "undefined") return 0;
  const scoped = parseRotation(window.localStorage.getItem(storageKey(scope)));
  if (scoped !== null) return scoped;
  // Migration: fall back to the old shared value the first time a scope is read.
  return parseRotation(window.localStorage.getItem(VIEW_ROTATION_KEY)) ?? 0;
}

export function writeViewRotation(value: ViewRotation, scope: ViewRotationScope = "target") {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(storageKey(scope), value.toString());
  window.dispatchEvent(
    new CustomEvent(VIEW_ROTATION_EVENT, { detail: { scope, value } })
  );
}

export function useViewRotation(
  scope: ViewRotationScope = "target"
): [ViewRotation, () => void, (v: ViewRotation) => void] {
  // localStorage is the store; the component just subscribes to it. This keeps the write
  // path (button click -> localStorage -> notify) strictly outside render. Doing the write
  // inside a setState updater instead — as an earlier version did — ran it during React's
  // render phase and made sibling views setState mid-render.
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const onChange = (e: Event) => {
        const detail = (e as CustomEvent<{ scope: ViewRotationScope; value: ViewRotation }>).detail;
        if (detail && detail.scope !== scope) return; // another view's rotation — ignore
        onStoreChange();
      };
      const onStorage = (e: StorageEvent) => {
        if (e.key === storageKey(scope) || e.key === null) onStoreChange();
      };

      window.addEventListener(VIEW_ROTATION_EVENT, onChange);
      window.addEventListener("storage", onStorage);
      return () => {
        window.removeEventListener(VIEW_ROTATION_EVENT, onChange);
        window.removeEventListener("storage", onStorage);
      };
    },
    [scope]
  );

  const getSnapshot = useCallback(() => readViewRotation(scope), [scope]);
  // The server (and the hydration pass) has no localStorage, so it renders unrotated and
  // React swaps in the stored value right after hydration — no markup mismatch.
  const getServerSnapshot = useCallback((): ViewRotation => 0, []);

  const rotation = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const set = useCallback(
    (value: ViewRotation) => {
      writeViewRotation(value, scope);
    },
    [scope]
  );

  const cycle = useCallback(() => {
    set(((readViewRotation(scope) + 90) % 360) as ViewRotation);
  }, [scope, set]);

  return [rotation, cycle, set];
}

/**
 * CSS for rotating a plain <img>/<video> that is laid out in a fixed box. On a quarter
 * turn the element is sized in the pre-rotation box (axes swapped) and then rotated
 * about its centre, so it lands filling the container instead of overflowing it.
 */
export function rotatedBoxStyle(
  rotation: ViewRotation,
  width: number,
  height: number
): React.CSSProperties {
  if (rotation === 0) return {};
  const swaps = rotation === 90 || rotation === 270;
  return {
    transform: `rotate(${rotation}deg)`,
    width: swaps ? height : width,
    height: swaps ? width : height,
    maxWidth: "none",
    maxHeight: "none",
    objectFit: "contain",
  };
}
