# Stage 4-X — Final Pending Tasks, Production Readiness & Release Preparation

**Stage:** 4-X (final stage requested; no Stage 4-Y work was started)
**Date:** 2026-10-19
**Repository:** `D:\CXR-AIM-2` · **Branch:** `main` · **HEAD:** `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b`
**Deliverable:** this report. All work is uncommitted in the working tree (nothing was staged, committed, pushed, reset, cleaned, stashed, or branched).

> **Labeling used throughout:** **[FACT]** = verified by code/tests/gates in this run · **[HYPOTHESIS]** = reasoned but not directly verified · **[DECISION]** = owner/operator action required.

---

## 1. Executive verdict — **PARTIAL**

**Application code, tests, builds and security gates are sound and fully green.** Every safe, evidence-supported fix that could be implemented in this environment was implemented and verified:

- The backend test-environment problems from Stage 4-W are **resolved**: the two long-standing migration-test failures now pass against a deterministic synthetic fixture, the stale `test_upload_serving.py` import is fixed (HTTP-level tests against the live route), and the suite is now idempotent because each run gets its own disposable SQLite database.
- Backend full protocol: **313 passed / 0 failed** — twice in a row (Stage 4-W baseline: 307 passed / 2 failed).
- Web: Vitest **45 files / 261 tests passed**, `tsc` clean, production build green, ESLint exactly at the 4-W baseline (99 errors / 80 warnings, pre-existing).
- Android: unit tests **260 tests / 0 failures / 0 errors / 0 skipped**, `assembleDebug` green.
- Production CORS/CSRF, trusted-proxy, and developer-only device-registry policies were re-verified intact with their regression suites.

**Why PARTIAL, not PASS** (per the Stage 4-X definition, PASS additionally requires deployment values to be supplied and validated, plus emulator/hardware verification):

1. **Missing deployment configuration [DECISION]** — the real production values are unknown to this repository: `APP_ENV`, the exact `CORS_ORIGINS` list, and (if a reverse proxy exists) `TRUSTED_PROXY_IPS`. No domain, IP or CIDR was invented; the code already fails closed until the operator supplies them.
2. **No Android interactive UI run [FACT]** — `adb devices` is empty and no emulator/QEMU process exists; this environment's known lifecycle limitation (background emulator launches are reaped) is unchanged, so no launch was repeated. Exact local commands are provided in §7.
3. **No workstation/camera hardware [FACT]** — the reachability/status logic is verified by unit/integration tests, but a real reachable workstation, a real offline workstation over the LAN, a live MJPEG stream, and live detection/scoring cannot be verified here.
4. **Device-registry policy ratification [DECISION]** — the code follows the least-privilege policy requested (developer-only inventory/detail/revocation); the owner is asked to ratify it formally (§5).
5. **Full real-snapshot migration rehearsal [DECISION, optional]** — the legacy personal snapshot remains absent by design; the documented migration contract is now covered deterministically, but the owner's one-time rehearsal against the real snapshot is a runbook step (§6A).

No **BLOCKED**-class defect exists: no authentication, authorization, CSRF/CORS, session-lifecycle or data-integrity failure was found or left unresolved.

---

## 2. Repository integrity [FACT]

| Check | Result |
| --- | --- |
| Branch / HEAD | `main` / `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b` (unchanged all stage) |
| `start_platform.py` worktree blob | `6714c92624e0eedd8d40f685ecc17392389b350d` — **matches the protected blob** |
| `frontend/package.json` SHA-256 | `16890DC217A5BE86017609FA708BBD67D447AA4C8F12CF0DC0457C3A443A9345` — unchanged |
| `frontend/package-lock.json` SHA-256 | `311C897CFB23F6E4C0BEB29962656ACF4C77AACC2E0F6D692A529EC6406256E1` — unchanged |
| Working tree | `git status --porcelain` = **138 entries** (74 modified + 64 untracked) |
| Delta vs the Stage 4-W end state | **exactly 5 tracked test files** (the 4-X test-environment fixes) + this report inside the already-untracked `docs/frontend-modernization/` directory |
| Destructive operations | none (no reset/clean/stash/branch switch; no user file deleted) |
| Staging / commit / push | none performed |

**Note on `start_platform.py`** [FACT]: the index/HEAD version (`7b66b190…`) differs from the working tree — this modification predates Stage 4-X (it is part of the preserved pre-existing WIP). The working-tree content matches the protected blob exactly and was not touched in this stage.

**Change classification** (§13):

- **Pre-existing WIP (preserved):** 69 modified files + 63 untracked entries from Stages 4-P…4-W across `frontend/` (78 porcelain entries: dashboards, wizard, lib/helpers, tests), `Mobile-App/` (28: local-network access gate, manual-login fail-closed, status honesty, tests), `backend/` (26: security/authorization/mobile routers and tests), `docs/` (mobile security/audit docs + modernization reports), plus the `start_platform.py` LAN-binding WIP.
- **New in Stage 4-X (this run):** `backend/tests/conftest.py`, `backend/tests/test_database_config.py`, `backend/tests/test_seeding.py`, `backend/tests/test_upload_serving.py`, `backend/tests/test_migrate_sqlite_to_pg.py` (+225/−36), and this report.
- **Intentional untracked deliverables** (earlier stages, preserved): `backend/tests/test_authorization_*.py`, `test_security_csrf_cors.py`, `test_trusted_proxy.py`, `test_mobile_manual_login.py`, `test_sessions_active_route.py`, `test_config_ai_verifier_authz.py`; `Mobile-App/.../StatusHonestyTest.kt`, `ManualLoginFailClosedTest.kt`, `ManualSessionDataAccessTest.kt`, `LocalNetworkAccess*`; `frontend/src/components/dashboard/NewSessionWizard.tsx` + test, `frontend/src/lib/*`, `frontend/src/components/{auth,motion,shell,ui}/`, and the modernization reports under `docs/frontend-modernization/`.
- **Generated by this run:** only external evidence files under `C:\Users\naree\AppData\Local\Temp\opencode\s4x\` (logs/harness scripts, outside the repo). No generated DB/upload/APK/log/temp artifact was added to the repository (verified: `backend/data/target_analysis.db` absent; no uploads probe leftovers; porcelain count unchanged across all gates).

**Hygiene/secret scan** [FACT]: scanned all 5,816 added diff lines plus all 114 untracked text files for PEM keys, AWS/GitHub/OpenAI/Slack/Google token shapes and literal bearer tokens — **0 hits**. Six `credential_assignment` matches exist, all inside pre-existing **test fixtures** (`backend/tests/test_mobile_manual_login.py`, `frontend/src/app/{login,signup}/*.test.tsx`, `Mobile-App/.../ManualLoginFailClosedTest.kt`); none are in the 4-X delta and none are production credentials.

---

## 3. Production CORS configuration [FACT: implementation + tests; DECISION: values]

**Implementation (verified in source):**

| Rule | Evidence |
| --- | --- |
| `"*"` is never treated as a trust-any wildcard | `app/security/middleware.py:34-36` — `_origin_is_trusted()` ignores `"*"`; CSRF origin checks cannot be disabled by a wildcard |
| Credentialed CORS limited to explicitly trusted origins | `middleware.py:114-117` — `Access-Control-Allow-Origin: <origin>` + `Allow-Credentials: true` + `Vary: Origin` added only when the origin is trusted |
| Production fails safely when origins are missing/insecure | `app/core/config.py:121-197` — `APP_ENV=production` **raises at startup** for: wildcard entry, empty list, malformed/non-origin entry; warns when only localhost/private origins are listed |
| Unknown `APP_ENV` fails closed | `config.py:133-137` — must be `development`, `test`, or `production` |
| Local development keeps working | non-production keeps LAN-scoped convenience (same-host, loopback, private IPs, `.local`) via `_is_private_hostname()`; an empty dev list is allowed with a warning |
| Validation runs before traffic | `validate_security_configuration()` is called from `SecurityMiddleware.__init__` (fail-fast) |

**Regression evidence:** `backend/tests/test_security_csrf_cors.py` — **18 tests**, all green in the 4-X focused and full runs, covering: wildcard rejected in production / never trusted in dev; empty production configuration; malformed origin; untrusted origin blocked for login POST; untrusted preflight rejected; no CORS reflection to untrusted origins; LAN origin trusted with credentials (dev); explicit allow-list enables a public origin; production does not auto-trust private origins; trusted preflight; credentialed responses restricted to trusted origins; unknown env fails closed.

**Values the operator must supply [DECISION]** (format per `backend/.env.example`; pydantic parses `List[str]` from a JSON array):

| Variable | Format | Example (placeholder — the real value is unknown; no domain was invented) |
| --- | --- | --- |
| `APP_ENV` | one of `development` \| `test` \| `production` | `production` |
| `CORS_ORIGINS` | JSON array of **exact** `scheme://host[:port]` origins (no path, no `*`) | `["https://<real-frontend-host>"]` |

No authoritative production origin exists anywhere in committed repository configuration; `.env.example` contains an explicitly illustrative placeholder only. Until the values are set, production startup fails closed.

---

## 4. Trusted-proxy configuration [FACT: implementation + tests; DECISION: topology]

**Implementation (verified):** `app/security/dependencies.py::get_client_ip` (rewritten in 4-W).

| Rule | Behavior |
| --- | --- |
| Default | `TRUSTED_PROXY_IPS=[]` → direct-client mode: the immediate peer is the client IP; `X-Forwarded-For` from anyone is ignored |
| Trusted proxies | `XFF` is consumed only when the immediate peer matches a configured IP or CIDR |
| Chain handling | walked right-to-left; the first untrusted hop is reported (matches a single-appending reverse proxy) |
| Malformed headers | fail closed to the peer address |
| RFC 7239 `Forwarded` | intentionally **not** consumed (documented limitation; XFF is the supported contract) |
| Rate limiter | bucket keys derive from the resolved client IP, so an untrusted client cannot rotate buckets with a spoofed header; a trusted proxy reports distinct real clients |
| Normalization | IPv6 brackets/whitespace normalized |

**Regression evidence:** `backend/tests/test_trusted_proxy.py` — **10 tests** (direct spoof ignored; RFC 7239 ignored; single-hop trusted proxy; CIDR; rightmost-untrusted chain; untrusted peer cannot use a chain; malformed chain fails closed; IPv6/whitespace; spoofed-header rate-limit rotation blocked; distinct clients behind a trusted proxy). Green in both full runs. Additional authoritative-IP behavior is exercised by `test_role_escalation.py` / `test_mobile_manual_login.py` rate-limit tests.

**Value the operator must supply [DECISION]:** `TRUSTED_PROXY_IPS` — JSON array of IPv4/IPv6 addresses or CIDR ranges (e.g. `["10.0.0.0/24"]`) **only if** a reverse proxy terminates connections in front of the backend and appends/overwrites `XFF`. If there is no proxy, leave `[]` (direct-client mode is the correct default). Invalid entries are ignored with a warning; production with entries set emits a "verify the proxy overwrites/appends XFF" warning.

---

## 5. Device-registry policy and regression evidence [FACT: code+tests; DECISION: ratification]

**The 4-W least-privilege policy is preserved and re-verified. It was not broadened.**

| Behavior | Evidence |
| --- | --- |
| Device **list** `/api/v1/mobile/devices` | `require_developer` (`app/routers/mobile.py:597-602`) |
| Device **detail** `/api/v1/mobile/devices/{id}` | `require_developer` (`:629-633`) |
| Device **revoke** `/api/v1/mobile/devices/{id}/revoke` | `require_developer` (`:656-661`) |
| Heartbeat | authenticated (any role) but the device identity comes from the session, never the client-supplied id (`:707-717`) |
| Manual unpaired login `/api/v1/mobile/auth/manual-login` | authenticated-only session; **no `MobileDevice` row is created**; `device_id` input is ignored |
| Ordinary roles | keep local pairing info and manual unpaired login; no registry read surface (no device identifiers exposed "just to make a screen work") |
| Docs | `docs/mobile/SECURITY.md:198` records "device registry = developer-only" |

**Regression evidence:** `backend/tests/test_mobile_devices.py` — **18 tests**, including the parametrized `test_non_developer_roles_cannot_manage_devices` which asserts **403 for list, detail and revoke**; plus revoked-heartbeat 403, spoofed heartbeat identity rejection, pairing-cannot-bypass-revocation, revocation audit without secrets, and 25-device isolation. `backend/tests/test_mobile_manual_login.py` — **14 tests** including "manual login never binds a device" and its own rate-limiter behavior. All green in both full runs. Android behavior for ordinary roles was verified at unit-test level (manual login / device-unbound session tests).

**Ratification [DECISION]:** no authoritative requirement contradicting developer-only access was found. If a genuine product need exists for read-only device visibility to technicians, that must be an explicit, separate decision — it was deliberately **not** changed here.

---

## 6. Test-environment findings and fixes

### A. Legacy migration fixture (`backend/data/target_analysis.db`) — **resolved at contract level**

**Finding [FACT]:** two modules required the gitignored personal snapshot:
`test_guard_identity_accepts_authoritative` (asserted `DEFAULT_SOURCE.exists()`) and `test_sync_cli_against_real_source` (ran the CLI `--sync` dry-run against it and asserted ≥488 real uploads files). The snapshot is the **personal data snapshot that originally defined** the migration contract: `scripts/migrate_sqlite_to_pg.py` hard-codes the expected shape it documented — `EXPECTED_UNIT_SHOOTERS = 12`, `EXPECTED_SHOOTER_SESSION_RECORDS = 221`, required developer `cxrjhaan` with an Argon2id hash, and empty operational tables. It is both *historical* (one-time PostgreSQL cutover source) and *personal* (the actual rows are not distributable).

**Resolution (implemented):** the repository's committed test structure already contains a faithful reconstruction of that contract — `sqlite_ddl()` + `seed_authoritative_shape()` + `make_source_db()` and the pre-existing `patch_authoritative` fixture (which configures the synthetic DB as the authoritative source via monkeypatch). The two tests were migrated onto it:

- `test_guard_identity_accepts_authoritative(patch_authoritative)` — exercises the identity guard against the configured authoritative source (deterministic; no file-presence assertion on personal data).
- `test_sync_cli_against_authoritative_source(patch_authoritative, tmp_path)` (renamed from `..._real_source`) — runs the real CLI end-to-end (argparse → guards → report/manifest files) against the synthetic source with a synthetic uploads dir; preserves every assertion shape: exit 0, JSON report, `mode=sync`, `dry_run=true`, exact `EXPECTED_*` counts, source SHA-256 unchanged (zero bytes written), manifest written.
- The module docstring now documents that the personal snapshot is gitignored/absent and why the synthetic stand-in is used.

**Not fabricated:** no personal rows were invented, no expected migration outcome was faked, no test was skipped. What remains **[DECISION, optional]**: the owner's one-time full rehearsal against the real snapshot (`python -m scripts.migrate_sqlite_to_pg --sync --source backend/data/target_analysis.db …`) as a runbook step; the repo can no longer fail its suite in its absence, and cannot prove the real snapshot's exact bytes without it.

### B. Stale `test_upload_serving.py` import — **fixed**

**Finding [FACT]:** the module imported `serve_upload` from `app.main`, but that custom handler no longer exists: uploads are now served by `app.mount("/static/uploads", StaticFiles(directory=settings.UPLOAD_DIR))` (`app/main.py:430-431`). Collection failed with `ImportError` (exit 2) — a pre-existing stale test.

**Resolution (implemented):** the test was rewritten at the **HTTP level against the live ASGI route** (httpx `ASGITransport`), preserving the file's original assertions and intent: body length equals declared `Content-Length`; `image/png`; rewrite-between-requests stays consistent; missing file → 404; encoded path traversal (`%2e%2e%2f…`) → 404. The test neither deletes assertions nor disables anything; it now exercises the current serving implementation. **4 tests green** (previously uncollectable).

### C. Persisted SQLite test isolation — **fixed and proven repeatable**

**Finding [FACT]:** the suite contains destructive tests (`test_seeding.py` and `test_postgresql_migration.py` call `Base.metadata.drop_all()/create_all()` on the engine bound to `DATABASE_URL`), and modules persist developer accounts (e.g. `test_auth_endpoints` deactivates other developers). Against the old shared default (`backend/data/target_analysis.db`) a second run failed order-dependently: the suite was not idempotent and it could mutate the personal dev database.

**Resolution (implemented) — `backend/tests/conftest.py`:**

- Unless `DATABASE_URL` is explicitly provided, each pytest process gets a **unique disposable SQLite file** (`%TEMP%\pilss_backend_tests\pilss_tests_<uuid>.db`).
- `SQLITE_FALLBACK_URL` is pinned (`setdefault`) to the same disposable database, so the app's fallback switch can never resurrect the personal repo file during tests.
- A **fail-fast guard refuses any non-SQLite `DATABASE_URL`** (message names only the scheme) — the destructive suite can never be pointed at PostgreSQL.
- The schema is bootstrapped with a **synchronous** engine (`create_all`) so fresh runs don't depend on the external `db_bootstrap.py` and no pooled async connections leak across event loops.
- Session teardown disposes the pooled engines and deletes the DB (`-wal/-shm/-journal` included) **only when this run created it**; an externally supplied scratch DB is left untouched.

Supporting test adjustments: `test_database_config.py` now asserts the code-level default via `Settings.model_fields["SQLITE_FALLBACK_URL"].default` (env-independent) and builds the custom instance with `_env_file=None`; `test_seeding.py` uses `os.environ.setdefault` instead of stomping the harness's `DATABASE_URL`.

**Proof:**

| Evidence | Result |
| --- | --- |
| Full protocol run 1 (33 modules, default isolation) | **313 passed / 0 failed**, exit 0, 53.71s |
| Full protocol run 2 (same command, fresh disposable DB) | **313 passed / 0 failed**, exit 0, 53.67s — identical |
| Fallback module (final gate) | 1 passed, exit 0 |
| `backend/data/target_analysis.db` after runs | **absent** (and absent before) |
| Leftover temp DB files | **0** |
| Upload-test probe file | removed (absent after run) |

---

## 7. Android interactive verification outcome [FACT: blocked by environment]

**Environment state checked before attempting anything:** `adb devices` → empty; QEMU/emulator processes → none; AVD `Pixel_10_Pro_XL` exists and `emulator -list-avds` lists it. The known lifecycle limitation from 4-U/4-V/4-W (background emulator launches are terminated by this execution environment) is unchanged, so **no launch was repeated** — per the Stage 4-X instruction.

**APK status [FACT]:** current debug artifact `Mobile-App/app/build/outputs/apk/debug/app-debug.apk` — 49,812,582 bytes, SHA-256 `92C0968268CB79483CA41D5887E6EC923CA1EAC0AB9CB716A9DBE6224EE40959`, rebuilt/verified by the Android gate in this stage. Note: this is **not** byte-identical to the Stage 4-U interactive artifact (Stage 4-W changed `LoginViewModel.kt` / `LoginScreen.kt` / `ProfileContent.kt` for status honesty), so a fresh interactive pass is required before release claims about the UI.

**What could be verified:** unit tests (260/260) and the debug build; status-honesty logic (UNKNOWN/CHECKING/ONLINE/OFFLINE mapping, PAIRED label, auth-session badge) via `StatusHonestyTest.kt` + `ManualConnectionTest.kt`.

**What could not [FACT]:** launch/login/manual login/home/session list/detail/profile/logout/relaunch flows on a device; real API interaction from the emulator; screenshots.

**Exact commands for the owner (normal local terminal, platform running):**

```powershell
# 1. Start the emulator
& "D:\Android\Sdk\emulator\emulator.exe" -avd Pixel_10_Pro_XL -no-snapshot-save -no-boot-anim

# 2. Wait for boot (second terminal)
& "D:\Android\Sdk\platform-tools\adb.exe" wait-for-device
& "D:\Android\Sdk\platform-tools\adb.exe" shell getprop sys.boot_completed   # expect 1

# 3. Forward the API port (backend started with start_platform.py)
& "D:\Android\Sdk\platform-tools\adb.exe" reverse tcp:8000 tcp:8000

# 4. Launch the app
& "D:\Android\Sdk\platform-tools\adb.exe" shell am start -n org.pilss.mobile/.MainActivity
```

If `adb reverse` intermittently refuses connections (4-U finding), re-create the rule and retry. Screenshot: `adb exec-out screencap -p > shot.png` (use `cmd /c` for redirection on Windows).

---

## 8. Workstation / camera verification outcome [FACT: no hardware]

**Contract verified by inspection + tests:**

- Workstation health contract: `GET /api/v1/mobile/health` returns a minimal static identity payload (`service/status/version/protocol_version`) with no config, paths, DB details or user data; stateless and unauthenticated (`app/main.py:1431-1454`; `test_mobile_health.py` — 4 tests green, including "exposes no secrets/infrastructure" and statelessness).
- Per-address reachability honesty: the Android badge resolves `NOT_CONFIGURED / UNKNOWN / CHECKING / ONLINE / OFFLINE` from an **actual probe of the configured address** (never from mere configuration; failed/malformed/timeout states are offline; pending/unknown never render as online) — `StatusHonestyTest.kt` (8 tests) + `ManualConnectionTest.kt` (+4 tests), all green.
- Camera status is **not** inferred from API health: the app uses a dedicated authenticated `GET /api/v1/camera/ping` diagnostics call and an independent MJPEG stream state machine (`STOPPED/CONNECTING/STREAMING/ERROR/OFFLINE/NO_FRAME`); "camera failure is independent of the session" is asserted by `Stage12ResilienceTest` (bounded retries → ERROR, server close does not fail the session). Backend authorization of `/camera/ping` is covered by `test_authorization_matrix.py` / `test_role_escalation.py` (green).
- Connection errors do not fabricate success: stream/liveness errors resolve to explicit ERROR/OFFLINE states; session/detection state only advances from real API responses (verified by the resilience and manual-session tests).

**What cannot be verified here [FACT]:** a real reachable workstation showing ONLINE, a real unreachable workstation showing OFFLINE over the LAN, the live MJPEG stream, and end-to-end live session detection/scoring on hardware. The protected CV/detection/scoring core was not modified, and no hardware results were invented.

---

## 9. Complete regression results [FACT]

All backends gates ran with **no external `DATABASE_URL`**, i.e. relying on the new per-process disposable DB. Logs: `C:\Users\naree\AppData\Local\Temp\opencode\s4x\`.

### 9.1 Backend

| Gate | Command (from `backend/`) | Result | Exit |
| --- | --- | --- | --- |
| Focused policy/lifecycle block (13 modules: CORS/CSRF, proxy, devices, manual login, migration, upload, DB config, sessions/history, auth, authorization ×3) | `python -m pytest <13 modules> -q` | **175 passed / 0 failed**, 29.24s | **0** |
| **Full protocol run 1** (33 modules) | `python -m pytest <33 modules> -q` | **313 passed / 0 failed**, 53.71s | **0** |
| **Full protocol run 2** (repeatability) | identical command | **313 passed / 0 failed**, 53.67s | **0** |
| Fallback module (final gate) | `python -m pytest tests/test_database_fallback.py -q` | **1 passed**, 0.04s | **0** |
| Extended CV/calibration (5 modules) | `python -m pytest tests/test_cv_engine.py tests/test_full_calibration_pipeline.py tests/test_rectified_zones.py tests/test_rifle_match.py tests/test_rifle_zones.py -q` | **4 passed**, 8.37s | **0** |
| Upload-serving (previously uncollectable) | included in the 33-module protocol | **4 passed** | **0** |

**Separations requested by §11:**

- **Verified passing:** all of the above. Compared with the Stage 4-W baseline: 307→313 passed; **2→0 failed** (the two migration tests now pass); the pre-existing collection error is gone.
- **Genuine product regressions:** **none found** in any gate.
- **Environment-dependent failures:** **none** in this run (the only environment caveats are the absent emulator/hardware and the missing deployment values, not test failures).
- **Missing deployment configuration:** `APP_ENV`/`CORS_ORIGINS`/`TRUSTED_PROXY_IPS` (§3, §4).
- **Missing hardware verification:** Android interactive, camera/workstation hardware (§7, §8).

### 9.2 Web (from `frontend/`)

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Unit/component | `npm run test -- --run` | **45 files / 261 tests passed**, 18.35s | **0** |
| Types | `npx tsc --noEmit` | no output (clean) | **0** |
| Production build | `npm run build` | `BUILD SUCCESSFUL`-equivalent: Turbopack build green, **7/7 static pages**, 5 routes | **0** |
| Lint | `npx eslint src -f json -o …\eslint-4x.json` | **99 errors / 80 warnings = 179** — exactly the 4-W baseline | **1** (pre-existing; unchanged) |

No lint delta was introduced by this stage (the 4-X delta touched only backend test files).

### 9.3 Android (from `Mobile-App/`, `ANDROID_HOME=D:\Android\Sdk`)

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Unit + debug build | `.\gradlew.bat :app:testDebugUnitTest :app:assembleDebug --console=plain` | `BUILD SUCCESSFUL` (42 tasks up-to-date) | **0** |
| Unit tests (forced rerun) | `.\gradlew.bat :app:testDebugUnitTest --rerun-tasks --console=plain` | `BUILD SUCCESSFUL` (24 tasks executed, 57s) | **0** |
| Test result tally | 41 result files | **260 tests / 0 failures / 0 errors / 0 skipped** | — |
| APK | `app\build\outputs\apk\debug\app-debug.apk` | 49,812,582 bytes, SHA-256 `92C0968268CB79483CA41D5887E6EC923CA1EAC0AB9CB716A9DBE6224EE40959` | — |
| Interactive emulator | `adb devices` + process check | **not available** (empty); not relaunched; see §7 | n/a |

---

## 10. Files changed and rationale (Stage 4-X delta)

| File | Change (vs HEAD, `git diff --numstat`) | Rationale |
| --- | --- | --- |
| `backend/tests/conftest.py` | +122/−3 | Disposable per-run SQLite DB, fallback pinning, non-SQLite fail-fast guard, sync schema bootstrap, verified cleanup — fixes the pre-existing non-idempotence and protects personal data |
| `backend/tests/test_migrate_sqlite_to_pg.py` | +33/−13 | Two "real source" tests moved onto the deterministic synthetic authoritative fixture (`patch_authoritative`); CLI assertions preserved; docstring documents the absent personal snapshot |
| `backend/tests/test_upload_serving.py` | +37/−15 | Stale `serve_upload` import replaced by HTTP-level tests against the live StaticFiles route; all original assertions preserved |
| `backend/tests/test_database_config.py` | +10/−3 | Env-independent assertion of the code-level fallback default (the harness now pins the runtime value) |
| `backend/tests/test_seeding.py` | +23/−2 vs HEAD (includes pre-existing WIP; the 4-X edit is the single `os.environ` `setdefault` plus comment) | Never stomp the harness's isolated `DATABASE_URL` |

Total for the 4-X delta: **+225/−36** across the five tracked files.

**Untouched:** `start_platform.py` (worktree blob verified), `frontend/package.json`, `frontend/package-lock.json`, all backend application code, CV/detection/scoring/localization/camera-capture/frame/streaming/image code, the separate result-collection backend, Android sources, and the Stage 4-T authorization policy. No dependency added. No commit/stage/push.

---

## 11. Remaining operator actions

**[DECISION] 1. Production CORS (required before any non-LAN exposure):**

| Variable | Expected format | Notes |
| --- | --- | --- |
| `APP_ENV` | `production` | Anything else keeps the LAN development convenience |
| `CORS_ORIGINS` | JSON array of exact `scheme://host[:port]` origins | e.g. `["https://<real-host>"]`; `*`, empty and malformed values stop production startup; only dev origins ⇒ warning |

**[DECISION] 2. Proxy topology (only if a reverse proxy exists):** `TRUSTED_PROXY_IPS` — JSON array of IPv4/IPv6 addresses or CIDR ranges, e.g. `["10.0.0.0/24"]`; leave empty for direct-client mode. Verify the proxy overwrites/appends `X-Forwarded-For` (warning is emitted in production otherwise).

**[DECISION] 3. Ratify the device-registry policy:** developer-only inventory/detail/revocation, no `MobileDevice` row for manual logins (§5). No change needed if this matches the intended product policy.

**[DECISION] 4. Run one interactive Android pass** with the current APK using the §7 commands (login → manual login → home → session list/detail → profile → logout → relaunch, plus the honest workstation badge: UNKNOWN/CHECKING/ONLINE/OFFLINE and PAIRED for a paired-but-unverified device).

**[DECISION] 5. Hardware validation when available:** real workstation ONLINE/OFFLINE, camera ping + live MJPEG, live session detection/scoring (no fabrication of results).

**[DECISION] 6 (optional).** One-time migration rehearsal against the real personal snapshot: `python -m scripts.migrate_sqlite_to_pg --sync --source backend/data/target_analysis.db --report-out …` — read-only dry-run.

**Environment note:** the test suite now refuses to run against a non-SQLite `DATABASE_URL` and provisions its own disposable database; do not point `DATABASE_URL` at production PostgreSQL.

---

## 12. Prioritized release checklist and suggested Git commands

**Checklist (in order):**

1. Set `APP_ENV=production` + real `CORS_ORIGINS` (and `TRUSTED_PROXY_IPS` if used); verify the backend starts and refuses a wildcard/empty config (safe failure).
2. Ratify the device-registry policy (§5).
3. Run the interactive Android pass (§7) with the current APK.
4. Hardware pass for workstation/camera when hardware is available (§8).
5. Optional real-snapshot migration rehearsal (§11.6).
6. Review the working tree, then stage/commit/push manually (commands below).

**Suggested Git commands (for review; nothing was executed):**

```powershell
# 1. Inspect before staging
git status --porcelain
git diff --stat
git diff -- backend/tests/conftest.py backend/tests/test_database_config.py `
    backend/tests/test_seeding.py backend/tests/test_upload_serving.py `
    backend/tests/test_migrate_sqlite_to_pg.py

# 2. Stage (review the full list first; includes all earlier-stage WIP)
git add -A
git status

# 3. Commit (single release-prep commit; adjust the message as desired)
git commit -m "Stage 4-X: isolate backend test DB, fix migration/upload tests, final release prep"

# 4. Push
git push origin main
```

**Appendix — evidence index (outside the repo):**

| Artifact | Path |
| --- | --- |
| Focused backend log | `…\opencode\s4x\focused-4x.log` |
| Full protocol runs 1 & 2 | `…\opencode\s4x\fullsuite-4x-run1.log`, `…run2.log` |
| Fallback log | `…\opencode\s4x\fallback-4x.log` |
| Web logs | `…\opencode\s4x\vitest-4x.log`, `tsc-4x.log`, `build-4x.log`, `eslint-4x.json` |
| Android logs | `…\opencode\s4x\gradle-4x-combined.log`, `gradle-4x-forced.log` |
| Repo snapshots | `…\opencode\s4x\porcelain-4x.txt`, `diffstat-4x.txt` |
| Harness scripts | `…\opencode\s4x\run_fullsuite_4x.ps1`, `run_web_4x.ps1`, `run_android_4x.ps1` |
| Hygiene scan | `…\opencode\s4x\secret_scan.py` |
