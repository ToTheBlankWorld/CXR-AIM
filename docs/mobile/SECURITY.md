# PILSS Mobile — Security

Status: Stage 0. This document **strictly separates CURRENT security** (what
the backend actually enforces today, verified against code on `Nareen/app` @
`df8c780`) from **PLANNED MOBILE SECURITY** (what later stages must build). No
future feature is claimed as existing.

## 1. Trust boundaries

```
+------------------+        +----------------------------+        +-----------------+
|  Android device  |  LAN   |   PILSS laptop             |  local |  PostgreSQL /   |
|  (untrusted      | <----> |   FastAPI = THE boundary   | <----> |  SQLite         |
|   client)        |  HTTP/ |   auth, RBAC, audit,       |        |  (trusted)      |
|                  |  WS    |   rate limit, business     |        +-----------------+
+------------------+        +----------------------------+
        ^                              ^
        | physical possession          | LAN attacker (another Wi-Fi client)
   user / thief                   any device on the range network
```

The mobile UI is **never** a security boundary. Every privileged decision is
made server-side.

## 2. CURRENT security (as verified today)

### Password handling
- Argon2 hashing (`argon2-cffi PasswordHasher`) — `backend/app/security/password.py`.
- Signup/admin password policy: min 8 chars, must mix letters and numbers
  (`schemas.py` validators). Username charset restricted.

### Session mechanism
- `POST /auth/login` → 256-bit URL-safe random token (`secrets.token_urlsafe(32)`);
  only the SHA-256 hash is stored (`auth_sessions.token_hash`, unique index).
- TTL 24 h (`AUTH_SESSION_TTL_HOURS`), sliding `last_used_at` bookkeeping.
- Transport: **HttpOnly cookie** `pilss_session` (`Secure=False` — plain HTTP
  LAN deployment; `SameSite=Lax`). Token is NOT in the response body.
- Server-side revocation: logout deletes the `AuthSession` row; disabling a
  user invalidates their sessions on next request; expired rows are deleted
  lazily on use.

### Authorization (RBAC)
- Roles: `shooter`, `instructor`, `technician`, `developer` (DB CHECK
  constraint `ck_users_role`). Developer = admin equivalent
  (`require_developer`), with last-active-developer guard.
- `/auth/*` endpoints: mixed (login/signup open, `/auth/me` requires session).
- `/admin/*`: entire router requires developer — **the only protected domain
  in the backend**.

### CSRF / CORS / headers
- Custom `SecurityMiddleware` (`backend/app/security/middleware.py`): blocks
  unsafe methods (POST/PUT/PATCH/DELETE) when an `Origin` header is present
  and untrusted; preflight handled; security headers
  (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`)
  added.
- Origin policy (Stage 4-W): the server's own host and explicitly listed
  `CORS_ORIGINS` entries are always trusted. Private-network origins
  (private IPs, localhost, `.local`) are additionally trusted only outside
  `APP_ENV=production`; production requires an explicit, non-empty origin
  list. A `"*"` entry is never treated as trust-any and stops production
  startup; empty/wildcard/malformed production configuration fails closed
  (`validate_security_configuration`). See `backend/.env.example`.

### Rate limiting
- Login only: 5 failures / 60 s sliding window per `ip|username`, in-memory
  per process (`SlidingWindowRateLimiter`), disabled under pytest, no
  distributed storage (single process is the deployment model anyway).
- Client IP (Stage 4-W): the immediate peer is used by default.
  `X-Forwarded-For` is consulted only when the peer is listed in
  `TRUSTED_PROXY_IPS`, and the chain is walked right-to-left so a client
  cannot manufacture a fresh rate-limit bucket or poison audit records with
  a spoofed header. The RFC 7239 `Forwarded` header is not consumed.

### Audit logging
- `audit_logs` table records: `SIGNUP_REQUESTED`, `LOGIN_SUCCESS`,
  `LOGIN_FAILURE`, `LOGOUT`, `USER_CREATED`, `USER_UPDATED`,
  `PASSWORD_CHANGED`, `ACCOUNT_ACTIVATED`, `ACCOUNT_DEACTIVATED`,
  `USER_DELETED`, `ACCOUNT_APPROVED`, `ACCOUNT_REJECTED` — with username,
  detail, IP, user agent. Developer-visible via `/admin/audit-logs`.

### Account status
- `is_active=false` blocks login and kills live sessions on next request.

## 3. CURRENT gaps (documented, NOT fixed in Stage 0)

1. **Domain APIs are unauthenticated.** All `/api/v1/*` endpoints (sessions,
   shots, statistics, units, camera, exports) have no auth dependency — any
   LAN client can read and mutate range data today. Only `/auth/*` (partly)
   and `/admin/*` are protected.
2. **WebSocket is unauthenticated.** `WS /ws/session/{id}` accepts any
   connection; anyone on the LAN can observe live range activity, and the
   handshake is not covered by the HTTP middleware's CSRF logic.
3. **No device identity** — nothing distinguishes a paired device from a
   random LAN client.
4. **No HTTPS** on the LAN deployment (cookies travel unencrypted; acceptable
   for a closed range network, must be a conscious, documented decision).
5. In-memory rate limiting means a backend restart clears failure counters.
6. Static uploads (`/static/uploads`) and the MJPEG stream are unauthenticated.

## 4. PLANNED MOBILE SECURITY (Stages 3–6, 11)

### QR security
- Pairing QRs: cryptographically random tokens (`secrets.token_urlsafe`),
  short TTL (minutes), one-time-use (server marks `used_at`), revocable,
  server-validated. QR contains host/port + pairing token **only** — never
  credentials or session tokens. Web screen regenerates QRs; expired claims
  fail closed.

### Credential handling on Android
- Passwords only ever transit the login POST over the trusted LAN path; never
  persisted, never logged.
- **Session token storage (Stage 4):** Android Keystore-backed via AndroidX
  Security Crypto (AES256-GCM key in Keystore, EncryptedSharedPreferences).
  `SecureSessionStore` is the ONLY disk home for the token; there is NO
  plaintext fallback (initialization failure fails safely). The password is
  never stored — automatic re-login is impossible by design; session
  restoration re-validates the stored token against `/auth/me`.
- Session restoration: token + `/auth/me` (401 → secure deletion, remain
  paired; network failure → token kept, offline state). Optional biometric
  unlock (Stage 10/11) gates the app, not the server.

### Bearer + cookie authentication — **IMPLEMENTED (Stage 4)**
- `get_current_user` resolves the existing HttpOnly cookie FIRST (web
  unchanged) and, absent that, `Authorization: Bearer <token>`. Both map
  to the same `auth_sessions` row; malformed Authorization headers are
  rejected. Token secrecy unchanged: only SHA-256 hashes stored, 24 h TTL,
  server-side revocation.
- Mobile login endpoint (`/mobile/auth/login`) reuses the web password
  verification and rate limiter, and requires an active paired
  `MobileDevice` (pairing ≠ authentication). Web CSRF behavior untouched
  (bearer requests carry no Origin header; the middleware was not
  modified). See AUTHENTICATION.md for the full flow.

### Device security — **IMPLEMENTED (Stages 3–5)**
- Registry: `MobileDevice` rows with a client-generated installation UUID
  (never IMEI/serial/phone). Pairing, login and every authenticated
  request resolve the device server-side; client-provided status/role is
  never trusted.
- **Revocation** (developer-only): sets `revoked`/`revoked_at`/`revoked_by`
  and **deletes every auth session bound to the device** — enforcement is
  per-request in `get_current_user` (403 "Device revoked", distinct from
  401), so a revoked device's stale token is dead regardless of what the
  app does locally. The Android app clears the token, never auto-retries
  and never silently re-pairs; re-pairing requires a new QR **and** a
  fresh installation identity.
- **Heartbeat security**: authenticated with the bearer session; the
  device is derived from `auth_sessions.device_id` (spoof-proof); revoked
  devices are rejected before the handler; lightweight lifecycle-aware
  cadence (start/foreground + ≤5-min tick while in use), no background
  service, no extra permissions.
- Stale/offline is derived from `last_seen_at` (configurable threshold) —
  never a status mutation, so it cannot be forged into access.
- Pairing rate-limited; pairing tokens unusable after claim.

### Rate limiting / abuse
- Login limiter remains; pairing and device-registration endpoints get their
  own configurable limiters (Stage 5).

### Audit & monitoring
- New audit actions planned: `DEVICE_PAIRED`, `DEVICE_REVOKED`,
  `PAIRING_FAILED`, `PAIRING_EXPIRED`, mobile login events (distinct UA).
- All mobile-visible endpoints must emit the same audit trail as web.

### Network
- LAN-only by design; no internet egress required or allowed at runtime.
- Stage 11 evaluates TLS-on-LAN (self-signed pinned in the app) as hardening;
  plain HTTP remains the documented baseline for closed range networks.
- Windows Firewall inbound rules for ports 8000 (and 3000) must be documented
  in Stage 2.

## 5. Threat model (preliminary)

| # | Threat | Impact | Planned mitigation (stage) |
|---|---|---|---|
| 1 | Unauthorized device pairing | Rogue client gains workstation access | One-time pairing tokens; device registry; developer-visible device list; revocation (3/5) |
| 2 | QR theft (shoulder surf / photo) | Attacker pairs a device | Short TTL, one-time use, claimed-QR invalidation, pairing rate limits (3) |
| 3 | QR replay | Second device pairs with stolen QR | `used_at` one-time semantics; pairing_id↔device binding (3) |
| 4 | Credential theft | Account compromise | Argon2 (current); no credential storage on device; audit alerts on failures (current/11) |
| 5 | Token theft from device | Session hijack | Keystore-backed storage; server-side revocation; short TTL; device-secret binding (4/5/11) |
| 6 | Lost phone | Data exposure, unauthorized use | Server-side account deactivation + device revocation; non-authoritative local cache only; optional biometric gate (5/10/11) |
| 7 | Revoked user | Former user retains access | `is_active=false` kills sessions on next use (current); enforced for mobile too |
| 8 | Revoked device | Device keeps calling APIs | Server revocation → 401/403 → app wipes binding (5) |
| 9 | Malicious LAN client | Reads/mutates range data | **Currently open gap (§3.1/3.2)** — domain auth + WS auth are prerequisites before mobile ships (4/6) |
| 10 | Multiple users, one device | Cross-user data leakage | Logout clears token; per-user cache namespacing; role re-resolved at login (4) |
| 11 | Multiple devices per user | Confusion, abuse | Configurable max-devices-per-user (5) |
| 12 | Session hijacking (network) | Attacker replays token | LAN-only trust, documented HTTPS/TLS evaluation (11); token hashed server-side (current) |
| 13 | WebSocket unauthorized access | Live feed disclosure | WS handshake auth + per-session authorization (6) |
| 14 | Brute-force login | Credential guessing | 5/60 s per IP+username limiter (current); audit trail (current); configurable thresholds |
| 15 | Server restart | Availability, token loss | Tokens persist in DB (current); SQLite-fallback caveat documented in DEVICE_LIFECYCLE.md; client reconnect with backoff (6) |
| 16 | Wi-Fi interruption | Stale/missed data | RECONNECTING state; WS=notify / REST=truth resync; honest UI states (6) |

## 5.5 Cross-role authorization — **VERIFIED (Stage 9)**

The mobile role experiences (instructor/technician/developer) consume only
endpoints whose authorization is enforced server-side; cross-role
privilege escalation is tested directly against the API (shooter/
instructor/technician → developer endpoints = 403; audit log = developer-
only; device registry = developer-only; shared session reads = all
authenticated roles, matching the web). Session ownership is NOT modeled
by the backend and was not fabricated; Android role checks remain
navigation/UX only.

## 6. Realtime security — **IMPLEMENTED (Stage 6)**

- The WebSocket handshake authenticates through the SAME session model as
  REST (cookie first for the web, then `Authorization: Bearer`); tokens in
  WS URLs are explicitly rejected by design and never logged.
- Handshake authorization verifies the session exists; device revocation is
  re-checked on every handshake (4407) and the revocation endpoint closes
  the device's live connections.
- Connection registry stores identity metadata only (user, device, session,
  connection id) — never tokens.
- Close codes are the failure vocabulary (4401 auth / 4403 forbidden /
  4404 unknown session / 4407 revoked); error paths never expose stack
  traces.
- Android never logs tokens, classifies close codes deterministically,
  stops reconnecting on terminal states, and never auto-re-logins.

## 7. Non-goals

- No cloud KMS, no remote attestation, no internet-dependent security service.
- No client-side "enforcement" of roles beyond UX (server re-checks all).
- Stage 0 changes no security behavior.
