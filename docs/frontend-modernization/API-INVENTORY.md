# TARIS Frontend — API Inventory

Verified on 2026-10-16 against commit `ade6f1b` (working tree). Two independent methods were used:

1. **Static trace** — every `fetch(` call site in `frontend/src/**` was enumerated and matched against backend route registrations (`backend/app/main.py`, `backend/app/routers/*.py`).
2. **Runtime probe** — the FastAPI app was imported in-process and exercised through an ASGI transport against a **temporary SQLite database** (created under `%TEMP%` for this audit; no user/production data touched). Results are quoted verbatim in §4.

Backend route registration order and composition were additionally dumped from `app.router.routes` (88 top-level entries: 4 framework routes + static mount + 5 included sub-routers + 78 API routes including 1 WebSocket).

---

## 1. Backend endpoint inventory (verified)

### 1.1 `main.py` — 77 HTTP registrations + 1 WebSocket

**Auth column: NONE for every route in `main.py`** — no handler declares `get_current_user`/`require_developer`; the only dependency is `get_db`. This was also confirmed by live probe (an unauthenticated `GET /api/v1/pipeline/config` returned 200; see §4).

#### Sessions

| Method | Path | Handler (line) | Auth | Purpose |
|---|---|---|---|---|
| POST | `/api/v1/sessions` | `create_session` (442) | none | Create session (marks previous active completed) |
| GET | `/api/v1/sessions` | `list_sessions` (718) | none | Paginated session history (limit ≤ 200, newest first) |
| GET | `/api/v1/sessions/{session_id}` | `get_session_detail` (738) | none | Single-session read |
| GET | `/api/v1/sessions/active` | `get_active_session` (748) | none | Active session (+ optional `unit_number`) — **unreachable, see §4** |
| GET | `/api/v1/sessions/active/all` | `get_all_active_sessions` (760) | none | All active sessions |
| POST | `/api/v1/sessions/setup` + `/api/sessions` | `create_session_new` (2277–2278) | none | Wizard create (camelCase body), status `setup` |
| POST | `/api/v1/sessions/{id}/start` + `/api/...` alias | `start_session_endpoint` (2517–2518) | none | Start (requires ≥1 lane assignment) |
| POST | `/api/v1/sessions/{id}/close` + alias | `close_session_endpoint` (2545–2546) | none | Complete session; broadcasts `SESSION_CLOSED` |
| GET | `/api/v1/sessions/{id}/statistics` | `get_session_statistics` (1357) | none | Shot count, last shot, camera status |
| GET | `/api/v1/sessions/{id}/projected-zones` | `get_projected_zones` (771) | none | Scoring zones projected to baseline pixels |
| GET/POST | `/api/v1/sessions/{id}/calibration-adjustments` | (825/831) | none | File-backed shift/scale offsets (+debug regen) |
| GET | `/api/v1/sessions/{id}/baseline` | `get_session_baseline` (879) | none | Baseline image metadata (URL → `/static/uploads/...`) |
| POST | `/api/v1/sessions/{id}/baseline` | `upload_baseline` (904) | none | Upload baseline (auto-rotate if landscape); broadcasts `BASELINE_UPLOADED` |
| POST | `/api/v1/sessions/{id}/detect` | `run_detection` (1162) | none | Detection pass (optional file upload) |
| GET | `/api/v1/sessions/{id}/shots` | (1198) | none | Shots ordered by `shot_number` (limit ≤ 500) |
| DELETE | `/api/v1/sessions/{id}/shots` | `clear_session_shots` (1385) | none | Delete all shots; broadcasts `SHOTS_CLEARED` |
| GET/POST | `/api/v1/sessions/{id}/lane-assignments` + alias | (2441–2442 / 2471–2472) | none | Lane→shooter assignments |
| GET | `/api/v1/sessions/{id}/export-csv` + alias | (3271–3272) | none | Marks-sheet CSV stream |
| GET | `/api/v1/sessions/{id}/export-telemetry` + alias | (3436–3437) | none | Telemetry CSV/JSON |
| POST | `/api/v1/sessions/import-csv` + alias | (3538–3539) | none | Import marks CSV (creates session/shooters/records) |
| DELETE | `/api/v1/sessions/{session_id}` | `delete_session` (1399) | none | Delete session + cascades |

#### Shots / targets / camera / units / analytics / config

| Method | Path | Handler (line) | Auth | Purpose |
|---|---|---|---|---|
| POST | `/api/v1/shots/detect` | (1131) | none | Multipart detect+record; broadcasts `SHOT_DETECTED` |
| GET | `/api/v1/shots/review` | (1240) | none | Flagged shots across sessions |
| PATCH | `/api/v1/shots/{shot_id}` + `.../recalculate` | (1269–1270) | none | Update/rescore; broadcasts `SHOT_UPDATED` |
| DELETE | `/api/v1/shots/{shot_id}` | (1337) | none | Delete shot; broadcasts `SHOT_DELETED` |
| GET/POST | `/api/v1/targets` | (474/500) | none | List/create target JSON (+base64 preview) |
| GET/DELETE | `/api/v1/targets/{target_id}` | (659/674) | none | Read/delete (10 builtin IDs protected from delete) |
| GET/POST | `/api/v1/config/ai-verifier` | (1416/1447) | none | Read/toggle AI verifier flag |
| GET | `/api/v1/mobile/health` | (1430) | none | LAN health probe (service/version/protocol) |
| POST | `/api/v1/camera/start`, `/stop`, `/zoom`, `/before_fire`, `/start-round`, `/end-round`, `/fire`, `/calibrate`, `/test-connection`, `/measure-distance` | (1523–1870) | none | Camera lifecycle + detection |
| GET | `/api/v1/camera/ping`, `/mappings`, `/mappings/{lane_id}`, `/stream` | (1542–2047) | none | Status/mappings/MJPEG |
| POST | `/api/v1/camera/mappings` | (1588) | none | Upsert lane mapping (validates connection first) |
| POST | `/api/v1/units/upload-csv` | (2054) | none | Unit roster CSV import |
| GET | `/api/v1/units/shooters` + `/api/units/shooters` + path forms | (2263–2270) | none | Unit roster |
| GET | `/api/v1/units/{unit}/personnel` + aliases | (2333–2334) | none | Personnel list (hardcoded fallback names for 1A/1B) |
| PATCH | `/api/v1/units/shooters/status` + path form | (2419–2431) | none | Shooter attendance status |
| POST | `/api/v1/units/seed` | (2574) | none | Idempotent demo seed (11 shooters + history) |
| GET | `/api/v1/units` | (2681) | none | Per-unit summary; **auto-seeds on first call if empty** |
| GET | `/api/v1/units/personnel` + `/{unit}/personnel` aliases | (2844–2851) | none | Personnel analytics |
| GET | `/api/v1/shooters/{id}/profile` + alias | (2982–2983) | none | Shooter profile (hardcoded profiles first, else DB) |
| WS | `/ws/session/{session_id}` | (1455) | **cookie or bearer** | Realtime session events; close codes 4401/4404/4407 |

Aliasing note: 17 stacked-decorator pairs register each handler at both `/api/...` and `/api/v1/...` (or both forms of a path); `POST /api/v1/units/seed`, `GET /api/v1/units`, and the mobile health route have no non-versioned twin.

### 1.2 Sub-routers

| Router | Prefix(es) | Routes | Auth |
|---|---|---|---|
| `auth.py` | `/auth` | POST `/signup` (25), POST `/login` (75, rate-limited), POST `/logout` (131), GET `/me` (155) | none except `/me` → user |
| `admin.py` | `/admin` | 12 routes: users list/get/register/patch/password/activate/deactivate/delete; account-requests list/approve/reject; audit-logs | **developer** — router-level `dependencies=[Depends(require_developer)]` (admin.py:23) |
| `mobile.py` | `/api/v1/mobile` | POST `pairing/create` (153, user), POST `pairing/complete` (204, none-by-design, rate-limited), POST `auth/login` (351, none, must be paired+active device), POST `auth/logout` (440, user), GET `devices` (504, developer), GET `devices/{id}` (536, developer), POST `devices/{id}/revoke` (563, developer), POST `devices/heartbeat` (614, user, device-bound) | mixed, as listed |
| `pipeline.py` | `/pipeline` **mounted at both `/api/v1` and root** | POST `run`, POST `calibrate`, GET `session_info`, GET/POST `config`, POST `scorecard/clear`, GET `blueprints`, GET `images`, POST `upload` | **none on all 9** (unused `Depends` import only) |

---

## 2. Frontend call-site inventory (every `fetch()` in `frontend/src`)

Status legend: ✅ backend route exists · ❌ no backend route / broken · ⚠️ exists but behavioral caveat.

### 2.1 `lib/auth.ts` (used by `/login`, `/signup`, dashboard auth-restore, `/app-config`)

| Call | Method + path | Status |
|---|---|---|
| `fetchMe()` | GET `/auth/me` | ✅ |
| `login()` | POST `/auth/login` | ✅ |
| `signup()` | POST `/auth/signup` | ✅ |
| `logout()` | POST `/auth/logout` | ✅ |

All four use `credentials: "include"` (cookie propagation correct). The non-versioned `/auth/*` paths match the backend router exactly.

### 2.2 `AdminPanel.tsx` (developer view)

| Call | Method + path | Status |
|---|---|---|
| Load users / requests / audit | GET `/admin/users`, `/admin/account-requests?status=pending`, `/admin/audit-logs?limit=100` | ✅ (developer-gated server-side) |
| Device registry | GET `/api/v1/mobile/devices?limit=500`, GET `/api/v1/mobile/devices/{id}` | ✅ |
| Generic mutations (helper, line 185) | POST/PATCH/DELETE `/admin/...` | ✅ |

### 2.3 `page.tsx` (dashboard — 30 call sites)

| Area | Call (line) | Method + path | Status |
|---|---|---|---|
| Roster | 455, 497, 1529 | GET `/api/v1/units/shooters?unit_number=` (fallback `/api/v1/units/{unit}/shooters`) | ✅ |
| Roster CSV | 486 | POST `/api/v1/units/upload-csv` (FormData) | ✅ |
| Review queue | 672 | GET `/api/v1/shots/review` | ✅ |
| Review actions | 684, 703 | PATCH `/api/v1/shots/{id}` | ✅ |
| Units | 778 | GET `/api/v1/units` | ✅ |
| Camera mappings | 861, 920 | GET / POST `/api/v1/camera/mappings` | ✅ |
| Camera test | 899 | POST `/api/v1/camera/test-connection?source=` | ✅ |
| Camera ping | 944 | GET `/api/v1/camera/ping` | ✅ |
| Close session | 968 | POST `/api/v1/sessions/{id}/close` | ✅ |
| Targets | 1022, 1035, 1677, 1713 | GET `/api/v1/targets`, GET `/api/v1/targets/{id}` | ✅ |
| AI verifier | 1070, 1983 | GET/POST `/api/v1/config/ai-verifier` | ✅ |
| **Session bootstrap** | **1084** | **GET `/api/v1/sessions/active`** | **❌ 404 — shadowed (§4)** |
| **Dashboard refresh** | **1119** | **GET `/api/v1/sessions/active`** | **❌ 404** |
| Session details | 1144, 1152, 1159 | GET `/api/v1/sessions/{id}/shots`, `/statistics`, `/baseline` | ✅ |
| Create session (legacy) | 1302 | POST `/api/v1/sessions` | ✅ |
| Create session (wizard) | 1360 | POST `/api/sessions` (alias) | ✅ |
| Wizard personnel | 1383, 1385 | GET `/api/v1/units/personnel?unit_number=` (fallback shooters) | ✅ |
| Shooter status | 1445, 1451 | PATCH `/api/v1/units/shooters/status?...` (fallback path form) | ✅ |
| Lane assignments | 1497 | POST `/api/sessions/{id}/lane-assignments` (alias) | ✅ |
| Start session | 1512 | POST `/api/sessions/{id}/start` (alias) | ✅ |
| **Post-start confirmation** | **1519** | **GET `/api/v1/sessions/active`** | **❌ 404** |
| Create target | 1669 | POST `/api/v1/targets` | ✅ |
| Delete target | 1708 | DELETE `/api/v1/targets/{id}` | ✅ |
| Baseline upload | 1745 | POST `/api/v1/sessions/{id}/baseline` | ✅ |
| Detect upload | 1783 | POST `/api/v1/sessions/{id}/detect` | ✅ |
| Camera stop | 1820 | POST `/api/v1/camera/stop` | ✅ |
| Camera start | 1836 | POST `/api/v1/camera/start?source=&width=&height=` | ✅ |
| Calibrate | 1862 | POST `/api/v1/camera/calibrate?session_id=&bypass_apriltag=` | ✅ |
| Before fire | 1888 | POST `/api/v1/camera/before_fire?session_id=` | ✅ |
| Zoom | 1915 | POST `/api/v1/camera/zoom?factor=` | ✅ |
| Fire (detect) | 1953 | POST `/api/v1/camera/fire?session_id=&shooter_id=&lane=` | ✅ |

### 2.4 Other components

| Component | Call (line) | Method + path | Status |
|---|---|---|---|
| `ExportSessionModal` | 31, 45, 59 | GET `/api/v1/sessions/{id}/export-csv`, `/export-telemetry?format=csv|json` | ✅ |
| `ImportCsvModal` | 149 | POST `/api/v1/sessions/import-csv` (FormData) | ✅ |
| `LiveTargetView` | 156 | DELETE `/api/v1/sessions/{id}/shots` | ✅ |
| `LiveTargetView` | 249, 265 | GET/POST `/api/v1/sessions/{id}/calibration-adjustments` | ✅ |
| `LiveTargetView` | 271, 292 | GET `/api/v1/sessions/{id}/projected-zones` | ✅ |
| `LiveTargetView` | 1021 | POST `/api/v1/camera/measure-distance?…` (canvas measure) | ⚠️ failure only `console.error` (line 1029-1031) — silent on error |
| `PairDeviceModal` | 104, 141, 206 | GET `/api/v1/mobile/devices?limit=200`, POST `/api/v1/mobile/pairing/create`, GET devices again | ✅ (developer context) |
| `ShooterProfileView` | 141 | GET `/api/v1/shooters/{id}/profile` (credentials include) | ⚠️ non-ok/error → **hardcoded fallback profile** (lines 146-151) |
| `ShotTable` | 138, 158 | PATCH `/api/v1/shots/{id}` (toggle validity / mark review) | ✅ |
| `UnitAnalyticsView` | 81, 102, 104 | GET `/api/v1/units`, `/api/v1/units/personnel?unit_number=` (fallback `/{unit}/personnel`) | ✅ |
| `/app-config` page | 51 (`apiFetch`) | POST `/api/v1/mobile/pairing/create`; `fetchMe()` for auth check | ✅ |
| `CameraFeed` (dead file) | 66, 94 | GET `/api/v1/camera/tag_debug`, GET `/api/v1/camera/tag_stream` | ❌ **no backend routes** |

### 2.5 WebSocket

`page.tsx:1204` — `new WebSocket(\`${WS_URL}/ws/session/${activeSessionId}\`)`. Matches backend `WS /ws/session/{session_id}` (cookie-authenticated in browsers). Reconnect after 5 s on close while the session stays active; cleans up handlers before close to avoid ghost reconnects.

### 2.6 Mobile app (Android, `Mobile-App/.../data/api/PilssApi.kt`)

All 18 declared endpoints resolve to backend routes **except** `POST api/v1/mobile/auth/manual-login` (PilssApi.kt:68 → `AuthRepository.kt:107`), which **does not exist** (probed 404). Consequences: the Android "unpaired/manual" login path cannot authenticate. `GET api/v1/sessions/active/all` (two segments) is *not* affected by the shadowing defect.

---

## 3. Summary of connectivity defects

| # | Defect | Evidence | Impact |
|---|---|---|---|
| 1 | `GET /api/v1/sessions/active` is shadowed by `GET /api/v1/sessions/{session_id}` (registered first) | Probe: `404 {"detail":"Session not found"}`; `main.py:738` before `:748`; Starlette first-match-wins confirmed in-process | Web dashboard cannot discover an active session on load/refresh or after starting a session; silent (frontend treats non-ok as "no session") |
| 2 | `POST /api/v1/mobile/auth/manual-login` missing | Probe: 404; used by Android `AuthRepository`/`PilssApi` | Android manual-login flow broken |
| 3 | `GET /api/v1/camera/tag_debug`, `/api/v1/camera/tag_stream` do not exist | No backend route; used by `CameraFeed.tsx` | Component is dead code today; would 404 if re-enabled |
| 4 | `pipeline.upload` joins raw `file.filename` into the upload dir (no sanitisation) | `pipeline.py:219-225` | Path-traversal/overwrite risk if pipeline router is exposed; router also has **no auth** |
| 5 | Silent failure paths on canvas measurement and several camera actions (log-only, no user feedback) | `LiveTargetView.tsx:1029`; dashboard `addLog` only | Poor error surfacing; drives UX modernization requirements |
| 6 | Hardcoded-data fallbacks presented as real data when API fails (profiles, unit analytics tiles) | `ShooterProfileView.tsx:146-151`, `UnitAnalyticsView.tsx:59,129-140,490-513` | Risk of fabricated metrics being read as authoritative |

Request/response assumptions that **match** (no defect found): cookie auth via `credentials: "include"` everywhere it matters; snake_case field names on session/shot payloads (e.g. `new_shots_count`, `shots_detected`, `current_frame_url` consumed at `page.tsx:1954-1967`); 422/401/404/409 error shapes handled by `lib/apiError.ts`; FormData uploads omit the JSON `Content-Type` correctly in the UI (helper spreads `options` after headers).

---

## 4. Runtime probe results (verbatim, temporary SQLite DB)

```
GET  /api/v1/sessions/active          -> 404 {"detail":"Session not found"}
GET  /api/v1/sessions/active/all      -> 200 []
GET  /api/v1/sessions/abc123          -> 404 {"detail":"Session not found"}   (parameterized control)
GET  /api/v1/pipeline/config          -> 200 {...}                            (no credentials supplied)
GET  /pipeline/config                 -> 200 {...}                            (duplicate mount reachable)
GET  /api/v1/mobile/health            -> 200 {"service":"PILSS","status":"online","version":"0.1.0","protocol_version":1}
POST /api/v1/mobile/auth/manual-login -> 404 {"detail":"Not Found"}
```

This establishes: (a) the shadowing defect is real at runtime, not a source-reading artifact; (b) the pipeline router is reachable unauthenticated at both mount points; (c) the mobile manual-login route is absent.

## 5. Backend endpoints with no web-frontend caller (verified negative results)

- `GET /api/v1/sessions/{id}` (used by Android), `GET /api/v1/sessions/active/all` (Android + tests), `DELETE /api/v1/sessions/{id}`, `POST /api/v1/shots/detect`, `PATCH .../recalculate` (web uses the plain alias), `POST /api/v1/camera/start-round`, `/end-round`, `GET /api/v1/camera/mappings/{lane_id}`, `POST /api/v1/units/seed`, `GET /admin/users/{user_id}` (web lists only), mobile pairing/auth/heartbeat endpoints (Android-only).
- The entire pipeline router (both mounts) has no frontend caller.
- Auth/admin/mobile devices/health have callers as listed in §2.

## 6. Mocked / hardcoded data reachable from the UI

| Item | Location | Reachability |
|---|---|---|
| Deterministic mock shot generator | `store/mockData.ts` (`ALLOW_DEV_MOCK_FALLBACK=false`, returns `[]`) | Inert; import sites unused |
| Mock shot builder | `OverviewCards.tsx:18-144` | Never called |
| Hardcoded shooter profiles (`4471`, `4472`, `4473`, `DEMO001` + synthetic) | `ShooterProfileView.tsx:58-126`, used at `146-151` | **Shown whenever the profile API fails** |
| Hardcoded unit list `["Delta-3","1B","1A","Demo Unit"]` + fabricated KPI/trend values | `UnitAnalyticsView.tsx:59,129-140,490-513` | Shown on API failure/empty |
| Inert demo roster in dashboard | `page.tsx:628-668` (`getUnitCandidates`) | Used by instructor roster seeding |
| Hardcoded "9.8 pts Last Shot", "top 10%", "2 days ago · Avg 3.1 sessions/week" strings | `InstructorDashboard.tsx:741`, `ShooterProfileView.tsx:617,753-755` | Static UI strings |

## 7. Security-relevant connectivity findings (no secrets included)

1. **Unauthenticated LAN API**: every `main.py` endpoint and all pipeline routes are callable without credentials (probe in §4). Only `/auth/me`, `/admin/*`, and mobile device management enforce identity. This is the single most important backend finding for the modernization plan — the future frontend must not be the only guard.
2. CSRF protection applies only when an `Origin` header is present (`security/middleware.py:81-84`); non-browser clients are unaffected. Safe for a LAN tool, but relevant for any future hosted deployment.
3. Cookie defaults: `Secure=false`, `SameSite=lax`, `HttpOnly=true` (`config.py:34-35`, `security/session.py:23-30`).
4. `pipeline.upload` unsanitised filename join (§3.4).
5. Route shadowing (§3.1) and duplicate mounts (§1.2) increase the risk of accidental contract breakage; both should be addressed before the UI layer is rewritten against them.
