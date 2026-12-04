"use client";

import * as React from "react";
import { Activity } from "lucide-react";

import type { Session, ViewRole } from "@/store/useStore";

/**
 * Session context bar — the real, backend-derived operational context
 * of the current page: the active session (name + short id), the unit
 * when one is attached, and the shooter/target profile selector for
 * shooter and instructor views (previously buried in the header menu).
 *
 * All values come from live application state; nothing is invented and
 * an idle workstation honestly reads "No active session".
 */

export interface ShooterProfile {
  id?: string;
  shooter_id?: string;
  shooter_name?: string;
  name?: string;
}

interface SessionContextBarProps {
  userRole: ViewRole;
  activeSession: Session | null;
  shooters: ShooterProfile[];
  activeShooter: ShooterProfile | null;
  onShooterChange: (shooter: ShooterProfile | null) => void;
}

export function SessionContextBar({
  userRole,
  activeSession,
  shooters,
  activeShooter,
  onShooterChange,
}: SessionContextBarProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-[11px]">
      {activeSession ? (
        <span className="flex min-w-0 items-center gap-2 rounded-md border border-primary/30 bg-primary/10 px-2.5 py-1 font-bold text-primary">
          <Activity className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="uppercase tracking-wider">Live session</span>
          <span className="max-w-[16rem] truncate">{activeSession.name}</span>
          <span className="font-mono text-[11px] opacity-80">
            #{activeSession.id.slice(0, 8)}
          </span>
        </span>
      ) : (
        <span className="rounded-md border border-border-custom bg-surface-secondary px-2.5 py-1 font-bold uppercase tracking-wider text-text-disabled">
          No active session
        </span>
      )}

      {activeSession?.unit_number && (
        <span className="rounded-md border border-border-custom bg-surface-secondary px-2.5 py-1 font-bold uppercase tracking-wider text-text-secondary">
          Unit {activeSession.unit_number}
        </span>
      )}

      {(userRole === "shooter" || userRole === "instructor") && (
        <label className="flex items-center gap-2">
          <span className="font-bold uppercase tracking-wider text-text-disabled">Profile</span>
          <select
            value={activeShooter?.id || ""}
            onChange={(e) => {
              const selected = shooters.find((t) => t.id === e.target.value) ?? null;
              onShooterChange(selected);
            }}
            aria-label="Shooter / target profile"
            className="h-7 cursor-pointer rounded-md border border-border-custom bg-surface px-2 text-[11px] text-text-primary transition-colors"
          >
            <option value="">All Target Shots</option>
            {shooters.map((shooter, idx) => (
              <option key={`${shooter.id || shooter.shooter_id}_${idx}`} value={shooter.id}>
                {shooter.shooter_name || shooter.name}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
