# PILSS Mobile — Stage 0 Repository Audit

Audit performed on branch `Nareen/app` at commit `df8c780` (2026-10-02).
Stage 0 made **no code or behavior changes** — documentation only, plus a
`.gitignore` exception so this directory is versioned (see §1.3).

## 1. Git state

### 1.1 Branch / remotes
- Current branch: **`Nareen/app`** (capital N; the stage brief's
  `nareen/app` refers to the same branch — Windows is case-insensitive
  locally, and the repo's own convention is capitalized, e.g.
  `Nareen/WithLoginSys`).
- Starting commit: `df8c780` — "feat: add login system, auth security, and
  PostgreSQL-native config for PILSS".
- Remotes: `origin` = https://github.com/Joel-GJA/PILSS.git (primary),
  `jiten` = https://github.com/P-Jiten-2005/Precision-Impact-Localization-and-Scoring-System.
- **No `origin/Nareen/app` upstream existed** before Stage 0; the first push
  creates it.

### 1.2 Working tree
- One pre-existing modification: `AprilTagProvider/apriltag` (embedded git
  repository, no `.gitmodules` mapping) has untracked content. **Preserved
  untouched** and excluded from the Stage 0 commit.
- No staged changes; no other modifications.

### 1.3 `.gitignore` markdown rule (only metadata change made)
- Root `.gitignore` line 4 is `*.md` (with `!README.md`). Any new `docs/**`
  markdown would be silently untracked. Added `!docs/**/*.md` so the mobile
  documentation is versionable. No other ignore rules touched; existing
  tracked `.md` files (README.md, docs/superpowers/*, frontend/README.md)
  are unaffected.

## 2. Project structure

| Path | Role |
|---|---|
| `backend/app/` | FastAPI application (main.py, routers, security, models, schemas, core config/db) |
| `backend/src/` | CV pipeline: calibration, differencing, geometry_engine (+detectors), localization, registration, scoring, target_definition, transformation, visualization (ws_manager), evaluation |
| `backend/tests/` | 28 pytest files (API, auth, DB config/fallback, CV, scoring, migrations) |
| `backend/configs/targets` | Target definitions |
| `frontend/` | Next.js 16 web client |
| `AprilTagProvider/` | AprilTag C library + build (embedded repo) |
| `training/`, `data/`, `uploads/` | Datasets, SQLite fallback DB, images (mostly gitignored) |
| `start_platform.py` | One-command launcher (venv + deps + backend:8000 + frontend:3000) |
| `docker-compose.yml` | PostgreSQL 16 on host port 5434 |
| `pilssVenv/` | Local Python venv (gitignored) |
| `mobile/` | **did not exist** — no conflict for the future Android project |

No existing mobile/PWA/Capacitor code anywhere in the repo.

## 3. Backend audit

- **Entry point:** `backend/run.py` → `uvicorn.run("app.main:app", host="",
  port=8000, reload=True)` — binds **all interfaces** on port 8000.
- **App:** title "GreyHounds Aim training", prefix `/api/v1`, 82 routes,
  OpenAPI at `/api/v1/openapi.json`.
- **Middleware:** custom `SecurityMiddleware` (CORS reflect for private-network
  origins, CSRF origin verification on unsafe methods, security headers).
  No auth middleware — auth is per-dependency.
- **Static:** `/static/uploads` serves the uploads dir.
- **Routers:** `auth` (`/auth/*`), `admin` (`/admin/*`, developer-only).
  Everything else lives inline in `main.py`.
- **Lifespan:** `create_all` on startup with automatic PostgreSQL→SQLite
  fallback; SQLite-only ad-hoc column migrations (PRAGMA + ALTER TABLE).
- **Database:** default `postgresql+asyncpg://postgres:postgres@localhost:5434/pilss_db`
  (docker-compose maps 5434→5432); fallback `sqlite+aiosqlite:///./data/target_analysis.db`;
  `mask_db_url()` keeps credentials out of logs.
- **Key architecture facts:**
  - CV pipeline is invoked from `main.py` endpoints (detect, baseline,
    fire, rounds); results are persisted as `SessionPoint` rows.
  - Many routes are registered twice: `/api/v1/...` and legacy `/api/...`.
  - `backend/app/services/apriltag_service.py` logs "module not available"
    when the (optional) apriltag C module is absent — pre-existing, harmless.

- **⚠ Main security-relevant finding:** domain endpoints (sessions, shots,
  statistics, units, shooters, camera, exports, targets) have **no
  authentication dependency** — they take only `Depends(get_db)`. Only
  `/auth/me` and the `/admin` router verify sessions. See SECURITY.md §3.

## 4. Authentication audit (flow trace)

```
LOGIN   POST /auth/login
        → rate limit check (in-memory 5/60s per ip+username; off in tests)
        → Argon2 verify (account must be is_active)
        → AuthSession created (token_urlsafe(32); SHA-256 hash stored; 24h TTL)
        → audit LOGIN_SUCCESS / LOGIN_FAILURE
        → HttpOnly cookie pilss_session (SameSite=Lax, Secure=False, path=/)
/me     GET /auth/me → cookie → hash → auth_sessions lookup
        → expiry check (delete row if expired)
        → user active check (delete session if disabled)
        → last_used_at / last_active_at updated
LOGOUT  POST /auth/logout → session row deleted, cookie cleared, audit LOGOUT
SIGNUP  POST /auth/signup → AccountRequest(pending) → developer approves via
        /admin/account-requests/{id}/approve → User created (roles:
        shooter/instructor/technician; developer is invite-only)
```

- Password hashing: **Argon2**.
- Token mechanism: **opaque random token, hashed at rest** (no JWT).
- Expiration: fixed 24 h, no refresh flow (re-login renews).
- Transport: cookie-only today; the token is never in the response body.
  Mobile Stage 4 will add `Authorization: Bearer` acceptance (additive).
- CSRF: origin-verification middleware (unsafe methods with untrusted Origin
  are blocked). Native clients send no Origin → unaffected, but this also
  means the middleware is not a defense for non-browser clients.
- Rate limiting: login only, in-memory per process, reset on restart.
- Audit: `audit_logs` table, actions listed in SECURITY.md §2.
- Account status: disabled users fail login; their sessions die on next use.
- Developer bootstrap: `python -m app.cli create-developer` (+ env vars).
- **No modification to auth was made in Stage 0.**

## 5. Database audit (SQLAlchemy models, `backend/app/models/models.py`)

| Model | Table | Purpose / notable fields |
|---|---|---|
| User | users | id, username (unique), password_hash, role (CHECK constraint), is_active, last_active_at |
| AuthSession | auth_sessions | user_id FK, token_hash (unique, indexed), expires_at, user_agent, ip_address, last_used_at |
| AccountRequest | account_requests | username, requested_role, status (pending/approved/rejected), partial-unique index on pending usernames |
| AuditLog | audit_logs | action (indexed), username, detail, ip_address, user_agent |
| Session | sessions | name, status (active/completed/paused), target_type, bullet_caliber, unit_number, session_date, target_count |
| Image | images | session FK, image_type (baseline/capture), file_path, metadata_json |
| SessionPoint | session_points | session FK, shooter FK (SET NULL), lane, shot_number, x/y_calibrated, score, decimal_score, zone_name, is_valid |
| UnitShooter | unit_shooters | unit_number, shooter_id (unique), name, rank, status, weapon, avatar_url |
| ShooterSessionRecord | shooter_session_records | shooter FK (RESTRICT), session FK, session_date, grouping/application/moving/snap/total scores |
| LaneAssignment | lane_assignments | session FK, lane, target_id, shooter_id |
| LaneCameraMapping | lane_camera_mappings | lane_id (unique), camera_source |

**No mobile-specific models exist.** Planned (documented in ARCHITECTURE.md
§8, not created): `MobileDevice`, `MobilePairingSession`.

## 6. WebSocket audit

- Endpoint: `WS /ws/session/{session_id}` (`main.py:1322`).
- Manager: `backend/src/visualization/ws_manager.py` — dict
  `session_id → list[WebSocket]`; `connect` accepts and appends;
  `broadcast_to_session` iterates connections and `await`s `send_json`
  sequentially, collecting failed connections for removal.
- Server loop echoes client text pings (`heartbeat: {data}`); **no
  server-initiated keepalive**; dead peers are only reaped when a send fails.
- **No authentication** on the handshake; not covered by the HTTP middleware.
- Events emitted (verified broadcast sites): `SHOT_DETECTED` (detect, fire,
  end-round, before_fire paths), `SHOT_UPDATED` (recalculate),
  `BASELINE_UPLOADED` (baseline upload paths), `SHOTS_CLEARED`,
  `ROUND_STARTED` (start-round), `SESSION_CLOSED` (close).
- The web client additionally listens for `CANDIDATES_DETECTED` and
  `FRAME_UPDATED`, which the backend never emits; it ignores `ROUND_STARTED`
  and `SESSION_CLOSED`. (Pre-existing discrepancies.)
- 20+ client safety: functional (per-session lists, stale cleanup), but
  broadcast is sequential without send timeouts — one slow/stuck client can
  delay a broadcast round; acceptable at shot-event rates, hardening planned
  in Stage 6 (timeouts + concurrent sends + optional per-client queues).
  In-memory manager also constrains the backend to a **single uvicorn
  process** (multi-worker would split WS clients across processes and break
  broadcast).

## 7. Frontend audit (Next.js 16.2.7 / React 19 / Zustand 5 / Tailwind 4)

- Routes: `/` (3,811-line dashboard monolith), `/login`, `/signup` (pending
  approval flow).
- Auth: cookie-based via `src/lib/auth.ts` (`apiFetch` with
  `credentials: "include"`); Zustand store holds user/auth state; restored
  via `fetchMe()` on mount; **no global 401 interceptor**.
- API base: `src/config.ts` derives `BACKEND_URL`/`WS_URL` from
  `window.location.hostname` + port 8000 (env-written by `start_platform.py`);
  `UnitAnalyticsView.tsx` bypasses this with its own hardcoded fallback —
  noted as a pattern not to copy.
- WebSocket: single connection to `/ws/session/{id}` with fixed 5 s retry;
  handles the 6 real events minus `ROUND_STARTED`/`SESSION_CLOSED`.
- Roles: `userRole` view selector locked to `user.role` (developer may switch
  views); component swap: developer→`AdminPanel`, shooter→`ShooterDashboard`,
  instructor→`InstructorDashboard`, else `TechnicianDashboard`. Views present:
  UnitAnalyticsView, ShooterProfileView, LiveTargetView, CameraFeed, ShotTable,
  StatsPanel, OverviewCards, ConnectionStatus, ImportCsvModal,
  ExportSessionModal, TargetPreview, MobileActionButtons.
- No PWA/service worker/Capacitor — responsive Tailwind only.
- Dependencies: `node_modules` present; npm lock file present.
- `CameraFeed.tsx` references `/api/v1/camera/tag_stream`, which does not
  exist backend-side (real MJPEG stream is `/api/v1/camera/stream`) —
  pre-existing stale reference.

## 8. Network / LAN audit

- Backend: `host=""` → all interfaces, port 8000 (hardcoded in `run.py`;
  configurable only by editing code — Stage 2 should expose it via env).
- Frontend: `npm run dev -- --webpack -H 0.0.0.0` on port 3000.
- `start_platform.py`: installs deps, detects primary LAN IP (prefers
  192.168.x, skips loopback), rewrites `frontend/.env`
  (`NEXT_PUBLIC_BACKEND_URL=http://IP:8000`, `NEXT_PUBLIC_WS_URL=ws://IP:8000`),
  starts backend then frontend, prints LAN URLs. Android devices on the same
  Wi-Fi can already reach FastAPI — **subject to Windows Firewall**, which is
  undocumented (Stage 2 must add the runbook: inbound 8000/3000 rules).
- CORS: `CORS_ORIGINS` defaults to the explicit local development origins
  (`http://localhost:3000`, `http://127.0.0.1:3000`). The middleware trusts
  same-host and explicitly listed origins, plus private-network origins only
  outside `APP_ENV=production`; `"*"` is never trusted and fails production
  startup (Stage 4-W).
- No TLS anywhere; plain HTTP on the LAN (documented decision,
  SECURITY.md §4).

## 9. 20+ device capacity assessment

| Area | Finding | Risk | Stage |
|---|---|---|---|
| REST (async FastAPI) | Fine at this scale | low | — |
| DB pool | async engine defaults (pool 5, overflow 10); read-mostly load OK | low | 6: make configurable |
| WS broadcast | sequential awaits, no timeout | medium | 6: timeouts + concurrent sends |
| WS process model | in-memory manager → single-process requirement | medium | 6: document/enforce |
| Auth sessions | DB-backed, scales | low | — |
| Rate limiter | in-memory per process | low (single process) | — |
| Shot lists | no pagination; large sessions × 20 clients = heavy payloads | medium | 6: evaluate pagination |
| Images | baseline/captions fetched per device | low (LAN) | — |
| Keepalive | no server-side WS ping → zombie sockets linger until send fails | medium | 6: periodic ping |

No artificial 20-client limit exists anywhere; all future limits become
configurable `Settings` values.

## 10. Tests & health checks (run in Stage 0)

Environment: project venv (`pilssVenv`), pytest installed into it (pytest,
pytest-asyncio, httpx were missing — installed, venv-only change).

- **Backend suite:** `pytest backend/tests` → 2 collection errors
  (pre-existing, see below) → rerun excluding those two files:
  **95 passed, 0 failed** in 18.6 s.
  - Pre-existing failure 1: `test_rectified_zones.py` — module-level
    `CoordinateTransformer(...)` raises
    `ValueError: setting an array element with a sequence` (numpy
    inhomogeneous shape) at import/collection time. Unrelated to Stage 0.
  - Pre-existing failure 2: `test_upload_serving.py` —
    `ImportError: cannot import name 'serve_upload' from 'app.main'`
    (endpoint was refactored to a StaticFiles mount). Unrelated to Stage 0.
- **Backend import health:** `from app.main import app` with SQLite override
  → OK, 82 routes (AprilTag optional-module warning is pre-existing).
- **Frontend typecheck:** `npx tsc --noEmit` → exit 0, no errors.
- No test was skipped, hidden, or modified; the two broken files are
  documented as pre-existing and left untouched.

## 11. Stage 0 changes made

| Change | Type |
|---|---|
| `docs/mobile/README.md`, `ARCHITECTURE.md`, `API_CONTRACT.md`, `DEVICE_LIFECYCLE.md`, `SECURITY.md`, `ROADMAP.md`, `AUDIT.md` | new documentation |
| `.gitignore` — added `!docs/**/*.md` | minimal metadata (required to version the docs at all, given the global `*.md` rule) |

Nothing else: no backend, frontend, CV, scoring, auth, schema, or network
code was touched.
