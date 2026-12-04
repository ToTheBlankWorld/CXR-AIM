import type { AuthUser, ViewRole } from "@/store/useStore";

/**
 * Workspace-view role resolution (Stage 4-N).
 *
 * The page renders one of four workspaces selected by `userRole`. The
 * persisted `taris_user_role` value is a view preference — never proof of
 * authorization (the backend enforces roles; the shell menus fail closed
 * for unknown roles):
 *
 * - signed-out visitors may preview technician / instructor / shooter —
 *   the documented kiosk behavior (`PREVIEW_VIEW_ROLES`);
 * - every authenticated non-developer account is locked to its real role;
 * - a developer account may preview any workspace and must get its saved
 *   view back after a reload — including the administrator view itself,
 *   which the pre-auth kiosk restore deliberately does not apply.
 *
 * Verified defect (Stage 4-M audit, F6): the pre-auth restore only accepts
 * the three field workspaces and the role-lock skips developer accounts
 * entirely, so a developer who was in the administrator workspace reloaded
 * into the instructor workspace and the saved `developer` preference was
 * never restored.
 */

export const ALL_VIEW_ROLES: readonly ViewRole[] = [
  "technician",
  "instructor",
  "shooter",
  "developer",
];

/** Workspace views a signed-out visitor may preview (documented kiosk behavior). */
export const PREVIEW_VIEW_ROLES: readonly ViewRole[] = [
  "technician",
  "instructor",
  "shooter",
];

function isViewRole(value: unknown): value is ViewRole {
  return typeof value === "string" && (ALL_VIEW_ROLES as readonly string[]).includes(value);
}

/** Reads the persisted view preference; null when absent, invalid or unavailable (SSR). */
export function readSavedViewRole(): ViewRole | null {
  if (typeof window === "undefined") return null;
  try {
    const saved = window.localStorage.getItem("taris_user_role") ?? window.localStorage.getItem("taris_user_role");
    return isViewRole(saved) ? saved : null;
  } catch {
    return null;
  }
}

/**
 * The view role that must be active for an authenticated account:
 *
 * - non-developers are locked to their authenticated role — a preview
 *   preference can never override the real role;
 * - developers keep their saved view preference (restoring their last
 *   workspace after a reload), defaulting to their own administrator
 *   workspace when nothing valid is saved;
 * - a `null` account role (not signed in yet, auth still resolving, or the
 *   auth lookup failed transiently) returns null: the current view is left
 *   untouched and nothing is forced, so a failure can never mis-route or
 *   sign out an account.
 */
export function resolveViewRoleAfterAuth(
  accountRole: AuthUser["role"] | null,
  savedViewRole: ViewRole | null
): ViewRole | null {
  if (accountRole === null) return null;
  if (accountRole === "developer") return savedViewRole ?? "developer";
  return accountRole;
}
