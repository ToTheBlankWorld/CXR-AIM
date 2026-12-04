"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Monitor, Moon, Shield, Sun } from "lucide-react";

import ConnectionStatus from "@/components/dashboard/ConnectionStatus";
import RefreshButton from "@/components/dashboard/RefreshButton";
import { OperationsMenu } from "@/components/shell/operations-menu";
import { SessionContextBar, type ShooterProfile } from "@/components/shell/session-context-bar";
import { UserMenu } from "@/components/shell/user-menu";
import type { ThemePref } from "@/lib/theme";
import type { AuthUser, Session, ViewRole } from "@/store/useStore";

/**
 * Application shell header (Stage 2). Pure presentation around the
 * existing dashboard: brand + real status (ConnectionStatus), the real
 * signed-in account (UserMenu → role-locked identity, developer view
 * switcher, sign-out), theme control, refresh, the operations menu and
 * the session context bar.
 *
 * The previous hardcoded "RANGE ACTIVE" chip was removed — the shell
 * must not fabricate operational status; the live ConnectionStatus
 * (camera / telemetry, backend-derived) is the honest indicator.
 */

interface AppShellHeaderProps {
  user: AuthUser | null;
  isAuthenticated: boolean;
  authInitialized: boolean;
  userRole: ViewRole;
  theme: ThemePref;
  onCycleTheme: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  onUserRoleChange: (role: ViewRole) => void;
  onLogout: () => void;
  activeSession: Session | null;
  shooters: ShooterProfile[];
  activeShooter: ShooterProfile | null;
  onShooterChange: (shooter: ShooterProfile | null) => void;
  aiVerifierEnabled: boolean;
  onToggleAiVerifier: () => void;
  onCreateTarget: () => void;
  onManageTargets: () => void;
  onImportCsv: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onNewSession: () => void;
  onCloseSession: () => void;
}

export function AppShellHeader({
  user,
  isAuthenticated,
  authInitialized,
  userRole,
  theme,
  onCycleTheme,
  onRefresh,
  refreshing,
  onUserRoleChange,
  onLogout,
  activeSession,
  shooters,
  activeShooter,
  onShooterChange,
  aiVerifierEnabled,
  onToggleAiVerifier,
  onCreateTarget,
  onManageTargets,
  onImportCsv,
  onNewSession,
  onCloseSession,
}: AppShellHeaderProps) {
  return (
    <header className="flex flex-col gap-3 border-b border-border-custom pb-3">
      <div className="flex w-full flex-wrap items-center justify-between gap-3">
        {/* Brand */}
        <div className="flex min-w-0 items-center gap-3">
          <Image
            src="/Greyhounds_Logo.jpeg"
            alt="GreyHounds Logo"
            width={36}
            height={36}
            className="h-9 w-9 rounded border border-border-custom object-contain"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold uppercase tracking-wider text-text-primary md:text-lg">
                TARIS
              </h1>
              <span className="rounded-full border border-border-custom bg-surface-secondary px-2 py-0.5 text-[11px] font-semibold text-text-secondary">
                v1.0.0
              </span>
            </div>
            <p className="mt-0.5 hidden text-[11px] text-text-disabled md:block">
              Target Alignment, Registration &amp; Impact Scoring
            </p>
          </div>
        </div>

        {/* Live status + shell controls */}
        <div className="flex flex-wrap items-center gap-2">
          <ConnectionStatus />

          <RefreshButton
            onRefresh={onRefresh}
            loading={refreshing}
            compact
            title="Refresh dashboard"
          />

          <button
            type="button"
            onClick={onCycleTheme}
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-border-custom bg-surface-secondary shadow-sm transition-colors hover:bg-hover-val"
            aria-label="Cycle theme mode (dark, light, system)"
            title={`Theme: ${theme} — switch theme`}
          >
            {theme === "dark" ? (
              <Moon className="h-4 w-4 text-primary" aria-hidden="true" />
            ) : theme === "light" ? (
              <Sun className="h-4 w-4 text-warning-val" aria-hidden="true" />
            ) : (
              <Monitor className="h-4 w-4 text-primary" aria-hidden="true" />
            )}
          </button>

          {authInitialized &&
            (isAuthenticated && user ? (
              <UserMenu
                user={user}
                userRole={userRole}
                onUserRoleChange={onUserRoleChange}
                onLogout={onLogout}
              />
            ) : (
              <Link
                href="/login"
                aria-label="Sign in"
                className="flex h-9 items-center gap-1.5 rounded-lg border border-border-custom bg-surface-secondary px-3 text-[11px] font-bold uppercase tracking-wider text-text-secondary shadow-sm transition-colors hover:bg-hover-val hover:text-primary"
              >
                <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sign in</span>
              </Link>
            ))}

          <OperationsMenu
            isAuthenticated={isAuthenticated}
            userRole={userRole}
            hasActiveSession={Boolean(activeSession)}
            aiVerifierEnabled={aiVerifierEnabled}
            onToggleAiVerifier={onToggleAiVerifier}
            onSelectViewRole={onUserRoleChange}
            onCreateTarget={onCreateTarget}
            onManageTargets={onManageTargets}
            onImportCsv={onImportCsv}
            onNewSession={onNewSession}
            onCloseSession={onCloseSession}
          />
        </div>
      </div>

      <SessionContextBar
        userRole={userRole}
        activeSession={activeSession}
        shooters={shooters}
        activeShooter={activeShooter}
        onShooterChange={onShooterChange}
      />
    </header>
  );
}
