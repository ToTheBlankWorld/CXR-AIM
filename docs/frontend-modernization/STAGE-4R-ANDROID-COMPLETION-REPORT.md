# Stage 4-R — Android Completion Report

**Stage:** 4-R (mobile manual login end-to-end · authenticated data access · authorized fixes)
**Date:** 2026-10-19 · **Baseline commit:** `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b` (branch `main`, all changes left uncommitted for the owner)
**Verdict: PASS** for the authorized scope — every demonstrated/authorized fix is implemented and verified (unit + build + live API + emulator E2E). Residual items are explicitly itemized in §7 (2 blocked-by-authorization, 2 owner questions, 2 environment observations, 1 cosmetic).

---

## 1. Ownership classification (evidence-based)

| Class | Surface | Evidence |
|---|---|---|
| **MY_APP** | `Mobile-App/**` (Android client, `org.pilss.mobile`, versionCode 10 / `1.0.0-stage12`) | Client was built + installed + driven on `emulator-5554`; all client-side Stage 4-R edits are in this tree. |
| **MY_APPLICATION_BACKEND** | `backend/app/**` (FastAPI app) | Routers (`mobile.py`, `auth.py`, `admin.py`), security, core live here; the mobile router is mounted from `backend/app/main.py`; all backend fixes in this stage are in this tree. |
| **FRIEND_RESULT_COLLECTION_BACKEND** | **Not present in this repository** | Repo inventory found no separate service/process/port for result collection. The mobile-facing result reads (`/api/v1/sessions/active*`, `/sessions/{id}`, shots, statistics) are implemented inside `backend/app/main.py` (MY_APPLICATION_BACKEND) and were **not modified**. Nothing owned by any third party was touched. |
| **SHARED_CONTRACT** | `docs/mobile/API_CONTRACT.md`, `docs/mobile/AUTHENTICATION.md`; the Android↔backend DTO contract (`Mobile-App .../data/dto/AuthDtos.kt`, `PilssApi.kt`) | Docs updated **additively** only (new route row + manual-login section + audit events). The client DTO/endpoint already matched §4.1 exactly — the shared contract defect was on the server side. |
| **UNKNOWN_OWNER** | None in the changed surface | Pre-existing WIP outside this stage (`start_platform.py`, `frontend/package*.json`, unrelated web/mobile files) verified untouched by hash/diff (§9). |

Authorization basis: `docs/frontend-modernization/PROTECTED-CORE.md` (classification + verification duty), `docs/frontend-modernization/STAGE-4P-HANDOFF.md` §4.1 (exact `manual-login` contract), and the Stage 4-R instruction set (itemized authorization for the protected-core route-order fix and the AI-verifier authorization fix).

## 2. Implemented fixes (F1–F5)

### F1 — `POST /api/v1/mobile/auth/manual-login` (backend, per STAGE-4P-HANDOFF §4.1)
- `backend/app/routers/mobile.py:443-530`: local `MobileManualLoginRequest` (defined here deliberately — `app/schemas/schemas.py` is a protected detection/scoring contract) + route `POST /auth/manual-login`.
- Parity with the paired flow: same Argon2 verification, same shared web rate limiter (`login_rate_limited()` / `login_limiter`), 256-bit opaque token, **SHA-256-only storage** (`hash_token`), 24 h TTL, audit `MOBILE_MANUAL_LOGIN_SUCCESS` / `MOBILE_MANUAL_LOGIN_FAILED`.
- Deliberately **device-unbound**: no `MobileDevice` row required or created; `AuthSession(device_id=None)`.
- Tests: `backend/tests/test_mobile_manual_login.py` (9 tests). Documented in `API_CONTRACT.md`/`AUTHENTICATION.md`.
- Never redirects the client to the paired `/auth/login` (which requires an active paired `device_id`).

### F2 — AI-verifier toggle authorization + audit (backend) and web client credential forwarding
- `backend/app/core/roles.py`: `+ TECHNICIAN_ROLE` (1 line).
- `backend/app/security/dependencies.py`: `+ require_technician` (technician-or-developer gate; additive — nothing previously guarded was weakened).
- `backend/app/main.py:1457-1489`: plain `set_ai_verifier()` helper kept (an existing unit test imports it directly); the HTTP route is now `set_ai_verifier_config` with `Depends(require_technician)`, writes audit `AI_VERIFIER_TOGGLED` (`enabled <prev> -> <new>`), commits. The GET status read stays open (secret-free diagnostics; asserted by test).
- `frontend/src/app/page.tsx` (+5/−1): toggle `fetch` now sends `credentials: "include"` so a signed-in technician's click still works with the new auth requirement.
- Tests: `backend/tests/test_config_ai_verifier_authz.py` (5 tests).

### F3 — `/sessions/active*` route order (protected-core, itemized authorization)
- `backend/app/main.py`: moved `GET /sessions/{session_id}` **after** the literal `/sessions/active` and `/sessions/active/all` routes + a `NOTE (Stage 4-R, finding F3)` (lines 743-745). Fixes `GET /sessions/active` answering 404 because `"active"` was captured as a session id.
- Tests: `backend/tests/test_sessions_active_route.py` (3 tests).

### F4 — Android: manual (unpaired) sessions could not read authenticated data
Root cause: every data screen hard-gated on a QR pairing (`pairingStore.loadPaired() ?: return`), so a valid manual login produced dead screens (the E2E failure signature: no authenticated calls, no server-side log lines). Fix = one consistent address policy mirroring `AuthManager.workstationAddress()`: **paired endpoint wins, otherwise the explicit manual configuration**, fail-closed when neither exists.

| File | Change |
|---|---|
| `.../PilssApplication.kt` | Container-level `workstationAddress` resolver (paired ?: manual config); wired into the realtime WS address provider, the camera-stream address provider, and `SessionRepository(configStore = …)`. |
| `.../data/repository/SessionRepository.kt` | `workstationAddress()` falls back to the manual configuration (authoritative session/shots/statistics reads work device-unbound); optional `configStore` parameter. |
| `.../ui/screens/LiveSessionViewModel.kt` | Address resolver for `loadActiveSessions()`; optional `configStore` parameter. |
| `.../ui/screens/DevicesContent.kt` | `load()`/`revoke()` use the resolver; composable wires `container.configStore`. |
| `.../ui/screens/AuditContent.kt` | `load()` uses the resolver; composable wiring. |
| `.../ui/screens/DiagnosticsContent.kt` | `refresh()` uses the resolver; composable wiring. |
| `.../ui/screens/ShooterHomeContent.kt` | `refresh()` uses the resolver; workstation display shows the resolved endpoint; composable wiring. |
| `.../ui/screens/shell/AuthenticatedShell.kt` | Passes `container.configStore` to the shooter-home/live/devices view models and to `ShooterHomeContent`. |
| `app/src/test/java/org/pilss/mobile/ManualSessionDataAccessTest.kt` (new) | 8 focused regression tests (see §5). |

Notes: optional trailing constructor parameters (default `null`) keep every existing test/call site source-compatible; production wiring passes the real config store at all construction points. **Heartbeat intentionally stays paired/device-bound only** — manual sessions are device-unbound and the backend heartbeat requires a device. No protocol, streaming, or visual behavior was changed; only endpoint resolution.

### F5 — Documentation
- `docs/mobile/API_CONTRACT.md` (+1 row) and `docs/mobile/AUTHENTICATION.md` (+9/−1): manual-login route, device-unbound session semantics, new audit events.

## 3. Protected-core touch log

**Only one protected-core file was changed: `backend/app/main.py` (+47/−11), under the stage's explicit itemized authorization.** Exact hunks (diff vs pre-edit snapshot `%TEMP%\opencode\s4r-preedit`):

1. **Imports** — added `Request` to the FastAPI import; added `from app.security.audit import write_audit` and `from app.security.dependencies import get_client_ip, require_technician` (with comment referencing finding F2).
2. **Route order (F3)** — removed `get_session_detail` from before the literal active routes (replacing it with the `NOTE (Stage 4-R, finding F3)` comment at line 743) and re-inserted it **after** `/sessions/active/all`; the function body is byte-identical.
3. **AI-verifier route (F2)** — the decorated `set_ai_verifier` became a plain helper (legacy test import preserved) and the new guarded, audited `set_ai_verifier_config` route was added (`main.py:1466`).

Verification duty (PROTECTED-CORE.md §5): no diff under `backend/src/`, `backend/modules/`, `backend/configs/`, `backend/data/`, `backend/uploads/`, `requirements.txt`, `backend/requirements.txt`, `backend/dry_check.py`, `pipeline.py`, `core/config.py`, `models/`, `schemas/`, `services/`, `AprilTagProvider/`; `backend/data|uploads|debug` status clean; `start_platform.py` blob/diff hashes match the Stage 1 records exactly (§9).

## 4. Change inventory (stage delta, for the owner's commit)

Backend: `app/core/roles.py`, `app/security/dependencies.py`, `app/routers/mobile.py`, `app/main.py`; tests `test_mobile_manual_login.py`, `test_config_ai_verifier_authz.py`, `test_sessions_active_route.py`.
Web: `frontend/src/app/page.tsx`.
Docs: `docs/mobile/API_CONTRACT.md`, `docs/mobile/AUTHENTICATION.md`.
Android: the 8 files listed in §2-F4 + new `ManualSessionDataAccessTest.kt`.
(Unrelated pre-existing WIP in the working tree — e.g. `start_platform.py`, `frontend/package*.json`, other web/mobile files — is untouched and preserved. No staging/commit performed.)

## 5. Verification — unit / build / live (separately reported)

### Backend unit tests
- Command: fresh scratch SQLite DB (`%TEMP%\opencode\s4r-tests\target_analysis.db`) + `python -m pytest` on the 13 relevant files, **single run** (the suite is stateful cross-run: `test_auth_endpoints.py::test_last_active_developer_protection` deactivates other developers and never restores them — documented pre-existing behavior; always re-create the DB).
- Result: **148 passed, 1 failed** — the only failure is the pre-existing `test_csrf_blocks_untrusted_origin` (see §7). 131 baseline tests intact; all **17 new tests pass** (9 + 5 + 3). Log: `%TEMP%\opencode\s4r-backend-postfix2.log`.

### Android unit tests + build
- `:app:testDebugUnitTest :app:assembleDebug` (rebuild after the F4 fix; test task executed, not cached): **40 suites / 248 tests, 0 failures, 0 errors, 0 skipped** (baseline 240 + 8 new). Source of truth: `app/build/test-results/testDebugUnitTest/*.xml`.
- New suite `ManualSessionDataAccessTest`: manual address used when unpaired (live sessions, devices load+revoke, audit, diagnostics, session repository, shooter home), no request when neither paired nor configured (fail-closed), paired wins over manual, shooter-home workstation display. Log: `%TEMP%\opencode\s4r-gradle-fix.log`.
- APK: `Mobile-App/app/build/outputs/apk/debug/app-debug.apk` — 49,790,922 bytes, sha256 `ED0F93BDF3579E5DD4DD5788ADEBDAC8917DE4B5C85DC6921B0E41267742B6D7`, installed on `emulator-5554` (`install -r` → Success). (An earlier pre-fix build had sha256 `86B97E22…`; only `emulator-5554` was ever used.)

### Web unit + build gates
- `npx vitest run`: **45 files / 258 tests passed** (baseline). Log: `s4r-web-vitest.log`.
- `npx tsc --noEmit`: **exit 0**. `npm run build` (Next.js 16.2.7): **exit 0** (7/7 static pages). Logs: `s4r-tsc.log`, `s4r-web-build.log`.
- `npm run lint`: **179 problems (99 errors, 80 warnings) — byte-identical to the pre-existing baseline** (exit 1 expected). No new lint problems from this stage. Log: `s4r-web-lint.log`.

### Live API checks (platform running, real PostgreSQL)
From `%TEMP%\opencode\s4r-live-checks.log`:
- health 200; unauth toggle POST → 401; developer login 200; authorized toggle 200 (`False`) → restored 200 (`True`); audit shows `AI_VERIFIER_TOGGLED` rows incl. `enabled False -> True`.
- `manual-login 200` — `authenticated=True token_len=43 token_type=Bearer expires_at=2026-10-20T06:03:40Z user=cxrjhaan role=developer`; bearer `/auth/me` 200; mobile logout 200; web logout 200.

### Emulator E2E (`emulator-5554`, `adb reverse tcp:8000 tcp:8000`; app logs in via the manual-workstation UI)
Server-side evidence (`s4r-app-requests.log`, filtered from the platform log): `POST /api/v1/mobile/auth/manual-login 200` → `GET /auth/me 200` → `GET /api/v1/sessions/active/all 200` (×2) → `GET /api/v1/mobile/devices?limit=200 200` → `GET /admin/audit-logs?limit=100 200` → `POST /api/v1/mobile/auth/logout 200` — and a second full cycle with the same pattern.
UI evidence (dumps saved in `%TEMP%\opencode\s4r-evidence\`): authenticated developer shell; Home summary **“3 active · 7 total”** real device registry; Live **“NO ACTIVE SESSIONS”** (honest empty — no session running); Devices tab renders **real device rows** (e.g. `0e789373 | ANDROID · 0.6.0-stage6 | stale | Last seen … | REVOKE`); Audit renders **real audit entries** incl. `MOBILE_MANUAL_LOGIN_SUCCESS` for `cxrjhaan`; logout returns to the manual login screen (“QR pairing is not required for manual login”); relaunch restores the session via bearer `/auth/me`.
DB probe (`s4r-session-probe.log`, read-only): `auth_sessions` rows are device-unbound (`device_id=None`) with 64-hex-char token hashes; total returned to 15 after logout → **logout deletes the manual session row (no dangling sessions)**.
Session revoke was **not** exercised live (mutating device state, not authorized) — covered by unit test only.

## 6. Documented pre-existing issues (unchanged)

1. **CSRF/CORS production default** — `backend/app/core/config.py` `CORS_ORIGINS: List[str] = ["*"]`; the pre-existing `test_csrf_blocks_untrusted_origin` failure. Protected-core file; security-policy decision → **not fixed**, question for the owner in §8.
2. **Legacy `/health` poll 404s** — the app polls `GET /health` (404; backend exposes `/api/v1/mobile/health` 200). The “Workstation online” chip reflects configuration presence, not live health. Pre-existing; not changed (client behavior change outside authorized scope).
3. **Reverse-tunnel stale connection (environment)** — after an idle period, the first authenticated GET through `adb reverse` can fail at transport level (no server-side log line) with the app’s honest “Unable to reach TARIS workstation.” + RETRY, which recovers immediately (confirmed multiple times). Consistent with the 5 s server keep-alive closed over the reverse tunnel; normal LAN behavior should retire the pooled socket cleanly. No code/config change made (no demonstrated non-environment need).
4. **Backend test-suite statefulness** — `test_last_active_developer_protection` leaves developers deactivated; methodology is fresh DB + single run (already documented at `test_mobile_pairing.py:38-42`).

## 7. Blocked / deferred (needs authorization or a decision)

- **Training-session create/close runtime verification** (Live detail, WS statistics, camera stream with a real session): requires explicit authorization; unit/mocks only otherwise. The WS+camera **address wiring** for manual sessions is implemented but not live-verified for lack of an active session.
- **B1 — mobile admin role policy**: client mobile-admin surfaces are developer/technician-gated; backend device registry is `require_developer` (`mobile.py:597-660`). Whether technicians should manage devices from mobile is an undefined product/security policy — question below, nothing invented.
- **CSRF/CORS default** (§6.1) — owner/security decision.

## 8. Questions for the owner

1. Should the CSRF/CORS default (`CORS_ORIGINS=["*"]` with `allow_credentials`) be tightened for production, and who owns that security-policy change (protected core)?
2. B1: is developer-only access to the mobile device registry the intended policy, or should technicians be able to list/revoke devices from the app?
3. Should the app’s “Workstation online” indicator switch from config-presence to the real `/api/v1/mobile/health` result (separate small client change)?

## 9. Integrity

- No stage/commit/push; all work left as uncommitted WIP for the owner (porcelain 107 → includes pre-existing WIP).
- `start_platform.py`: blob hash `6714c92624e0eedd8d40f685ecc17392389b350d`, diff hash `263a1b048d1651673e6ec3dc02374012ac52f314` — both match the Stage 1 records exactly (untouched).
- No dependency/build-config changes by this stage (`package.json`/`package-lock.json`/`requirements*.txt` untouched).
- Protected-core diff stat: empty (only the authorized `main.py` delta, §3).
- Credentials/tokens/secrets were never printed; the credential file is read solely to fill the login form on the emulator.

## 10. Release readiness

**Ready to commit as a unit** (all suites green: backend 148+1 pre-existing, Android 248, web 258, tsc/build 0). Residual items are itemized and do not block the manual-login feature: manual login → authenticated read-only data → logout works end-to-end on device. Live session-detail/WS verification needs the session-create authorization; the two security-policy questions should be resolved before any production release.

## 11. Evidence artifacts (`%TEMP%\opencode\`)

`s4r-backend-postfix2.log`, `s4r-gradle-fix.log`, `s4r-web-vitest.log`, `s4r-tsc.log`, `s4r-web-build.log`, `s4r-web-lint.log`, `s4r-live-checks.log`, `s4r-platform.log` (full first-run request log), `s4r-platform2.log` (restarted platform), `s4r-session-probe.log`, `s4r-app-requests.log` + `s4r-evidence\s4r-*.xml` (UI dumps), `s4r-preedit\*` + `s4r-preedit-diffs.txt` (pre-edit snapshots/diffs).
