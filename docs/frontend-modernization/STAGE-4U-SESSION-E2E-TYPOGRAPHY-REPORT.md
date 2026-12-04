# Stage 4-U — Session Lifecycle End-to-End Verification and Frontend Typography Report

**Date:** 2026-10-19
**Baseline:** HEAD `ade6f1b` ("Merge backendPipelineOverHaul") — all working-tree changes remain uncommitted (124 porcelain entries preserved; nothing staged, committed, reset, stashed, or branched). This report is a new file inside the already-untracked `docs/frontend-modernization/` directory (`git status --porcelain` still shows 124 entries, the directory pre-existing as `?? docs/frontend-modernization/`).
**Scope:** (1) end-to-end verification of the full session lifecycle on the live platform under the frozen 4-T authorization policy; (2) Objective B — a professional engineering-dashboard typography refinement (Inter) with no layout redesign and no behavior changes; (3) honest reporting of anything that could not be verified.
**Stop point:** this stage ends here. Stage 4-V was intentionally not started.

---

## 1. Scope and Objective

Stage 4-T hardened endpoint authorization (endpoint-specific RBAC, 7 public routes, 121 routes + 1 WebSocket) and closed with 12 test categories. Stage 4-U verifies the **whole product lifecycle end-to-end on the live platform** — not just unit-level policy — and refines frontend typography per Objective B.

**Lifecycle checklist verified (all 12 items):** authorized create; unauthorized create denied; retrieve session + active state; operator detail access; authorized WS receives only permitted data; unauthorized WS denied before sensitive data; camera/workstation genuine status; close; closed not active; results/shot attribution/statistics/audit consistency; other-session/insufficient-role cannot access or modify; logout revokes access.

**Objective B:** Inter for UI/headings, Inter-first rules (comfortable body text, restrained heading weights, compact labels without artificial tracking, tabular numerals for values, readable empty/dialog/error states, mobile usability), no new runtime font dependencies, no layout redesign, no palette/component-library change, no gradients/glass/glow/decorative animation.

**Verification layers used below — kept distinct throughout:**
- **Unit/integration tests** (Vitest; pytest on scratch SQLite) — deterministic, offline.
- **Live API E2E** (scratch users/sessions on the live PostgreSQL through the running platform).
- **Browser-rendered** (headless Chrome via CDP against the live Next dev server: computed styles, overflow probes, screenshots).
- **Emulator** (Android APK on `emulator-5554`; UI click-through, screenshots, logcat, backend-log forensics).

**Constraints honored:** `start_platform.py` untouched (blob `6714c92624e0eedd8d40f685ecc17392389b350d` verified after all work); `frontend/package.json` / `package-lock.json` not modified and no dependency added for fonts; destructive tests ran only against isolated scratch databases (SQLite scratch for pytest) or scratch users/sessions on the live DB (E2E), all removed afterwards; pre-existing real sessions/results never mutated; authorization was never loosened to make E2E pass; no fabricated success anywhere in this report.

---

## 2. Method, Environment, and Evidence

**Environment**

| Component | State |
| --- | --- |
| Repo | `D:\CXR-AIM-2`, HEAD `ade6f1b`, 124 porcelain entries (unchanged through 4-U) |
| Live platform | uvicorn backend on `0.0.0.0:8000`; Next dev on `0.0.0.0:3000`; PostgreSQL `127.0.0.1:5434/pilss_db` |
| Platform launcher | `start_platform.py` (run as a background process; log captured to `platform-run2.log`, final size 153,990 bytes — this log is the forensic record for the Android investigations) |
| Python | scratch scripts + bootstrap: `pilssVenv` interpreter; pytest: system Python 3.12 (`pytest 9.0.3`) |
| Browser harness | hand-written CDP script driving installed Chrome **headless** (no Playwright package): viewports **1440×900 desktop** and **390×844 mobile** |
| Emulator | `emulator-5554`, 1344×2992 px, AVD `Pixel_10_Pro_XL`, Android API with app `targetSdk 37`; app connected via `adb reverse tcp:8000 tcp:8000` |
| App under test | prebuilt debug APK `Mobile-App/app/build/outputs/apk/debug/app-debug.apk`, 49,460,684 bytes, SHA-256 `ade2483348a605f1fecfdca725ca1a143447db1372ef33db7c60d64a8c41b632` (checksum-verified against the 4-T artifact before install) |

**Evidence index** — all artifacts in `C:\Users\naree\AppData\Local\Temp\opencode\s4u\`:

| Artifact | Contents |
| --- | --- |
| `s4u_live_e2e.py`, `e2e-live-final2.txt` | live lifecycle E2E (66/66) + cleanup |
| `e2e-live-before.log`, `e2e-live-final.txt` | earlier iterations (see §7 note on the logout-contract correction) |
| `s4u_screens.py`, `screens-before.log`, `screens-after.log`, `screens-after2.log`, `screens-after3.log` | browser runs: computed styles, font checks, overflow probes (before / after / after regression / after fix) |
| `s4u_card_probe.py`, `lane-probe-fixed.log`, `lane-probe-after-fix.log` | roster-card layout measurements; lane-attribution probe (and the pre-existing 500 it exposed) |
| `s4u_typo_sweep.py`, `typo-sweep.log`, `eslint-after.json`, `eslint-after3.json` | typography sweep inventory + lint JSON reports |
| `test-final.log`, `tsc-final.log`, `build-4u.log` | final frontend gates (Vitest, tsc, production build) |
| `fullsuite-4u.log`, `fallback-4u.log` | backend suites on fresh scratch SQLite (post-`or_`-fix, run 2026-10-19) |
| `run_fullsuite_4u.ps1` | exact backend runner (31 ordered modules, fresh scratch DB, fallback separate) |
| `db_counts.py` | DB count verification used before/after cleanup |
| `shots/before/`, `shots/after/` | browser screenshots of the sweep |
| `shots/android/01..26`, `27-relaunch-after-emulator-restart.png` | emulator click-through screenshots (01–26); post-stage relaunch verification (27) |
| `platform-run2.log` | backend request log (all HTTP forensics cited below) |
| `ui-11.xml` … `ui-17.xml`, `logcat-app.txt`, `logcat-app2.txt`, `probe*.sh`, `ui-creds.json` | emulator UI dumps, logcat, device probes, scratch credentials (creds file deleted by cleanup) |

---

## 3. Frontend Typography Changes (Objective B) — typography-only

**Goal and rules applied:** Inter becomes the app-wide UI and heading family; typographic noise removed (no faux-technical numerals in prose, no display-font headings, no sub-10px micro text); explicit, restrained hierarchy with Inter weights; monospace retained **only** where data/technical identity benefits; a single documented family exception: the TARIS brand wordmark.

**What changed (typography-only; no behavior, route, auth, state or API edits):**

| File(s) | Change |
| --- | --- |
| `frontend/src/app/layout.tsx` | Inter loaded via `next/font/google` (self-hosted at build time, variable font) alongside the existing Lora loader; no runtime font requests |
| `frontend/src/app/globals.css` | Font tokens updated (`--font-sans` → Inter); heading rules moved from forced display/serif to Inter (`globals.css:203-206` documents why); `font-variant-numeric: tabular-nums` applied to numeric/metric contexts (`globals.css:214`); tracking token values reduced |
| 33 component/page files | Scripted sweep (`typo-sweep.log`): 125× `text-[9px]`→`text-[11px]`, 139× `text-[10px]`→`text-[11px]`, 42× `text-[10.5px]`→`text-[11px]`, 31× `font-extrabold`→`font-bold`, 1× `font-oswald` removed, tracking `0.24em→0.14em` (2), `0.2em→0.12em` (3), `0.18em→0.12em` (2), `0.16em→0.12em` (1), inline serif→sans (7), heading lines stripped of `font-mono`/`font-serif` (44 lines across 10 files) |
| `frontend/src/components/dashboard/MobileActionButtons.tsx` | Labels simplified to `font-bold uppercase tracking-wider` (mono removed), sizes floored at `text-sm` — verified by reading the file |
| `frontend/src/components/ui/card.tsx`, `ui/dialog.tsx`, `auth/auth-layout.tsx` | Typography normalization (heading weights/sizes, dialog copy); wordmark exception: `font-serif … tracking-[0.14em]` (`auth-layout.tsx:70,121`) |
| `frontend/src/components/dashboard/InstructorDashboard.tsx` | Roster-card layout fix (see §4); 5 harmless redundant `text-[11px] md:text-[11px]` occurrences remain (cosmetic only) |

**Component-override audit + leftover checks (fresh greps at final state):**
- `text-[9px]|text-[10px]|text-[10.5px]` in `frontend/src`: **0 matches**.
- `font-extrabold|font-black|font-oswald` and old tracking values `0.24/0.2/0.18/0.16em`: **0 matches**.
- `Lora|font-serif` in `frontend/src`: only `globals.css` (token + explanatory comment), `layout.tsx` (font loader) and `auth-layout.tsx:70,121` (the TARIS wordmark) — a single clear-purpose family exception.
- Tabular numerals present where values are compared: `globals.css:214`, admin audit table cells (`AdminPanel.tsx`), `app-config/page.tsx`, `PairDeviceModal.tsx`.
- No gradients/glass/glow/decorative animation, no palette or component-library change, no layout redesign were introduced.

**Offline/self-hosting note:** all faces are served from the build (next/font self-hosting); the browser runs recorded `externalFontRequests: []` (zero font requests to third-party origins) and `fontCheckInter: true`. The `document.fonts` snapshot lists ~61–62 declared-but-not-yet-instantiated (“unloaded”) faces in **every** run (before and after, near-identical), which is lazy-loading bookkeeping, not an error; rendering was verified visually via screenshots and via computed-family counts below.

---

## 4. The Roster-Card Overflow Regression and Its Fix (still typography-only)

**What happened.** The 11px micro-text floor (part of the typography sweep) widened the roster card's ID/Lane/role meta text by ~+47px inside its fixed ~146px column, causing the meta row to wrap/clip. The browser run `screens-after2.log` captured it: `overflow_desktop: 2, overflow_mobile: 2` (probe: any element with `scrollWidth > clientWidth + 2` at 1440×900 / 390×844).

**Fix.** In `frontend/src/components/dashboard/InstructorDashboard.tsx` (~748–812) the ID/Lane/role meta row was extracted onto its own line with `pl-9` (36px = 28px avatar + 8px gap) inside a `flex flex-col gap-0.5` wrapper. The card stays a uniform 280px; the header may wrap to a third line (cosmetic, documented, no overflow).

**Rejected alternative.** Growing the card to content width produced ragged cards (~369px vs 280px) — rejected; measurement detail in `card-grow.log`.

**Measured result after the fix** (`s4u_card_probe.py`): card `scrollWidth == clientWidth == 278px`; meta row `scrollWidth == clientWidth == 254px`; all rows single-line; meta row x=915px aligned with the header `h4`; card height 112px (pre-fix measured 117px with the wrapped meta). Final browser run `screens-after3.log`: `overflow_desktop: 0, overflow_mobile: 0`.

**Final font evidence (before → after3):** dashboard computed families Inter 146→165, Lora 15→0 (no Lora remains on the dashboard), `ui-monospace` 212→208; login Inter 52→54, Lora 4→2 (wordmark only); `fontCheckInter: true`, `externalFontRequests: []`.

---

## 5. Frontend Gates — exact commands and results

All commands from `D:\CXR-AIM-2\frontend` at the final state; production build was run **after** stopping the dev server (they share `.next`).

| Gate | Command | Result (2026-10-19) |
| --- | --- | --- |
| Unit tests | `npm run test -- --run` | **45 files / 258 tests passed, exit 0** (`test-final.log`) — exactly the 4-T count |
| Type check | `npx tsc --noEmit` | **exit 0** (empty output, `tsc-final.log` 0 bytes) |
| Lint vs 4-T baseline | `npx eslint src -f json -o <report>` | **99 errors / 80 warnings = 179 total** (`eslint-after3.json`) — exactly the 4-T baseline (the 4-T-era `eslint-after.json` also sums to 179); no new findings |
| Production build | `npm run build` | **exit 0** (`build-4u.log`): Next.js 16.2.7, compiled successfully, TypeScript passed, 7/7 static pages; routes `/`, `/_not-found`, `/app-config`, `/login`, `/signup` |
| Browser sweep (before) | `pilssVenv\Scripts\python.exe s4u_screens.py --tag before` → `screens-before.log` | computed families recorded; overflow 0/0 |
| Browser sweep (after, pre-11px-floor) | `… --tag after` → `screens-after.log` | Inter-first families confirmed; overflow 0/0 |
| Browser sweep (after 11px floor) | `… --tag after` → `screens-after2.log` | **regression captured: overflow 2/2** (roster card; see §4) |
| Browser sweep (final, post-fix) | `… --tag after` → `screens-after3.log` | `fontCheckInter: true`, `externalFontRequests: []`, login Inter 54 / Lora 2, dashboard Inter 165 / ui-monospace 208, `overflow_desktop: 0`, `overflow_mobile: 0` |
| Scratch teardown | `pilssVenv\Scripts\python.exe s4u_screens.py --cleanup` | **exit 0** — scratch UI user + S4U-UI sessions removed |

No typography change touched behavior, routes, authorization, session state, or API contracts: the typography work is confined to the files listed in §3–§4 (styling only), and all behavioral gates above are unchanged vs 4-T.

---

## 6. Backend Gates — exact commands and results

**Protocol (same as 4-T):** fresh scratch SQLite DB; schema bootstrapped with the venv interpreter; 31 ordered test modules (destructive + migration tests late); `test_database_fallback.py` run **last, separately**; `test_cv_engine.py` / `test_upload_serving.py` excluded by design.

```powershell
# from D:\CXR-AIM-2\backend
$db = 'C:/Users/naree/AppData/Local/Temp/opencode/s4u-tests/full-4u.db'   # deleted first
$env:DATABASE_URL = "sqlite+aiosqlite:///$db"
& 'D:\CXR-AIM-2\pilssVenv\Scripts\python.exe' '...\s4s\db_bootstrap.py'   # schema ready
& 'C:\Users\naree\AppData\Local\Programs\Python\Python312\python.exe' -m pytest <31 files> -q
& 'C:\Users\naree\AppData\Local\Programs\Python\Python312\python.exe' -m pytest tests/test_database_fallback.py -q
```

| Gate | Result (2026-10-19, post-`or_`-fix, `fullsuite-4u.log`) |
| --- | --- |
| Full suite (31 modules) | **286 passed, 2 failed, exit 1** — identical to the 4-T run (286/2) |
| The 2 failures | `tests/test_migrate_sqlite_to_pg.py::test_guard_identity_accepts_authoritative` and `::test_sync_cli_against_real_source` — both are the documented environmental failures: the source fixture `backend/data/target_analysis.db` does not exist on this machine (verified absent before the run). Nothing was fabricated, skipped, or hidden |
| Fallback module (run last) | **1 passed, exit 0** (`fallback-4u.log` 0.89s) |
| Side effect cleanup | the fallback test leaves an empty SQLite file at `backend/data/target_analysis.db` (size 0, created during the run — previously absent); it was **removed** afterwards to restore the baseline (verified absent after removal) |

The backend suite was re-run specifically because the single non-typography code change of this stage (§10) lives in `backend/app/main.py`; the result confirms no regression (identical numbers to 4-T). Note: audit-log consistency is asserted by these suites (`test_admin_portal.py` — audit list/filter/pagination/hygiene and shooter 403; `test_auth_endpoints.py::test_audit_logs_recorded`; `test_config_ai_verifier_authz.py` — `AI_VERIFIER_TOGGLED` rows; route policy in `test_authorization_coverage.py`); the **live** E2E script itself adds no audit assertions (see §11).

---

## 7. Live E2E — Session Lifecycle (66/66 checks)

**Run:** `D:\CXR-AIM-2\pilssVenv\Scripts\python.exe C:\Users\naree\AppData\Local\Temp\opencode\s4u\s4u_live_e2e.py` against the live platform (backend `127.0.0.1:8000`, DB `127.0.0.1:5434/pilss_db`), output `e2e-live-final2.txt` (17:51), preceded by `e2e-live-final.txt` (17:48). Final result:

```
RESULT: 66/66 checks passed
```

Note on iterations: the script's logout assertions were corrected mid-stage to the **actual documented per-client contract** — web `POST /auth/logout` revokes only the cookie session; mobile `POST /api/v1/mobile/auth/logout` revokes only the bearer session (`docs/mobile/API_CONTRACT.md` lines 24/197; asserted by `backend/tests/test_mobile_manual_login.py:283`). No backend change was made; the script was aligned to the real contract (`e2e-live-before.log` is the pre-correction run).

**Lifecycle checklist ↔ live evidence mapping:**

| # | Checklist item | Passing assertions (actual values) |
| --- | --- | --- |
| 1 | Authorized create | `instructor POST /api/sessions (wizard) -> 200`; `create response has sessionId + unitNumber (unit=S4U-A-E9CF7B)`; `db: created session starts in 'setup'` |
| 2 | Unauthorized create denied | `unauth POST /api/sessions -> 401`, `unauth POST /api/v1/sessions -> 401`; `rejected unauth creates added no scratch session (unit rows=0)`; `shooter POST /api/sessions -> 403 (session_operator only)`; no session added |
| 3 | Retrieve session + active state | `GET /sessions/{id} -> 200 (setup)`; via bearer `-> 200`; `GET /sessions/active?unit_number returns the session`; `active/all includes it (active_count=2)` |
| 4 | Operator detail access | `units/personnel -> 200 list`; `units/{unit}/personnel -> 200 (count=5, placeholder shooter ids)` |
| 5 | Authorized WS: only permitted data | `authorized WS echo heartbeat (s4u-ping)`; `subscribed WS received SESSION_CLOSED only for its session`; `other session's WS received no cross-session data (3s window)` |
| 6 | Unauthorized WS denied pre-data | `unauth WS -> closed 4401 before any data` |
| 7 | Camera/workstation genuine status | `camera ping reports genuine state (online: False)`; `camera start on absent device -> 400 (no fake success)`; still offline after failure; `instructor camera/test-connection -> 403 (technician-only)`; `technician test-connection on absent device -> success=False`; `statistics match db/camera (0 shots, camera offline)` |
| 8 | Close | `instructor POST /sessions/{id}/close -> 200`; `db: session status completed` |
| 9 | Closed ≠ active | `closed session absent from /sessions/active/all (active_count=1)`; `GET /sessions/active?unit -> payload=None`; `session detail now shows completed` |
| 10 | Results/attribution/statistics/audit | `shots -> [] (no fabricated shots)`; `lane-assignments -> 200 with stored attribution (lane 1 / figure_eleven / P001)`; legacy lane route `-> 200`; `db: zero session_points`; statistics match db; audit: covered by backend suites (§6), not by this live script |
| 11 | Cross-session / role isolation | shooter lane write `403` + `no mutation (lanes=1)`; shooter start `403` + `status unchanged`; shooter close `403` + `rejected close did not mutate (status=active)`; shooter delete `403` + session still present; instructor delete of the isolation session `200` + `gone from db` |
| 12 | Logout revokes access | `instructor logout (web) -> 200`; `post-logout cookie GET -> 401`; `web logout leaves the mobile bearer session valid (by design) -> 200`; `mobile logout (Bearer) -> 200`; `post-mobile-logout bearer GET -> 401`; `post-logout close attempt -> 401 (no mutation path)` |

**Cleanup (part of the same run):** `-3 scratch users, -2 scratch session rows`; counts before/after identical (`users 5→5`, `sessions 5→5`, `lane_assignments 7→7`, `session_points 0→0`). The legacy `POST /api/v1/sessions` endpoint (which completes **all** active sessions globally) was deliberately exercised **unauthorized only** (`-> 401`); it was never called authenticated, so no real session could be affected. Authorization on the platform was never loosened to make any check pass — zero authorization code was modified in 4-U.

---

## 8. Authorization Behavior Verified Live (beyond 4-T unit coverage)

- **Authentication boundary:** every unauthenticated lifecycle call returns 401 (`active`, wizard create, legacy create, close); unauthenticated WS is closed with code 4401 **before any data**.
- **Role boundary:** shooter denied every session mutation (create/start/close/lane/delete → 403) and every denial was **proven non-mutating** (status/lane counts unchanged; deleted session still present). Camera test-connection is technician-only (`instructor → 403`); the technician's call on absent hardware honestly reports `success=False`.
- **Data boundary:** the two WebSocket subscriptions (session A + isolation session B) demonstrate that a client receives only its own session's events; `SESSION_CLOSED` arrived only for the closed session and no cross-session data was observed on the other socket (3s window).
- **Session revocation:** cookie session and bearer session are revoked independently, each verified by a post-logout 401 on real endpoints, including a post-logout close attempt that cannot mutate anything (`-> 401`).
- **No policy change:** 4-T's route policy remains frozen; 4-U added no exceptions and removed none. The only backend edit in 4-U is the unrelated `or_` import fix (§10).

---

## 9. Android Emulator Verification

**Integrity & install:** SHA-256 of `app-debug.apk` verified as `ade2483348a605f1fecfdca725ca1a143447db1372ef33db7c60d64a8c41b632` (49,460,684 bytes) — identical to the 4-T artifact — then installed on `emulator-5554` (the only device used; the physical device `13d027a7` remains stuck at the system level, `mCurrentFocus=NotificationShade`, and was not used).

**Click-through performed (screenshots `shots/android/`):**

| Step | Evidence | Genuine backend interaction |
| --- | --- | --- |
| Launch → login screen | `01-launch.png` | app boots to the login screen; the app's health endpoint `GET /api/v1/mobile/health → 200` was observed during the run (captured at relaunch) |
| Manual login (scratch user `s4u_ui_instructor`) | `02-login-filled.png`, `03-after-signin.png` | `POST /api/v1/mobile/auth/manual-login → 200`; device-unbound |
| Instructor home (ACTIVE "Session Unit S4U-UI") | (with `03`) | `GET /api/v1/sessions/active/all → 200` |
| Live screen | `04-live-monitor.png`, `05-live-scrolled.png` | stream state STREAMING; SHOTS 0; placeholder frame "AWAITING CAMERA CONNECT…" served by the backend MJPEG placeholder (`backend/app/main.py:2077`); backend camera ping genuinely `offline` |
| History list (5 sessions) | `06-history.png`, `07-history.png` | `GET /api/v1/sessions?limit=50&offset=0 → 200` |
| Active session detail (retry succeeded) | `08-session-detail.png`; sequence below | `GET /sessions/{id}` + `/shots?limit=500` + `/statistics` → **all 200**; FINAL STATISTICS rendered; honest empty-shots state; "Camera offline" |
| Completed session detail ("Session Unit 1B") | `25-completed-detail-loaded.png` | same 3-call bundle → **all 200** |
| Profile | `16-profile.png` | `/auth/me`-driven: USER `s4u_ui_instructor`, ROLE `instructor`, DEVICE `—`, WORKSTATION `—` |
| Settings (both pages) | `14-settings.png`, `15-settings-scrolled.png` | Workstation "not paired" (manual login), Keystore token storage note, UNPAIR WORKSTATION danger zone, ABOUT `v1.0.0-stage12` |
| Logout | `17-after-logout.png`, `26-final-loggedout.png` | `POST /api/v1/mobile/auth/logout → 200` (bearer revoked; device stays paired) |
| Relaunch after logout | `18-relaunch-loggedout.png` | force-stop + start → login screen directly; no session restore attempted, no restore request observed |

*Screenshot sequence: `08-session-detail`, `09-detail-repro`, `10-back-to-history`, `11-open-detail-live`, `12-history-state`, `13-completed-detail` (first detail pass) and `19-relogin-filled`, `20-relogin-home`, `21-history-now`, `22-history-retry`, `23-history-retry2`, `24-completed-detail2` (re-login + retry pass).*

**Session-detail transport failure — investigation and conclusion (recorded transparently).** Three fetches during the click-through failed **client-side with zero backend requests**: active-detail first attempt, completed-detail first attempt, and the history-list fetch after a re-login (the app's honest error states, "SESSION UNAVAILABLE" / "Unable to load session history" + RETRY, were captured in screens `09-detail-repro`, `13-completed-detail`, `21-history-now`, `24-completed-detail2`). Forensics, in order:
1. Backend log (`platform-run2.log`): no request arrived for the failing attempts (the `/health` 404 polls are **not** the app — they are host tooling: connection owner identified as the `opencode` process; the app's endpoint is `/api/v1/mobile/health`).
2. `netstat` client-PID attribution during a **successful** logout proved the app's traffic travels through the **`adb reverse` tunnel**: the uvicorn-side connection is owned by `adb` (host adb server), not by the emulator NAT.
3. Raw TCP probes from the device (`nc` with `-q`; earlier probes without `-q` were meaningless and are disregarded): the device-side listener **accepts** connections but delivers **zero bytes**; the device socket is left in `CLOSE_WAIT`, the host side never sees the connection, and nothing reaches uvicorn — exactly the app-failure signature. A control probe to `10.0.2.2:8000` (emulator NAT host loopback, bypassing adb) returned `HTTP/1.1 200 OK` (1,271 bytes), proving device network, backend, and app configuration are all healthy.
4. After `adb reverse --remove tcp:8000` + re-add, the very same RETRY fetched `GET /api/v1/sessions?limit=50&offset=0 → 200` (`23-history-retry2.png`) and the completed-session detail loaded (`25`).

**Conclusion:** the intermittency is a defect of the local `adb reverse` forwarder (accepts device-side connections but fails to forward them), not of the app or backend. The app degraded honestly (error + RETRY) and succeeded whenever the tunnel forwarded; no Android source was modified (as required). Limitation: because the app logs nothing on these failures (logcat empty; the exception is swallowed), the exact client exception text was not captured — the attribution rests on the host/device TCP forensics above. The diagnostic `tcp:9000` reverse rule was removed; only `tcp:8000` remains. At the end of the click-through the emulator was at the logged-out login screen. Post-stage note: the background emulator launch is terminated by the environment after the command session ends (the launch shell exits with code 1; `emulator3.log` last write 19:16:20). A relaunch was verified fully working — snapshot boot, app installed, `tcp:8000` rule restored, logged-out login screen (`shots/android/27-relaunch-after-emulator-restart.png`) — and was terminated the same way, i.e. this is launch-lifecycle behavior, not an app or AVD defect. The AVD's persistent data (installed app, logged-out state) is unaffected; no data was wiped.

**UI badge semantics (pre-existing, unchanged — noted for honest reading of screenshots):** login "Workstation online" is a *configured-address* indicator (`LoginScreen.kt:151-155`), Profile "SESSION online" is a hard-coded label (`ProfileContent.kt:122`), and the Live "Camera online" badge reflects the *stream* state (`CameraMonitorCard.kt`) while the backend camera ping was genuinely offline. None of these were introduced or changed by 4-U; all data displayed came from genuine backend responses.

---

## 10. The Single Non-Typography Change: `or_` Import Fix

Kept separate from the typography work, per the requirement to not mix unrelated changes.

- **Symptom (pre-existing):** `GET .../sessions/{id}/lane-assignments` returned **500** with `NameError: name 'or_' is not defined` inside `get_lane_assignments` — exposed at 17:05 by the lane-attribution probe (`lane-probe-after-fix.log`, full traceback). The bug predates 4-U and is unrelated to 4-T's authorization work.
- **Fix:** one word — the missing module-level import of `or_` added in `backend/app/main.py` line 15. No logic change.
- **Verification:** the lane probe re-run (`lane-probe-fixed.log`, 17:10) shows every call `200` (create → lane assign → start → close → detail, with lane counts stable); the live E2E re-run **after** the fix (17:48/17:51) passed **66/66**; the backend suite re-run (§6, 2026-10-19) matches 4-T exactly (286 passed / 2 env-failed).
- **Scope statement:** this is the only non-typography code change made in Stage 4-U.

---

## 11. Data Hygiene, Restoration, and Honest Non-Claims

**Data hygiene.** Scratch data was created only through genuine product flows and removed through the tested lifecycle or direct SQL scoped to scratch identifiers:

| Scenario | Created | Removed | Verified |
| --- | --- | --- | --- |
| Live E2E (`S4U-A-*`, 3 scratch users) | sessions + users | by the script's cleanup | counts 5→5 / 7→7 / 0→0 |
| Screens UI scenario (`S4U-UI`, `s4u_ui_instructor`) | 1 session + user + lane | `s4u_screens.py --cleanup` | final counts below |
| Lane probes (`S4U-L-*`) | 2 sessions | probe cleanup | final counts below |

**Final database state (live DB, `127.0.0.1:5434/pilss_db`):** `users=4` (`cxrjhaan, instructor, shooter, tech`), `sessions=4` (units `1A, 1A, 1B, ZZZ-PROBE` — all pre-existing), `lane_assignments=6`, `session_points=0`. No pre-existing session, result, image, or user was modified or deleted.

**Workspace restoration.** HEAD still `ade6f1b`; porcelain unchanged at 124 entries (this report lands inside the pre-existing untracked `docs/frontend-modernization/` directory, so the count does not change); `start_platform.py` blob verified; `backend/data/target_analysis.db` absent (its transient empty side-effect from the fallback test was deleted); the temporary `tcp:9000` reverse rule removed; platform stopped (dev server + backend) before the production build; the emulator process does not persist after the background command session ends in this environment (launch shells exit with code 1; the AVD retains the installed app and its logged-out state — no data wipe) — see the post-stage note in §9.

**Honest non-claims (nothing below was verified — each is a recorded gap, not a success):**
- **2 backend tests fail environmentally** (`test_migrate_sqlite_to_pg.py::test_guard_identity_accepts_authoritative`, `::test_sync_cli_against_real_source`) because the fixture `backend/data/target_analysis.db` is absent on this machine; same as the 4-T baseline. Not skipped, not hidden.
- **No real camera hardware:** the backend camera ping is genuinely offline; the MJPEG endpoint serves the placeholder frame; no live video path was exercised. (Camera *authorization* and failure honesty were verified.)
- **Physical device not used:** `13d027a7` is stuck at the Android system level; all device verification was emulator-only.
- **No dialog/modal was exercised in the browser runs** — "NEW SESSION" is a navigation tab, not a dialog; no modal screenshots exist for this stage.
- **Audit live-assertion gap:** the live E2E script does not assert audit-log rows; audit consistency is covered only by the backend suites (§6).
- **`auth_sessions=15` observed** at the end with no pre-run baseline captured; it is not claimed as restored.
- **`adb reverse` intermittency** was attributed by forensics, but the exact adb-internal malfunction and the app-side exception text were not captured (app swallows errors; logcat empty).
- **UI badge semantics** are as described in §9; they are pre-existing, not reachability checks.
- **Typography scope:** the sweep is styling-only; it changes no behavior, routes, auth, session state, or API contracts — but this was verified by the full behavioral gates (§5–§7) rather than by static proof of "no side effects".
- The 5 redundant `text-[11px] md:text-[11px]` classes and the 3-line roster header wrap are cosmetic leftovers, documented and intentionally left.

---

## 12. Verdict and Handoff

**Verdict: Stage 4-U is complete.** The full session lifecycle was exercised end-to-end on the live platform under the frozen 4-T policy with **66/66 live checks passing**; frontend typography reached the Objective B target with **258 unit tests, tsc, lint (exactly the 4-T baseline), and a production build all green**, and the browser measurements show Inter-first rendering with zero overflow at desktop (1440×900) and mobile (390×844). The Android click-through (checksum-verified 4-T APK) covered login → home → live → history → session detail (active **and** completed) → profile → settings → logout → relaunch, with every displayed datum backed by real backend responses. One pre-existing backend bug (`or_` NameError) was found and fixed with a one-word import, isolated and reported separately. All scratch users/sessions were removed; the database and workspace were restored; nothing was committed.

**Handoff notes.**
- Re-run recipes: frontend gates as in §5 (from `frontend/`); backend gates as in §6 (from `backend/`, fresh scratch DB, fallback last); live E2E: run `s4u_live_e2e.py` with the venv interpreter while `start_platform.py` is up (its cleanup removes its own scratch data); browser runs: `s4u_screens.py --tag before|after` / `--cleanup`.
- Environment caveats for the next stage: this machine's `adb reverse` tunnel is unreliable for new connections (workaround: re-create the rule and RETRY — the app recovers; alternatively 10.0.2.2 works natively from the emulator but the app is configured for 127.0.0.1); real camera hardware is absent; `backend/data/target_analysis.db` is a missing migration fixture (2 env-dependent test failures).
- Open owner decisions from Stage 4-S remain out of 4-U scope and unchanged: mobile device-registry role policy (B1), `CORS_ORIGINS=["*"]` default, and `X-Forwarded-For` policy.
- **Stop point honored:** Stage 4-V was not started.
