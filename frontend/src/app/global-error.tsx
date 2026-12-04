"use client";

import { useEffect } from "react";
import "./globals.css";
import { Button } from "@/components/ui/button";

/**
 * Last-resort boundary: rendered when the root layout itself fails, so it
 * must define its own <html>/<body> and re-import the token stylesheet.
 * Only a generic message is shown — internals stay in the console log.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[TARIS] Global error:", error);
  }, [error]);

  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-background p-6 text-text-primary">
        <div className="flex w-full max-w-md flex-col gap-3 rounded-lg border border-border-custom bg-surface p-6 shadow-sm">
          <h1 className="text-lg font-semibold tracking-tight">
            TARIS could not start this view
          </h1>
          <p className="text-sm text-text-secondary">
            The application shell hit an unexpected error. Retry below, or reload the console.
          </p>
          {error.digest ? (
            <p className="font-mono text-[11px] text-text-disabled">Reference: {error.digest}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={() => reset()}>
              Try again
            </Button>
            <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
              Reload console
            </Button>
          </div>
        </div>
      </body>
    </html>
  );
}
