"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { FadeIn } from "@/components/motion/fade-in";
import { Pressable } from "@/components/motion/pressable";

/**
 * App-router error boundary for every route below the root layout.
 * Renders a generic, TARIS-styled recovery panel — stack traces and
 * server internals are never shown; the full error goes to the
 * developer console only.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[TARIS] Route error:", error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <FadeIn className="w-full max-w-md">
        <Alert variant="destructive" className="gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="flex flex-col gap-2">
              <AlertTitle>TARIS hit an unexpected error</AlertTitle>
              <AlertDescription>
                This view could not be rendered. You can retry — if the problem persists,
                reload the console.
              </AlertDescription>
            </div>
          </div>
          {error.digest ? (
            <p className="font-mono text-[11px] text-text-disabled">Reference: {error.digest}</p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Pressable className={buttonVariants({ size: "sm" })} onClick={() => reset()}>
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Try again
            </Pressable>
            <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
              Reload console
            </Button>
          </div>
        </Alert>
      </FadeIn>
    </main>
  );
}
