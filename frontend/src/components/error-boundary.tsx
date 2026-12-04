"use client";

import * as React from "react";
import { AlertTriangle } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

interface ErrorBoundaryProps {
  children: React.ReactNode;
  /** Panel title; defaults to a neutral TARIS message. */
  title?: string;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Dashboard-level error boundary: a crash inside the wrapped subtree
 * renders a TARIS recovery panel instead of unmounting the whole route.
 * Full details are logged to the developer console; only a generic,
 * non-sensitive message is rendered. "Retry" re-renders the subtree —
 * nothing about detection/scoring/camera operations is altered or
 * concealed (an error is never converted into a fake success).
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error("[TARIS] UI subtree error:", error, info.componentStack);
  }

  private handleRetry = () => {
    this.setState({ error: null });
  };

  render() {
    const { error } = this.state;
    if (error !== null) {
      return (
        <Alert variant="destructive" className="my-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="flex flex-col gap-2">
              <AlertTitle>{this.props.title ?? "This section ran into a problem"}</AlertTitle>
              <AlertDescription>
                The rest of the console keeps working. Retry this section — if the problem
                persists, reload the page.
              </AlertDescription>
              <div>
                <Button size="sm" variant="outline" onClick={this.handleRetry}>
                  Retry section
                </Button>
              </div>
            </div>
          </div>
        </Alert>
      );
    }
    return this.props.children;
  }
}
