# PILSS Mobile — API Contract

Verified against backend code on branch `Nareen/app` (commit `df8c780`).
Backend base URL: `http://<workstation-lan-ip>:8000`, prefix `/api/v1`.
OpenAPI: `GET /api/v1/openapi.json`.

Legend for **Auth** column: `none` = no authentication dependency today;
`session` = requires `pilss_session` cookie (or future bearer token);
`developer` = requires the developer role.

Legend for **Mobile reuse** column: which role-facing mobile features consume
the endpoint (planned; nothing consumes them from Android yet).

---

## Part 1 — EXISTING APIs THAT WILL BE REUSED

### Authentication (`backend/app/routers/auth.py`)

| Method | Endpoint | Auth | Role restrictions | Request → Response | Mobile reuse |
|---|---|---|---|---|---|
| POST | `/auth/signup` | none | roles: shooter/instructor/technician | `SignupRequest` → 201 `{detail, role}` (creates AccountRequest, pending approval) | First-run account request screen |
| POST | `/auth/login` | none | — | `LoginRequest` → `{detail, user: UserResponse}`; sets HttpOnly `pilss_session` cookie (24 h) | Login screen (Stage 4) |
| POST | `/auth/logout` | none (deletes session if present) | — | → `{detail}`; clears cookie | Logout |
| GET | `/auth/me` | session | — | → `UserResponse {id, username, role, is_active, last_active_at, created_at}` | Session restore, role resolution |

Notes: login is rate-limited (5 failures / 60 s per IP+username, in-memory,
disabled under pytest). The token is currently returned ONLY as a cookie —
mobile Stage 4 will add bearer-token acceptance in `get_current_user`
(additive change; see ARCHITECTURE.md §6).

### Administration — developer only (`backend/app/routers/admin.py`, entire router `Depends(require_developer)`)

| Method | Endpoint | Auth | Role restrictions | Mobile reuse |
|---|---|---|---|---|
| GET | `/admin/users` | session | developer | Developer user list |
| GET | `/admin/users/{user_id}` | session | developer | User detail |
| POST | `/admin/users/register` | session | developer | Create user directly |
| PATCH | `/admin/users/{user_id}` | session | developer | Change role / active flag (guards last active developer) |
| POST | `/admin/users/{user_id}/password` | session | developer | Reset password |
| POST | `/admin/users/{user_id}/activate` | session | developer | Activate |
| POST | `/admin/users/{user_id}/deactivate` | session | developer | Deactivate (cannot self-deactivate) |
| DELETE | `/admin/users/{user_id}` | session | developer | Delete user (cannot self-delete) |
| GET | `/admin/account-requests?status=pending\|approved\|rejected\|all` | session | developer | Approvals queue |
| POST | `/admin/account-requests/{request_id}/approve` | session | developer | Approve (+ optional initial password) |
| POST | `/admin/account-requests/{request_id}/reject` | session | developer | Reject (with reason) |
| GET | `/admin/audit-logs?action=&limit≤1000&offset=` | session | developer | Audit viewer |

### Sessions & shooting data (`backend/app/main.py`)

| Method | Endpoint | Auth | Role restrictions | Mobile reuse |
|---|---|---|---|---|
| POST | `/api/v1/sessions` | none | — | Create simple session (technician) |
| POST | `/api/v1/sessions/setup` (alias `POST /api/sessions`) | none | — | Session wizard create (technician) — body uses camelCase `NewSessionCreate` |
| GET | `/api/v1/sessions/active?unit_number=` | none | — | Dashboard header |
| GET | `/api/v1/sessions/active/all` | none | — | Multi-unit overview |
| POST | `/api/v1/sessions/{id}/start` (alias `/api/sessions/{id}/start`) | none | — | Start session (technician) |
| POST | `/api/v1/sessions/{id}/close` (alias `/api/sessions/{id}/close`) | none | — | Close session (technician); broadcasts `SESSION_CLOSED` |
| DELETE | `/api/v1/sessions/{id}` | none | — | Delete session |
| GET | `/api/v1/sessions/{id}/shots` | none | — | **Primary resync endpoint** after WS reconnect |
| GET | `/api/v1/sessions/{id}/statistics` | none | — | Statistics panel |
| GET | `/api/v1/sessions/{id}/baseline` | none | — | Target baseline image path |
| POST | `/api/v1/sessions/{id}/baseline` | none | — | Upload baseline (technician) |
| GET | `/api/v1/sessions/{id}/projected-zones` | none | — | Zone overlay data |
| GET/POST | `/api/v1/sessions/{id}/calibration-adjustments` | none | — | Calibration offsets (technician) |
| GET | `/api/v1/sessions/{id}/lane-assignments` (alias `/api/sessions/{id}/lane-assignments`) | none | — | Lane/shooter map |
| POST | `/api/v1/sessions/{id}/lane-assignments` (alias `/api/sessions/{id}/lane-assignments`) | none | — | Save lane/shooter map (technician) |
| GET | `/api/v1/sessions/{id}/export-csv` (alias `/api/sessions/{id}/export-csv`) | none | — | CSV export (instructor) |
| GET | `/api/v1/sessions/{id}/export-telemetry?format=csv\|json` (alias `/api/sessions/{id}/export-telemetry`) | none | — | Telemetry export (instructor) |
| POST | `/api/v1/sessions/import-csv` (alias `/api/sessions/import-csv`) | none | — | CSV import (instructor) |

### Shots

| Method | Endpoint | Auth | Role restrictions | Mobile reuse |
|---|---|---|---|---|
| POST | `/api/v1/shots/detect` | none | — | (usually triggered by laptop, not mobile) |
| POST | `/api/v1/sessions/{id}/detect` | none | — | Run detection pass (technician) |
| GET | `/api/v1/shots/review` | none | — | Shot review queue |
| PATCH | `/api/v1/shots/{id}` (and `/recalculate`) | none | — | Validate/invalidate shot; broadcasts `SHOT_UPDATED` |
| DELETE | `/api/v1/shots/{id}` | none | — | Delete shot |
| DELETE | `/api/v1/sessions/{id}/shots` | none | — | Clear shots; broadcasts `SHOTS_CLEARED` |

`ShotResponse` (abridged): `id, session_id, shot_number, x_raw, y_raw,
x_calibrated, y_calibrated, score, decimal_score, distance_to_center_mm,
zone_name, is_valid, lane, shooter_id, created_at, detection` — full shape in
`backend/app/schemas/schemas.py`.

### Units & shooters

| Method | Endpoint | Auth | Role restrictions | Mobile reuse |
|---|---|---|---|---|
| GET | `/api/v1/units` | none | — | Unit summary list |
| POST | `/api/v1/units/seed` | none | — | Seed 10 demo shooters (dev tool) |
| POST | `/api/v1/units/upload-csv` | none | — | Unit roster CSV upload |
| GET | `/api/v1/units/shooters?unit_number=` | none | — | Roster |
| GET | `/api/v1/units/{unit_number}/shooters` | none | — | Roster (path form) |
| GET | `/api/v1/units/{unit_number}/personnel` (also `/api/units/personnel?unit_number=`) | none | — | Personnel + analytics (instructor) |
| PATCH | `/api/v1/units/shooters/status?unit_number=&shooter_id=` | none | — | Status update |
| PATCH | `/api/v1/units/{unit_number}/shooters/{shooter_id}/status` | none | — | Status update (path form) |

### Shooter analytics

| Method | Endpoint | Auth | Role restrictions | Mobile reuse |
|---|---|---|---|---|
| GET | `/api/v1/shooters/{shooter_id}/profile` | none | — | Shooter profile/history (shooter + instructor) — includes military grading |

### Targets / camera / config (technician-oriented)

| Method | Endpoint | Auth | Mobile reuse |
|---|---|---|---|
| GET/POST | `/api/v1/targets` | none | List/create target definitions |
| GET/DELETE | `/api/v1/targets/{target_id}` | none | Target detail/delete |
| GET | `/api/v1/targets/{target_id}` → preview assets | none | Target preview |
| POST | `/api/v1/camera/start`, `/camera/stop`, `/camera/ping`, `/camera/zoom`, `/camera/test-connection`, `/camera/calibrate`, `/camera/before_fire`, `/camera/start-round`, `/camera/end-round`, `/camera/fire`, `/camera/measure-distance` | none | Technician camera control |
| GET/POST | `/api/v1/camera/mappings`, `/camera/mappings/{lane_id}` | none | Lane↔camera mapping |
| GET | `/api/v1/camera/stream` | none | **MJPEG** live feed (`multipart/x-mixed-replace`) — needs a multipart decoder on Android |
| GET/POST | `/api/v1/config/ai-verifier` | none | AI verifier toggle |

### Technician & developer reads consumed by mobile (Stage 9, all existing)

| Method | Endpoint | Auth | Mobile relevance |
|---|---|---|---|
| GET | `/api/v1/camera/ping` | none | Real camera status `{online, width?, height?}` (technician TOOLS tab) |
| GET | `/api/v1/config/ai-verifier` | none | AI verifier configuration `{enabled}` |
| GET | `/admin/audit-logs?limit≤1000` | developer | Audit log for the developer AUDIT tab (server-enforced; escalation-tested) |

Session ownership: **no ownership/creator fields exist on the session
model** — session reads remain shared across authenticated roles
(documented limitation; no fabricated filtering).

### Target geometry + camera monitor — **IMPLEMENTED — STAGE 11** (all existing endpoints)

| Method | Endpoint | Auth | Mobile relevance |
|---|---|---|---|
| GET | `/api/v1/targets/{target_id}` | none | Full authoritative target geometry (same JSON the web virtual target renders): `width_mm`, `height_mm`, `bullseyes[{center_x_mm, center_y_mm, rings[{value, outer_radius_mm}]}]`, `scoring_regions[{x/y_min/max_mm}]`, `polygon_regions[{polygon_mm}]` — target-space mm, TOP-LEFT origin, x right / y down. Mobile renders rings/zones/markers from this; falls back to the position plot when unavailable. |
| GET | `/api/v1/camera/stream` | none | MJPEG (`multipart/x-mixed-replace; boundary=frame`). Mobile `CameraStreamDataSource` decodes frames off-main-thread, retains ONLY the latest frame, stops on background/close. DISPLAY ONLY — no frame analysis. |

Coordinate note: `x_calibrated`/`y_calibrated` and the target geometry share
the same target-space mm frame (top-left origin), so shot markers map
directly onto the rendered sheet (web convention preserved; y is NOT
inverted).

### Static assets & WebSocket

| Resource | Auth | Notes |
|---|---|---|
| `GET /static/uploads/{path}` | none | Baselines, captures, avatars (API responses return `file_path` values that must be prefixed with the base URL) |
| `WS /ws/session/{session_id}` | **none today** | JSON frames `{event, data}`; events: `SHOT_DETECTED`, `SHOT_UPDATED`, `BASELINE_UPLOADED`, `SHOTS_CLEARED`, `ROUND_STARTED`, `SESSION_CLOSED`; client text pings are echoed as `heartbeat: ...` |

**Known discrepancies found during audit (pre-existing):**
- The web frontend's `CameraFeed.tsx` calls `/api/v1/camera/tag_stream`, which
  does **not** exist in the backend — the real MJPEG stream is
  `/api/v1/camera/stream`.
- The web frontend handles `CANDIDATES_DETECTED` and `FRAME_UPDATED` WS
  events, but the backend never emits them; the backend emits
  `ROUND_STARTED` and `SESSION_CLOSED`, which the web ignores. Mobile should
  implement the backend's actual event set.
- Many domain routes are registered twice (versioned `/api/v1/...` and legacy
  `/api/...`). Mobile will use the `/api/v1/...` forms exclusively.
- `frontend/src/components/dashboard/UnitAnalyticsView.tsx` hardcodes its own
  backend URL fallback (`http://localhost:8000`) instead of using the shared
  dynamic config — mobile must not replicate this pattern.

---

## Part 2 — NEW APIs THAT WILL EVENTUALLY BE REQUIRED

**Status: PLANNED — NOT IMPLEMENTED.** Nothing below exists in the backend.
These are documented so Stage 3–5 implement against an agreed contract.

### Device management — **IMPLEMENTED — STAGE 5** (see DEVICE_MANAGEMENT.md)

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| GET | `/api/v1/mobile/devices?limit≤500&offset` | developer | Paginated registry; SAFE fields only; response carries `stale_after_minutes` + `max_active_devices` (single source of truth) |
| GET | `/api/v1/mobile/devices/{device_id}` | developer | Detail + usernames of active bound sessions (no tokens) |
| POST | `/api/v1/mobile/devices/{device_id}/revoke` | developer | Sets `revoked`/`revoked_at`/`revoked_by`, **deletes all bound `auth_sessions`** (bearer tokens die on next use), audits `DEVICE_REVOKED`; 409 if already revoked |
| POST | `/api/v1/mobile/devices/heartbeat` | Bearer | Updates `last_seen_at`/`last_ip`/`app_version`; device identified FROM THE SESSION (spoof-proof); revoked devices get 403 before the handler; no audit rows (last_seen is the record) |

Semantics: `status ∈ {active, revoked}` is server-authoritative;
ONLINE/STALE is derived from `last_seen_at ≤ MOBILE_DEVICE_STALE_MINUTES`
(default 2 min, UTC timestamps). **401** = user session invalid (keep
pairing → Login); **403 "Device revoked"** = device disabled (clear token →
revoked screen → explicit re-pair with a FRESH installation identity — a
revoked `device_id` can never pair again). Device limit
`MOBILE_MAX_ACTIVE_DEVICES` (0 = unlimited; only ACTIVE devices count) is
enforced server-side at pairing.

### Mobile authentication — **IMPLEMENTED — STAGE 4**

Full flow documented in [AUTHENTICATION.md](AUTHENTICATION.md).

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| POST | `/api/v1/mobile/auth/login` | none (rate limited, shared web limiter) | Login for an already-paired device → `{authenticated, access_token, token_type:"Bearer", expires_at, user}`. Password path (Argon2) and 5/60 s limiter are the SAME as web; device must be an active paired `MobileDevice` (else 403). |
| POST | `/api/v1/mobile/auth/manual-login` | none (rate limited, shared web limiter) | Manual/**unpaired** workstation login (Stage 4-R): body `{username, password, platform?, app_version?}` — no `device_id`. Same response shape as `/auth/login`; creates a device-**unbound** session (no `MobileDevice` row required or created); audits `MOBILE_MANUAL_LOGIN_SUCCESS` / `MOBILE_MANUAL_LOGIN_FAILED`. |
| POST | `/api/v1/mobile/auth/logout` | Bearer | Revokes the caller's session (deleted from `auth_sessions`); audits `MOBILE_LOGOUT`; device stays paired. |
| GET | `/auth/me` | cookie **or** Bearer | Authoritative user + role. Priority: cookie first, then `Authorization: Bearer` (deterministic; malformed header → 401). |

Transport rules: the web keeps cookie-only responses (no token in body);
mobile receives the opaque token ONLY in the login response. Sessions for
both transports live in the same `auth_sessions` table (mobile rows carry
the additive nullable `device_id` column; only SHA-256 hashes stored;
24 h TTL unchanged). 401 = session invalid (clear token, keep pairing).

### Pairing & device registration — **IMPLEMENTED — STAGE 3**

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| POST | `/api/v1/mobile/pairing/create` | session (any active user) | Create a short-lived (default 5 min, `MOBILE_PAIRING_TTL_MINUTES`), one-time-use pairing session → `{pairing_id, host, port, token, expires_at, expires_in, protocol_version, qr_payload}`. **The raw `token`/`qr_payload` are returned HERE ONLY** so the web App Configuration page can render the QR — never from any GET, never in audit logs (only SHA-256 hash stored). |
| POST | `/api/v1/mobile/pairing/complete` | none (the one-time pairing token IS the bootstrap authorization; per-IP rate limit) | Validate + atomically consume the pairing session (`UPDATE … WHERE status='pending'` CAS + in-process lock) and create/update the `MobileDevice` → `{status:"paired", device_id, server:{host,port}, protocol_version}`. **Issues no credentials** (Stage 4). Invalid/expired/used/revoked tokens all return the generic `400 {"detail":"Pairing rejected."}`. |

QR payload (JSON, UTF-8, encoded by the web page): `{type:"PILSS_PAIRING", protocol_version:1, host, port, pairing_id, pairing_token, expires_at}` — contains ONLY the pairing bootstrap; no credentials, no session tokens, no DB info.

Backend models (tables created automatically by `Base.metadata.create_all` on PostgreSQL and the SQLite fallback — the project has no separate migration system for new tables):
`MobilePairingSession` (pairing_id, token_hash, status pending/used/expired/revoked/failed, expires_at, consumed_at, consumed_by_device_id, failure_reason) and `MobileDevice` (device_id unique, platform, app_version, status active/revoked, paired_at, last_seen_at, metadata_json).

Web App Configuration page (renders the QR): `frontend/src/app/app-config/page.tsx` — authenticated via the existing web session (`/auth/me`), QR generated dynamically with `qrcode.react`.

Tests: `backend/tests/test_mobile_pairing.py` (20 cases incl. concurrent-consumption single-winner and token-secrecy in audit logs).

### Mobile health — **IMPLEMENTED — STAGE 2**

| Method | Endpoint | Auth | Purpose |
|---|---|---|---|
| GET | `/api/v1/mobile/health` | none (by design in Stage 2) | Stateless LAN reachability probe → `{"service":"PILSS","status":"online","version":"0.1.0","protocol_version":1}` — exactly these fields, nothing else (no config/paths/DB info). Stateless, safe for any number of concurrent clients. Backend: `backend/app/main.py` (`PILSS_PROTOCOL_VERSION = 1`); tests: `backend/tests/test_mobile_health.py` |

Also implemented in Stage 2 (backend configuration, not an endpoint):
`BACKEND_HOST` / `BACKEND_PORT` settings (defaults `0.0.0.0` / `8000`)
consumed by `backend/run.py`; `backend/tests/test_mobile_health.py` covers
defaults, env overrides, and malformed-value fail-fast.

### Device management (Stage 5)

| Method | Planned endpoint | Auth | Purpose |
|---|---|---|---|
| GET | `/api/v1/mobile/devices` | session (developer) | List paired devices, last-seen, status |
| DELETE | `/api/v1/mobile/devices/{id}` | session (developer) | Revoke device (kills its sessions) |
| GET | `/api/v1/mobile/devices/mine` | session (device owner) | User's own devices; allow self-revocation |

### Session-backed device state (Stage 5/6)

| Method | Planned endpoint | Auth | Purpose |
|---|---|---|---|
| POST | `/api/v1/mobile/session/heartbeat` | session | Update device `last_seen_at`; server can reap stale devices |

### Backend hardening that these stages must include (tracked, not implemented)

1. `get_current_user` accepting `Authorization: Bearer` in addition to the
   cookie (Stage 4, additive).
2. Authentication dependency applied to domain routers `/api/v1/*` (Stage 4/7
   — **order matters**: mobile and web must both be migrated deliberately).
3. WebSocket handshake authentication + per-session authorization (Stage 6).
4. Configurable limits: max devices per user, max WS clients per session,
   DB pool sizes, rate-limit windows (Stage 5/6) — all via `Settings`, never
   hardcoded.

---

## Part 4 — Realtime transport (WebSocket) — **IMPLEMENTED — STAGE 6**

`WS /ws/session/{session_id}` (endpoint in `backend/app/main.py`; registry
`backend/src/visualization/ws_manager.py`).

### Handshake authentication
- Priority (same session model as REST): `pilss_session` cookie (browser
  frontend — unchanged) then `Authorization: Bearer <token>` (mobile).
  Tokens are NEVER accepted in query parameters, never logged, and never
  stored in the connection registry (identity metadata only).
- Close codes: **4401** unauthorized/expired/disabled, **4403** forbidden,
  **4404** unknown session, **4407** device revoked.
- Authorization: the session must EXIST; any authenticated active user may
  subscribe (the current PILSS model has no per-session ownership —
  role-scoped session restrictions are a Stage 7+ concern, documented).
- Device revocation: the revoke endpoint closes that device's live
  connections (code 4407); revoked devices can never complete a new
  handshake (check runs on every handshake).
- Keepalive: protocol-level ping/pong via uvicorn `ws_ping_interval` /
  `ws_ping_timeout` (defaults 20s/20s, configurable via Settings); client
  text pings are still echoed (`heartbeat: <data>`) for web compatibility.

### Event contract (actual emitted set — verified in source)

Envelope (unchanged for web compatibility): `{"event": "<TYPE>", "data": {...}}`.

| Event | Emitted when | `data` payload |
|---|---|---|
| `SHOT_DETECTED` | new SessionPoint recorded | ShotResponse (full backend shape; mobile parses tolerantly) |
| `SHOT_UPDATED` | shot recalculated/validated | ShotResponse |
| `BASELINE_UPLOADED` | baseline uploaded | `{image_id, file_path}` |
| `SHOTS_CLEARED` | session shots deleted | `{}` |
| `ROUND_STARTED` | round started with fresh baseline | `{file_path}` |
| `SESSION_CLOSED` | session closed | `{session_id}` |

The web-only legacy handlers `CANDIDATES_DETECTED` / `FRAME_UPDATED` are
stale (nothing emits them) — mobile deliberately does not implement them.
No event ids/sequences exist in the protocol; therefore deduplication is
id-based (shots upsert by id) and **full REST resync after every reconnect
is the reconciliation strategy** (WS = notify-only, REST = truth).
Documented limitation: an event delivered *during* a resync window is
superseded by the authoritative REST state.

### Manager behavior (single-process, by design)
- Concurrent per-connection delivery with `WS_SEND_TIMEOUT_SECONDS`
  (default **5s**): a stalled client times out, is removed, healthy
  clients are unaffected — one slow device can never block 20+ others
  (unit-tested with 25 clients).
- Failed/stale connections are removed on first failed send; uvicorn's
  ping timeout reaps silent peers.
- In-memory registry → the backend must run as ONE uvicorn worker; a
  horizontally scaled deployment would require a shared broker
  (explicitly NOT introduced; the workstation/LAN deployment is
  single-process by design).

### REST reads consumed by mobile (existing + additive)
- `GET /api/v1/sessions?limit≤200&offset` — **additive Stage 8** session
  history list, ordered `created_at` desc (newest first); read-only
- `GET /api/v1/sessions/active/all` — active sessions list (existing)
- `GET /api/v1/sessions/{session_id}` — **additive Stage 6** single-session read
- `GET /api/v1/sessions/{session_id}/shots?limit≤500&offset` — ordered by
  `shot_number` asc; omitting both params returns the FULL list (existing
  web behavior unchanged)
- `GET /api/v1/sessions/{session_id}/statistics` (existing)

Tests: `backend/tests/test_mobile_realtime.py` (12 cases: handshake auth,
close codes, echo, multi-client delivery, concurrent broadcast, slow/failed
client cleanup, 25-client scale, per-device close) and
`Mobile-App/app/src/test/.../SessionRepositoryTest.kt` (event parsing,
backoff ladder, idempotent upsert, REST resync reconciliation).
