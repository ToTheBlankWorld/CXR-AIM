# TARIS Frontend Modernization — Stage 0 Baseline Audit

**Audit date:** 2026-10-16
**Repository:** `D:\CXR-AIM-2` (TARIS — Target Alignment, Registration & Impact Scoring)
**Remote:** `origin` → `https://github.com/Joel-GJA/TARIS` (fetch + push; no credentials recorded in this document)
**Scope of this stage:** strictly read-only with respect to application behavior. The only files added are the five audit documents in `docs/frontend-modernization/`.

---

## 1. Repository state (verified at audit time)

| Item | Value |
|---|---|
| Current working directory | `D:\CXR-AIM-2` |
| Branch | `main` (tracking `origin/main`, up to date) |
| HEAD commit | `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b` — "Merge backendPipelineOverHaul" (JoelAndrews, Thu Oct 15 17:52:17 2026 +0530) |
| Remote configuration | `origin` = `https://github.com/Joel-GJA/TARIS` (fetch/push) |
| Working tree clean? | **No — pre-existing modification present** |
| Modified (unstaged) | `start_platform.py` (`git diff --stat`: 313 insertions, 106 deletions) |
| Staged files | none |
| Untracked (non-ignored) files | none at audit start |
| Ignored (relevant, not exhaustive) | `pilssVenv/`, `frontend/node_modules/`, `frontend/.next/`, `frontend/.env`, `backend/data/*.db*`, `backend/uploads/*`, `backend/debug/alignment/*`, `Mobile-App/{build,.gradle,...}` (see `.gitignore`) |

**Protection statement.** No reset, clean, stash, checkout, commit, push, or branch switch was performed. The pre-existing `start_platform.py` modification was left untouched. No application code, dependency manifest, lockfile, backend logic, database schema, or component was modified. No `.env` file content was read or printed.

**Pre-existing local change summary (`start_platform.py`).** The working-tree version differs substantially from HEAD: it replaces Docker-based PostgreSQL with a locally installed PostgreSQL bootstrap (port probing 5432/5434/5433, `pg_ctl`/`psql` discovery, database auto-create), keeps venv/dependency installation, writes `NEXT_PUBLIC_BACKEND_URL`/`NEXT_PUBLIC_WS_URL` into `frontend/.env`, launches the backend (`backend/run.py` on port 8000) and the frontend (`next dev --webpack -H 0.0.0.0`, port 3000), with a supervisory loop and Windows `taskkill` shutdown. This change is the user's work in progress and is treated as the current source of truth for the launcher only; nothing in it was modified.

**Line/route counts** below use `Get-Content … .Count` (includes blank lines). Earlier tooling that reported `main.py` as 3,408 lines undercounted blank lines; the accurate count is 3,737.

---

## 2. Repository structure (top level)

```
D:\CXR-AIM-2\
├── frontend\            Next.js web dashboard (see §3)
├── backend\             FastAPI + CV services (see §4)
├── Mobile-App\          Native Android app — Kotlin + Jetpack Compose 3 (separate deliverable)
├── AprilTagProvider\    (vendored AprilTag provider directory)
├── pilssVenv\           Python 3.12.10 virtualenv (gitignored)
├── docs\                Developer docs (mobile/, superpowers/, pipeline docs)
├── docker-compose.yml   PostgreSQL 16 container (port 5434) — kept, but the launcher no longer starts it
├── pytest.ini           pythonpath = backend .
├── requirements.txt     (identical to backend/requirements.txt)
├── start_platform.py    unified launcher (see §1 — uncommitted local modification)
├── START_TARIS.bat      Windows wrapper around start_platform.py (still checks for Docker — vestigial)
└── README.md            project overview, quick-start, camera calibration audit
```

---

## 3. Frontend architecture (verified)

| Aspect | Finding |
|---|---|
| Framework | Next.js **16.2.7** (App Router), React **19.2.4**, all pages client components |
| Language | TypeScript **5.x**, `strict: true`, `noEmit`, path alias `@/* → ./src/*` (`frontend/tsconfig.json`) |
| Build system | Next.js native build (Turbopack; `next build`). Dev script: `next dev --webpack` |
| Package manager | npm (lockfile `frontend/package-lock.json` present). Node v24.18.0 / npm 11.16.0 on this machine |
| Entry point | `frontend/src/app/layout.tsx` → renders `ThemeInit` + page tree; fonts self-hosted via `next/font` (Inter body, Lora display) |
| Routes | `/`, `/login`, `/signup`, `/app-config` (+ Next.js `/_not-found`). **No `middleware.ts`, no route groups, no dynamic segments** — verified by glob |
| Styling | Tailwind CSS **4** (`@tailwindcss/postcss`), single token authority `src/app/globals.css` (TARIS design system, dark-default + `.light` class): warm black/terracotta dark palette, navy light palette, semantic states, legacy-Tailwind-color remaps to tokens, `:focus-visible` outline |
| Typography | Lora (h1–h6 / `.font-serif`) + Inter (body); system mono for telemetry values |
| Theme | `src/lib/theme.ts` + `src/app/theme-init.tsx`: `system`/`light`/`dark` preference in localStorage (`pilss-theme`), applied as `.light` class |
| Components | 21 dashboard components in `src/components/dashboard/` (see ROUTE-INVENTORY.md), all hand-rolled; **no component library** |
| Icons | `lucide-react` ^1.17.0 |
| QR | `qrcode.react` ^4.2.0 (mobile pairing) |
| State management | Zustand **5** (`src/store/useStore.ts`, 264 lines) — single global store: session, shots, candidates, statistics, auth, view role, table filters |
| API client | `src/config.ts` derives `BACKEND_URL`/`WS_URL` from `window.location.hostname` (env-overridable via `NEXT_PUBLIC_BACKEND_URL`/`NEXT_PUBLIC_WS_URL`, written by the launcher); `src/lib/auth.ts` `apiFetch` with `credentials: "include"`; `src/lib/apiError.ts` safe error-message mapping |
| Data fetching | raw `fetch()` calls scattered across pages/components (72 call sites — inventoried in API-INVENTORY.md); **no TanStack Query/SWR/react-query** |
| Realtime | one WebSocket per active session (`${WS_URL}/ws/session/{id}`) created in `src/app/page.tsx`; 5 s reconnect; inbound events: `SHOT_DETECTED`, `CANDIDATES_DETECTED`, `BASELINE_UPLOADED`, `SHOTS_CLEARED`, `SHOT_UPDATED`, `FRAME_UPDATED` |
| Forms / dialogs / tables / notifications | controlled inputs + full-page or modal markup; hand-rolled modals; `ShotTable`; `ToastHost` (single toast list); **24 `alert()` + 10 `confirm()` calls** in components |
| Charts | none — metric visualizations are hand-built |
| Animation | **no animation library installed.** Only Tailwind transition/utility classes and the `.light` theme switch. `globals.css` has no `@keyframes` |
| Tests | Vitest 3 + Testing Library + jsdom; 5 test files (`npm test` = `vitest run`) |
| Lint | ESLint 9 flat config with `eslint-config-next` core-web-vitals + typescript presets |

**The web frontend is a single-route, role-branched dashboard.** `src/app/page.tsx` is **3,854 lines** and contains the shell, header/menu, session wizard, target designer, camera controls and wiring for all four role dashboards:

| View role (state) | Rendered component | File (lines) |
|---|---|---|
| `developer` | `AdminPanel` | `components/dashboard/AdminPanel.tsx` (864) |
| `shooter` | `ShooterDashboard` | `ShooterDashboard.tsx` (680) |
| `instructor` | `InstructorDashboard` | `InstructorDashboard.tsx` (1,401) |
| `technician` (default/fallback) | `TechnicianDashboard` | `TechnicianDashboard.tsx` (894) |

View-role resolution order in `page.tsx`: URL `?role=` → `localStorage["pilss_user_role"]` → authenticated user's role lock (non-developer accounts are forced to their own role, `page.tsx:69-73`) → store default `"instructor"`. Unauthenticated visitors can preview Technician/Instructor/Shooter via the hamburger menu; only `developer` accounts get the ADMIN view. **There is no server- or middleware-level route protection** — `/`, `/app-config` render without a session; individual API calls carry the cookie.

---

## 4. Backend architecture (verified)

| Aspect | Finding |
|---|---|
| Framework | FastAPI (`fastapi>=0.110`), Uvicorn, Python **3.12.10** (venv `pilssVenv`) |
| Entry point | `backend/run.py` → `uvicorn "app.main:app"`, host `0.0.0.0`, port 8000, `reload=True` (hardcoded), WS ping settings from config |
| Application | `backend/app/main.py` (**3,737 lines**, 77 HTTP route registrations + 1 WebSocket + 17 dual-path alias pairs) plus routers: `auth.py` (4 routes), `admin.py` (12, developer-only), `mobile.py` (8), `pipeline.py` (9 handlers, mounted **twice**: `/api/v1/pipeline/*` and `/pipeline/*`) |
| Settings | `backend/app/core/config.py` — `API_V1_STR="/api/v1"`, `PROJECT_NAME="TARIS"`, `backend/.env` supported (gitignored), `.env` never printed |
| Database | SQLAlchemy 2 async. Default PostgreSQL 16 (`postgresql+asyncpg://…@localhost:5434/pilss_db`), **automatic fallback to SQLite** (`aiosqlite`, `backend/data/target_analysis.db`) when PostgreSQL is unreachable |
| Schema management | **No Alembic.** `Base.metadata.create_all` on startup + ad-hoc SQLite `ALTER TABLE` column patches (sessions/unit_shooters) + cross-dialect column helpers; PostgreSQL gets no equivalent ALTER for older DBs |
| Models | 13 tables in `app/models/models.py` (261 lines): `sessions`, `images`, `session_points` (shots), `unit_shooters`, `shooter_session_records`, `lane_assignments`, `lane_camera_mappings`, `users`, `account_requests`, `auth_sessions`, `audit_logs`, `mobile_pairing_sessions`, `mobile_devices` |
| Authentication | Opaque 256-bit session tokens (SHA-256 hashed at rest), HttpOnly cookie `pilss_session` (SameSite=lax, `Secure=false` by default, TTL 24 h) for web; `Authorization: Bearer` for mobile; Argon2id password hashing (`argon2-cffi`); login rate limiting (in-memory sliding window, 5 attempts/60 s per IP+username); audit log for auth/admin actions |
| Authorization | Two primitives only: `get_current_user` and `require_developer` (`app/security/dependencies.py`). The admin router is developer-only; **every `main.py` endpoint and the whole pipeline router are unauthenticated** (no auth dependency in any signature — verified by scan and by a live unauthenticated probe; see API-INVENTORY.md §Security) |
| Security middleware | Custom ASGI middleware: private-network-aware CORS, CSRF origin check on unsafe methods **only when an `Origin` header is present**, security headers (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`) |
| Camera | OpenCV `VideoCapture` service (`app/services/camera_service.py`), per-lane camera mappings, MJPEG `GET /api/v1/camera/stream`, calibration via AprilTag homography (optional `pupil-apriltags`, currently commented out in requirements → paper-contour fallback) |
| CV / scoring | `backend/src/` (localization, scoring, transformation, target definition, evaluation) and `backend/modules/` (modern tiered pipeline: registration, differencing, YOLOv8 verification, blueprint adapters). YOLO weights shipped (`custom_yolov8s.pt`, `yolov8s.pt`); **no external service calls** |
| Realtime | `WS /ws/session/{session_id}` — cookie/bearer auth on handshake (close codes 4401/4404/4407), in-memory connection registry, broadcast events (`SHOT_DETECTED`, `BASELINE_UPLOADED`, `ROUND_STARTED`, `SESSION_CLOSED`, …). Requires a single uvicorn worker |
| Mobile API | `/api/v1/mobile/*`: QR pairing create/complete, bearer login, logout, device registry (developer-only), heartbeat; device revocation enforced per request including WS handshakes |
| Environment assumptions | Windows-centric paths and tooling (GStreamer paths, PowerShell service discovery in the launcher, hardcoded blueprint path `D:\Gitam\...\blueprints`, sample-image scan of `D:\Gitam\...\new detection pipeline\sample_data`); relative `uploads/` and `./data` paths assume the backend is launched as CWD |

### Mobile app (separate client, in-scope only as an API consumer)

Native Android (Kotlin 2.2.x, Jetpack Compose BOM 2026.09, Material 3), Gradle build, package `org.pilss.mobile`, versionName `1.0.0-stage12`. Talks to the same backend via Retrofit/OkHttp with bearer tokens stored in EncryptedSharedPreferences (Keystore), QR pairing, WebSocket + MJPEG. Its declared endpoint list is inventoried in API-INVENTORY.md (one of its calls has **no backend route**).

---

## 5. Existing issues found (summary; details in the sibling documents)

1. **`GET /api/v1/sessions/active` returns 404 at runtime** — shadowed by the parameterized `GET /api/v1/sessions/{session_id}` registered earlier (`main.py:738` vs `:748`). Confirmed with an in-process ASGI probe against a temporary SQLite DB. The web dashboard calls this endpoint for session bootstrap, dashboard refresh, and post-start confirmation (`page.tsx:1084, 1119, 1519`).
2. **`POST /api/v1/mobile/auth/manual-login` (used by the Android app) does not exist** — probed 404. Unpaired/manual-login flow in the mobile client cannot work against this backend.
3. **Unauthenticated API surface**: all session/shot/target/camera/unit endpoints and the entire pipeline router accept unauthenticated calls (verified by a live probe with no cookie/bearer). Session data and camera control are readable/writable on the LAN by anyone who can reach port 8000.
4. **Dead mobile-tag endpoints**: `CameraFeed.tsx` polls `/api/v1/camera/tag_debug` (+ `tag_stream`) which do not exist; the component itself is not imported anywhere (dead code).
5. **Massive lint debt in the current code**: `npm run lint` → 132 errors / 96 warnings (mostly `no-explicit-any` 84, `set-state-in-effect` 21, unescaped JSX quotes 16; `no-unused-vars` 75 warnings). The production build and typecheck still pass.
6. **Mock/hardcoded data still reachable in UI fallbacks** (inert mock generator in `store/mockData.ts`, hardcoded profile/analytics fallbacks in `ShooterProfileView.tsx`, `UnitAnalyticsView.tsx`, `OverviewCards.tsx` — see ROUTE-INVENTORY.md §Dead code & mocks).
7. **Route/alias duplication**: 17 dual `/api/...` + `/api/v1/...` alias pairs; pipeline router mounted twice; divergent client usage of the aliases.
8. **No frontend route protection** and role selection is client-side (role lock only applies after auth; developer-only features rely on backend enforcement, which is correct, but the UI relies on client state).
9. **UX-level debt**: 24 `alert()` and 10 `window.confirm()` calls, hand-rolled modals, single-toast notification system, no shared form/dialog/table primitives, inconsistent empty/error states.
10. **Docs drift**: root README links three non-existent docs; mobile docs describe superseded palettes; `.gitignore` ignores all `*.md` except `README.md` and `docs/**/*.md`.

---

## 6. Baseline commands and results (short form — full detail in TEST-BASELINE.md)

| Check | Command | Result |
|---|---|---|
| Frontend unit tests | `npm test` (frontend) | **PASS** — 5 files / 20 tests, 12.36 s |
| Type check | `npx tsc --noEmit` | **PASS** — exit 0, no diagnostics |
| Lint | `npm run lint` | **FAIL** — exit 1, 228 problems (132 errors / 96 warnings) |
| Production build | `npm run build` | **PASS** — exit 0; static routes `/`, `/_not-found`, `/app-config`, `/login`, `/signup` |
| Backend unit tests (safe subset) | `python -m unittest backend/tests/{test_scoring,test_target_motion,test_dedup_coordinate_space,test_cv_engine}.py` | **PASS** — 9 + 2 + 5 + 4 tests OK |
| Backend full suite / pytest suites | not run | **NOT RUN** — pytest & pytest-asyncio are not installed in `pilssVenv`; several tests are destructive against the configured DB (see TEST-BASELINE.md §Not run) |
| Android tests | — | **NOT RUN** — requires Android SDK/toolchain; out of scope for this audit |

---

## 7. Verification limits (marked honestly)

- All statements about backend route behavior were verified by source inspection **plus** an in-process ASGI probe against a **temporary SQLite database** created for the audit (no production/user data touched). No live camera, no production PostgreSQL, no mobile device was exercised.
- "Not used by the web frontend" statements are negative results from scanning all `*.ts/tsx` under `frontend/src` at this commit.
- The mobile app's behavior was audited statically (source + declared API routes) and cross-checked for route existence; the Android app itself was not built or run.
- `frontend/.env` exists (gitignored). Its contents were deliberately not read or printed; behavior depending on it (backend URL/ports) is derived from `src/config.ts` logic instead.
- The pre-existing `start_platform.py` modification was not diffed line-by-line against HEAD; only its current behavior was summarized.
