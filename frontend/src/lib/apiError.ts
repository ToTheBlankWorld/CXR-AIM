/**
 * Central API error parser for the admin portal (and any workstation
 * client). The backend returns three failure shapes:
 *
 * - `{ detail: "human string" }` for 400/403/404/409 and domain errors,
 * - `{ detail: [{ loc, msg, ... }] }` for 422 Pydantic validation errors,
 * - empty bodies (e.g. 204-adjacent failures, proxy errors).
 *
 * This maps all of them — plus HTTP status and network failure — onto
 * safe, useful UI messages. Raw backend strings are shown only when they
 * are known-safe `detail` strings; objects, arrays and internals
 * (stack traces, SQL, paths, secrets) are never rendered.
 */

export interface ApiErrorData {
  detail?: unknown;
}

interface PydanticIssue {
  loc?: unknown;
  msg?: unknown;
  type?: unknown;
}

const VALID_ROLES = ["shooter", "instructor", "technician", "developer"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** validation-type checks mirrored from the backend UserCreateRequest. */
export function validateUsername(raw: string): string | null {
  const username = raw.trim();
  if (username.length === 0) return "Username is required.";
  if (username.length < 3) return "Username must be at least 3 characters.";
  if (username.length > 64) return "Username must be at most 64 characters.";
  if (!/^[A-Za-z0-9._-]+$/.test(username)) {
    return "Username may only contain letters, numbers, dot, dash and underscore.";
  }
  return null;
}

export function validatePassword(raw: string): string | null {
  if (raw.length === 0) return "Password is required.";
  if (raw.length < 8) return "Password must be at least 8 characters.";
  if (raw.length > 128) return "Password must be at most 128 characters.";
  if (/^\d+$/.test(raw) || /^[A-Za-z]+$/.test(raw)) {
    return "Password must mix letters and numbers.";
  }
  return null;
}

export function validateRole(raw: string): string | null {
  if (!raw) return "Role is required.";
  if (!(VALID_ROLES as readonly string[]).includes(raw)) {
    return "Invalid role.";
  }
  return null;
}

/** Flattens one Pydantic 422 issue into a safe user-facing sentence. */
function pydanticIssueMessage(issue: PydanticIssue): string {
  const loc = Array.isArray(issue.loc)
    ? issue.loc.filter((p) => p !== "body").join(".")
    : "";
  const rawMsg = typeof issue.msg === "string" ? issue.msg : "";
  // Strip the "Value error, " prefix FastAPI adds around validator text.
  const msg = rawMsg.replace(/^Value error,\s*/i, "");
  const field = loc.toLowerCase();

  if (field.includes("username")) {
    if (/at least 3 characters/.test(msg)) return "Username must be at least 3 characters.";
    if (/at most 64 characters/.test(msg)) return "Username must be at most 64 characters.";
    if (/may only contain/.test(msg)) return msg;
    return "Invalid username.";
  }
  if (field.includes("password") || field.includes("new_password")) {
    if (/at least 8 characters/.test(msg)) return "Password must be at least 8 characters.";
    if (/at most 128 characters/.test(msg)) return "Password must be at most 128 characters.";
    if (/mix letters and numbers/.test(msg)) return "Password must mix letters and numbers.";
    return "Password does not meet the required requirements.";
  }
  if (field.includes("role")) {
    return "Invalid role.";
  }
  return msg !== "" ? msg : "Invalid request — check the form and try again.";
}

function detailMessage(data: ApiErrorData | null): string | null {
  const detail = data?.detail;
  if (typeof detail === "string" && detail.trim() !== "") return detail;
  if (Array.isArray(detail)) {
    const parts = detail
      .filter(isRecord)
      .map((issue) => pydanticIssueMessage(issue as PydanticIssue))
      .filter((s) => s !== "");
    if (parts.length > 0) {
      // Deduplicate (one form error usually fans out once per field).
      return Array.from(new Set(parts)).slice(0, 3).join(" ");
    }
  }
  return null;
}

/**
 * Message for a failed sign-in ATTEMPT (login page).
 *
 * A 401 on `/auth/login` means the submitted credentials were rejected —
 * not an expired session — so it maps to the backend's non-sensitive
 * "Invalid username or password" detail (or the standard fallback).
 * Network / rate-limit / server handling is identical to
 * {@link apiErrorMessage}.
 */
export function loginFailureMessage(status: number, data: ApiErrorData | null): string {
  if (status === 401) {
    const detail = detailMessage(data);
    return detail ?? "Invalid username or password.";
  }
  return apiErrorMessage(status, data, "Sign-in failed.");
}

/**
 * Safe UI message for a failed workstation request.
 *
 * @param status HTTP status (0 = network failure / unreachable).
 * @param data parsed JSON body (or null).
 * @param fallback contextual fallback, e.g. "Create failed".
 */
export function apiErrorMessage(
  status: number,
  data: ApiErrorData | null,
  fallback: string
): string {
  if (status === 0) return "Could not reach the TARIS workstation.";
  if (status === 401) return "Session expired — sign in again.";
  if (status === 429) return "Too many requests — wait a moment and try again.";
  if (status >= 500) return "TARIS workstation encountered an error. Try again.";
  const detail = detailMessage(data);
  if (status === 409) return detail ?? "Already exists — refresh and try again.";
  if (status === 404) return detail ?? fallback;
  if (status === 403) return detail ?? fallback;
  if (status === 422) return detail ?? "Invalid request — check the form and try again.";
  return detail ?? fallback;
}
