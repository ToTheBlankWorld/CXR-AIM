# Stage 4-T — Authorization Hardening Report

**Scope:** authenticated-by-default domain API with endpoint-specific RBAC (Option A), preserving the
web cookie session flow and the Android unpaired manual-login / bearer flow.

**State of the tree:** all Stage 4-T changes are uncommitted; `main` @ `ade6f1b`. The stage was
implemented, tested, and live-verified against a locally started platform, then the platform was
stopped again (ports 8000/3000 free). Nothing was staged, committed, or pushed.

**Verdict: PASS (complete)** — with two explicitly *not claimed* items: the personal legacy migration
fixture is absent from the machine (2 pre-existing, environment-dependent test failures, reproduced and
documented, never skipped/fabricated), and an on-device Android click-through was not performed because
the emulator UI was stuck in a system-level black/NotificationShade state (Android sources unchanged;
see §9).

---

## 1. Scope and Objective

| Item | Detail |
| --- | --- |
| Objective | Domain APIs require a server-validated session; policy is endpoint-specific least-privilege; only genuinely public infrastructure routes stay open |
| Client flows preserved | Web login / session-restore / logout (cookie); Android unpaired manual login (`POST /api/v1/mobile/auth/manual-login`, no redirect to paired endpoint, no `MobileDevice` row), bearer auth + relaunch restore, device-bound paired auth; public health checks |
| Explicitly out of scope | `start_platform.py` (byte-identical, blob `6714c926…`), protected CV/detection/scoring/camera-capture/streaming core (no pipeline implementation/model/processing edits), `frontend/package.json` / `frontend/package-lock.json` (no dependency changes), friend's result-collection backend (not present) |
| Constraints honored | No reset/clean/stash/branch-switch/commit/push; no dependency or Gradle changes; no secrets printed; no destructive session/result mutations; production PostgreSQL used only for scratch-user create/delete with cleanup |

## 2. Authorization Model

* **Roles** — unchanged values from `backend/app/core/roles.py`: `shooter`, `instructor`, `technician`,
  `developer`. The only additive change is the constant `INSTRUCTOR_ROLE` (no role values changed).
* **New dependencies** — `backend/app/security/dependencies.py`:
  * `require_instructor` → instructor + developer (“Instructor role required”).
  * `require_session_operator` → instructor + technician + developer (“Session operator role required”).
  * `require_technician` semantics unchanged (technician + developer); docstring updated.
  * Every gate builds on the existing `get_current_user`, which validates the cookie *or* bearer session
    server-side (`AuthSession` lookup, expiry, revocation, active user). Client-supplied identity is
    never trusted.
* **Levels** used by the policy table: `developer` ⊂ (`instructor`, `technician`, `session_operator`)
  ⊂ `authenticated`; `public` is the explicit exception list.
* No token format, token expiry, CSRF, or CORS rule was changed in this stage.

## 3. Route Policy (120 HTTP routes + 1 WebSocket)

| Level | Count | Representative surface |
| --- | --- | --- |
| `developer` | 15 | `/admin/*` (users, account-requests, audit-logs), mobile device registry reads |
| `session_operator` | 19 | session create/import/start/close/delete/setup, detect/baseline, lane assignments, unit status writes, `PATCH /api/v1/shots/{id}` stays instructor |
| `instructor` | 2 | `PATCH /api/v1/shots/{shot_id}`, `POST`/`PATCH` `/api/v1/shots/{shot_id}/recalculate` |
| `technician` | 27 | targets CRUD, unit CSV/seed, camera mapping writes, camera test-connection, shot cleanup, AI-verifier writes, all 18 pipeline routes |
| `authenticated` | 50 | every read (sessions, shots, targets, units, analytics, calibration), camera ops/stream, mobile logout/heartbeat/pairing-create, `/auth/me` |
| `public` | 7 | `POST /auth/login`, `POST /auth/signup`, `POST /auth/logout`, `POST /api/v1/mobile/auth/login`, `POST /api/v1/mobile/auth/manual-login`, `POST /api/v1/mobile/pairing/complete`, `GET /api/v1/mobile/health` |

* Both legacy `/api/...` and `/api/v1/...` alias pairs share their endpoint functions and are protected
  identically; the pipeline router is mounted twice (`/pipeline/*` and `/api/v1/pipeline/*`) and is
  guarded once at router level, covering both mounts.
* **Fail-closed lock:** `backend/tests/test_authorization_coverage.py` introspects the live FastAPI app,
  requires an exact (method, path) match against the pinned policy table for every registered route, and
  fails on any unclassified or drift-ed route. A new route cannot ship silently public.

**Deliberate, documented flips**

1. `GET /api/v1/config/ai-verifier` — was intentionally open (Stage 4-R); now any authenticated role
   (read remains available to every signed-in workspace).
2. `GET /api/v1/camera/ping` and the camera diagnostics — now authenticated; no public consumer exists.
3. Pipeline endpoints — now technician-gated. Their only consumers are developer scripts
   (`backend/dry_check.py`, `backend/test_modern_pipeline.py`), which now need an authenticated session;
   the scripts were intentionally **not** edited.

## 4. Backend Implementation

| File | Change |
| --- | --- |
| `backend/app/core/roles.py` | added `INSTRUCTOR_ROLE` constant |
| `backend/app/security/dependencies.py` | added `require_instructor`, `require_session_operator`; updated `require_technician` docstring |
| `backend/app/routers/pipeline.py` | router-level `dependencies=[Depends(require_technician)]` (covers both mounts) |
| `backend/app/main.py` | 75 route decorators switched to the appropriate gate — scripted transform with exact per-line text assertions; diff verified: 3774→3774 lines, 75 removed / 75 added, zero prefix/suffix mismatches |

No new audit events were introduced and no existing audit behavior was modified (admin lifecycle/audit
tests pass unchanged), so the “no duplicate audit events” rule is satisfied by construction. No
client-supplied identity, token format/expiry, CSRF, or CORS behavior was touched.

## 5. Frontend Credential Integration

The web app authenticates with an HttpOnly cookie, so every backend `fetch` must opt in. Added
`credentials: "include"` to **51 call sites** across 9 production files:

`app/page.tsx` (26), `components/dashboard/NewSessionWizard.tsx` (8),
`components/dashboard/LiveTargetView.tsx` (5), `components/dashboard/UnitAnalyticsView.tsx` (3),
`components/dashboard/ExportSessionModal.tsx` (3), `components/dashboard/ImportCsvModal.tsx` (1),
`lib/activeSession.ts` (1), `lib/reviewActions.ts` (2), `lib/sessionActions.ts` (2).

Already-credentialed call sites (`lib/auth.ts::apiFetch`, AdminPanel, PairDeviceModal,
ShooterProfileView, app-config) were left as they are; the pre-existing dead
`/api/v1/camera/tag_debug` call in `CameraFeed.tsx` (route does not exist) was left untouched.
A static verifier scanned all 63 production `fetch(` call sites: **every one carries credentials**
(except the known dead call). One existing test assertion
(`ExportSessionModal.test.tsx`) was updated to expect the credentialled options object — this is the
asserted contract, not a workaround. No new fetch abstraction/proxy was added.

## 6. Test Coverage — the 12 required categories

New `backend/tests/test_authorization_matrix.py` (35 tests, runtime battery on isolated scratch DBs):

| # | Category | Where verified |
| --- | --- | --- |
| 1 | No credentials → 401 (26-route sample across all levels/mounts) | matrix |
| 2 | Invalid / expired / revoked sessions → 401 (cookie + bearer) | matrix (+ existing mobile tests) |
| 3 | Insufficient role → 403 **and no state change** | matrix |
| 4 | Sufficient role → success (instructor, technician, developer paths) | matrix |
| 5 | Resource-level authorization (authorized role, missing resource → 404; owner scoping) | matrix |
| 6 | Rejected mutations do not mutate (row counts/state asserted) | matrix |
| 7 | Public endpoints reachable without a session (all 7) | matrix |
| 8 | Manual login works and is device-unbound (no `MobileDevice` row) | matrix + `test_mobile_manual_login.py` |
| 9 | Logout revokes the presented session (cookie and bearer) | matrix |
| 10 | Static/dynamic and legacy/v1 variants cannot bypass | matrix (includes `/pipeline/*` vs `/api/v1/pipeline/*`, `/api/...` vs `/api/v1/...`) |
| 11 | WS denied before sensitive data (unauthenticated → close 4401; deeper 4401/4404/4407 coverage in `test_mobile_realtime.py`) | matrix + existing |
| 12 | CSRF/CORS intact, including the Stage 4-S evil-origin regression | `test_security_csrf_cors.py` (7 tests) + matrix + live |

Existing modules updated to authenticate (developer fixtures unless noted): `test_sessions_active_route.py`
(+ new 401 test), `test_role_escalation.py`, `test_config_ai_verifier_authz.py`, `test_crud_endpoints.py`,
`test_csv_import_export.py`, `test_seeding.py`, `test_postgresql_migration.py`, `test_session_history.py`.
Modules confirmed unaffected (endpoint functions called directly or already authenticated):
`test_unit_analytics_endpoints.py`, `test_shooter_endpoints.py`, `test_ai_verifier_endpoints.py`,
`test_camera_mappings.py`, `test_auth_endpoints.py`, `test_mobile_*`.

Test isolation protocol: every run used a **fresh scratch SQLite DB** under
`%TEMP%\opencode\s4t-tests\`, bootstrapped from the app schema before pytest
(`db_bootstrap.py` under `pilssVenv`), then `pytest` via the system Python 3.12 (pytest 9.0.3) that
carries the backend test dependencies. Never a production database for destructive tests.

## 7. Backend Gates — exact commands and results

| Gate | Command (from `backend/`, fresh scratch DB bootstrapped first) | Result |
| --- | --- | --- |
| Focused auth suite (10 modules) | `python -m pytest tests/test_authorization_coverage.py tests/test_sessions_active_route.py tests/test_role_escalation.py tests/test_config_ai_verifier_authz.py tests/test_crud_endpoints.py tests/test_csv_import_export.py tests/test_session_history.py tests/test_security_csrf_cors.py tests/test_seeding.py tests/test_postgresql_migration.py -q` | **47 passed, exit 0** |
| Matrix battery | `python -m pytest tests/test_authorization_matrix.py -q` | **35 passed, exit 0** |
| CSRF + coverage lock + manual login | `python -m pytest tests/test_security_csrf_cors.py tests/test_authorization_coverage.py tests/test_mobile_manual_login.py -q` | **24 passed, exit 0** |
| Full suite (31 modules, ordered; destructive + migration tests late) | `python -m pytest <31 files> -q` (list in evidence `run_fullsuite.ps1`) | **286 passed, 2 failed, exit 1** — both failures are the environmental migration tests below |
| Fallback module (run LAST, separate invocation) | `python -m pytest tests/test_database_fallback.py -q` | **1 passed, exit 0** |

*Expected environmental failures (not caused by 4-T; identical at the 4-S baseline of 249 passed / 2 failed):*
`test_migrate_sqlite_to_pg.py::test_guard_identity_accepts_authoritative` and
`::test_sync_cli_against_real_source` require the personal legacy dataset
`backend/data/target_analysis.db`, which is not on this machine. Both failure modes were reproduced:
missing file (`FileNotFoundError` at `scripts/migrate_sqlite_to_pg.py:187`) and — when
`test_database_fallback.py` has run first and left an empty SQLite file behind — the guard correctly
refusing it (`Source contains 0 unit_shooters, expected 12`). Nothing was fabricated, skipped, or
hidden; the empty side-effect file was removed afterwards to restore the workspace.

*Suite exclusions (documented, pre-existing):* `tests/test_cv_engine.py` (4 protected CV-pipeline tests)
and `tests/test_upload_serving.py` (pre-existing collection error: `cannot import name 'serve_upload'
from 'app.main'` — the symbol is absent from the committed HEAD as well, so this predates 4-T).

*Baseline delta:* 251 tests (249 pass / 2 env-fail) → 289 tests (287 pass / 2 env-fail), i.e. +38 =
3 coverage-lock tests + 35 matrix tests; no existing test lost.

## 8. Web Gates

| Gate | Command (from `frontend/`) | Result |
| --- | --- | --- |
| Unit tests | `npm run test -- --run` | **45 files / 258 tests passed, exit 0** (after the asserted-options update in §5) |
| Type check | `npx tsc --noEmit` | **exit 0** |
| Production build | `npm run build` | **exit 0** (Next.js 16.2.7; static `/`, `/_not-found`, `/app-config`, `/login`, `/signup`) |
| Lint vs 4-S baseline | `npx eslint src -f json -o <report>` | **99 errors / 80 warnings = 179 total — exactly the 4-S baseline**, all pre-existing; no new findings |

## 9. Android Gates

| Gate | Command (from `Mobile-App/`, `ANDROID_HOME=D:\Android\Sdk`) | Result |
| --- | --- | --- |
| Unit tests | `.\gradlew.bat testDebugUnitTest --rerun-tasks --console=plain` | **exit 0** — 40 suites / 248 tests / 0 failures / 0 errors / 0 skips |
| Debug build | `.\gradlew.bat assembleDebug` | **exit 0** — `app-debug.apk`, 49,460,684 bytes, sha256 `ADE2483348A605F1FECFDCA725CA1A143447DB1372EF33DB7C60D64A8C41B632` — **byte-identical to the 4-S baseline** (no Android source changed in 4-T) |

Wiring confirmed by read-only inspection: the single shared OkHttp client carries
`AuthInterceptor` (bearer injection, never logging the header), and `CameraStreamDataSource` derives
its MJPEG client from that same client, so camera reads are authenticated on Android.

**Emulator status (honest, not claimed):** device `13d027a7` (5554) is online, `org.pilss.mobile` is
installed, and `adb reverse tcp:8000 tcp:8000` was restored. However the emulator display was stuck in
a black / NotificationShade state (system-level; confirmed by screencap and `dumpsys window`; even
SystemUI could not be dismissed/restarted without root), so an on-device click-through login was **not
performed and is not claimed**. Because the Android sources were untouched, the byte-identical APK
cannot have changed behavior; the exact endpoints the app uses were verified live instead (§10).

*Environment note:* the debug build needs the SDK at `D:\Android\Sdk` (the per-user default SDK lacks
platform 37 / build-tools 36.0.0 and its licences).

## 10. Live Platform Verification

Platform started with `& D:\CXR-AIM-2\pilssVenv\Scripts\python.exe start_platform.py`
(launcher chose PostgreSQL `127.0.0.1:5434/pilss_db`; backend :8000, frontend :3000). Probe script
(`s4t_live_probe.py`, venv python, cwd `backend/`): **48/48 checks passed, exit 0**.

* **Public surface** — `GET /api/v1/mobile/health` 200; wrong-credential login on `/auth/login` and
  `/api/v1/mobile/auth/manual-login` → 401 (routes reachable, credentials rejected); invalid signup and
  pairing payloads → 422 (not 401/403).
* **Unauthenticated domain** — 10 sampled endpoints across sessions/units/targets/camera/ai-verifier/
  pipeline/shots-review/admin/active-sessions → all **401**.
* **Web cookie flow (instructor)** — login 200, `/auth/me` 200, session read 200; technician-only
  writes (targets, camera mappings, shot delete) **403**; `PATCH /api/v1/shots/<uuid>` authorized →
  **404** (resource-level check after authz); device registry **403**; pipeline config **403**;
  `POST /auth/logout` 200, then `/auth/me` **401** (revocation).
* **Android bearer flow (technician, manual login)** — 200 + token; reads 200; `recalculate` **403**
  (instructor-only); pipeline config 200; camera mappings authorized → 422 (no write); logout 200, then
  read **401** (revocation).
* **Developer** — `/admin/users` 200, device registry 200; `POST /api/v1/targets` authorized → 400
  validation (no write); device list contains no device for the scratch user.
* **Manual-login contract** — `MobileDevice` row count unchanged; scratch user's sessions carry no
  `device_id` (device-unbound, exactly as Stage 4-R requires).
* **CSRF/CORS** — evil-origin `POST /auth/login` and evil-origin protected `POST /api/v1/targets` both
  **403 blocked**; LAN-origin preflight 200 with ACAO echo.
* **WebSocket** — unauthenticated `ws://…/ws/session/<uuid>` closed with **4401 before any data**.

Scratch users (one per role) were created with random passwords that were never printed, used only for
these probes, and deleted together with their auth sessions in a `finally` block
(“cleanup: removed 3 scratch user(s)”). Post-run DB check: no `s4t_live_%` rows remain; the user count
returned to its pre-probe value. The platform was then stopped; ports 8000/3000 are free again.

## 11. Preserved Behavior, Limitations, and Exclusions

* Preserved and re-verified: web login/session restore/logout, Android unpaired manual login (no device
  row), paired device-bound auth, bearer relaunch restore, public health/login checks, CSRF wildcard fix
  from 4-S, and no wildcard-origin reintroduction.
* `frontend/package-lock.json` mtime was touched during the session by the project's **own launcher**
  (`npm install` on platform start); Stage 4-T declared no dependencies and edited neither
  `package.json` nor the lock. `package.json` mtime is unchanged from the pre-existing WIP (Oct 17).
* `backend/dry_check.py` and `backend/test_modern_pipeline.py` now need an authenticated session because
  the pipeline router is technician-gated; left unedited by instruction.
* Migration dataset `backend/data/target_analysis.db` is absent (personal data, not in the repo); the
  two migration tests fail exactly as at baseline. It is **not** fabricated or skipped.
* Open Stage 4-S owner decisions (outside 4-T code scope): mobile device-registry role policy (B1),
  replacement of the `CORS_ORIGINS=["*"]` default, and reverse-proxy / `X-Forwarded-For` policy.
* Fail-closed statement: no route’s role access was undeterminable — all 120 routes and the WS route are
  classified and pinned. Any future unclassified route fails the coverage lock on purpose.

## 12. Verdict and Handoff

**Stage 4-T: PASS (complete).** Authenticated-by-default domain APIs with endpoint-specific RBAC are
implemented, mechanically locked, regression-tested across all 12 required categories, and verified live
against the running platform (48/48). Web and Android flows are preserved; the web client now sends the
session cookie on every backend call. Both pre-existing environmental caveats (absent personal migration
fixture; emulator UI not drivable) are documented rather than hidden, and neither is claimed as verified.

**Verified facts** — route counts/policy (§3), test results with exit codes (§7–§9), live probe results
(§10), byte-identical protected files and APK hashes (§9, §11).
**Hypotheses / not verified** — none load-bearing for the authorization change; the only unverified
surface is the Android on-device UI interaction (§9), which is unaffected because no Android source
changed.

**Evidence map:** probe/scripts/logs under `%TEMP%\opencode\s4t\` (`s4t_live_probe.py`,
`live-probe-after.log`, `run_fullsuite.ps1`, `fullsuite-after.log`, `route-inventory-after.txt`,
`check_credentials.py`, `add_credentials.py`); test and coverage files listed in §4–§6. All changes
remain uncommitted for manual review/commit.
