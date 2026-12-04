# Stage 4-V — Final Release Readiness and Outstanding Verification Closure

**Date:** 2026-10-19  
**Repository:** `D:\CXR-AIM-2`  
**Branch / HEAD:** `main` / `ade6f1b` ("Merge backendPipelineOverHaul")  
**Stage verdict:** **PARTIAL** — core verified; environment-dependent Android/camera checks and owner decisions remain  
**Stop point:** this report. Stage 4-W was not started.

> **Read this first.** The Stage 4-T authorization policy, the Stage 4-U typography result, and the live session lifecycle all pass their checks in this stage. The product is **not** declared fully production-ready: the Android emulator could not be operated in this execution environment, no camera hardware exists, and three Stage 4-S deployment/product decisions are still open. The verified core is release-candidate quality for a controlled LAN pilot; this is not a production sign-off.

**Evidence labels used in this report:** Unit-test verified · Integration-test verified · Live API verified · Browser E2E verified · Android UI verified · Blocked / not verified.  
"Source-inspected" is used as a qualifier only and is never counted as a runtime verification.

---

## 1. Executive verdict

| Acceptance criterion | Result | Basis |
| --- | --- | --- |
| Typography implemented and visually verified | **PASS** | Inter-first implementation verified statically and at 1440×900 / 390×844; fonts self-hosted; two concrete wrap defects found and fixed; post-fix screenshots clean. One modal surface is source-inspected only (see §3.6). |
| Critical session lifecycle and authorization scenarios have sufficient evidence | **PASS** | Fresh 66/66 live E2E against the real platform + 154 focused backend tests + full-suite protocol (286 passed / 2 known fixture failures). Camera *failure honesty* verified; camera hardware path blocked. |
| Regression gates pass, with accepted limitations identified | **PASS with known limitations** | Web: 258 Vitest tests, `tsc`, production build green; lint matches the 99E/80W baseline exactly. Backend: 286 passed / 2 known fixture failures; fallback 1 passed; 4 extended CV tests passed. Android: 248 unit tests, debug build green. |
| No unresolved critical security or data-integrity defect | **PASS** | No new critical defect found. Authorization was not loosened; 4-S decisions are deployment/product policy, not demonstrated exploits. |
| Missing physical-device or camera verification explicitly scoped | **PARTIAL** | Camera hardware and a fresh Android UI run are absent; 4-U emulator evidence applies to the byte-identical APK. Workstation/session badge semantics overstate connectivity (pre-existing). |
| **Overall release readiness** | **PARTIAL** | Core is verified; a controlled LAN pilot is defensible. A full production PASS requires the owner decisions in §9 and a local Android/camera validation. |

**Why PARTIAL, not PASS.** The definition of PASS requires that missing physical-device/camera verification be explicitly scoped *and accepted*. The evidence supports the scope, but three Stage 4-S items still require an owner decision, and the Android UI was not re-run in this stage because the environment reaps background emulator launches. Those are release-readiness gates, not engineering failures.

**Why not BLOCKED.** No authorization bypass, session-lifecycle break, cross-session WebSocket leak, logout-revocation failure, or data-integrity defect was found. Every live negative test failed closed (401/403/4401/400/`success=false`), and every scratch row was cleaned up.

**The 4-U typography and session findings stand.** The roster-header wrap was explicitly left as a "cosmetic leftover" in 4-U; 4-V fixed it with a presentational-only responsive change (responsive classes, one wrapper, and the hint moved to its own line) and also fixed the mobile profile-header crowding that 4-U had not called out. Two 4-U records are refined: "NEW SESSION" is a real modal (not a navigation tab) that lacks a dialog role (§3.6), and the audit live-assertion gap is now closed (§5.3).

---

## 2. Repository baseline, integrity, and method

**Method.** The repository was inspected directly, not through the stage summaries. All five prior reports (4-P, 4-R, 4-S, 4-T, 4-U) were read before acting. Live work used `start_platform.py` (unmodified), the project venv, the live `pilss_db`, scratch users/sessions created through genuine product flows, and the established CDP-driven Chrome harness (no Playwright dependency). Destructive backend tests ran on isolated scratch SQLite databases.

### 2.1 Git baseline and diff

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `ade6f1b` ("Merge backendPipelineOverHaul") |
| Porcelain entries | **124** = 62 tracked modifications (` M`) + 62 untracked entries (`??`) |
| Tracked diff | **62 files changed, 5122 insertions(+), 3059 deletions(-)** |
| Modified by area | `frontend/src` 27; `Mobile-App/app` 17; `backend/app` 6; `backend/tests` 6; `docs/mobile` 2; `start_platform.py` 1; frontend config/deps 3 |
| Commit / stage / reset / stash / branch switch | **None performed** |

The three dashboard files edited in 4-V were already in the 62-file modified set, so the porcelain count is unchanged. Full lists: `s4v/porcelain-4v.txt`, `s4v/diffstat-4v.txt`.

### 2.2 Protected and identity-critical files

| File | Required / baseline | At end of 4-V |
| --- | --- | --- |
| `start_platform.py` | Git blob `6714c92624e0eedd8d40f685ecc17392389b350d` | **`6714c92624e0eedd8d40f685ecc17392389b350d`** (unchanged; launched and stopped once in 4-V without edit) |
| `frontend/package.json` | No modification in 4-V | SHA-256 `16890DC2…A9345` — identical before/after |
| `frontend/package-lock.json` | No modification in 4-V | SHA-256 `311C897C…256E1` — identical before/after |
| `frontend/src/app/layout.tsx` | 4-U font-loading contract | SHA-256 `DFB8F1B9…52BE` — unchanged |
| `frontend/src/app/globals.css` | 4-U typography tokens | SHA-256 `A0609BA5…FCC` — unchanged |
| `frontend/src/components/auth/auth-layout.tsx` | Lora wordmark exception | SHA-256 `0452CA5A…7159` — unchanged |

`start_platform.py` is one of the 62 pre-existing modified files relative to HEAD; the requirement was content identity to the prescribed blob, which holds. The package files are also pre-existing modifications relative to HEAD, but their content hashes did not change during 4-V — no dependency was added or removed.

### 2.3 Runtime and database restoration

| Item | End-of-stage state |
| --- | --- |
| Platform | Stopped; **0 listeners** on `8000`/`3000` |
| Live DB (`127.0.0.1:5434/pilss_db`) | `users=4`, `sessions=4`, `lane_assignments=6`, `session_points=0`, `auth_sessions=15`, `audit_logs=598` |
| Users | `cxrjhaan` (developer), `instructor`, `shooter`, `tech` — **no scratch users** |
| Sessions | Units `1A`, `1A`, `1B`, `ZZZ-PROBE`, all `completed` — **no scratch sessions** |
| Migration fixture | `backend/data/target_analysis.db` **absent** (the fallback test's 0-byte side effect was deleted) |
| Emulator / devices | `adb devices` empty; **0** `emulator`/`qemu` processes; AVD `Pixel_10_Pro_XL` exists |
| Scratch residue | No `s4u*`/`s4v*` users or `S4U*` sessions/rows |

SQL evidence: `s4v/db-counts-4v.txt`.

### 2.4 What 4-V changed

Only three source files, all presentational, plus this report:

| File | Change | SHA-256 at end |
| --- | --- | --- |
| `frontend/src/components/dashboard/InstructorDashboard.tsx` | Roster header no longer squeezes title + monitoring + hint + collapse into one row; profile header stacks below `sm`. | `8F27D3C1…309B` |
| `frontend/src/components/dashboard/ShooterDashboard.tsx` | Profile header stacks below `sm`; title/monitoring can wrap without collision. | `8826E744…4CAA9` |
| `frontend/src/components/dashboard/TechnicianDashboard.tsx` | Same profile-header responsive rule. | `6F65FA49…ED43` |
| `docs/frontend-modernization/STAGE-4V-FINAL-RELEASE-READINESS-REPORT.md` | This report. | new |

No backend, Android, CV/detection/scoring/localization/camera/frame/streaming/image code, route, auth, session, package, or launcher file was edited in 4-V.

---

## 3. Typography: actual implementation, runtime behavior, and visual result

### 3.1 Before and after (measured, not inferred)

| Measured surface | Before Stage 4-U | After 4-U (re-measured 4-V) |
| --- | --- | --- |
| Login font families | Inter **52** / Lora **4** | Inter **54** / Lora **2** |
| Instructor dashboard families | Inter **146** / Lora **15** / mono **212** | Inter **165** / Lora **0** / mono **208** |
| Sub-11px text classes | 125×9px, 139×10px, 42×10.5px | **0** |
| Heading font | Lora (serif) + mono in headings | Inter app-wide |
| Heading weights | `font-extrabold` in 31 places | `font-bold` (31 replacements) |
| Display/technical fonts | 1× `font-oswald`; 44 heading lines mixed with mono/serif | 0 display font; 0 heading/mono mixes |
| Lora use | Headings + auth wordmark | **Only the TARIS wordmark** (2 elements in `auth-layout.tsx:70,121`) |

The 4-U sweep (`s4u/typo-sweep.log`): 33 files, 306 micro-size corrections, 31 weight corrections, 1 Oswald removal, 7 inline serif→sans, 2/3/2/1 tracking reductions, and 44 heading lines stripped of mono/serif. The 4-V re-measured counts match the 4-U result exactly.

### 3.2 Font source and loading strategy

- `frontend/src/app/layout.tsx` loads **Inter** and **Lora** via `next/font/google`, exposing `--font-sans-inter` and `--font-serif-lora`; Inter covers weights 400/500/600/700/800, Lora is used only for the brand wordmark.
- `globals.css` resolves `--font-sans` to Inter (`var(--font-sans-inter), 'Inter', system-ui, …`); `--font-serif` exists only for the wordmark; the mono stack is unchanged for technical/data values.
- `next/font/google` downloads and **self-hosts** the font files at build time. Production output contains **14 WOFF2 assets** in `.next/static/media`, and the built CSS contains `@font-face` rules for `Inter`, `Inter Fallback`, `Lora`, and `Lora Fallback`.
- **Zero** `fonts.googleapis.com` / `fonts.gstatic.com` references exist in `.next/static` (JS or CSS). The browser run recorded `externalFontRequests: []`.
- Runtime load check: Inter 400/500/600/700/800 and `Inter Fallback` reported `loaded`; `fontCheckInter: true`. No package or font dependency was added (`package.json`/lock hashes unchanged).
- **Failure mode / layout shift:** the only network dependency is a *cold build* fetching Google Fonts (established strategy, unchanged from 4-U). At runtime the app serves the self-hosted WOFF2 files and is LAN/offline-safe. `display: swap` plus Next's size-adjusted fallback is in place; no CLS/FOUT instrumentation was run, and no visible shift was observed in the captured screenshots. This is stated as a limitation, not a measured CLS result.

### 3.3 Consistency and component overrides

| Check | Result |
| --- | --- |
| Global body / heading family | Inter via `--font-sans`; headings explicitly sans (`globals.css:203-206` documents the Lora removal) |
| `font-serif` occurrences | 5 total: the token + comment in `globals.css`, the loader in `layout.tsx`, and the two auth wordmarks. **No serif body/heading anywhere.** |
| Custom `font-[...]` family classes | **0** |
| Inline `fontFamily` | 14, all in `ShooterProfileView.tsx` (SVG/chart numerals + one `var(--font-sans)` label) — intentional, no serif/one-off family |
| `font-mono` usage | 283 class occurrences; 208 computed dashboard elements — technical IDs, lane values, timestamps, metrics; not prose |
| Sub-11px classes | **0**; computed micro text is 11px, body 14–16px, headings 12–36px |
| Heading + `font-mono` same element | **0** |
| Component-library overrides | None defeating the global tokens; auth layout, shell/nav, cards, dialogs, buttons and inputs inherit Inter |
| Tabular numerals | `font-variant-numeric: tabular-nums` at `globals.css:214`; metric/ID values use the mono stack (fixed-width digits). Not separately measured in a proportional numeric table. |

The visual hierarchy is carried by size, color and weight: 36/600 and 30/600 page headings, 18/16/14/12 section headings, 16px body, 11px uppercase micro-labels, and mono only for machine data. The dense dashboard deliberately keeps bold micro-labels for scanability; no broad weight rewrite was attempted (that would be a redesign, not a defect fix).

### 3.4 Fresh 4-V visual evidence (Browser E2E verified)

**Harness:** headless Chrome via CDP, desktop **1440×900**, mobile **390×844**; fresh tag/output directory `s4v/shots/after` (4-U evidence preserved). Scenarios: login (desktop + mobile), instructor dashboard (desktop + mobile), app-config (desktop). Scratch user `s4u_ui_instructor` / unit `S4U-UI`; cleaned up afterwards.

| Evidence | Result |
| --- | --- |
| Families | Login Inter 54 / Lora 2; dashboard Inter 165 / mono 208 |
| External font requests | **0** |
| Horizontal overflow scan | **0** desktop / **0** mobile |
| Headings | Login `h2` 36px/600 desktop, 30px mobile; dashboard `h1` 30px/700; section headings 18/16/14/12 |
| Visual identity | TARIS palette/layout unchanged; Lora wordmark retained; no gradients/glass/glow changes |
| Files | `01-login-desktop.png`, `02-dashboard-desktop.png`, `04-appconfig-desktop.png`, `05-login-mobile.png`, `06-dashboard-mobile.png`, `styles.json` |

The post-fix screenshots were inspected directly: login desktop/mobile, dashboard desktop/mobile, and app-config all render with consistent Inter text, legible mono data, no clipped words, and intact hierarchy. The Next.js dev indicator is visible (dev-mode screenshot) and is not part of the production UI.

### 3.5 Concrete defects found and fixed in 4-V (presentational-only)

The 4-U report explicitly left "the 3-line roster header wrap" as a cosmetic leftover. Fresh full-resolution crops showed it was worse than cosmetic, and that the mobile profile header had a real collision:

1. **Desktop roster header (Instructor):** title, "(Monitoring: …)", the hint and COLLAPSE were all in one non-wrapping flex row; the title wrapped against the monitoring text at 1440px.
2. **Mobile profile header (Instructor/Shooter/Technician):** the title wrapped to three lines beside "(Shooter P001)", while the "ALL SHOOTERS" / "EXIT VIEW" + COLLAPSE controls squeezed into the same row; the Instructor case visually crowded/overlapped the monitoring text.

**Fix (smallest relevant styles):**
- Roster header: title + monitoring are a `min-w-0 flex-wrap` group with a `shrink-0` collapse control; the low-value hint moved to its own line (hidden on mobile).
- Profile headers: `flex-col` below `sm`, returning to the original single row at `sm+`; title/monitoring wrap safely; action controls right-align on their own row on mobile.
- No font family, size, weight, color, route, behavior, or API change.

**Evidence:** pre-fix `s4v/shots/after-prefix/…` + `crop-roster-header.png`, `crop-mobile-profile.png`; post-fix `s4v/shots/after/…` + `crop-roster-header-fixed.png`, `crop-mobile-profile-fixed.png`. Post-fix screenshots show the desktop roster title/monitoring on one line with the hint below, and the mobile profile title on one clean line with the actions on a second row. The fix was re-verified by the full web gates after editing (Vitest, `tsc`, build, ESLint all unchanged from baseline).

### 3.6 Typography scope limits and one 4-U correction

- **Modal/dialog surface not visually captured.** `NEW SESSION` is wired to `openCreateSession` and renders `NewSessionWizard` as a fixed overlay (`NewSessionWizard.tsx:365-369`). The overlay has **no `role="dialog"`**, so the CDP harness's `[role=dialog]` gate never captured it. This **corrects the 4-U non-claim** that "NEW SESSION is a navigation tab, not a dialog." Source inspection shows Inter headings, 11px labels and no family overrides; visual modal verification remains open, and the missing ARIA role is a non-blocking accessibility finding outside 4-V's typography scope.
- **Error states** were not visually exercised in the browser; their styles inherit the same global tokens. No custom family/size overrides were found.
- **Shooter/Technician dashboards** were not screenshot-tested; their profile-header fix uses the same classes and shared tokens, and the components are covered by Vitest/build. This is a scope limit, not a known defect.
- **Dev-mode screenshots:** the browser pass ran against the development server (same compiled CSS/font pipeline). The production build was verified separately and contains the self-hosted font assets.
- **No measured CLS/FOUT:** `display: swap` + fallback metrics are in place; no performance trace was run.

---

## 4. Session lifecycle acceptance matrix

**Live run:** `& D:\CXR-AIM-2\pilssVenv\Scripts\python.exe C:\Users\naree\AppData\Local\Temp\opencode\s4u\s4u_live_e2e.py`, with the platform up and the default live DB URL (`postgresql+asyncpg://postgres:postgres@localhost:5434/pilss_db`). Result: **66/66 checks passed**, exit 0 (`s4v/e2e-live-4v.txt`). The legacy authenticated `POST /api/v1/sessions` was deliberately **not** called (it completes all active sessions globally); it was exercised unauthorized only.

| # | Check | Result | Evidence (fresh 4-V values) | Label |
| --- | --- | --- | --- | --- |
| 1 | Authorized create | **PASS** | Instructor `POST /api/sessions` → **200**; response `sessionId` + `unitNumber` (`S4U-A-DF5010`); DB starts `setup` with operator unit. | Live API verified |
| 2 | Unauthorized create denied | **PASS** | Unauth wizard/legacy create → **401**; shooter create → **403** (`session_operator`); both rejected attempts added **0** rows. | Live API verified |
| 3 | Active retrieval + detail | **PASS** | `GET /sessions/{id}` → **200 (setup)** via bearer; `GET /sessions/active?unit_number` returns it; `active/all` includes it (`active_count=1`); after close detail shows `completed`. | Live API verified |
| 4 | Role enforcement | **PASS** | Shooter lane write/start/close/delete → **403**, every denial proven non-mutating; instructor equivalents → **200**; camera `test-connection` instructor **403** / technician **200** (`success=false`). | Live API + Integration-test verified |
| 5 | WebSocket authorization before data | **PASS** | Unauthenticated WS → **closed 4401 before any data**; authorized heartbeat `s4u-ping`; subscribed socket received `SESSION_CLOSED` only for its session. | Live API verified |
| 6 | Camera / workstation status truthfulness | **PARTIAL** | Camera ping genuinely `{online:false}`; start → **400**; still offline; technician test-connection `success=false`; statistics `camera_status=offline`; UI shows `CAMERA: OFFLINE`. **No camera hardware.** Workstation badge = configured address, not reachability; Profile `SESSION` badge is hardcoded `ONLINE` (pre-existing; §9). | Live API verified (camera) / Blocked (hardware) / Source-inspected (badges) |
| 7 | Authorized close | **PASS** | Shooter close → **403**, DB unchanged; instructor close → **200**; DB `completed`. | Live API verified |
| 8 | Closed ≠ active | **PASS** | `active?unit` → no payload; `active/all` → `active_count=0`; detail `completed`. | Live API verified |
| 9 | Result/shot attribution, statistics, audit consistency | **PASS (scoped)** | `shots → []` (no fabricated shots); lane assignment stored `{lane:1, figure_eleven, P001}` and legacy route 200; `session_points=0`; statistics `{0 shots, active, camera offline}`. Audit: **14/14 live checks** (§5.3); session lifecycle operations intentionally do not write audit rows (source inspection). | Live API verified |
| 10 | Cross-session / insufficient-role isolation | **PASS (policy-scoped)** | Isolation session B: no cross-session WS data (3s window); shooter delete B → **403**, still present; instructor delete B → **200**, gone. Reads are authenticated-wide by 4-T design, **not** per-owner; no per-owner read isolation is claimed. | Live API + Integration-test verified |
| 11 | Logout revokes access | **PASS** | Web logout **200** → cookie GET **401**; web logout leaves the separate mobile bearer session valid (by design) **200**; mobile logout **200** → bearer GET **401**; post-logout close **401** (no mutation path). | Live API verified |
| 12 | Manual login vs paired device | **PASS (live manual + integration paired)** | Mobile manual login → bearer, **no `MobileDevice` row** (7→7); paired-device/pairing behavior covered by `test_mobile_pairing.py`, `test_mobile_devices.py`, `test_mobile_auth.py` (focused suite). A live paired-device login was not exercised in 4-V. | Live API + Integration-test verified |

**Cleanup (same E2E run):** `-3` scratch users, `-2` scratch session rows; counts before/after `users 4→4`, `sessions 4→4`, `lane_assignments 6→6`, `session_points 0→0`. No pre-existing real session/result was created, closed, modified or deleted.

**Session-state note:** after 4-V close, the live DB has **no active sessions** (`active_count=0`) — the four pre-existing sessions are all `completed`. This is the pre-existing state, not a 4-V mutation: the scratch session was the only active one and it was closed/deleted by the test flow.

---

## 5. Authorization, WebSocket behavior, and cross-session boundaries

### 5.1 Frozen 4-T policy preserved

No backend authorization, route, role, CSRF or CORS code was changed in 4-V. The 4-T model remains: auth-by-default; `session_operator` for 19 mutation routes; `authenticated` for 50 read routes; `require_instructor`/`require_technician` where specified; public routes limited to the documented health/login set.

### 5.2 Live checks (beyond the E2E summary)

- **Authentication boundary:** unauthenticated session read/create/close → **401**; unauthenticated WS closed **4401 before data**.
- **Role boundary:** shooter denied create/start/close/lane/delete → **403**, with non-mutation proven (row/status/lane counts unchanged); instructor succeeds; camera test-connection is technician-only (`instructor 403`, `technician 200` with honest failure).
- **Data boundary:** two WS subscriptions (scratch session A + isolation B) show only the owning session's events; `SESSION_CLOSED` arrived only for the closed session, and the other socket received nothing in a 3-second window.
- **CSRF/CORS:** `test_security_csrf_cors.py` is part of the 154-test focused run and the full protocol (286 passed / 2 known failures); all passed. The 4-S origin-trust fix remains in place; authorization was never loosened to make E2E pass.
- **Policy boundary (important):** the frozen model is role-based, not per-user session ownership. All reads are authenticated-wide; the 4-V "cross-session" claim is therefore limited to **no WebSocket cross-session leakage** and **no insufficient-role mutation**, both verified. Per-owner read isolation is neither implemented nor claimed.

### 5.3 Audit liveness (closes the 4-U gap)

A dedicated probe (`s4v/s4v_audit_probe.py`) against the live platform passed **14/14**, exit 0 (`s4v/audit-probe-4v.txt`):

| Check | Result |
| --- | --- |
| Unauthenticated `/admin/audit-logs` | **401** |
| Scratch developer login / audit read | **200 / 200** |
| `LOGIN_SUCCESS` row for the developer | present; detail `Role: developer` |
| `MOBILE_MANUAL_LOGIN_SUCCESS` row from this stage's E2E | present (3 rows); detail `platform=android, role=instructor` |
| Instructor `/admin/audit-logs` | **403** (developer-only) |
| `LOGOUT` row after logout | present |
| Cleanup | 2 scratch users removed; auth sessions removed; audit rows **append-only** |

Audit rows grew from **583 → 589** during the probe and to **598** after the two browser-scenario logins. They are security records and were **not deleted** by design; all added rows refer to scratch test usernames. Session lifecycle operations themselves produce no audit rows (`write_audit` exists only in `admin.py`, `auth.py`, `mobile.py`; `SESSION_CLOSED` is an SSE event, not an audit row) — an intentional pre-existing design, noted as a residual observation, not a 4-V defect.

### 5.4 Logout semantics

Verified against the actual per-client contract: web `POST /auth/logout` revokes the cookie session; mobile `POST /api/v1/mobile/auth/logout` revokes the bearer session; the web logout does **not** revoke the separate mobile bearer (and vice versa). Both post-logout 401s were observed on real endpoints, and the post-logout close attempt cannot mutate.

---

## 6. Android: availability, evidence, and exact local commands

### 6.1 Environment state (verified, not assumed)

| Check | Result |
| --- | --- |
| `adb devices` at start and end | **empty** |
| Emulator / QEMU processes | **0** |
| AVD | `Pixel_10_Pro_XL` exists |
| Physical device | Not connected/used (4-U's `13d027a7` was stuck at the system level; the instruction excludes it) |
| App/AVD data | Preserved; no wipe, no data clear |

A background emulator launch in this environment is terminated when the launching command/session ends; 4-U captured this (`emulator2/3.log`, launch shells exit 1) and verified the AVD survives. Per the 4-V instruction, the emulator was **not** repeatedly relaunched. No Android source was changed.

### 6.2 Evidence that still applies

- **Android UI verified (Stage 4-U):** full click-through — login → home → live → history → session detail (active and completed) → profile → settings → logout → relaunch — with 27 screenshots (`s4u/shots/android/01..27`).
- The APK used for that click-through is **byte-identical** to the current debug APK: **49,460,684 bytes**, SHA-256 `ade2483348a605f1fecfdca725ca1a143447db1372ef33db7c60d64a8c41b632`. Rebuilding in 4-V left it unchanged (`UP-TO-DATE`).
- 4-V therefore did not produce a *fresh* Android interactive run; it produced a fresh **unit-test + build** verification of the same artifact. This distinction is the main Android limitation in the verdict.

### 6.3 Exact local-terminal commands (for the owner)

Run these in a normal local terminal (not a backgrounded agent command), with the platform up:

```powershell
# 1. Start the emulator (AVD exists; snapshot save disabled)
& "D:\Android\Sdk\emulator\emulator.exe" -avd Pixel_10_Pro_XL -no-snapshot-save -no-boot-anim

# 2. Wait for boot (second terminal)
& "D:\Android\Sdk\platform-tools\adb.exe" wait-for-device
& "D:\Android\Sdk\platform-tools\adb.exe" shell getprop sys.boot_completed   # expect 1

# 3. With start_platform.py running, forward the API port
& "D:\Android\Sdk\platform-tools\adb.exe" reverse tcp:8000 tcp:8000

# 4. Launch the app
& "D:\Android\Sdk\platform-tools\adb.exe" shell am start -n org.pilss.mobile/.MainActivity
```

If `adb reverse` intermittently refuses new connections (4-U finding), re-create the rule and retry; `10.0.2.2:8000` works natively from the emulator but the app is configured for `127.0.0.1`. For a screenshot: `adb exec-out screencap -p > shot.png` (use `cmd /c` redirection on Windows).

---

## 7. Regression gates — exact commands, exit codes, counts

### 7.1 Backend

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Focused lifecycle/auth/CSRF | `powershell -NoProfile -ExecutionPolicy Bypass -File C:\Users\naree\AppData\Local\Temp\opencode\s4v\run_focused_4v.ps1` | **154 passed**, 0 failed, 33.19s (1502 warnings) | **0** |
| Full protocol (31 modules, fresh scratch DBs) | `…\run_fullsuite_4v.ps1` | **286 passed, 2 failed**, 54.50s (3089 warnings) | **1** (known) |
| Fallback (last) | same script, `tests/test_database_fallback.py` | **1 passed**, 0.43s | **0** |
| Extended CV/calibration (5 modules) | `pytest tests/test_cv_engine.py tests/test_full_calibration_pipeline.py tests/test_rectified_zones.py tests/test_rifle_match.py tests/test_rifle_zones.py -q` | **4 passed**, 5.57s | **0** |
| Upload-serving module | `pytest tests/test_upload_serving.py -q` | **collection error**: `ImportError: cannot import name 'serve_upload' from 'app.main'` — pre-existing stale test, outside the protocol | **2** |

**Known failures (identical to the 4-T/4-U baseline, not hidden or skipped):**

```
FAILED tests/test_migrate_sqlite_to_pg.py::test_guard_identity_accepts_authoritative
FAILED tests/test_migrate_sqlite_to_pg.py::test_sync_cli_against_real_source
```

Cause: the personal legacy fixture `backend/data/target_analysis.db` is absent on this machine. It was **not fabricated**. The fallback test creates a 0-byte side-effect at that path during the run; it was deleted afterward (`Test-Path` = **False**). All 38 test modules are accounted for: 31 in the protocol, 1 fallback, 5 extended (4 tests passed), 1 uncollectable pre-existing stale module.

### 7.2 Web

Run from `D:\CXR-AIM-2\frontend`:

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Unit/component | `npm run test -- --run` | **45 files / 258 tests passed**, 20.85s | **0** |
| Types | `npx tsc --noEmit` | no output (0-byte log) | **0** |
| Lint | `npx eslint src -f json -o …\s4v\eslint-4v.json` | **99 errors / 80 warnings = 179** — exact 4-T/4-U baseline; edited dashboard files also unchanged (11/10, 13/2, 3/7) | **1** (pre-existing) |
| Production build | `npm run build` | **Next.js 16.2.7 (Turbopack)**, compiled 8.8s, **7/7 static pages**, 5 routes; **14 self-hosted WOFF2**; 0 external font URLs | **0** |

The 99 ESLint errors are pre-existing and unchanged; the 4-V edits introduced **no lint delta** even in the three edited files.

### 7.3 Android

Run from `D:\CXR-AIM-2\Mobile-App` with `$env:ANDROID_HOME='D:\Android\Sdk'` and `$env:ANDROID_SDK_ROOT='D:\Android\Sdk'`:

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Debug build | `.\gradlew.bat testDebugUnitTest assembleDebug --console=plain` | `BUILD SUCCESSFUL`; 42 tasks up-to-date; APK unchanged | **0** |
| Unit tests (forced) | `.\gradlew.bat testDebugUnitTest --rerun-tasks --console=plain` | **40 suites / 248 tests**, 0 failures/errors/skipped, 1m46s | **0** |

The first Gradle invocation failed with `SDK location not found` because `ANDROID_HOME` was unset in the shell; rerunning with the env var above passed. This is an environment setup issue, not a project regression. APK after the gate: **49,460,684 bytes**, SHA-256 **`ade2483348a605f1fecfdca725ca1a143447db1372ef33db7c60d64a8c41b632`** — the checksum-verified 4-T/4-U artifact.

### 7.4 Live and browser

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Live session lifecycle | `& D:\CXR-AIM-2\pilssVenv\Scripts\python.exe …\s4u_live_e2e.py` | **66/66**; cleanup restored 4/4/6/0 | **0** |
| Audit/role probe | `& …\s4v_audit_probe.py` | **14/14** | **0** |
| Browser typography | `& …\s4v_screens.py --tag after` | desktop/mobile screenshots + styles; overflow 0/0; external fonts 0 | **0** |
| Browser cleanup | `& …\s4v_screens.py --cleanup` | scratch UI user + `S4U-UI` sessions removed | **0** |
| Android interactive UI | Not run (no emulator/device) | **Blocked / not verified in 4-V** | n/a |

**Platform shutdown note:** the launcher's backend spawned a multiprocessing worker that survived the first listener kill (handle inheritance); the worker was identified and stopped. Final listeners on 8000/3000: **0**. The platform was stopped before the production build and backend scratch suites.

---

## 8. Files changed and justification

| Change | Why | Protected? |
| --- | --- | --- |
| `InstructorDashboard.tsx` roster header | Fixed desktop/mobile squeeze and text collision found in fresh crops; used the smallest responsive classes. | No — UI component, already modified in prior stages |
| `InstructorDashboard.tsx` profile header | Fixed mobile 3-line wrap/crowding beside `ALL SHOOTERS` + `COLLAPSE`. | No |
| `ShooterDashboard.tsx` profile header | Same responsive rule; consistent across roles. | No |
| `TechnicianDashboard.tsx` profile header | Same responsive rule; consistent across roles. | No |
| `STAGE-4V-FINAL-RELEASE-READINESS-REPORT.md` | Required deliverable. | No — docs only |

**Not changed in 4-V:** `start_platform.py`, `frontend/package.json`, `frontend/package-lock.json`, all backend/CV/detection/scoring/localization/camera/frame/streaming/image code, the friend's result-collection backend, Android sources, routes/auth/session behavior, dashboard font/color tokens. No dependency added. No commit/stage/reset/stash/branch switch. The other 59 modified files and 62 untracked entries are pre-existing work from earlier stages and were preserved.

---

## 9. Remaining risks, external dependencies, and decisions

| ID | Type | Finding | Impact / owner action |
| --- | --- | --- | --- |
| R1 | **FACT / Blocked** | No emulator or physical device in this execution environment; 4-V Android UI not re-run. The 4-U click-through applies to the byte-identical APK. | Run §6.3 locally once to close the UI gap; then no code change expected. |
| R2 | **FACT / Blocked** | No camera hardware. Camera authorization, offline reporting and failure honesty are verified; live stream/detection scoring is not. | Hardware validation needed before claiming camera readiness. |
| R3 | **FACT / Accepted limitation** | Two migration tests require the absent personal fixture `backend/data/target_analysis.db`; same as 4-T/4-U. | Owner may supply the legacy snapshot; do not fabricate/skip. |
| R4 | **DECISION REQUIRED** | Default `CORS_ORIGINS=["*"]`. The 4-S origin-trust fix is in place, but a wildcard deployment config is unsafe for non-LAN exposure. | Set explicit production origins before any untrusted network exposure. |
| R5 | **DECISION REQUIRED** | Rate limiting trusts `X-Forwarded-For` unconditionally; deployment-dependent. | Define the proxy/trust policy; restrict direct backend access. |
| R6 | **DECISION REQUIRED** | Mobile device registry (list/detail/revoke) is developer-only; product policy not ratified (4-S B1). | Ratify or adjust the role policy; this is a product decision, not a 4-V defect. |
| R7 | **FACT** | Workstation badge = address configured (`LoginScreen.kt:151-155`), not reachability; Profile `SESSION` badge is hardcoded `ONLINE` (`ProfileContent.kt:122`). Camera badge is genuine. | Pre-existing UI-truthfulness gap. The backend does not fabricate success; the UI can overstate connectivity. Fix in a UX/Android follow-up. |
| R8 | **FACT** | `NewSessionWizard` modal lacks `role="dialog"`; no visual dialog screenshot in 4-U/4-V. The 4-U "navigation tab" claim is corrected. | Add ARIA role and capture a modal pass; non-blocking accessibility finding. |
| R9 | **HYPOTHESIS** | No measured CLS/FOUT; `display: swap` + size-adjusted fallback are in place and no shift was visible. | If strict performance acceptance is required, measure CLS in a production build. |
| R10 | **FACT** | Build-time font fetch (Google Fonts via `next/font`) is required on a cold build; runtime is self-hosted/offline-safe. | Ensure build CI has network/font cache; no runtime CDN dependency. |
| R11 | **FACT** | Session lifecycle operations do not write audit rows (only auth/admin/mobile do). | Product/security decision: add session audit events if the compliance model requires them. |
| R12 | **FACT** | `test_upload_serving.py` is uncollectable (`serve_upload` removed from `app.main`). | Pre-existing stale test; separate cleanup ticket. |
| R13 | **FACT** | `auth_sessions=15` at the end, matching 4-U's recorded end state; no pre-4-V baseline was captured. | Not claimed as "restored"; the scratch users/sessions are gone, but the auth-session count is only matched to 4-U's end state. |

**External dependencies observed:** local PostgreSQL on `127.0.0.1:5434`; build-time Google Fonts access; Android SDK at `D:\Android\Sdk`; JDK 26/Gradle 9.8.0 for the Android build. None of these is newly introduced by 4-V.

---

## 10. Prioritized next action

1. **Owner decisions first:** resolve R4 (CORS origins), R5 (X-Forwarded-For/proxy trust), and R6 (device-registry role policy). These are mandatory before any non-LAN exposure and are the reason this report is not a production PASS.
2. **Close the Android UI gap locally:** run the commands in §6.3 on `Pixel_10_Pro_XL`; perform the same 4-U click-through. Because the APK is byte-identical, no rebuild is needed; if the run is clean, the Android UI item moves to verified for 4-V.
3. **Validate camera hardware/workstation reachability:** exercise the real stream/detection path if hardware exists; separately decide whether to replace the config-only workstation badge and static `SESSION` badge (R7).
4. **Review and accept the 4-V typography header fix** (three dashboard files), then commit the tree manually. Do not commit automatically; this stage intentionally left all work uncommitted.
5. **Optional follow-ups:** supply the legacy migration fixture (R3); fix the stale `test_upload_serving.py` import (R12); add a dialog role and a modal visual pass (R8); add session-lifecycle audit events if required (R11).
6. Once 1–3 are closed, re-run only the affected gates and issue the final PASS decision. Until then, the defensible statement is: **core verified, controlled LAN pilot ready, full production sign-off pending.**

**Stop point honored:** this report is the last artifact of Stage 4-V. Stage 4-W was not started.

---

## Appendix A — Evidence index (all under `C:\Users\naree\AppData\Local\Temp\opencode\`)

| Artifact | Proves |
| --- | --- |
| `s4v/e2e-live-4v.txt` | 66/66 live lifecycle/auth checks; 4/4/6/0 restoration |
| `s4v/audit-probe-4v.txt` | 14/14 live audit + role checks; developer 200 / instructor 403; login/logout/mobile audit rows |
| `s4v/screens-4v-final.log`, `s4v/shots/after/*.png`, `s4v/shots/after/styles.json` | Fresh 1440×900 / 390×844 typography screenshots; Inter 54/165, Lora 2, mono 208; external 0; overflow 0/0 |
| `s4v/shots/after-prefix/`, `s4v/crop-*.png` | Pre-fix wrap defect + post-fix comparison |
| `s4v/focused-4v.log` | 154 passed, exit 0 |
| `s4v/fullsuite-4v.log`, `s4v/fallback-4v.log` | 286 passed / 2 known fixture failures; fallback 1 passed |
| `s4v/extended-cv-4v.log` | 4 extended CV tests passed; upload-serving collection error |
| `s4v/vitest-4v.log`, `s4v/tsc-4v.log`, `s4v/eslint-4v.json`, `s4v/build-4v.log` | 258 Vitest tests; tsc 0; lint 99E/80W; production build 7/7, 14 WOFF2, 0 external URLs |
| `s4v/android-gate-4v.log`, `s4v/android-tests-4v.log` | Debug build + 40 suites / 248 tests; APK checksum |
| `s4v/platform-4v.log` | Launcher run/shutdown; backend/frontend startup |
| `s4v/porcelain-4v.txt`, `s4v/diffstat-4v.txt`, `s4v/db-counts-4v.txt` | 124-entry workspace; 62 files / 5122+ / 3059−; DB 4/4/6/0, no scratch rows |
| `s4u/shots/android/01..27`, `s4u/shots/before` and `s4u/shots/after`, `s4u/e2e-live-final2.txt` | Prior 4-U Android click-through and typography before/after evidence |
| `s4u/typo-sweep.log` | 33-file typography sweep statistics |
