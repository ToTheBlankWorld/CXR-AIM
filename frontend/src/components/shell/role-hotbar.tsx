"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  BarChart3,
  CircleX,
  ClipboardCheck,
  Cpu,
  FileClock,
  FileUp,
  Inbox,
  List,
  Plus,
  QrCode,
  Smartphone,
  Target,
  UserRound,
  Users,
  Video,
} from "lucide-react";

import type { AdminTab } from "@/components/dashboard/AdminPanel";
import type { ViewRole } from "@/store/useStore";

/**
 * Stage 4-A web role hotbar (roadmap item A6, matrix A1).
 *
 * A fixed bottom shortcut bar rendered per workspace. It only ever
 * points at destinations and actions that already exist on the page:
 *
 * - technician: new-session wizard, camera panel, Manage Targets,
 *   unit CSV import, AI-verifier toggle (same surface as the operations
 *   menu);
 * - instructor: workspace tabs (Live / Review), roster panel, wizard,
 *   end session;
 * - shooter: session details tabs (Shots / Metrics) and the profile home;
 * - administrator (`developer`): AdminPanel tabs + the real pairing
 *   route (`/app-config`).
 *
 * Navigation visibility here is NOT an authorization boundary — the
 * backend remains the enforcement point (see ROLE-CAPABILITY-MATRIX).
 * When the role cannot be established (`role === null`, e.g. signed-out
 * or during the auth check) the bar renders nothing: fail closed.
 */

export type HotbarSection =
  | "top"
  | "technician-cameras"
  | "instructor-roster"
  | "developer-admin";

export interface RoleHotbarProps {
  /** Recognized role for the workspace on screen; null renders nothing. */
  role: ViewRole | null;
  hasActiveSession: boolean;
  aiVerifierEnabled?: boolean;
  instructorTab?: "session" | "review";
  sessionDetailsTab?: "shots" | "candidates" | "stats";
  adminTab?: AdminTab;
  reviewCount?: number;
  onNewSession?: () => void;
  onEndSession?: () => void;
  onInstructorTab?: (tab: "session" | "review") => void;
  onShooterTab?: (tab: "shots" | "candidates" | "stats") => void;
  onAdminTab?: (tab: AdminTab) => void;
  onManageTargets?: () => void;
  onToggleAiVerifier?: () => void;
  onImportCsv?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onScrollTo?: (section: HotbarSection) => void;
}

type HotbarIcon = React.ComponentType<{ className?: string }>;

interface HotbarItem {
  id: string;
  label: string;
  icon: HotbarIcon;
  onSelect?: () => void;
  href?: string;
  active?: boolean;
  pressed?: boolean;
  disabled?: boolean;
  disabledReason?: string;
  badge?: number;
}

const ROLE_LABEL: Record<ViewRole, string> = {
  technician: "Technician",
  instructor: "Instructor",
  shooter: "Shooter",
  developer: "Administrator",
};

/** Id of the hidden unit-import file input (no refs: React Compiler lint). */
const IMPORT_INPUT_ID = "role-hotbar-import-input";

export function RoleHotbar({
  role,
  hasActiveSession,
  aiVerifierEnabled = false,
  instructorTab = "session",
  sessionDetailsTab = "stats",
  adminTab = "users",
  reviewCount = 0,
  onNewSession,
  onEndSession,
  onInstructorTab,
  onShooterTab,
  onAdminTab,
  onManageTargets,
  onToggleAiVerifier,
  onImportCsv,
  onScrollTo,
}: RoleHotbarProps) {
  if (!role) return null;

  const scrollTop = () => onScrollTo?.("top");
  const items: HotbarItem[] = [];

  if (role === "technician") {
    items.push(
      // A1 note: a single session entry point per state — "Session" (opens
      // the wizard) while idle, "Close" (ends the active session) once a
      // session is running; never both at once.
      hasActiveSession
        ? {
            id: "technician-session",
            label: "Close",
            icon: CircleX,
            onSelect: onEndSession,
          }
        : {
            id: "technician-session",
            label: "Session",
            icon: Plus,
            onSelect: onNewSession,
          },
      {
        id: "technician-cameras",
        label: "Cameras",
        icon: Video,
        onSelect: () => onScrollTo?.("technician-cameras"),
      },
      {
        id: "technician-targets",
        label: "Targets",
        icon: Target,
        onSelect: onManageTargets,
      },
      {
        id: "technician-import",
        label: "Import",
        icon: FileUp,
        onSelect: onImportCsv
          ? () => document.getElementById(IMPORT_INPUT_ID)?.click()
          : undefined,
      },
      {
        id: "technician-verify",
        label: "AI Verify",
        icon: Cpu,
        onSelect: onToggleAiVerifier,
        pressed: aiVerifierEnabled,
      }
    );
  } else if (role === "instructor") {
    items.push(
      {
        id: "instructor-live",
        label: "Live",
        icon: Activity,
        onSelect: onInstructorTab ? () => onInstructorTab("session") : undefined,
        active: instructorTab === "session",
      },
      {
        id: "instructor-review",
        label: "Review",
        icon: ClipboardCheck,
        onSelect: onInstructorTab ? () => onInstructorTab("review") : undefined,
        active: instructorTab === "review",
        badge: reviewCount > 0 ? reviewCount : undefined,
      },
      {
        id: "instructor-roster",
        label: "Roster",
        icon: Users,
        onSelect: () => onScrollTo?.("instructor-roster"),
        disabled: !hasActiveSession,
        disabledReason: "Start a session to view the shooter roster.",
      },
      {
        id: "instructor-new-session",
        label: "New Session",
        icon: Plus,
        onSelect: onNewSession,
      },
      {
        id: "instructor-end-session",
        label: "End Session",
        icon: CircleX,
        onSelect: onEndSession,
        disabled: !hasActiveSession,
        disabledReason: "No active session to end.",
      }
    );
  } else if (role === "shooter") {
    items.push(
      // A1 note: with no session the Session item routes to the profile
      // home (which is the no-session home view).
      {
        id: "shooter-session",
        label: "Session",
        icon: Activity,
        onSelect: scrollTop,
      },
      {
        id: "shooter-shots",
        label: "Shots",
        icon: List,
        onSelect: hasActiveSession && onShooterTab ? () => onShooterTab("shots") : undefined,
        disabled: !hasActiveSession,
        disabledReason: "No active session.",
        active: hasActiveSession && sessionDetailsTab === "shots",
      },
      {
        id: "shooter-stats",
        label: "Metrics",
        icon: BarChart3,
        onSelect: hasActiveSession && onShooterTab ? () => onShooterTab("stats") : undefined,
        disabled: !hasActiveSession,
        disabledReason: "No active session.",
        active: hasActiveSession && sessionDetailsTab === "stats",
      },
      {
        id: "shooter-profile",
        label: "Profile",
        icon: UserRound,
        onSelect: !hasActiveSession ? scrollTop : undefined,
        disabled: hasActiveSession,
        disabledReason: "The profile view is available when no session is active.",
        active: !hasActiveSession,
      }
    );
  } else if (role === "developer") {
    items.push(
      {
        id: "developer-users",
        label: "Users",
        icon: Users,
        onSelect: onAdminTab ? () => onAdminTab("users") : undefined,
        active: adminTab === "users",
      },
      {
        id: "developer-requests",
        label: "Requests",
        icon: Inbox,
        onSelect: onAdminTab ? () => onAdminTab("requests") : undefined,
        active: adminTab === "requests",
      },
      {
        id: "developer-devices",
        label: "Devices",
        icon: Smartphone,
        onSelect: onAdminTab ? () => onAdminTab("devices") : undefined,
        active: adminTab === "devices",
      },
      {
        id: "developer-audit",
        label: "Audit",
        icon: FileClock,
        onSelect: onAdminTab ? () => onAdminTab("audit") : undefined,
        active: adminTab === "audit",
      },
      {
        id: "developer-pairing",
        label: "Pairing",
        icon: QrCode,
        href: "/app-config",
      }
    );
  } else {
    return null;
  }

  const itemClass = (item: HotbarItem) =>
    [
      "group relative flex min-h-[52px] min-w-[56px] flex-col items-center justify-center gap-1 rounded-xl px-2.5 py-1.5",
      "font-mono text-[11px] font-bold uppercase tracking-wider transition-colors",
      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/70",
      item.disabled
        ? "cursor-not-allowed text-text-disabled opacity-45"
        : item.active || item.pressed
          ? "bg-primary/10 text-primary hover:bg-primary/15"
          : "text-text-secondary hover:bg-hover-val hover:text-text-primary",
    ].join(" ");

  const itemBody = (item: HotbarItem) => {
    const Icon = item.icon;
    return (
      <>
        {item.active ? (
          <span aria-hidden="true" className="absolute inset-x-2 top-0 h-0.5 rounded-full bg-primary" />
        ) : null}
        <Icon className="h-[18px] w-[18px]" />
        <span className="leading-none">{item.label}</span>
        {item.badge !== undefined ? (
          <span
            aria-hidden="true"
            className="absolute right-1 top-1 min-w-[15px] rounded-full border border-amber-500/40 bg-amber-950/80 px-1 text-center text-[11px] leading-4 text-amber-300"
          >
            {item.badge}
          </span>
        ) : null}
      </>
    );
  };

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center print:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <nav
        aria-label={`${ROLE_LABEL[role]} shortcuts`}
        className="pointer-events-auto mb-2 flex items-stretch gap-1 overflow-x-auto rounded-2xl border border-border-custom bg-surface/95 px-1.5 py-1 shadow-2xl shadow-black/30 backdrop-blur-md"
      >
        {items.map((item) => {
          const accessibleName =
            item.badge !== undefined ? `${item.label}, ${item.badge} pending` : item.label;
          if (item.href && !item.disabled) {
            return (
              <Link key={item.id} href={item.href} aria-label={accessibleName} className={itemClass(item)}>
                {itemBody(item)}
              </Link>
            );
          }
          return (
            <button
              key={item.id}
              type="button"
              aria-label={accessibleName}
              aria-current={item.active ? "true" : undefined}
              aria-pressed={item.pressed !== undefined ? item.pressed : undefined}
              disabled={item.disabled}
              title={item.disabled ? item.disabledReason : item.label}
              onClick={item.onSelect}
              className={itemClass(item)}
            >
              {itemBody(item)}
            </button>
          );
        })}
      </nav>
      {role === "technician" && onImportCsv ? (
        <input
          id={IMPORT_INPUT_ID}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={onImportCsv}
        />
      ) : null}
    </div>
  );
}
