# Stage 4-Q — Final Integration & Release Verification Report

**Date:** 2026-10-19
**Revision:** branch `main` @ `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b` (origin/main `c676b58e6f084cade15178061c354cba32f355b4`); 4-P changes uncommitted (0 staged / 37 modified / 55 untracked)
**Method:** read-only Gate 0 on backend-owned surfaces; live platform via `start_platform.py`; web E2E in a real browser (CDP, port 9333); Android E2E on `emulator-5554` with the debug APK (app data preserved); regression gates re-run; no backend code, no protected files, and no dependencies were modified.

**Reference documents:** `STAGE-4P-HANDOFF.md` §4.1 (manual-login contract, incl. mapped 404 message), `API-INVENTORY.md`.

---

## Verdict: **PARTIAL**

Release sign-off is withheld — the web frontend and Android client behaved correctly on every path reachable during this stage (fail-closed authentication, honest error states, all regression gates green), but two Gate 0 preconditions are unmet and several flows are not exercisable without persistent-data mutation:

1. **Gate 0 #1 unmet — `POST /api/v1/mobile/auth/manual-login` does not exist** (absent in worktree, HEAD, and all branches; live probe and both app attempts return 404). The Android authenticated surface cannot be verified end-to-end.
2. **Gate 0 #5 unmet — no backend-owner documentation of the authorization contract** for the unauthenticated read endpoints (observed behavior recorded in §7).
3. Session create/close, session details/switching, exports, and shot attribution were **not testable** (no active session exists, no session-history UI, and mutation of persistent data was not authorized).

---

## 1. Gate 0 — backend readiness (7 read-only checks)

| # | Check | Result | Evidence |
|---|---|---|---|
| 1 | `manual-login` route present in code (worktree / HEAD / all branches) | **UNMET — absent** | route search: 0 hits in `D:\CXR-AIM-2` worktree, `ade6f1ba…`, all branches |
| 2 | `manual-login` route live (runtime probe) | **UNMET — `404 {"detail":"Not Found"}`** | curl probe + browser-context fetch probe + 2 Android app attempts (server log) |
| 3 | Backend liveness / mobile health | **PASS** | `GET /api/v1/mobile/health` → `200 {"service":"PILSS","status":"online","version":"0.1.0","protocol_version":1}` |
| 4 | Mobile auth surface (paired-login route) | **PARTIAL** | `POST /api/v1/mobile/auth/login`: `422` malformed body, `401` invalid device credentials — route exists but requires a paired device (`device_id` mandatory); unsuitable for the manual flow (per §4.1) |
| 5 | Authorization contract documented by backend owner | **UNMET — absent** | see §7 (observed policy recorded; no owner documentation) |
| 6 | Authorized non-production account usable | **PASS** | account `cxrjhaan` credential hash-verified pre-run; web login `200`; session revoked via logout afterwards |
| 7 | Data environment | **PASS (with gap)** | PostgreSQL `postgres@127.0.0.1:5434/pilss_db` reachable; sessions readable; **no active session** (`GET /api/v1/sessions/active/all` → `[]`) |

Probe matrix (16 read-only probes): `%TEMP%\opencode\s4q-backend-probes.txt`.

## 2. Web E2E (real browser, CDP — runtime evidence)

- Signed-out dashboard renders with the `SIGN IN` call-to-action; login `200` with the authorized account → shell loads; app state survives a full reload (`reload-state.png`).
- **Fail-closed verified (runtime):** bad credentials → error, no session (`badcreds-error.png`); simulated backend failure (HTTP 500) and aborted network → failure UI, no session (`netfail-http500.png`, `netfail-abort.png`); malformed success-shaped responses handled as failure (`sim-malformed.png`); unauthenticated `/auth/me` → `401` never renders authenticated UI (`unauth-state.png`).
- Role views all render: shooter / technician / instructor / administrator (`menu-*.png`).
- Technician: Cameras view; Targets portal; AI Verify toggle (incident — §9); Import (headless picker is a no-op — not completed); Close (`click-cameras/targets/import/close.png`).
- Instructor: Review queue (`click-review.png`) + Unit 1A drill-in (`click-unit-1a.png`) → `GET /api/v1/units/personnel?unit_number=1A` `200` (4 personnel).
- Administrator: Requests / Devices / Audit panels all `200`, honest empty states where data is empty (`click-requests.png`, `click-devices.png`, `click-audit.png`).
- **Real logout (runtime):** `POST /auth/logout` `200` → `/auth/me` `401` → signed-out dashboard (`logout-state.png`).
- Unauthenticated boundary re-verified after logout: shared reads `200`; `/admin/*` and `/api/v1/mobile/devices` `401`.
- Console clean throughout (no errors).
- `GET /static/uploads/**` → `404` for target thumbnails (ORB-blocked) and avatars — **pre-existing data condition** (`backend/uploads/` contains only `.gitkeep`), not a client regression.
- Deliberately **not** visited: `/app-config` Pairing page (auto-POSTs `mobile/pairing/create` on authenticated load = persistent mutation) and the QR pairing happy path (camera-fed QR infeasible on an AVD).
- The "Workstation online" chip means "a workstation config is present" (`LoginScreen.kt` semantics), not a live health probe — **not** a stale-status defect.

## 3. Android E2E (emulator-5554 — runtime evidence)

- **As-found snapshot:** UI `0C72EE1A…` (16 765 B), config `BEBFEFE9…` (174 B; `workstation_host=127.0.0.1`, `workstation_port=8000`), session file `4AE8FFA8…` (1 136 B). Debug APK sha256 `86B97E22…` installed with `install -r` (versionCode 10, targetSdk 37; app data preserved — no clear/uninstall).
- **Onboarding replay** (as-found config temporarily swapped out to replay first-run; backup taken first: `config-backup.xml`): connect form → host `10.0.2.2`, port `8000` (`15/16/17-*.png`).
- **Local Network Permission gate (runtime request, not predeclared):**
  - Deny → honest `LOCAL NETWORK ACCESS BLOCKED` notice with explanation + `OPEN SETTINGS` / `DISMISS` (`19-lnp-denied.png`); `OPEN SETTINGS` navigated to Android Settings (nothing changed there; `20-open-settings.png`).
  - Retry → prompt shown again (`23-lnp-ask-again.png`) → Allow (`granted=true`; expected app process restart) → the pending connectivity test resumed (`24-lnp-allowed-test.png`).
- **Direct-LAN test (labeled):** host `10.0.2.2:8000` → login screen with `Workstation online` chip; backend saw `GET /api/v1/mobile/health 200` (**direct LAN**, server side).
- **Manual login attempt (direct LAN):** username/password filled → `SIGN IN` → backend `POST /api/v1/mobile/auth/manual-login → 404` → honest message **"TARIS is temporarily unavailable. Please try again."** (the mapped 404 message per §4.1), password field cleared, no session (fail-closed) — `25c-manual-login-result.xml`, `25-manual-login-error.png`.
- Rotation landscape/portrait — no crash (`26-landscape.png`, `26b-portrait.png`).
- HOME → relaunch — state preserved (`27-relaunch.png`).
- **Loopback diagnostic (labeled; kept distinct from direct-LAN):** after config restore (host `127.0.0.1`) + `adb reverse tcp:8000` — device-side TCP connect to `127.0.0.1:8000` succeeded only with the tunnel (`exit 0` vs `1` without) → app `SIGN IN` → backend saw `POST …/manual-login 404` through the tunnel (`29-loopback-login.png`) → `adb reverse --remove` afterwards.
- **Restoration:** config restored byte-exact `BEBFEFE9…`; session file unchanged `4AE8FFA8…`; final UI `0C72EE1A…` == as-found; permission line restored to as-found (`granted=false, flags=[USER_SENSITIVE_WHEN_GRANTED|USER_SENSITIVE_WHEN_DENIED]`); rotation settings returned to `accelerometer_rotation=1, user_rotation=0` (recorded at restore time; re-verified after teardown); no `adb reverse` left; `org.pilss.mobile/.MainActivity` resumed (re-verified after teardown).

## 4. Web regression gates (frontend/)

| Command | Result | Exit | Evidence |
|---|---|---|---|
| `npm test` (vitest run) | **45 files passed (45) / 258 tests passed (258)**, 18.83 s | **0** | `%TEMP%\opencode\s4q-web-vitest.log` |
| `npx tsc --noEmit` | clean (no output) | **0** | recorded exit 0 (empty output; no log retained) |
| `npm run build` (next build) | compiled; routes `/`, `/_not-found`, `/app-config`, `/login`, `/signup` | **0** | `s4q-web-build.log` |
| `npm run lint` (eslint) | **179 problems (99 errors, 80 warnings)** | **1** | `s4q-web-lint.log` — **identical to the pre-existing baseline** (no new issues from 4-P work) |

## 5. Android regression gates (Mobile-App/)

| Command | Result | Exit | Evidence |
|---|---|---|---|
| `.\gradlew :app:testDebugUnitTest :app:assembleDebug` | BUILD SUCCESSFUL (42 tasks) | **0** | `%TEMP%\opencode\s4q-android-build.log` |
| `.\gradlew :app:testDebugUnitTest --rerun-tasks` | BUILD SUCCESSFUL (1 executed, 23 up-to-date) | **0** | `s4q-android-test-rerun.log` |
| JUnit results (39 suites) | **tests=240, failures=0, errors=0, skipped=0** | — | `Mobile-App\app\build\test-results\testDebugUnitTest\*.xml` |
| APK integrity | sha256 `86B97E2232ABEEEC5505B5601FFE1967B6CE3BB0093A8325F1EFD8D45C308CDE` | — | `app-debug.apk` (versionCode 10, targetSdk 37) |

## 6. Fail-closed / authentication outcomes

- Web: bad credentials, HTTP 500, malformed response, and network abort never produced an authenticated state (verified via `/auth/me` `401` + rendered UI).
- Android: `manual-login` `404` → honest error, no token stored, password field cleared; direct-LAN and loopback network paths tested and labeled separately.
- Logout: real revocation (`POST /auth/logout 200`; subsequent `/auth/me` `401`; signed-out UI).

## 7. Authorization observations

Observed unauthenticated behavior (read-only probes):

- **`200`:** `/api/v1/sessions?limit=…`, `/api/v1/sessions/active/all`, `/api/v1/shots/review`, `/api/v1/targets`, `/api/v1/pipeline/config`, `/api/v1/units/shooters`, `/api/v1/config/ai-verifier`.
- **`401`:** `/auth/me`, `/admin/users`, `/admin/audit-logs`, `/api/v1/mobile/devices`.
- Findings:
  - **F1 (Gate 0 #5):** this policy is undocumented by the backend owner — release consumers cannot know which data is intentionally public. (Observed behavior recorded above; no code was changed.)
  - **F2:** `POST /api/v1/config/ai-verifier` accepted a state-changing write **without an authenticated session** (observed during the §9 restore). Pre-existing backend behavior, flagged for backend-owner review; not introduced by the client work.
  - **F3:** `GET /api/v1/sessions/active` is shadowed by `/api/v1/sessions/{id}` (returns `404 {"detail":"Session not found"}`), while the client correctly uses `/api/v1/sessions/active/all` (`200`). Read-only observation.

## 8. Environment restoration & integrity

- **Processes stopped:** backend (uvicorn reloader + server child), frontend (npm/next tree), and the launcher shell all terminated; ports **3000/8000 refused** (connect tests `False`); CDP Chrome stopped (port 9333 released). PostgreSQL (`:5434`) left running — pre-existing shared service, started/stopped by neither team.
- **Repository:** `git status --porcelain` **identical to the pre-run baseline** (92 entries: 0 staged / 37 modified / 55 untracked; `Compare-Object` = identical).
- **Protected files unchanged:**
  - `start_platform.py` blob `6714c92624e0eedd8d40f685ecc17392389b350d`
  - `frontend/package.json` sha256 `16890DC217A5BE86017609FA708BBD67D447AA4C8F12CF0DC0457C3A443A9345`
  - `frontend/package-lock.json` sha256 `311C897CFB23F6E4C0BEB29962656ACF4C77AACC2E0F6D692A529EC6406256E1`
- **Stray-file incident (self-inflicted, resolved):** 21 temporary evidence XMLs appeared in the repo root because the dump helper's final XML re-save resolved against the stale process working directory (Windows PowerShell 5.1 does not synchronize `[Environment]::CurrentDirectory` with the provider location on some native/.NET paths). All 21 files were relocated to `%TEMP%\opencode\s4q-evidence\repo-saves\`; **zero tracked files were affected**, and the baseline was re-verified afterwards.
- **Android device:** final state re-verified after teardown — as-found UI/config/session hashes, as-found permission line, no `adb reverse`, MainActivity resumed.
- **Database:** no sessions, pairings, devices, shots, or exports were created; the only side effect was `last_active_at` on the authorized account. No audit row was produced by the AI-verifier toggle (newest audit row remains 2026-10-08).

## 9. Mutation ledger & AI-verifier incident

All state-changing requests to the platform during this stage (server-side log `%TEMP%\opencode\s4q-platform.log`):

| Request | Count | Outcome |
|---|---|---|
| `POST /auth/login` | 1× `200` | authorized non-production account (`cxrjhaan`); session cookie issued, later revoked |
| `POST /auth/login` | 2× `401` | bad-credential fail-closed checks — rejected |
| `POST /auth/logout` | 1× `200` | session revoked (`/auth/me` → `401` after) |
| `POST /api/v1/mobile/auth/manual-login` | 3× `404` | 1 Gate 0 probe + 2 app attempts (direct-LAN, loopback) — no state (route absent) |
| `POST /api/v1/mobile/auth/login` | 1× `422`, 1× `401` | malformed body / invalid device credentials — rejected (dummy probes) |
| `POST /api/v1/config/ai-verifier?enabled=false` | 1× `200` | **incident:** accidental toggle-off (technician hotbar “AI Verify” is a toggle button) |
| `POST /api/v1/config/ai-verifier?enabled=true` | 1× `200` | **restore**; final `GET` → `{"enabled":true}` |
| `OPTIONS` (CORS preflight) | 3× `200` | not mutations |

**AI-verifier incident disclosure:** the toggle-off was detected immediately, reverted via `POST ?enabled=true`, and verified by a final `GET` (`{"enabled":true}`) and by the absence of any new audit row. No other client-visible setting was changed.

## 10. Blockers & limitations

- **B1 (Blockers):** `manual-login` backend route absent → Android authenticated E2E (post-login shell) unverifiable.
- **B2 (release gate):** no backend-owner authorization documentation (Gate 0 #5).
- **B3:** session create/close, session details/switching, exports, shot attribution — no active session, no session-history UI, and persistent-data mutation not authorized.
- **L1:** QR pairing happy path infeasible (no camera-fed QR on the AVD); `/app-config` Pairing page deliberately unvisited (auto-creates a pairing).
- **L2:** Import file picker is a no-op under headless testing — not exercised.
- **L3:** web lint `exit 1` (179 problems) is the pre-existing baseline, not a regression.
- **L4:** `/static/uploads/**` `404`s are a data condition (missing files), pre-existing.

---

## Evidence inventory

- **Web E2E:** `%TEMP%\opencode\s4q-web\` — `s4q-driver.mjs` (CDP driver, port 9333), `s4q-verify.py`, `parse.mjs`, 28 screenshots (`login-success.png`, `badcreds-error.png`, `netfail-*.png`, `sim-*.png`, `menu-*.png`, `click-*.png`, `reload-state.png`, `logout-state.png`, `unauth-state.png`, `probe-state.png`).
- **Gate logs:** `%TEMP%\opencode\s4q-web-vitest.log`, `s4q-web-build.log`, `s4q-web-lint.log`, `s4q-android-build.log`, `s4q-android-test-rerun.log`.
- **Android E2E:** `%TEMP%\opencode\s4q-evidence\` — 43 files: screenshots + UI XMLs `00`→`30` (as-found `00` sha `0C72EE1A…`; final `30` sha `0C72EE1A…`), config snapshots (`10-config-current.xml`, `14-config-check.xml`, `28-config-restored.xml`, `30-config.xml` — all `BEBFEFE9…`), session snapshots (`10-session-asfound.xml`, `30-session.xml` — both `4AE8FFA8…`), `dump.ps1` (redacting dump helper), `repo-saves\` (21 relocated redacted re-saves).
- **Platform & integrity:** `%TEMP%\opencode\s4q-platform.log` (full request history), `s4q-backend-probes.txt`, `s4q-git-before.txt` / `s4q-git-after.txt` / `s4q-git-after2.txt` (final = baseline).
- **Account & hygiene:** authorized non-production account only; credentials were never printed, logged, or stored in the repository.
