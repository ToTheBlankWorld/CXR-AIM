"use client";

import * as React from "react";
import { ListChecks, Users } from "lucide-react";

import { FadeIn } from "@/components/motion/fade-in";

/**
 * Instructor workspace navigation — the two instructor views
 * (Shooter Details / Review Queue) rendered as a segmented control with
 * live active state and a real pending-review count. The session state
 * and End Session action are preserved; the session name lives in the
 * context bar directly above. Arrow-key navigation is supported inside
 * the tablist in addition to Tab/Enter/Space.
 */

type InstructorTab = "session" | "review";

interface InstructorWorkspaceNavProps {
  activeTab: InstructorTab;
  onTabChange: (tab: InstructorTab) => void;
  reviewCount: number;
  hasActiveSession: boolean;
  onEndSession: () => void;
}

function tabClass(active: boolean) {
  return [
    "relative flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider transition-colors outline-none md:px-4 md:text-xs cursor-pointer",
    active
      ? "bg-primary text-white shadow-sm"
      : "text-text-disabled hover:bg-hover-val hover:text-text-primary",
  ].join(" ");
}

export function InstructorWorkspaceNav({
  activeTab,
  onTabChange,
  reviewCount,
  hasActiveSession,
  onEndSession,
}: InstructorWorkspaceNavProps) {
  const sessionTabRef = React.useRef<HTMLButtonElement>(null);
  const reviewTabRef = React.useRef<HTMLButtonElement>(null);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const next: InstructorTab = activeTab === "session" ? "review" : "session";
    onTabChange(next);
    (next === "session" ? sessionTabRef : reviewTabRef).current?.focus();
  };

  return (
    <FadeIn className="mb-4 md:mb-6">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border-custom bg-surface-secondary/60 p-2 md:gap-4 md:p-2.5">
        <div className="flex flex-wrap items-center gap-2 md:gap-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-primary md:text-xs">
            Instructor workspace
          </span>
          <div
            role="tablist"
            aria-label="Instructor workspace views"
            onKeyDown={handleKeyDown}
            className="flex gap-0.5 rounded-md border border-border-custom bg-surface p-0.5"
          >
            <button
              ref={sessionTabRef}
              type="button"
              role="tab"
              aria-selected={activeTab === "session"}
              tabIndex={activeTab === "session" ? 0 : -1}
              onClick={() => onTabChange("session")}
              className={tabClass(activeTab === "session")}
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              Shooter details
            </button>
            <button
              ref={reviewTabRef}
              type="button"
              role="tab"
              aria-selected={activeTab === "review"}
              tabIndex={activeTab === "review" ? 0 : -1}
              onClick={() => onTabChange("review")}
              className={tabClass(activeTab === "review")}
            >
              <ListChecks className="h-3.5 w-3.5" aria-hidden="true" />
              Review queue
              {reviewCount > 0 && (
                <span
                  aria-label={`${reviewCount} pending`}
                  className="absolute -right-1.5 -top-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-error-val px-1 font-sans text-[11px] font-bold text-white shadow"
                >
                  {reviewCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {hasActiveSession ? (
          <button
            type="button"
            onClick={onEndSession}
            className="cursor-pointer select-none rounded-md border border-error-val/40 bg-error-val/10 px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-error-val transition-colors hover:bg-error-val/20 active:scale-[0.98]"
          >
            End session
          </button>
        ) : (
          <span className="px-1 text-[11px] font-bold uppercase tracking-wider text-text-disabled">
            No session active
          </span>
        )}
      </div>
    </FadeIn>
  );
}
