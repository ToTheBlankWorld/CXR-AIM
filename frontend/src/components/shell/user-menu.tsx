"use client";

import * as React from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Check, ChevronDown, LogOut, ShieldCheck } from "lucide-react";

import type { AuthUser, ViewRole } from "@/store/useStore";

/**
 * Account menu for the authenticated header. Shows the real signed-in
 * identity (username + account role), the developer-only workspace view
 * switcher (unchanged semantics: it changes which role workspace is
 * rendered, not the account) and sign-out. Built on Radix DropdownMenu
 * for keyboard navigation, Escape/outside-click dismissal and focus
 * return to the trigger.
 */

const ROLE_LABELS: Record<ViewRole, string> = {
  technician: "Technician",
  instructor: "Instructor",
  shooter: "Shooter",
  developer: "Administrator",
};

const VIEW_ORDER: ViewRole[] = ["technician", "instructor", "shooter", "developer"];

interface UserMenuProps {
  user: AuthUser;
  /** Workspace view currently rendered (developer switch; role-locked for others). */
  userRole: ViewRole;
  onUserRoleChange: (role: ViewRole) => void;
  onLogout: () => void;
}

export function UserMenu({ user, userRole, onUserRoleChange, onLogout }: UserMenuProps) {
  const initials = user.username.slice(0, 2).toUpperCase();

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          aria-label={`Account menu for ${user.username}`}
          className="flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-border-custom bg-surface-secondary pl-2 pr-1.5 text-left transition-colors hover:bg-hover-val"
        >
          <span
            aria-hidden="true"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-primary/30 bg-primary/10 text-[11px] font-bold text-primary"
          >
            {initials}
          </span>
          <span className="hidden min-w-0 flex-col md:flex">
            <span className="max-w-[9rem] truncate text-[11px] font-bold leading-tight text-text-primary">
              {user.username}
            </span>
            <span className="text-[11px] font-semibold uppercase leading-tight tracking-wider text-text-disabled">
              {ROLE_LABELS[user.role]}
            </span>
          </span>
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-text-disabled" aria-hidden="true" />
        </button>
      </DropdownMenu.Trigger>

      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 w-64 rounded-xl border border-border-custom bg-surface p-1.5 shadow-lg data-[state=open]:animate-menu-in data-[state=closed]:animate-menu-out"
        >
          <DropdownMenu.Label className="px-2.5 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider text-text-disabled">
            Signed in
          </DropdownMenu.Label>
          <div className="flex items-center gap-2.5 rounded-lg border border-divider-custom bg-surface-secondary px-2.5 py-2">
            <ShieldCheck className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-text-primary">{user.username}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-text-disabled">
                {ROLE_LABELS[user.role]} account
              </p>
            </div>
          </div>

          {user.role === "developer" && (
            <>
              <DropdownMenu.Separator className="my-1.5 h-px bg-divider-custom" />
              <DropdownMenu.Label className="px-2.5 pb-1 pt-1 text-[11px] font-bold uppercase tracking-wider text-text-disabled">
                Workspace view
              </DropdownMenu.Label>
              <DropdownMenu.RadioGroup
                value={userRole}
                onValueChange={(value) => onUserRoleChange(value as ViewRole)}
              >
                {VIEW_ORDER.map((role) => (
                  <DropdownMenu.RadioItem
                    key={role}
                    value={role}
                    className="flex cursor-pointer select-none items-center justify-between rounded-md px-2.5 py-2 text-xs font-bold text-text-secondary outline-none transition-colors data-[highlighted]:bg-hover-val data-[highlighted]:text-text-primary data-[state=checked]:text-primary"
                  >
                    <span>{ROLE_LABELS[role].toUpperCase()}</span>
                    <span className="flex h-4 w-4 items-center justify-center">
                      {userRole === role ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : null}
                    </span>
                  </DropdownMenu.RadioItem>
                ))}
              </DropdownMenu.RadioGroup>
            </>
          )}

          <DropdownMenu.Separator className="my-1.5 h-px bg-divider-custom" />
          <DropdownMenu.Item
            onSelect={() => onLogout()}
            className="flex cursor-pointer select-none items-center gap-2 rounded-md px-2.5 py-2 text-xs font-bold text-error-val outline-none transition-colors data-[highlighted]:bg-error-val/10"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
            Sign out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
