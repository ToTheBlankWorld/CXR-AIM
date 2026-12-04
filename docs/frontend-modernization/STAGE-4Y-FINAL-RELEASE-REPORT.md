# Stage 4-Y — Final Release Validation & Git Handover

**Stage:** 4-Y (final release validation; no Stage 4-Z work started)
**Date:** 2026-10-19
**Repository:** `D:\CXR-AIM-2` · **Branch:** `main` · **HEAD:** `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b`
**Deliverable:** this report. All work remains uncommitted in the working tree — nothing was staged, committed, pushed, reset, cleaned, stashed, or branched.

> **Labeling used throughout:** **[FACT]** = verified by code/tests/gates in this run · **[HYPOTHESIS]** = reasoned but not directly verified · **[DECISION]** = owner/operator action required.

---

## 1. Executive verdict — **PARTIAL**

**PASS criteria:** application checks green **and** required deployment values validated **and** required acceptance tests complete.
**BLOCKED criteria:** any unresolved critical security, authentication, authorization, or data-integrity defect.

| Axis | Status |
| --- | --- |
| Automated application checks (backend, web, Android) | **PASS [FACT]** — every gate green, re-run fresh in this stage (§7) |
| Production deployment values (`APP_ENV`, `CORS_ORIGINS`, `TRUSTED_PROXY_IPS`) | **NOT SUPPLIED [DECISION]** — no authoritative values exist in the repository; nothing was invented (§3) |
| Device-registry policy | **Awaiting owner ratification [DECISION]** — code/tests confirm the least-privilege policy (§4) |
| Android interactive verification | **NOT POSSIBLE in this environment [FACT]** — no device/emulator can stay alive here; exact operator steps provided (§5) |
| Real workstation / camera hardware acceptance | **NOT POSSIBLE here [FACT]** — no range rig attached; classified as hardware acceptance, not a software regression (§6) |
| Critical security/authz/data-integrity defects | **None found [FACT]** — CSRF/CORS, trusted-proxy, authorization, session, device and data-isolation suites all green |

**Verdict: PARTIAL.** Code and automated tests are green; deployment values, the device-policy ratification, the interactive Android pass, and hardware acceptance remain outstanding. Full production readiness is **not** claimed.

**Verification of the Stage 4-X report [FACT]:** every gate claim from 4-X was re-executed in this stage and reproduced (backend 313 full + 175 focused, Vitest 45/261, `tsc`, production build, Android 260 + debug build). Two numeric clarifications were found and are documented in §7.3: (a) the ESLint baseline is exactly **99 errors / 80 warnings**, byte-identical JSON evidence; (b) the 4-X APK hash is **superseded** — debug APK bytes depend on build path, and the current fully-rebuilt artifact is identified in §5.

---

## 2. Branch, HEAD, and repository integrity [FACT]

| Item | Value |
| --- | --- |
| Branch / HEAD | `main` @ `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b` (unchanged from 4-X) |
| `git status --porcelain` | **138 entries** (74 modified + 64 untracked entries = **115 untracked files**) — **zero delta** vs the 4-X snapshot (`Compare-Object` identical) |
| Working tree deltas since 4-X | **only this report** (inside the already-untracked `docs/frontend-modernization/` directory) |
| `start_platform.py` worktree blob | **`6714c92624e0eedd8d40f685ecc17392389b350d`** — matches the protected blob exactly |
| `frontend/package.json` SHA-256 | `16890DC217A5BE86017609FA708BBD67D447AA4C8F12CF0DC0457C3A443A9345` — unchanged |
| `frontend/package-lock.json` SHA-256 | `311C897CFB23F6E4C0BEB29962656ACF4C77AACC2E0F6D692A529EC6406256E1` — unchanged |
| Destructive Git operations | **none** (no reset/clean/stash/branch switch; nothing deleted) |
| Stage/commit/push | **none performed** |
| Repository artifacts after all gates | `backend/data/target_analysis.db` **absent** (before and after); temp test-DB leftovers **0**; no build/log/temp file added to the repository |
| Protected areas | `backend/src` (CV/detection/scoring/localization/camera/frame/streaming/image core) **clean** — untouched; `backend/scripts/` clean; no change touching the separate result-collection backend |

**Note on `start_platform.py` [FACT]:** its index/HEAD blob (`7b66b190…`) differs from the working tree. This is the **pre-existing WIP** preserved from earlier stages; the working-tree content **is** the protected blob. Nothing in this stage touched it.

**Git hygiene warnings [FACT]:** `git diff` reports cosmetic `LF will be replaced by CRLF` notices for the two 4-X-edited files (`backend/tests/conftest.py`, `backend/tests/test_upload_serving.py`) — a line-ending normalization note, not a content problem.

---

## 3. Production configuration status

### 3.1 What exists in authoritative configuration [FACT]

- **No `.env` file exists** in the repository (verified: `backend/.env` absent).
- The only repository references to `APP_ENV` / `CORS_ORIGINS` / `TRUSTED_PROXY_IPS` are the **configuration loader**, `backend/.env.example` (explicitly illustrative placeholders), security middleware/dependencies, the policy regression tests, and documentation/reports. **No deployment manifests (compose/CI/k8s) with real values exist** in the repository.
- **Conclusion:** the real production origin and proxy topology are **unknown**, not inferred. No value was guessed, invented, or modified. Values remain required **[DECISION]** (§9).

### 3.2 Verified fail-closed behavior (code [FACT] + tests [FACT])

| Rule | Evidence |
| --- | --- |
| Unknown `APP_ENV` fails closed | `app/core/config.py:133-137` — must be `development` \| `test` \| `production` |
| Production requires ≥1 **exact** browser origin | `config.py:186` raises at startup when empty |
| Wildcard is **never** trusted | `config.py:144` (a `"*"` entry aborts startup in production and is ignored by the trust check in every env) |
| Malformed/non-origin entries abort production startup | `config.py:174-177` |
| Only-dev-origin production config warns loudly | `config.py:190-194` |
| `TRUSTED_PROXY_IPS=[]` (direct-client) is the supported default | `config.py:38`; `app/security/dependencies.py::get_client_ip`; production with a non-empty list emits a "verify the proxy overwrites/appends XFF" warning (`config.py:207-209`) |
| Proxy entries must be IP/CIDR | `config.py:199-204` (invalid entries → warning) |
| Production disables the private-network development convenience | `app/security/middleware.py:49` |
| CSRF origin verification + security headers always on | `middleware.py:55-117` |

**Regression suites (all green in this stage):** `test_security_csrf_cors.py` **18 tests**; `test_trusted_proxy.py` **10 tests**, including both direct-client guarantees (`test_direct_client_ignores_spoofed_x_forwarded_for`, `test_direct_client_ignores_rfc7239_forwarded_header`).

### 3.3 Values the operator must supply [DECISION]

Format contract per `backend/.env.example` (pydantic parses `List[str]` from JSON arrays):

| Variable | Expected format | Placeholder example (not a real value) |
| --- | --- | --- |
| `APP_ENV` | `development` \| `test` \| `production` | `production` |
| `CORS_ORIGINS` | JSON array of **exact** `scheme://host[:port]` browser origins (no path, no `*`) | `["https://<real-frontend-host>"]` |
| `TRUSTED_PROXY_IPS` | JSON array of IPv4/IPv6 addresses or CIDR ranges — **only if** a reverse proxy terminates connections | `["10.0.0.0/24"]`, or `[]` for direct-client |

Until the real values are supplied, **production startup fails closed by design**; direct-client deployments are fully supported today via the empty-list default.

---

## 4. Device-registry policy status [FACT: code + tests; DECISION: ratification]

The Stage 4-W least-privilege policy is **preserved and re-verified; it was not broadened in this stage**.

| Behavior | Evidence |
| --- | --- |
| Device **list / detail / revoke** are developer-only | `app/routers/mobile.py` — `require_developer` at the list (`:601`), detail (`:632`) and revoke (`:660`) handlers |
| Heartbeat stays **session-bound** | device identity comes from the session, never a client-supplied id |
| Unpaired **manual login** creates **no** `MobileDevice` row | manual-login handler (lines 444-533) creates the session with `device_id=None` — device-unbound by design |
| Policy documented | `docs/mobile/SECURITY.md` ("device registry = developer-only") |

**Fresh regression evidence (this stage):** `test_mobile_devices.py` — **20 tests collected** (including the parametrized 403 assertions for list/detail/revoke across non-developer roles); `test_mobile_manual_login.py` — **14 tests**. Both modules green in the focused and full runs.

**Status:** the policy is **confirmed by repository evidence**; the only open item is the owner's explicit product ratification. No requirement contradicting developer-only access was found. [DECISION in §9]

---

## 5. Android interactive verification — pending (environment), exact steps provided

### 5.1 Availability inspection [FACT]

- `adb devices` → **empty** (no `emulator-5554`, no physical device).
- Emulator/QEMU processes → **none**. AVD `Pixel_10_Pro_XL` exists and is listed by `emulator -list-avds`.
- The known lifecycle limitation from Stages 4-U…4-X is unchanged: this execution environment terminates long-running background emulator launches. **Per instruction, no identical launch was repeated.** No AVD data was wiped; no app data cleared; the physical device was not used.

### 5.2 Current APK and a build-path finding [FACT]

| Build path | Size (bytes) | SHA-256 |
| --- | --- | --- |
| Incremental build (this stage, before full rebuild) | 49,812,770 | `FAEF0FA88C886D4429FA0DBD56DE677EFC998A58700FDAB27B55D9C70F0E055C` |
| **Full rebuild (`:app:assembleDebug --rerun-tasks`) — current canonical artifact** | **49,460,684** | **`47E7642CCC3D7DF71298F26C9CB47FA6714522143B9DF848D408F032E9CEE335`** |
| Full rebuild repeated (determinism probe) | 49,460,684 | `47E7642C…` — **identical, two consecutive full rebuilds** |
| Stage 4-X reported artifact (incremental-era) | 49,812,582 | `92C0968268CB79483CA41D5887E6EC923CA1EAC0AB9CB716A9DBE6224EE40959` — superseded |

**Finding:** debug-APK bytes vary by build path (incremental vs full) with identical sources; a **full rebuild is deterministic**. The APK hash should be treated as informational; artifact identity for the interactive pass is **current sources + a fresh full rebuild**. APK structure sanity checked: 563 zip entries, 18 `classes*.dex`, `AndroidManifest.xml` present.

### 5.3 Exact commands for the owner (normal terminal; nothing here was run destructively)

```powershell
# On the workstation/laptop — start the platform first (repo root)
python start_platform.py            # note the LAN address it prints, e.g. http://<lan-ip>:8000

# 1. Start the emulator (separate terminal)
$env:ANDROID_HOME='D:\Android\Sdk'; $env:ANDROID_SDK_ROOT='D:\Android\Sdk'
& "D:\Android\Sdk\emulator\emulator.exe" -avd Pixel_10_Pro_XL -no-snapshot-save -no-boot-anim

# 2. Wait for boot
& "D:\Android\Sdk\platform-tools\adb.exe" wait-for-device
& "D:\Android\Sdk\platform-tools\adb.exe" shell getprop sys.boot_completed   # expect: 1

# 3. Build + install the current APK (full rebuild for a clean artifact)
cd D:\CXR-AIM-2\Mobile-App
.\gradlew.bat :app:assembleDebug --rerun-tasks
& "D:\Android\Sdk\platform-tools\adb.exe" install -r app\build\outputs\apk\debug\app-debug.apk

# 4. Connect the app to the platform (either works; emulator → host is 10.0.2.2)
& "D:\Android\Sdk\platform-tools\adb.exe" reverse tcp:8000 tcp:8000   # then use 127.0.0.1:8000 in-app
#   — or skip adb reverse and point the in-app manual connection at 10.0.2.2:8000

# 5. Launch
& "D:\Android\Sdk\platform-tools\adb.exe" shell am start -n org.pilss.mobile/.MainActivity

# Screenshots if desired (cmd /c for redirection on Windows)
cmd /c "& "D:\Android\Sdk\platform-tools\adb.exe" exec-out screencap -p > shot.png"
```

**Interactive checklist (verify each with the fresh APK):**
1. App launches to the expected **login** state.
2. **Manual login** (credentials only, no pairing) succeeds.
3. Authenticated **home/dashboard** loads real data from the platform.
4. **Session list** and **session detail** behave correctly.
5. **Profile** shows truthful session and workstation states (`NOT_CONFIGURED / UNKNOWN / CHECKING / ONLINE / OFFLINE`; never ONLINE without an actual probe).
6. **Logout revokes the session** on the backend.
7. **Relaunch** restores authentication only when appropriate (valid persisted session; otherwise login).
8. **Unauthorized users** (wrong role / revoked session) cannot access protected data.

If `adb reverse` intermittently refuses connections (a 4-U finding), re-create the rule and retry.

**What is already verified without a device [FACT]:** unit-level status honesty (`StatusHonestyTest.kt`, 8 tests), manual-connection states (`ManualConnectionTest.kt`), manual-login fail-closed and device-unbound behavior — all green in the 260/0 unit run.

---

## 6. Real hardware verification — pending (no rig), classified as acceptance task

**Environment facts [FACT]:** this laptop exposes only a generic `USB2.0 HD UVC WebCam` plus a virtual `Remote Desktop Camera` — **not** the range workstation/camera rig the platform integrates with. No platform server is running (0 listeners on :8000), and no LAN workstation peer is configured. Therefore the following cannot be verified here, and **no results were fabricated**:

- Real workstation **ONLINE/OFFLINE** detection over the LAN.
- **Camera ping** against the real rig.
- Live **MJPEG** stream.
- End-to-end **live detection/scoring** on hardware.

**Contract-level coverage that *is* green [FACT]:** minimal stateless health endpoint (`test_mobile_health.py` in the full run), per-address reachability honesty (unit tests), camera state-machine independence from sessions (`Stage12ResilienceTest`), and authorization of `/camera/ping` (`test_authorization_matrix.py`, `test_role_escalation.py`). The protected CV/detection/scoring core was not modified (`backend/src` clean).

**Classification:** hardware **acceptance** task **[DECISION]** (§9), not a software regression.

---

## 7. Regression results [FACT]

All backend gates ran with **no external `DATABASE_URL`** (disposable per-run SQLite via `backend/tests/conftest.py`; the non-SQLite fail-fast guard remains in force — do **not** point `DATABASE_URL` at PostgreSQL). Evidence logs: `C:\Users\naree\AppData\Local\Temp\opencode\s4y\`.

### 7.1 Backend (from `backend/`, Python 3.12)

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Focused policy/lifecycle block (13 modules: CSRF/CORS, trusted proxy, devices, manual login, migration, upload-serving, DB config, sessions/history, auth, authorization ×3) | `python -m pytest <13 modules> -q` | **175 passed / 0 failed**, 39.43s | **0** |
| **Full protocol suite** (33 modules) | `python -m pytest <33 modules> -q` | **313 passed / 0 failed**, 57.48s | **0** |
| Fallback module | `python -m pytest tests/test_database_fallback.py -q` | **1 passed**, 0.04s | **0** |
| Extended CV/calibration (5 modules) | `python -m pytest tests/test_cv_engine.py tests/test_full_calibration_pipeline.py tests/test_rectified_zones.py tests/test_rifle_match.py tests/test_rifle_zones.py -q` | **4 passed**, 6.14s | **0** |
| Isolation proof | repo DB absent before/after; leftover temp test DBs | **0** leftovers | — |

Per-module policy counts (collect-only): CSRF/CORS **18**, trusted proxy **10**, mobile devices **20**, manual login **14** — all within the green focused block.

### 7.2 Web (from `frontend/`)

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Unit/component | `npm run test` (vitest run) | **45 files / 261 tests passed**, 23.87s | **0** |
| Types | `npx tsc --noEmit` | clean, no output | **0** |
| Production build | `npm run build` | green: **7/7 static pages**, routes `/`, `/_not-found`, `/app-config`, `/login`, `/signup` | **0** |
| Lint | `npx eslint src -f json …` and root-scope `npx eslint -f json …` | **99 errors / 80 warnings = 179** — exactly the established baseline (both scopes agree; 0 messages outside `src`) | **1** (pre-existing; unchanged) |

### 7.3 Android (from `Mobile-App/`, `ANDROID_HOME=D:\Android\Sdk`)

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Unit + debug build | `.\gradlew.bat :app:testDebugUnitTest :app:assembleDebug --console=plain` | `BUILD SUCCESSFUL` | **0** |
| Unit tests (forced rerun) | `.\gradlew.bat :app:testDebugUnitTest --rerun-tasks --console=plain` | `BUILD SUCCESSFUL`, 24 tasks executed, 52s | **0** |
| Test tally | 41 result XML files | **260 tests / 0 failures / 0 errors / 0 skipped** | — |
| APK (current canonical, full rebuild) | `.\gradlew.bat :app:assembleDebug --rerun-tasks` | 49,460,684 bytes, SHA-256 `47E7642C…`; **deterministic** (two identical consecutive full rebuilds) | **0** |
| Interactive emulator | `adb devices` + process check | **not available** (empty; 0 processes); not relaunched — see §5 | n/a |

### 7.4 Reconciliation of the two Stage 4-X numeric claims

1. **ESLint baseline confirmed exactly 99E/80W.** Three independent checks agree: the JSON `errorCount`/`warningCount` fields, a corrected enumeration, and the text summaries in the 4-Q/4-R logs (`179 problems (99 errors, 80 warnings)`). Moreover the full 4-X and 4-Y ESLint JSON reports are **byte-identical** (`SHA-256 A53250522DB7BD8722788FA5D35F38D26F3E04BF9639EBB5F3CA14518044EA3B`) — zero lint delta.
2. **APK identity corrected.** The 4-X APK hash cannot be reproduced because debug APK bytes vary by build path; the deterministic full-rebuild artifact is §5.2. This is a build-reproducibility note, **not** a code change: sources are unchanged (porcelain zero-delta).

**Failures attributable to real product regressions: none. Environment-dependent failures: none this run. Missing deployment configuration: §3. Missing hardware verification: §5–6.**

---

## 8. Current uncommitted change inventory [FACT]

**Totals:** `git status --porcelain` = **138 entries**; `git diff` (tracked) = **74 files, +5,816 / −3,134 lines**; untracked = **64 entries = 115 files** (extensions: `.ts/.tsx` 77, `.md` 23, `.py` 7, `.kt` 8 — **no generated artifacts**).

| Area | Tracked diff | Untracked files |
| --- | --- | --- |
| `start_platform.py` | 1 file, +313/−106 | — |
| `backend/` | 19 files, +887/−140 | 7 |
| `frontend/` | 30 files, +3,852/−2,783 | 77 |
| `Mobile-App/` | 20 files, +736/−100 | 8 |
| `docs/` | 4 files (mobile docs), +28/−5 | 23 (all `docs/frontend-modernization/`) |

**Classification:**

- **Pre-existing WIP (preserved, Stages 4-P…4-X):** all tracked modifications above (frontend dashboards/tests/libs, Mobile-App screens/tests, backend security/routers/tests, mobile docs) plus the `start_platform.py` change (which **restores the protected blob** — see §2).
- **Stage 4-X changes (preserved):** the five backend test files (`conftest.py`, `test_migrate_sqlite_to_pg.py`, `test_upload_serving.py`, `test_database_config.py`, `test_seeding.py`, +225/−36) and the 4-X report.
- **New in Stage 4-Y (this run):** **only** `docs/frontend-modernization/STAGE-4Y-FINAL-RELEASE-REPORT.md` (this file). No code, config, dependency, or fixture changed in this stage.
- **Generated artifacts in the repo:** **none** (temporarily-created test DBs live outside the repo and are deleted; build outputs are git-ignored; evidence logs live outside the repo).
- **Potential accidental secrets:** **none** — hygiene scan over all 5,816 added diff lines and all 115 untracked files: 0 hits for PEM keys, AWS/GitHub/OpenAI/Slack/Google token shapes, literal bearer tokens. Six `credential_assignment` matches exist, all in **test fixtures** (`backend/tests/test_mobile_manual_login.py` ×3 lines, `frontend/src/app/{login,signup}/*.test.tsx`, `Mobile-App/.../ManualLoginFailClosedTest.kt`) — pre-existing, not production credentials.
- **Unrelated changes:** none identified beyond the documented `start_platform.py` WIP (which is the protected version). There are **no deleted files** in the working tree.

---

## 9. Exact actions still required from the operator [DECISION]

1. **Supply production deployment values** (before any non-LAN exposure): `APP_ENV=production`, `CORS_ORIGINS` (JSON array of exact origins), `TRUSTED_PROXY_IPS` (JSON array of IPs/CIDRs, or `[]` for direct-client). Then verify startup and the fail-closed behavior (wildcard/empty must abort startup).
2. **Ratify the device-registry policy** (§4): developer-only list/detail/revoke; heartbeat session-bound; manual login device-unbound. Reply "confirmed" or request a scoped change.
3. **Run one interactive Android pass** with a fresh full rebuild (§5.3) covering the 8-point checklist.
4. **Hardware acceptance when the rig is available** (§6): real workstation ONLINE/OFFLINE, camera ping, live MJPEG, live detection/scoring.
5. **(Optional)** one-time read-only migration rehearsal against the real personal snapshot if it is ever present: `python -m scripts.migrate_sqlite_to_pg --sync --source backend/data/target_analysis.db --report-out <path>` — the test suite no longer requires the snapshot; do not fabricate it.
6. **Review the working tree, then stage/commit/push manually** (§10). Nothing has been staged by this stage.

Reminder: never point the **test suite** at PostgreSQL (`DATABASE_URL` must stay SQLite or unset; the conftest guard refuses otherwise). No secrets need to be shared in any report.

---

## 10. Recommended release and Git handover steps

### 10.1 Review before staging

```powershell
git status --porcelain                 # expect 138 entries
git diff --stat                        # expect 74 files, +5816 / -3134
git diff -- start_platform.py          # confirm this is the intended protected version
git diff -- backend/                   # security/routers/tests review
git diff -- frontend/ Mobile-App/      # UI/mobile review (large; skim by file)
git ls-files --others --exclude-standard   # 115 untracked files (extensions .ts/.tsx/.md/.py/.kt)
```

### 10.2 What `git add -A` would do — read before running

`git add -A` would stage **exactly the 138 porcelain entries** (74 modified files + 64 untracked entries = 115 untracked files). Consequences:

- It stages **all pre-existing WIP from Stages 4-P…4-Y** (the intended modernization) — including the `start_platform.py` change that restores the protected blob.
- It stages **no ignored files** (build outputs, `.env` if ever created, `backend/data/*.db`, caches are git-ignored) and **no deleted files** (none exist).
- It stages **nothing outside** `backend/ frontend/ Mobile-App/ docs/ start_platform.py` — the change set is entirely contained in those paths.
- It does **not** commit or push; staging is fully reversible (`git restore --staged <path>`), nothing is destroyed.

If you prefer smaller history granularity, commit in groups instead of one release commit — e.g.: (1) `backend/`, (2) `frontend/`, (3) `Mobile-App/`, (4) `docs/`, (5) `start_platform.py`. For a single release-prep commit:

```powershell
git add backend/ frontend/ Mobile-App/ docs/ start_platform.py   # equivalent set to git add -A here
git status                                                        # 138 staged entries; sanity-check
git diff --cached --stat                                          # same +5816 / -3134
```

### 10.3 Suggested commit message

```text
Stage 4 release prep: hybrid frontend modernization, mobile/manual-login hardening,
security policy closure, backend test isolation, release reports

- backend: CORS/CSRF + trusted-proxy policy, developer-only device registry,
  disposable test DB isolation, migration/upload test fixes
- frontend: modernized dashboards, wizard, auth/motion/shell/ui components, tests
- Mobile-App: local-network access gate, manual-login fail-closed, status honesty, tests
- docs: mobile security/authentication docs + Stages 4-P..4-Y reports
- start_platform.py: restored protected version (pre-existing WIP)
```

### 10.4 Commit and push (only after your review)

```powershell
git commit   # paste/approve the message above
git log -1 --stat
git push origin main
```

**Reminders:** do not use `git add -f` on ignored paths; do not commit anything from `C:\Users\naree\AppData\Local\Temp\opencode\s4y\` (evidence lives outside the repo); the working tree currently reflects a fully verified state — any post-review edits invalidate the corresponding gate.

---

## Appendix — evidence index (outside the repository)

| Artifact | Path |
| --- | --- |
| Focused backend log | `…\Temp\opencode\s4y\focused-4y.log` |
| Full protocol log | `…\s4y\fullsuite-4y.log` |
| Fallback / CV logs | `…\s4y\fallback-4y.log`, `…\s4y\cv-4y.log` |
| Web logs | `…\s4y\vitest-4y.log`, `tsc-4y.log`, `build-4y.log`, `eslint-4y.json`, `eslint-4y-root.json` |
| Android logs | `…\s4y\gradle-4y-combined.log`, `gradle-4y-forced.log` |
| Git snapshots | `…\s4y\porcelain-4y.txt`, `diffstat-4y.txt` |
| Secret scan | `…\s4y\secret-scan-4y.txt` (script reused from `…\s4x\secret_scan.py`) |
| Harness scripts | `…\s4y\run_backend_4y.ps1`, `run_web_4y.ps1`, `run_android_4y.ps1` |
| Prior stage context | `docs/frontend-modernization/STAGE-4X-FINAL-RELEASE-REPORT.md` (§7/§11/§12), `STAGE-4W-PRODUCTION-POLICY-CLOSURE-REPORT.md` |
