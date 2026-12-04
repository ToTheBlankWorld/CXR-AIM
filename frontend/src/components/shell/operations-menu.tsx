"use client";

import * as React from "react";
import Link from "next/link";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  Check,
  CircleX,
  Cpu,
  Menu,
  PlusCircle,
  Shield,
  Trash,
  Upload,
  X,
} from "lucide-react";

import type { ViewRole } from "@/store/useStore";

/**
 * Operations menu for the application shell. It carries every
 * operational action the previous header menu offered, grouped by
 * purpose and gated by the same role rules:
 *
 * - unsigned-in: choose a workspace view (technician / instructor /
 *   shooter) and go to sign-in — unchanged demo/kiosk behavior;
 * - technician: AI-verifier toggle (reflects the real backend state)
 *   and target management actions;
 * - technician/instructor: session actions.
 *
 * The shooter/target profile selector moved to the session context bar
 * (always visible) and the account block moved to the account menu;
 * nothing was removed. Radix supplies keyboard navigation, Escape and
 * outside-click dismissal, and focus return.
 */

interface OperationsMenuProps {
  isAuthenticated: boolean;
  userRole: ViewRole;
  hasActiveSession: boolean;
  aiVerifierEnabled: boolean;
  onToggleAiVerifier: () => void;
  onSelectViewRole: (role: ViewRole) => void;
  onCreateTarget: () => void;
  onManageTargets: () => void;
  onImportCsv: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onNewSession: () => void;
  onCloseSession: () => void;
}

const VIEW_ROLES: { value: ViewRole; label: string }[] = [
  { value: "technician", label: "Technician" },
  { value: "instructor", label: "Instructor" },
  { value: "shooter", label: "Shooter" },
];

const itemClass =
  "flex cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-bold text-text-secondary outline-none transition-colors data-[highlighted]:bg-hover-val data-[highlighted]:text-text-primary";

const sectionLabelClass =
  "px-2.5 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider text-text-disabled";

export function OperationsMenu({
  isAuthenticated,
  userRole,
  hasActiveSession,
  aiVerifierEnabled,
  onToggleAiVerifier,
  onSelectViewRole,
  onCreateTarget,
  onManageTargets,
  onImportCsv,
  onNewSession,
  onCloseSession,
}: OperationsMenuProps) {
  const [open, setOpen] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const showTechnicianTools = userRole === "technician";
  const showWorkspaceActions = userRole === "technician" || userRole === "instructor";

  // Nothing operational to offer for this view (shooter/developer):
  // the profile selector lives in the context bar and the account block
  // in the account menu, so no dead trigger is rendered.
  if (isAuthenticated && !showTechnicianTools && !showWorkspaceActions) return null;

  return (
    <>
      {/* Always mounted so the "Import unit CSV" item can open the picker. */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv"
        className="hidden"
        onChange={onImportCsv}
      />

      <DropdownMenu.Root open={open} onOpenChange={setOpen}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label="Operations menu"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-border-custom bg-surface-secondary text-text-secondary shadow-sm transition-colors hover:bg-hover-val hover:text-text-primary"
          >
            {open ? (
              <X className="h-4 w-4 text-primary" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </DropdownMenu.Trigger>

        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            collisionPadding={12}
            className="z-50 w-72 max-w-[calc(100vw-2rem)] rounded-xl border border-border-custom bg-surface p-1.5 shadow-lg data-[state=open]:animate-menu-in data-[state=closed]:animate-menu-out"
          >
            {!isAuthenticated && (
              <>
                <DropdownMenu.Label className={sectionLabelClass}>
                  Select workspace view
                </DropdownMenu.Label>
                <DropdownMenu.RadioGroup
                  value={userRole}
                  onValueChange={(value) => onSelectViewRole(value as ViewRole)}
                >
                  {VIEW_ROLES.map((role) => (
                    <DropdownMenu.RadioItem
                      key={role.value}
                      value={role.value}
                      className={`${itemClass} justify-between data-[state=checked]:text-primary`}
                    >
                      <span>{role.label.toUpperCase()}</span>
                      {userRole === role.value ? (
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : null}
                    </DropdownMenu.RadioItem>
                  ))}
                </DropdownMenu.RadioGroup>
                <DropdownMenu.Separator className="my-1.5 h-px bg-divider-custom" />
                <DropdownMenu.Item asChild>
                  <Link
                    href="/login"
                    className="flex cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 py-2 text-xs font-bold text-primary outline-none transition-colors data-[highlighted]:bg-hover-val"
                  >
                    <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                    Sign in / Request Access
                  </Link>
                </DropdownMenu.Item>
              </>
            )}

            {isAuthenticated && showTechnicianTools && (
              <>
                <DropdownMenu.Label className={sectionLabelClass}>
                  Technician tools
                </DropdownMenu.Label>
                <DropdownMenu.Item
                  onSelect={() => onToggleAiVerifier()}
                  title="Toggle whether YOLO/SAHI verifies candidate bullet holes"
                  className={`${itemClass} ${
                    aiVerifierEnabled ? "text-success-val" : "text-warning-val"
                  }`}
                >
                  <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>AI VERIFIER: {aiVerifierEnabled ? "ACTIVE" : "BYPASSED"}</span>
                </DropdownMenu.Item>
              </>
            )}

            {isAuthenticated && showWorkspaceActions && (
              <>
                <DropdownMenu.Separator className="my-1.5 h-px bg-divider-custom" />
                <DropdownMenu.Label className={sectionLabelClass}>
                  Workspace actions
                </DropdownMenu.Label>

                {userRole === "technician" && (
                  <DropdownMenu.Item onSelect={() => onCreateTarget()} className={itemClass}>
                    <PlusCircle className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                    <span>Create target</span>
                  </DropdownMenu.Item>
                )}

                {userRole === "technician" && (
                  <DropdownMenu.Item onSelect={() => onManageTargets()} className={itemClass}>
                    <Trash className="h-3.5 w-3.5 text-error-val" aria-hidden="true" />
                    <span>Manage targets</span>
                  </DropdownMenu.Item>
                )}

                {userRole === "technician" && (
                  <DropdownMenu.Item
                    onSelect={() => fileInputRef.current?.click()}
                    className={itemClass}
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Import unit CSV</span>
                  </DropdownMenu.Item>
                )}

                <DropdownMenu.Item onSelect={() => onNewSession()} className={itemClass}>
                  <PlusCircle className="h-3.5 w-3.5 text-success-val" aria-hidden="true" />
                  <span>New session</span>
                </DropdownMenu.Item>

                {hasActiveSession && (
                  <DropdownMenu.Item
                    onSelect={() => onCloseSession()}
                    className={`${itemClass} text-error-val data-[highlighted]:bg-error-val/10`}
                  >
                    <CircleX className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Close session</span>
                  </DropdownMenu.Item>
                )}
              </>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </>
  );
}
