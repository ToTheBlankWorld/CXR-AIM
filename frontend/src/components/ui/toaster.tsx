"use client";

import { useSyncExternalStore } from "react";
import { Toaster as SonnerToaster, type ToasterProps } from "sonner";

import { THEME_CHANGE_EVENT } from "@/lib/theme";

/**
 * TARIS notification host (Sonner).
 *
 * Sonner renders into a portal on `document.body`; the app's theme is
 * expressed as the `.light` class on <html> (see `lib/theme.ts`), so the
 * resolved mode is read from the DOM and subscribed through the existing
 * `taris-theme-change` event instead of maintaining a second theme store.
 * Toast surfaces use TARIS tokens, so LIGHT/DARK parity is inherited.
 */

function subscribeTheme(onChange: () => void): () => void {
  window.addEventListener(THEME_CHANGE_EVENT, onChange);
  return () => window.removeEventListener(THEME_CHANGE_EVENT, onChange);
}

function getIsLight(): boolean {
  return document.documentElement.classList.contains("light");
}

function getIsLightOnServer(): boolean {
  return false; // TARIS DARK is the default when no `.light` class is present.
}

function useIsLightMode(): boolean {
  return useSyncExternalStore(subscribeTheme, getIsLight, getIsLightOnServer);
}

export function Toaster(props: ToasterProps) {
  const isLight = useIsLightMode();
  return (
    <SonnerToaster
      position="top-right"
      theme={isLight ? "light" : "dark"}
      closeButton
      toastOptions={{
        classNames: {
          toast:
            "!bg-surface !text-text-primary !border-border-custom rounded-lg border shadow-lg text-sm",
          title: "text-sm font-semibold text-text-primary",
          description: "text-xs text-text-secondary",
          actionButton: "!bg-primary !text-white rounded-md text-xs font-semibold",
          cancelButton: "!bg-surface-secondary !text-text-secondary rounded-md text-xs",
          closeButton: "!bg-surface !text-text-secondary !border-border-custom",
        },
      }}
      {...props}
    />
  );
}
