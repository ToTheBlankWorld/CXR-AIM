# PILSS Mobile — Architecture

Status: **Stage 0 — architecture only, nothing here is implemented yet.**
Audience: all later mobile stages. Every claim about existing backend behavior
in this document was verified against the repository code on branch `Nareen/app`
(commit `df8c780`); see [AUDIT.md](AUDIT.md) for the evidence trail.

---

## 1. Product scope

TARIS Mobile is a native Android client for Target Alignment, Registration
& Impact Scoring (TARIS). It gives shooters, instructors, technicians and developers
role-appropriate access to live and historical range data from Android phones
and tablets over the local range Wi-Fi.

In scope: QR pairing with a workstation, login with existing PILSS accounts,
role-based dashboards, live shot/statistics viewing over WebSocket, session and
shooter browsing, connection state handling.

Out of scope (permanently): CV processing, YOLO inference, AprilTag detection,
authoritative score calculation, direct database access, backend filesystem
access, and any second implementation of backend business logic.

## 2. Runtime architecture

```
Android devices (1..N, design target 20+)
      |            |             |
      | REST       | WebSocket   | (future: pairing REST)
      v            v             v
+--------------------------------------------------+
|  PILSS laptop (single authoritative system)      |
|                                                  |
|  FastAPI (uvicorn, port 8000, all interfaces)    |
|   - /auth/*, /admin/*   (session-authenticated)  |
|   - /api/v1/* domain APIs (currently OPEN)*      |
|   - /ws/session/{id}    (currently unauth)*      |
|   - /static/uploads (images)                     |
|  SQLAlchemy async engine                         |
|   - PostgreSQL 16 (docker, host port 5434)       |
|   - automatic SQLite fallback (./data/*.db)      |
|  CV pipeline (backend/src: calibration,          |
|   detection, localization, scoring, camera)      |
|  Existing Next.js web frontend (port 3000)       |
+--------------------------------------------------+
              LAN Wi-Fi only (no Internet dependency)
```

\* = gap that a later stage must close before mobile ships; see
[SECURITY.md](SECURITY.md).

## 3. LAN-only architecture

The runtime system must work with **no internet connection**:

- No Firebase, Supabase, cloud auth, cloud DB, cloud storage, analytics SaaS,
  remote config, CDN, or internet-based discovery/authentication.
- GitHub is used only for version control during development.
- Android devices communicate with the laptop over local Wi-Fi, addressed by
  the laptop's LAN IP (currently auto-detected by `start_platform.py` and
  written to `frontend/.env`; Stage 2 formalizes this for mobile).
- All app dependencies (libraries, models, fonts) must be bundled in the APK —
  no runtime downloads.
- QR pairing encodes the workstation's LAN IP + port, so no DNS, mDNS or
  discovery service is strictly required (mDNS may be added later as a
  convenience, never as a dependency).

## 4. Mobile responsibilities

- Device pairing (scan QR) and workstation connection management.
- Login against the existing `/auth/login`; store the session token securely
  (Android Keystore-backed encrypted storage).
- Consume REST APIs and WebSocket events; render role-appropriate UI.
- Local, non-authoritative caching of recently viewed data (display only).
- Connection state machine (online / reconnecting / offline) with honest
  status indicators — the UI must never imply authority it does not have.

## 5. Backend responsibilities

- Authentication, authorization (RBAC), audit logging, rate limiting.
- All business logic: sessions, shots, statistics, units, shooters, exports.
- CV pipeline, camera control, calibration, scoring — unchanged.
- WebSocket broadcast to all subscribed clients.
- Device/pairing management (future stages: new endpoints + models, see
  [API_CONTRACT.md](API_CONTRACT.md)).

## 6. Authentication architecture

Current backend mechanism (verified, `backend/app/routers/auth.py`,
`backend/app/security/`):

- `POST /auth/login` verifies Argon2 password hash, creates an `AuthSession`
  row (random 256-bit URL-safe token, only its SHA-256 hash is stored), and
  sets the token as an **HttpOnly cookie** `pilss_session` (24 h TTL).
- `GET /auth/me` resolves the cookie to `UserResponse {id, username, role,
  is_active, last_active_at, created_at}`.
- `POST /auth/logout` deletes the session row and clears the cookie.
- Disabled accounts (`is_active=false`) fail login and their live sessions are
  invalidated on next use.

Mobile design decisions (for Stage 4):

1. **Reuse the same session table and endpoints.** No separate mobile user
   database, no new credential path.
2. **Token transport for native clients.** The login response currently
   returns the token *only* as a cookie. A native OkHttp client can keep a
   cookie jar, but an explicit `Authorization: Bearer <token>` acceptance in
   `get_current_user` (cookie first, bearer fallback) is cleaner, works with
   WebSocket handshakes, and keeps the web flow untouched. **Planned backend
   change — small, additive, in Stage 4.**
3. Sessions are revocable server-side (delete `AuthSession` row) — this is how
   logout, device revocation, and account deactivation will work for mobile.
4. Rate limiting (5 failures / 60 s per IP+username, in-memory) applies
   equally to mobile.

## 7. QR pairing architecture

Concept only in Stage 0 (implementation = Stage 3):

- The web frontend gets an **App Configuration** page that renders a
  short-lived QR code; the Android app's CONNECT screen scans it.
- QR payload (conceptual, versioned): `{v, type:"pilss_pair", host, port,
  pairing_id, pairing_token, expires_at}`.
- The QR **never** contains username, password, permanent tokens, refresh
  tokens, DB credentials, or app secrets. It only locates the workstation and
  authorizes *pairing* (not use).
- Pairing tokens will be cryptographically random, short-lived, one-time-use,
  server-validated and revocable. The device then performs a normal user login
  and registers itself as a `MobileDevice` (future model, §8).

## 8. Device management architecture

Future models (documented only — **do not exist yet**):

```
MobileDevice
  id (uuid PK)
  pairing_id, label, platform, app_version
  user_id FK -> users.id            (owner at registration time)
  device_secret_hash                (proof-of-possession, stored hashed)
  status                            (active | revoked)
  created_at, last_seen_at, revoked_at

MobilePairingSession
  id (uuid PK)
  pairing_token_hash                (short-lived, one-time-use)
  created_by FK -> users.id
  expires_at, used_at, used_by_device_id FK -> MobileDevice.id
```

Rules: a device must be paired *and* authenticated before it can call domain
APIs (enforced server-side); revocation deletes/blocks the device and its
sessions; limits (max devices per user, max devices total) are configurable
settings, not hardcoded.

## 9. REST architecture

- Base URL: `http://<workstation-lan-ip>:8000`, API prefix `/api/v1`
  (several legacy endpoints also exist unversioned under `/api/...` — both are
  live; see the exact list in [API_CONTRACT.md](API_CONTRACT.md)).
- JSON bodies; Pydantic response models as documented in the contract.
- Images are served as static files under `/static/uploads/...` (paths are
  returned by APIs and must be prefixed with the base URL). The camera live
  view is an MJPEG stream at `GET /api/v1/camera/stream`
  (`multipart/x-mixed-replace`) — Android cannot render MJPEG natively; the
  mobile app will decode the multipart stream (or fall back to periodic
  single-frame polling) — a Stage 6 concern.
- Mobile uses Retrofit/OkHttp with Kotlin serialization; one shared client
  with the auth interceptor and a connection-state-aware error mapping layer.

## 10. WebSocket architecture

Current implementation (verified, `backend/src/visualization/ws_manager.py`):
`WS /ws/session/{session_id}`, in-memory dict of per-session connection
lists, JSON messages `{ "event": ..., "data": ... }`.

Events actually emitted by the backend today:

| Event | Emitted when | Payload (data) |
|---|---|---|
| `SHOT_DETECTED` | new SessionPoint recorded | ShotResponse object |
| `SHOT_UPDATED` | shot recalculated/validated | ShotResponse object |
| `BASELINE_UPLOADED` | baseline image uploaded | `{image_id, file_path}` |
| `SHOTS_CLEARED` | session shots deleted | `{}` |
| `ROUND_STARTED` | camera start-round with new baseline | `{file_path}` |
| `SESSION_CLOSED` | session closed | `{session_id}` |

(The web client also listens for `CANDIDATES_DETECTED` and `FRAME_UPDATED`,
but nothing in the backend emits them — vestigial handlers.)

Realtime implementation (Stage 6 — see API_CONTRACT.md Part 4):

- Handshake authenticates through the same session model as REST (web
  cookie first, mobile `Authorization: Bearer` header — never a query
  parameter); close codes 4401/4403/4404/4407 carry the failure vocabulary.
- Backend broadcast is concurrent with a per-connection send timeout
  (5 s): one slow client cannot block others; dead clients are reaped.
- Keepalive is protocol-level (uvicorn ws_ping_interval/timeout).
- Android: one WebSocket per active session, exponential backoff (1s→30s
  cap) with jitter, and full REST resync after every reconnect (WS is
  notify-only, REST is truth). Backgrounded apps suspend realtime.

## 11. Security boundary

- The backend is the only security boundary. Role-based UI on mobile is
  convenience only; every privileged action is re-authorized server-side.
- Mobile stores only non-authoritative data (auth token, cached views).
- Trust boundaries, threat model and mitigations: [SECURITY.md](SECURITY.md).
- Known gaps to close before mobile ships (tracked in ROADMAP stages):
  1. Domain APIs (`/api/v1/*`) and the WebSocket currently have **no
     authentication** (only `/auth/*` and `/admin/*` are protected).
  2. No device identity/pairing system yet.
  3. WS handshake unauthenticated; no per-connection authorization.

## 12. 20+ device architecture

Design target: 20+ (configurable) concurrent devices per workstation.

Current assessment (details in AUDIT.md §8):

- FastAPI/uvicorn is async — REST scaling is fine for this scale.
- **`ws_manager` broadcast is sequential** (`await` per connection, no send
  timeout): acceptable at 20 clients for the low event rates here (shots, not
  frames), but one stuck client can delay a broadcast; Stage 6 will add send
  timeouts and concurrent sends.
- **Single-process constraint:** `ws_manager` is in-memory, so the backend
  must run as ONE uvicorn process (multiple `--workers` would split WebSocket
  clients across processes and break broadcast). Never scale this app
  horizontally without replacing the WS hub with a broker — out of scope.
- Database: async engine with default pool (5 + overflow 10) is adequate for
  20 devices on read-mostly dashboards; pool sizes should become configurable
  settings.
- No pagination on shots lists — large sessions × 20 devices = heavy payloads;
  server-side pagination may be added if needed (backend change, Stage 6).
- All limits (max devices, max connections per session, rate limits, pool
  sizes) must be configurable `Settings` entries, never hardcoded "20".

## 13. Failure / reconnection strategy

| Failure | Detection | Mobile behavior |
|---|---|---|
| Wi-Fi loss / drop | OkHttp/WS failures, ConnectivityManager | Enter RECONNECTING state, UI banner, exponential backoff (1s→30s, jittered); REST truth resync on reconnect |
| Backend restart | WS close + connection refused | Same as Wi-Fi loss; on recovery, re-login only if 401 (sessions survive restart in DB) |
| Session expired/revoked | 401 from REST or WS handshake rejection | Clear local token, return to login (device pairing is retained) |
| Pairing server-side revoked | 401/403 with device-revoked semantics | Wipe device binding, return to CONNECT screen |
| Shot event missed while offline | gap on reconnect | Full resync: fetch shots + statistics for subscribed session |

Principle: **WebSocket = notification, REST = truth.** The mobile client never
accumulates authoritative state locally.

## 14. Proposed Android architecture

Stack (proposed, not implemented): Kotlin, Jetpack Compose, Material 3,
Coroutines + StateFlow, ViewModel, Navigation Compose, Retrofit/OkHttp,
kotlinx-serialization, OkHttp WebSocket, Android Keystore + EncryptedFile /
DataStore for secure local storage, CameraX + ML Kit Barcode for QR scanning.

Layering:

- **UI (Compose)** — stateless composables driven by StateFlows; theme,
  design system, animations isolated under `ui/`.
- **ViewModel per screen** — survives rotation, exposes `StateFlow<UiState>`.
- **Domain** — use cases per feature (auth, pairing, dashboard, per-role).
- **Data** — Retrofit services + DTOs, repositories as single source of UI
  truth, secure local storage (Keystore-wrapped).
- **Core** — network client, connectivity monitor, WebSocket manager,
  security utilities.

## 15. Proposed project structure

```
mobile/
  app/                      # Android application module (Entry, DI, nav host)
  core/
    network/                # OkHttp/Retrofit wiring, base URL provider
    security/               # Keystore-backed token storage, crypto helpers
    connectivity/           # LAN reachability, connection state machine
    websocket/              # WS client, reconnect/backoff, event parsing
  data/
    api/                    # Retrofit interfaces (auth, sessions, units, ...)
    dto/                    # kotlinx-serialization models mirroring backend
    local/                  # DataStore / encrypted caches (non-authoritative)
    repository/             # Repository implementations
  domain/
    auth/  pairing/  dashboard/
    shooter/  instructor/  technician/  admin/
  ui/
    theme/                  # PILSS military-command-terminal design system
    components/             # shared composables (stat cards, charts, status)
    animations/             # motion specs, transitions
    screens/                # feature screens per role
  navigation/               # Navigation Compose graph, role-based routing
```

This is the documented target; Stage 1 creates the Gradle skeleton from it.

## 16. Role-based navigation — **IMPLEMENTED (Stage 7)**

Authorization → navigation chain (each stage gates the next):

```
Pairing (device) → Authentication (session) → CurrentUser (/auth/me)
    → Role (4 backend values) → Capability set → Shell navigation
```

Android role checks are **navigation/UX only**; backend authorization is
the security boundary (developer endpoints remain `require_developer`,
revocation stays server-side).

Role/capability matrix (derived from actual backend capabilities; feature
depth deferred to Stages 8/9 is marked):

| Capability | shooter | instructor | technician | developer | unknown |
|---|---|---|---|---|---|
| Authenticated shell | ✓ | ✓ | ✓ | ✓ | ✓ (restricted) |
| Live session view | ✓ | ✓ | ✓ | ✓ | ✓ |
| Profile (/auth/me) | ✓ | ✓ | ✓ | ✓ | ✓ |
| Settings | ✓ | ✓ | ✓ | ✓ | ✗ |
| Device registry | ✗ | ✗ | ✗ | ✓ | ✗ |
| (Stage 9) role homes | shooter home | instructor home | technician home | developer home | restricted |
| Technician diagnostics (health/camera/config) | ✗ | ✗ | ✓ | ✗ | ✗ |
| Audit log view | ✗ | ✗ | ✗ | ✓ | ✗ |
| Session ownership rules | — deferred — (no ownership model exists; documented) | | | | |

Unknown/unresolvable roles get the restricted base set and can never gain
privileged capabilities client-side.

Actual backend roles (`backend/app/core/roles.py`): `shooter`, `instructor`,
`technician`, `developer` (developer is the admin-equivalent; there is no
"ADMIN" role). The authoritative role comes from `/auth/me`; mobile maps:

| Role | Mobile experience (planned) |
|---|---|
| `shooter` | My session: live target, my shots, my scores, my profile/history |
| `instructor` | Unit overview, live session monitoring, shooter profiles, analytics, import/export |
| `technician` | Camera/calibration status, session setup, target management, connection diagnostics |
| `developer` | Everything + user/account-request/audit management (mirrors `/admin/*`) |

Navigation graph is chosen at login from the authoritative role; a role change
or deactivation server-side invalidates the session and forces re-login.

## 17. UI design principles

Direction: military command terminal + premium modern mobile + PILSS technical
identity. Existing visual language to respect: midnight navy / dark slate /
electric blue / success green / white surfaces, technical typography, compact
instrumentation, clear status indicators.

Principles: native mobile patterns (not a scaled-down web dashboard); smooth
screen transitions and spring motion; animated statistics and charts; skeleton
loading; polished connection states; QR scan animation; purposeful haptics.
Implementation is Stage 10 — nothing in earlier stages should block it.

## 18. Stage roadmap

See [ROADMAP.md](ROADMAP.md) for the full 0–12 stage plan with entry/exit
criteria. Stage boundaries: no stage starts before the previous one's exit
criteria are met and committed.
