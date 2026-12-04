# Final Release Status — PILSS / CXR-AIM-2

**Date:** 2026-10-19
**Repository:** `D:\CXR-AIM-2` · **Branch:** `main` · **HEAD:** `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b`
**Scope:** final release-readiness completion on top of Stage 4-Y. No new development stage, no feature work, no refactoring.
**State:** all work remains uncommitted — nothing was staged, committed, pushed, reset, cleaned, stashed, or branched.

> **Labeling:** **[FACT]** = verified by code/tests/gates in this run · **[HYPOTHESIS]** = reasoned but not directly verified · **[DECISION]** = owner/operator action required.

---

## 1. Overall verdict — **PARTIAL**

**PASS** requires validated deployment configuration, recorded policy approval, completed mandatory acceptance checks, and no critical defect. **BLOCKED** would require an unresolved critical security/authentication/authorization/data-integrity defect.

| Axis | Status |
| --- | --- |
| Application code, tests, builds | **PASS [FACT]** — all gates green, re-run fresh in this stage (§7) |
| Production settings (`APP_ENV`, `CORS_ORIGINS`, `TRUSTED_PROXY_IPS`) | **Values still required [DECISION]** — no authoritative values exist in the repo; fail-closed retained; nothing invented (§3) |
| Device-registry policy | **Code/tests confirmed; owner approval pending [DECISION]** (§4) |
| Android interactive UI acceptance | **Pending [FACT: environment]** — no emulator/device available here; exact steps provided (§5) |
| Range workstation/camera hardware acceptance | **Pending [FACT: hardware]** — no range rig connected (§6) |
| Critical security/authz/data-integrity defect | **None found [FACT]** |

**Verdict: PARTIAL.** No application or security regression exists; the release is blocked only by operator-supplied deployment values, the device-policy approval, and the two physical acceptance passes.

---

## 2. Branch, HEAD, and repository integrity [FACT]

| Item | Verified value |
| --- | --- |
| Branch / HEAD | `main` @ `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b` |
| `git status --porcelain` | **138 entries** (74 modified + 64 untracked entries = 116 untracked files at gate time; this report adds one file inside an already-untracked directory, so the collapsed entry count stays 138) |
| Delta vs Stage 4-Y snapshot | **none** (`Compare-Object` → no differences) |
| Tracked diff | **74 files, +5,816 / −3,134** (identical totals to 4-Y) |
| `start_platform.py` worktree blob | `6714c92624e0eedd8d40f685ecc17392389b350d` — **matches the protected blob** |
| `frontend/package.json` SHA-256 | `16890DC217A5BE86017609FA708BBD67D447AA4C8F12CF0DC0457C3A443A9345` — unchanged from baseline |
| `frontend/package-lock.json` SHA-256 | `311C897CFB23F6E4C0BEB29962656ACF4C77AACC2E0F6D692A529EC6406256E1` — unchanged from baseline |
| Protected CV/pipeline implementation | `backend/src` and `backend/scripts` **clean** (no modifications) |
| Friend-owned result-collection backend | not part of this repository; no file outside `backend/ frontend/ Mobile-App/ docs/ start_platform.py` is changed |
| Repository DB | `backend/data/target_analysis.db` **absent** before and after all gates |
| Temp test-DB leftovers | **0** after all gate runs |
| Destructive operations | none (no reset/clean/discard/stash/branch switch; no user file deleted) |
| Stage/commit/push | none performed |

**Note on the three "modified" protected-looking files:** `start_platform.py`, `frontend/package.json` and `frontend/package-lock.json` are tracked modifications that are part of the **preserved pre-existing WIP**. Their *content* is unchanged from the baseline this program has protected all along (hash/blob verified above); `start_platform.py`'s worktree equals the protected blob exactly.

**Hygiene note [FACT]:** at stage start, four orphaned `pilss_tests_*.db` files (created by Stage 4-Y `pytest --collect-only` invocations, which skip session teardown) were identified in the OS temp directory and removed. All normal gate runs in this stage left **0** leftovers, and the disposable-SQLite isolation strategy is intact.

---

## 3. Production settings — verified behavior vs values still required

### 3.1 No authoritative values exist in the repository [FACT]

- **No `.env` file exists.** No deployment manifest (compose/CI/Kubernetes) carries production values.
- `backend/.env.example` contains **illustrative placeholders only** (development values): `APP_ENV=development`, localhost origins, `TRUSTED_PROXY_IPS=[]`.
- Therefore the real production origin and proxy topology are **unknown**. No domain, IP, or proxy address was invented, and no production configuration was modified.

### 3.2 Fail-closed behavior verified in source and tests [FACT]

| Rule | Evidence |
| --- | --- |
| `APP_ENV` restricted to `development` / `test` / `production`; anything else aborts startup | `app/core/config.py:133-137` |
| A `"*"` CORS entry **aborts production startup** and is only warned about in development | `config.py:141-149` |
| **Wildcard is never treated as a trusted CSRF origin** | `app/security/middleware.py:33-40` — `"*"` is not in the trusted set, and the comment documents why; `middleware.py:49-50` disables private-host auto-trust in production; missing/`null` origins are untrusted (`:30-31`) |
| Origin entries must be exact `scheme://host[:port]` (no path/query/credentials/fragment) | `config.py:155-181` — malformed entries abort production startup |
| Production requires at least one explicit origin | `config.py:183-187` |
| Only development origins in production → loud warning | `config.py:188-192` |
| Trusted-proxy entries must be IP/CIDR; invalid entries ignored with a warning | `config.py:199-206` |
| Production with a non-empty proxy list warns to verify XFF handling | `config.py:207-211` |
| Empty `TRUSTED_PROXY_IPS=[]` = **direct-client mode** (supported default; `X-Forwarded-For` from anyone is ignored) | `config.py:38`; `test_trusted_proxy.py::test_direct_client_ignores_spoofed_x_forwarded_for`, `::test_direct_client_ignores_rfc7239_forwarded_header` — green |
| Validation runs at middleware construction (fail before serving traffic) | `middleware.py:57-60` |

**Fresh regression evidence:** `test_security_csrf_cors.py` (**18 tests**) and `test_trusted_proxy.py` (**10 tests**) all green in this stage's focused and full runs.

### 3.3 Exact template the operator must supply [DECISION]

Create `backend/.env` (git-ignored — never commit it) or inject equivalent environment variables:

```dotenv
# Required for a production deployment
APP_ENV=production

# JSON array of the exact production frontend origin(s).
# Format: "scheme://host" or "scheme://host:port" — no path, no trailing slash, no "*".
CORS_ORIGINS=["<https://your-real-frontend-host>"]

# JSON array of trusted reverse-proxy IPs/CIDRs.
# Leave [] when clients connect directly to the backend (supported default).
TRUSTED_PROXY_IPS=[]
```

Do **not** deploy until startup has been observed to reject a wildcard/empty `CORS_ORIGINS` (safe failure) and to accept the real values.

---

## 4. Device-registry policy and approval status

**Policy [FACT — code + tests; unchanged; not broadened]**

| Behavior | Evidence |
| --- | --- |
| Device **list**, **detail**, **revoke** are developer-only | `app/routers/mobile.py` — `require_developer` guards at the list (`:601`), detail (`:632`) and revoke (`:660`) handlers |
| Heartbeat remains **session-bound** | device identity is derived from the authenticated session, never from a client-supplied id |
| Manual unpaired login creates **no** `MobileDevice` record | manual-login handler sets `device_id=None` ("device-unbound: manual login never binds a device") |
| Paired-device authentication remains **distinct** from manual login | pairing flow and device-bound auth are separate paths (`test_mobile_pairing.py`, `test_mobile_auth.py` — green) |
| Policy documented | `docs/mobile/SECURITY.md` (device registry = developer-only) |

**Fresh evidence [FACT]:** `test_mobile_devices.py` — **20 tests** (includes parametrized 403 assertions for non-developer list/detail/revoke); `test_mobile_manual_login.py` — **14 tests**; both green in this stage's focused (175) and full (313) runs.

**Approval status [DECISION]:** the code matches the documented least-privilege requirements. **Owner approval is the only remaining item** — no code change is proposed.

---

## 5. Android interactive verification — pending, exact steps provided

### 5.1 Availability [FACT]

- `adb devices` → **empty**; emulator/QEMU processes → **none**; AVD `Pixel_10_Pro_XL` exists.
- This environment terminates long-running emulator launches (established in Stages 4-U…4-Y). **No launch was attempted or repeated**, no AVD data was wiped, no app data cleared, no physical device used.
- **UI acceptance is pending.** It is not claimed as passed.

### 5.2 Current APK [FACT]

| Property | Value |
| --- | --- |
| Artifact | `Mobile-App/app/build/outputs/apk/debug/app-debug.apk` (canonical **full rebuild**, `--rerun-tasks`) |
| Size | **49,460,684 bytes** |
| SHA-256 | **`47E7642CCC3D7DF71298F26C9CB47FA6714522143B9DF848D408F032E9CEE335`** |
| Reproducibility | identical hash to Stage 4-Y's full rebuild → deterministic for identical sources |
| Unit tests | **260 / 0 failures / 0 errors / 0 skipped** (41 result files) |

### 5.3 Exact commands for the operator (normal local terminal)

```powershell
# Repo root — start the platform first; note the LAN address it prints
python start_platform.py

# 1. Start the emulator (separate terminal)
$env:ANDROID_HOME='D:\Android\Sdk'; $env:ANDROID_SDK_ROOT='D:\Android\Sdk'
& "D:\Android\Sdk\emulator\emulator.exe" -avd Pixel_10_Pro_XL -no-snapshot-save -no-boot-anim

# 2. Wait for boot
& "D:\Android\Sdk\platform-tools\adb.exe" wait-for-device
& "D:\Android\Sdk\platform-tools\adb.exe" shell getprop sys.boot_completed   # expect 1

# 3. Build + install the current APK
cd D:\CXR-AIM-2\Mobile-App
.\gradlew.bat :app:assembleDebug --rerun-tasks
& "D:\Android\Sdk\platform-tools\adb.exe" install -r app\build\outputs\apk\debug\app-debug.apk

# 4. Connect the app to the backend (emulator → host is 10.0.2.2)
& "D:\Android\Sdk\platform-tools\adb.exe" reverse tcp:8000 tcp:8000   # then use 127.0.0.1:8000 in-app
#   — or skip adb reverse and use 10.0.2.2:8000 in the in-app manual connection

# 5. Launch
& "D:\Android\Sdk\platform-tools\adb.exe" shell am start -n org.pilss.mobile/.MainActivity
```

**Eight-point acceptance checklist:**
1. App launches to the expected login screen.
2. Manual login (credentials only) succeeds.
3. Authenticated home/dashboard loads real API data.
4. Session list behaves correctly.
5. Session details behave correctly.
6. Profile shows truthful session and workstation states (`NOT_CONFIGURED / UNKNOWN / CHECKING / ONLINE / OFFLINE`; ONLINE only after a real probe).
7. Logout revokes the session server-side.
8. Relaunch restores authentication only when appropriate (valid persisted session; otherwise login).

---

## 6. Hardware acceptance — pending

**Environment [FACT]:** no range workstation is configured or reachable; no platform server is listening (`:8000` closed); the only camera-class device attached to this laptop is a generic `USB2.0 HD UVC WebCam` (plus a virtual Remote Desktop camera). **The laptop webcam is not used as proof of range-rig compatibility.**

**Pending hardware acceptance [DECISION]:**
- Real workstation **ONLINE/OFFLINE** detection.
- **Camera ping** against the real rig.
- Live **MJPEG** stream.
- End-to-end **live detection/scoring**.

**Coverage that is green at contract level [FACT]:** minimal stateless health endpoint (`test_mobile_health.py`), reachability-honesty logic (unit tests), camera state-machine independence (`Stage12ResilienceTest`), and authorization of `/camera/ping` (authorization suites). No protected CV/detection/scoring code was modified, and no hardware result was fabricated.

---

## 7. Regression results (this stage)

**Change-status proof before re-running [FACT]:** the working tree is byte-state-unchanged since Stage 4-Y — porcelain zero-delta, Android build showed **42/42 tasks up-to-date** before the forced rerun, and the ESLint JSON is **byte-identical** to the 4-Y artifact. Full gates were nevertheless re-run single-pass on this exact tree for the final status record.

### 7.1 Backend (from `backend/`, Python 3.12, no external `DATABASE_URL`)

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Focused policy/lifecycle block (13 modules) | `python -m pytest <13 modules> -q` | **175 passed / 0 failed**, 31.52s | **0** |
| Full protocol suite (33 modules) | `python -m pytest <33 modules> -q` | **313 passed / 0 failed**, 51.26s | **0** |
| Fallback module | `python -m pytest tests/test_database_fallback.py -q` | **1 passed**, 0.04s | **0** |
| Extended CV/calibration (5 modules) | `python -m pytest <5 modules> -q` | **4 passed**, 4.69s | **0** |
| Data safety | repo DB absent; temp DBs before=0, after=0 | **clean** | — |

### 7.2 Web (from `frontend/`)

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Unit/component | `npm run test` | **45 files / 261 tests passed**, 18.81s | **0** |
| Types | `npx tsc --noEmit` | clean | **0** |
| Production build | `npm run build` | green: **7/7 static pages**, routes `/`, `/_not-found`, `/app-config`, `/login`, `/signup` | **0** |
| Lint | `npx eslint src -f json …` | **99 errors / 80 warnings = 179** — exactly the established baseline; JSON SHA-256 `A53250522DB7BD8722788FA5D35F38D26F3E04BF9639EBB5F3CA14518044EA3B` = 4-Y artifact | **1** (pre-existing, expected) |

### 7.3 Android (from `Mobile-App/`, `ANDROID_HOME=D:\Android\Sdk`)

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Unit + debug build | `.\gradlew.bat :app:testDebugUnitTest :app:assembleDebug --console=plain` | `BUILD SUCCESSFUL` — **42/42 up-to-date** | **0** |
| Unit tests (forced) | `.\gradlew.bat :app:testDebugUnitTest --rerun-tasks --console=plain` | `BUILD SUCCESSFUL`, 24 tasks, 44s | **0** |
| Test tally | 41 result XML files | **260 tests / 0 failures / 0 errors / 0 skipped** | — |
| APK (canonical) | `.\gradlew.bat :app:assembleDebug --rerun-tasks` | 49,460,684 bytes, SHA-256 `47E7642C…` (deterministic) | **0** |
| Emulator | `adb devices` | empty; 0 processes — §5 | n/a |

**Result:** no new regressions; no tests suppressed or deleted; migration fixtures untouched (no fabricated historical data); no destructive database use.

---

## 8. Final Git change inventory

### 8.1 `git status --short`

**138 entries** — full listing in Appendix A. Summary: `M` 74 files, `??` 64 entries (116 files at gate time; this report adds one more inside the collapsed `docs/frontend-modernization/` entry). No deleted files.

### 8.2 `git diff --stat` (tracked)

| Area | Files | Lines |
| --- | --- | --- |
| `start_platform.py` (root) | 1 | +313 / −106 |
| `backend/` | 19 | +887 / −140 |
| `frontend/` | 30 | +3,852 / −2,783 |
| `Mobile-App/` | 20 | +736 / −100 |
| `docs/` (mobile docs) | 4 | +28 / −5 |
| **Total** | **74** | **+5,816 / −3,134** |

**Untracked files (116 at gate time):** `frontend/` 77 · `docs/frontend-modernization/` 24 · `Mobile-App/` 8 · `backend/tests/` 7.

### 8.3 Purpose of the changes

- **Backend (modified + 7 new tests):** CORS/CSRF policy, trusted-proxy handling, developer-only device registry, manual login (device-unbound), authorization hardening, session history/active-session routes, test-DB isolation, migration/upload test fixes.
- **Frontend (modified + 77 new files):** modernized dashboards/wizard, auth/motion/shell/ui components, error/loading boundaries, session/review/notify helpers, active-session logic, and the accompanying Vitest suite.
- **Mobile-App (modified + 8 new files):** local-network access gate, manual-login fail-closed behavior, manual-session data access, status honesty, version consistency, and tests.
- **Docs:** mobile security/authentication/audit docs plus the `docs/frontend-modernization/` stage reports (Stages 4-F…4-Y and this report).
- **Generated artifacts:** **none in the repository.** Build outputs, uploads, DBs, caches and `.env` are git-ignored (`.gitignore` rules verified); all gate evidence lives under `C:\Users\naree\AppData\Local\Temp\opencode\final\` (outside the repo).

### 8.4 Secrets check [FACT]

Scan of all 5,816 added diff lines and all untracked text files: **0 hits** for PEM private keys, AWS/GitHub/OpenAI/Slack/Google token shapes, and literal bearer tokens. The only matches are **6 pre-existing test-fixture credential literals** (in `backend/tests/test_mobile_manual_login.py`, `frontend/src/app/{login,signup}/*.test.tsx`, `Mobile-App/.../ManualLoginFailClosedTest.kt`) — not production secrets.

### 8.5 Protected files / manifests [FACT]

Confirmed unchanged from the protected baseline: `start_platform.py` (blob `6714c926…`), `frontend/package.json`, `frontend/package-lock.json` (hashes in §2); `backend/src` and `backend/scripts` clean; no change to the separate result-collection backend.

---

## 9. Exact remaining actions for the operator [DECISION]

1. **Supply production values** (§3.3 template) and verify the fail-closed startup behavior before any non-LAN exposure.
2. **Approve the device-registry policy** (§4) — no code change proposed.
3. **Run the eight-point Android acceptance pass** (§5.3 commands).
4. **Run hardware acceptance** when the range rig is available (§6).
5. *(Optional)* one-time read-only migration rehearsal against the real personal snapshot, if present — never fabricate it.
6. **Review the diff, then stage/commit/push manually** (§10).

---

## 10. Suggested release commands (for manual execution only)

```powershell
# 1. Review
git status --short
git diff --stat
git diff -- backend/ frontend/ Mobile-App/ docs/ start_platform.py

# 2. Stage — stages exactly the 138 entries listed in Appendix A
#    (74 modified files + 64 untracked entries = 116 files; includes all
#    preserved pre-existing WIP; nothing ignored, nothing deleted; reversible)
git add backend/ frontend/ Mobile-App/ docs/ start_platform.py
git status
git diff --cached --stat

# 3. Commit
git commit -m "chore: finalize PILSS release readiness"

# 4. Push
git push origin main
```

**Consequences of staging all:** the commit would contain the entire modernization work preserved from Stages 4-P…4-Y plus this report. No ignored file, build output, database, log, or secret is included. If a different history granularity is desired, commit by area (`backend/`, `frontend/`, `Mobile-App/`, `docs/`, `start_platform.py`) instead — the tree is unchanged either way. **Nothing was staged, committed, or pushed in this stage.**

---

## Appendix A — full `git status --short` (138 entries)

```text
 M Mobile-App/app/src/main/AndroidManifest.xml
 M Mobile-App/app/src/main/java/org/pilss/mobile/PilssApplication.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/core/camera/CameraStreamDataSource.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/data/repository/SessionRepository.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/AuditContent.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/CameraMonitorViewModel.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/ConnectScreen.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/DevicesContent.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/DiagnosticsContent.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/LiveSessionViewModel.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/LoginScreen.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/LoginViewModel.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/ProfileContent.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/RoleHomeContents.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/SettingsContent.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/ShooterHomeContent.kt
 M Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/shell/AuthenticatedShell.kt
 M Mobile-App/app/src/test/java/org/pilss/mobile/DevicesScreensTest.kt
 M Mobile-App/app/src/test/java/org/pilss/mobile/ManualConnectionTest.kt
 M Mobile-App/app/src/test/java/org/pilss/mobile/Stage12ResilienceTest.kt
 M backend/.env.example
 M backend/app/core/config.py
 M backend/app/core/roles.py
 M backend/app/main.py
 M backend/app/routers/mobile.py
 M backend/app/routers/pipeline.py
 M backend/app/security/dependencies.py
 M backend/app/security/middleware.py
 M backend/tests/conftest.py
 M backend/tests/test_crud_endpoints.py
 M backend/tests/test_csv_import_export.py
 M backend/tests/test_database_config.py
 M backend/tests/test_migrate_sqlite_to_pg.py
 M backend/tests/test_mobile_devices.py
 M backend/tests/test_postgresql_migration.py
 M backend/tests/test_role_escalation.py
 M backend/tests/test_seeding.py
 M backend/tests/test_session_history.py
 M backend/tests/test_upload_serving.py
 M docs/mobile/API_CONTRACT.md
 M docs/mobile/AUDIT.md
 M docs/mobile/AUTHENTICATION.md
 M docs/mobile/SECURITY.md
 M frontend/package-lock.json
 M frontend/package.json
 M frontend/src/app/app-config/page.tsx
 M frontend/src/app/globals.css
 M frontend/src/app/layout.tsx
 M frontend/src/app/login/page.tsx
 M frontend/src/app/page.tsx
 M frontend/src/app/signup/page.tsx
 M frontend/src/components/dashboard/AdminPanel.tsx
 M frontend/src/components/dashboard/CameraFeed.tsx
 M frontend/src/components/dashboard/ExportSessionModal.tsx
 M frontend/src/components/dashboard/ImportCsvModal.tsx
 M frontend/src/components/dashboard/InstructorDashboard.tsx
 M frontend/src/components/dashboard/LiveTargetView.tsx
 M frontend/src/components/dashboard/MobileActionButtons.tsx
 M frontend/src/components/dashboard/OverviewCards.tsx
 M frontend/src/components/dashboard/PairDeviceModal.tsx
 M frontend/src/components/dashboard/RefreshButton.tsx
 M frontend/src/components/dashboard/ShooterDashboard.tsx
 M frontend/src/components/dashboard/ShooterProfileView.tsx
 M frontend/src/components/dashboard/ShotTable.tsx
 M frontend/src/components/dashboard/StatsPanel.tsx
 M frontend/src/components/dashboard/TargetPreview.tsx
 M frontend/src/components/dashboard/TechnicianDashboard.tsx
 M frontend/src/components/dashboard/UnitAnalyticsView.test.tsx
 M frontend/src/components/dashboard/UnitAnalyticsView.tsx
 M frontend/src/lib/apiError.test.ts
 M frontend/src/lib/apiError.ts
 M frontend/src/lib/auth.ts
 M frontend/vitest.config.ts
 M start_platform.py
?? Mobile-App/app/src/main/java/org/pilss/mobile/AppVersion.kt
?? Mobile-App/app/src/main/java/org/pilss/mobile/core/network/LocalNetworkAccess.kt
?? Mobile-App/app/src/main/java/org/pilss/mobile/ui/components/LocalNetworkAccessGate.kt
?? Mobile-App/app/src/test/java/org/pilss/mobile/AppVersionConsistencyTest.kt
?? Mobile-App/app/src/test/java/org/pilss/mobile/LocalNetworkAccessTest.kt
?? Mobile-App/app/src/test/java/org/pilss/mobile/ManualLoginFailClosedTest.kt
?? Mobile-App/app/src/test/java/org/pilss/mobile/ManualSessionDataAccessTest.kt
?? Mobile-App/app/src/test/java/org/pilss/mobile/StatusHonestyTest.kt
?? backend/tests/test_authorization_coverage.py
?? backend/tests/test_authorization_matrix.py
?? backend/tests/test_config_ai_verifier_authz.py
?? backend/tests/test_mobile_manual_login.py
?? backend/tests/test_security_csrf_cors.py
?? backend/tests/test_sessions_active_route.py
?? backend/tests/test_trusted_proxy.py
?? docs/frontend-modernization/
?? frontend/src/app/app-config/app-config.test.tsx
?? frontend/src/app/error.test.tsx
?? frontend/src/app/error.tsx
?? frontend/src/app/global-error.tsx
?? frontend/src/app/loading.test.tsx
?? frontend/src/app/loading.tsx
?? frontend/src/app/login/login.test.tsx
?? frontend/src/app/signup/signup.test.tsx
?? frontend/src/components/auth/
?? frontend/src/components/dashboard/AdminPanel.test.tsx
?? frontend/src/components/dashboard/CameraMappingList.test.tsx
?? frontend/src/components/dashboard/CameraMappingList.tsx
?? frontend/src/components/dashboard/ExportSessionModal.test.tsx
?? frontend/src/components/dashboard/ImportCsvModal.test.tsx
?? frontend/src/components/dashboard/InstructorDashboard.test.tsx
?? frontend/src/components/dashboard/ManageTargetsModal.test.tsx
?? frontend/src/components/dashboard/ManageTargetsModal.tsx
?? frontend/src/components/dashboard/NewSessionWizard.test.tsx
?? frontend/src/components/dashboard/NewSessionWizard.tsx
?? frontend/src/components/dashboard/OverviewCards.test.tsx
?? frontend/src/components/dashboard/ShooterProfileView.test.tsx
?? frontend/src/components/dashboard/ShotTable.test.tsx
?? frontend/src/components/dashboard/targetTypes.ts
?? frontend/src/components/error-boundary.test.tsx
?? frontend/src/components/error-boundary.tsx
?? frontend/src/components/motion/
?? frontend/src/components/shell/
?? frontend/src/components/ui/
?? frontend/src/lib/activeSession.test.ts
?? frontend/src/lib/activeSession.ts
?? frontend/src/lib/auth.test.ts
?? frontend/src/lib/latestOnlyGuard.test.ts
?? frontend/src/lib/latestOnlyGuard.ts
?? frontend/src/lib/notify.test.ts
?? frontend/src/lib/notify.ts
?? frontend/src/lib/reviewActions.test.ts
?? frontend/src/lib/reviewActions.ts
?? frontend/src/lib/sessionActions.test.ts
?? frontend/src/lib/sessionActions.ts
?? frontend/src/lib/sessionClosedEvent.test.ts
?? frontend/src/lib/sessionClosedEvent.ts
?? frontend/src/lib/sessionDetails.test.ts
?? frontend/src/lib/sessionDetails.ts
?? frontend/src/lib/utils.ts
?? frontend/src/lib/viewRole.test.ts
?? frontend/src/lib/viewRole.ts
?? frontend/src/store/mockData.test.ts
?? frontend/vitest.setup.ts
```

## Appendix B — evidence index (outside the repository)

| Artifact | Path |
| --- | --- |
| Focused backend log | `…\Temp\opencode\final\focused-final.log` |
| Full protocol log | `…\final\fullsuite-final.log` |
| Fallback / CV logs | `…\final\fallback-final.log`, `…\final\cv-final.log` |
| Web logs | `…\final\vitest-final.log`, `tsc-final.log`, `build-final.log`, `eslint-final.json` |
| Android logs | `…\final\gradle-final-combined.log`, `gradle-final-forced.log` |
| Git snapshots | `…\final\porcelain-final-utf8.txt`, `diffstat-final-utf8.txt` |
| Harness scripts | `…\final\run_backend_final.ps1`, `run_web_final.ps1`, `run_android_final.ps1` |
| Prior-stage evidence | `…\opencode\s4x\`, `…\opencode\s4y\` |
| Policy context | `docs/frontend-modernization/STAGE-4W-PRODUCTION-POLICY-CLOSURE-REPORT.md`, `STAGE-4X-FINAL-RELEASE-REPORT.md`, `STAGE-4Y-FINAL-RELEASE-REPORT.md` |
