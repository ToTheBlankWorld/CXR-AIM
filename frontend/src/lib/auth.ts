import { BACKEND_URL } from "@/config";
import { apiErrorMessage, loginFailureMessage } from "@/lib/apiError";
import { AuthUser, useStore } from "@/store/useStore";

/**
 * Redirects the user to the login page if they are logged out or their session has expired.
 * Clears stored auth state in useStore, and navigates to /login.
 */
export function redirectToLogin(returnUrl?: string): void {
  if (typeof window === "undefined") return;
  const currentPath = window.location.pathname;
  if (currentPath === "/login" || currentPath === "/signup") return;

  try {
    useStore.getState().setAuth(null);
  } catch {
    // Ignore in non-store test contexts
  }

  const target =
    returnUrl && returnUrl !== "/" && returnUrl !== "/login"
      ? `/login?redirect=${encodeURIComponent(returnUrl)}`
      : "/login";

  try {
    window.location.href = target;
  } catch {
    try {
      window.location.assign(target);
    } catch {
      // In tests where window.location is non-configurable
    }
  }
}

/**
 * Handles an expired session by clearing credentials and routing to login.
 */
export function handleSessionExpired(): void {
  redirectToLogin(typeof window !== "undefined" ? window.location.pathname : undefined);
}

export async function apiFetch(path: string, options: RequestInit = {}) {
  const res = await fetch(`${BACKEND_URL}${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  let body: Record<string, unknown> | null = null;
  try {
    body = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response
  }
  if (res.status === 401 && !path.includes("/auth/login") && !path.includes("/auth/signup") && !path.includes("/auth/me")) {
    handleSessionExpired();
  }
  return { res, body };
}

export async function fetchMe(): Promise<AuthUser | null> {
  const { res, body } = await apiFetch("/api/v1/auth/me");
  // An explicit 401 is the backend's "no session" answer — a real value.
  if (res.status === 401) return null;
  // Everything else that is not a confirmed user is a lookup failure, not
  // a sign-out: an unreachable or misbehaving workstation must surface as
  // "offline" so the stored auth state is never cleared by a server error.
  if (!res.ok) {
    throw new Error(`Session lookup failed (HTTP ${res.status}).`);
  }
  if (!body || !body.id) {
    throw new Error("Session lookup returned an invalid payload.");
  }
  return body as unknown as AuthUser;
}

export async function login(username: string, password: string): Promise<{ user: AuthUser | null; error?: string }> {
  let res: Response;
  let body: Record<string, unknown> | null;
  try {
    ({ res, body } = await apiFetch("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    }));
  } catch {
    // Transport-level failure (backend unreachable/DNS/offline) — distinct
    // from a rejected credential, and reported as such.
    return { user: null, error: apiErrorMessage(0, null, "Sign-in failed.") };
  }
  if (res.ok && body?.user) return { user: body.user as unknown as AuthUser };
  return { user: null, error: loginFailureMessage(res.status, body) };
}

export async function signup(payload: {
  username: string;
  password: string;
  full_name?: string;
  requested_role: string;
}): Promise<{ ok: boolean; error?: string }> {
  let res: Response;
  let body: Record<string, unknown> | null;
  try {
    ({ res, body } = await apiFetch("/api/v1/auth/signup", {
      method: "POST",
      body: JSON.stringify(payload),
    }));
  } catch {
    return { ok: false, error: apiErrorMessage(0, null, "Signup failed.") };
  }
  if (res.ok) return { ok: true };
  return { ok: false, error: apiErrorMessage(res.status, body, "Signup failed.") };
}

export async function logout(): Promise<void> {
  try {
    await apiFetch("/api/v1/auth/logout", { method: "POST" });
  } finally {
    redirectToLogin();
  }
}
