# PILSS Mobile — Authentication Flow (Stage 4)

Status: **IMPLEMENTED — STAGE 4**. QR pairing (Stage 3) and mobile
authentication (Stage 4) are separate systems that compose, never merge.

## The core principle

```
PAIRING  ≠  AUTHENTICATION

Pairing        proves: "this Android installation is associated with
                       this PILSS workstation"   (Stage 3, one-time QR)
Authentication proves: "this user has valid PILSS credentials" (Stage 4)

Final state: Device = PAIRED · User = AUTHENTICATED · Session = ACTIVE
             Role  = shooter | instructor | technician | developer
```

## Server-side (backend, additive changes only)

- **`POST /api/v1/mobile/auth/login`** — body `{username, password,
  device_id, platform?, app_version?}`. Shares the web login's SINGLE
  password-verification path (Argon2 `verify_password`) and the SAME rate
  limiter (5 failures / 60 s per IP+username — never weakened). Credentials
  are verified BEFORE the device check so unauthenticated clients cannot
  probe device pairing state. Requires the `device_id` to be an **active
  paired** `MobileDevice` (unpaired → 403, no session created).
  Response (the ONLY place the token appears):
  `{authenticated:true, access_token:"<opaque 256-bit>", token_type:"Bearer",
  expires_at:"<UTC ISO-8601 Z>", user:{id, username, role, is_active}}`.
  The web `/auth/login` response is untouched (cookie-only).
- **`POST /api/v1/mobile/auth/manual-login`** — body `{username, password,
  platform?, app_version?}` (NO `device_id`; the manual workstation flow is
  deliberately device-unbound). Added in Stage 4-R: same Argon2
  verification, same shared rate limiter, same response shape; creates a
  device-**unbound** session (no `MobileDevice` row required or created).
  Audits `MOBILE_MANUAL_LOGIN_SUCCESS` / `MOBILE_MANUAL_LOGIN_FAILED`.
- **Session storage** — the existing `auth_sessions` table is the
  authoritative store for BOTH transports. Mobile rows carry
  `device_id` (additive nullable column, migrated idempotently at startup
  via `database.ensure_auth_sessions_device_id`). Only
  `SHA-256(token)` is stored. TTL stays 24 h (`AUTH_SESSION_TTL_HOURS`).
- **`POST /api/v1/mobile/auth/logout`** (Bearer) — deletes the caller's
  session row (revocation) and audits `MOBILE_LOGOUT`. The device remains
  paired.
- **`GET /auth/me`** — the single authoritative profile endpoint; resolves
  cookie OR bearer to the same user. No duplicate mobile endpoint exists.
- **`get_current_user` token priority (deterministic):**
  1. `pilss_session` HttpOnly cookie (web — behavior unchanged)
  2. `Authorization: Bearer <token>` (mobile)
  Both resolve to the same `auth_sessions` row. A malformed Authorization
  header is rejected 401 — never silently accepted.
- **CSRF** — unchanged for the web. The origin-based middleware only
  inspects requests that CARRY an `Origin` header; native bearer requests
  send none, so no CSRF change was needed (nothing was disabled).
- **Audit events:** `MOBILE_LOGIN_SUCCESS`, `MOBILE_LOGIN_FAILED`
  (device_id + reason category), `MOBILE_MANUAL_LOGIN_SUCCESS`,
  `MOBILE_MANUAL_LOGIN_FAILED` (device-unbound flow, Stage 4-R),
  `MOBILE_LOGOUT`,
  `MOBILE_SESSION_EXPIRED` (bearer session reaped after expiry). No
  password, token, token hash, or Authorization header is ever recorded.

## Android side

```
SecureSessionStore (Keystore/EncryptedSharedPreferences, NO plaintext fallback)
        ↓
AuthInterceptor (single OkHttp client; injects "Authorization: Bearer")
        ↓
AuthRepository (login / me / logout → PilssResult)
        ↓
AuthManager (state machine, user, errors)
        ↓
ViewModels / Screens
```

- **AuthState** (independent from pairing): `LOGGED_OUT → AUTHENTICATING →
  AUTHENTICATED | AUTH_ERROR`; `SESSION_EXPIRED` is entered only on a
  confirmed 401. `AUTH_ERROR` keeps the pairing and (for network errors)
  the token.
- **Startup restoration** (Splash → StartupViewModel):
  1. unpaired → Welcome (connect/scan flow)
  2. paired → health-check (updates the offline/retry UI)
  3. stored token? none → Login
  4. `/auth/me` 200 → Dashboard (authenticated shell)
  5. `/auth/me` 401 → delete token, stay PAIRED, → Login
  6. network failure → keep token, → Connect (offline + retry)
  Passwords are never stored, so automatic re-login is impossible by
  design.
- **401 semantics:** "the user session is no longer valid" — it never
  means "the device pairing is gone". Only a confirmed 401 clears the
  token; timeouts and server errors do not.
- **Logout:** server revocation (best-effort) + local secure deletion →
  LOGGED_OUT → Login screen. Pairing survives (no QR re-scan).
- **Error mapping (UI, fixed messages):** 401 → "Invalid username or
  password."; 403 → "Your account cannot access this workstation.";
  429 → "Too many login attempts…"; timeout/unreachable → "Unable to
  reach the PILSS workstation."; other → "PILSS is temporarily
  unavailable." Raw exceptions never reach the UI.
- **Roles:** only the four backend values (`shooter`, `instructor`,
  `technician`, `developer`) are recognized; unknown values map to null
  (never an invented ADMIN). The Dashboard placeholder displays the
  authoritative role; role UIs are Stage 7+.

## Test coverage

- Backend: `backend/tests/test_mobile_auth.py` (24 cases: web-cookie
  regression, bearer resolution, expiry, revocation, malformed headers,
  token secrecy, rate limiter reuse, device association, audit events).
- Android: `AuthManagerTest` + `LoginErrorMessageTest` (state machine,
  restoration, 401 semantics, logout-keeps-pairing, no-password-storage
  contract, safe error messages).
