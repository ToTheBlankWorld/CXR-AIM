# TARIS — Stage 4-P Handoff: Android 17 Local Network Access, Runtime Verification, and Backend Contract Items

**Date:** 2026-10-19 · **Branch:** `main` · **HEAD:** `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b`
**Type:** client-side implementation + runtime verification + contract documentation.
All Stage 4-P changes are **uncommitted by design** (owner commits manually). **No backend file was touched**, and
`start_platform.py` is byte-identical to its pre-stage blob (`6714c92624e0eedd8d40f685ecc17392389b350d`).

---

## 1. Scope and outcome summary

Stage 4-P finished the remaining client-side work: the Android 17 **Local Network Access (LNP)** defect fix, the
full runtime re-verification on the emulator, the web quality gates, and an exact specification of the backend
contract that mobile login requires. No client-side web defect was demonstrated, so **no web source file changed**.

| Workstream | Outcome | Status |
|---|---|---|
| Android LNP fix (manifest + runtime gate + tests) | Implemented, 10 new unit tests, runtime-verified end-to-end | **PASS** |
| Direct LAN runtime verification (`10.0.2.2:8000`, no `adb reverse`) | Permission dialog → deny → honest notice → retry → grant → **WORKSTATION FOUND/ONLINE** | **PASS** |
| Mobile manual login (`manual-login`) | Client verified fail-closed; **backend route absent (404)** — exact contract in §4.1 | **BLOCKED (backend)** |
| Mobile post-login flows (session restore, heartbeat, device summary) | Cannot run without 4.1 | **BLOCKED (backend)** |
| Web frontend | No demonstrated defect; gates re-run green at baseline | **PASS (no change)** |
| QR pairing on emulator | Camera-based flow not feasible on the AVD | **NOT RUNTIME-TESTED** |

**Overall verdict: PASS for the client-side scope**, with the backend-dependent paths above explicitly blocked and
specified. Nothing in this stage weakens authentication, TLS/transport, or permission behavior; every runtime claim
below is backed by a screenshot/dump or a server log line, and is labeled runtime vs unit/static.

---

## 2. Android client — Android 17 Local Network Access fix

### 2.1 Problem

The app targets **SDK 37** (`targetSdk=37`, `minSdk=26`) and runs on Android 17 (API 37), where local-network
sockets require the `ACCESS_LOCAL_NETWORK` runtime permission. Without it, LAN connections do not fail fast: the
socket attempt is blocked and the user-visible symptom is a **timeout** (Stage 4-O observed exactly this against
`10.0.2.2:8000`, plus a platform-appop `rejectTime` — see §2.5). This made every "workstation unreachable" state
indistinguishable between "wrong address", "workstation down", and "permission missing".

### 2.2 Design — smallest safe change

1. **Declare** `android.permission.ACCESS_LOCAL_NETWORK` in the manifest (the only manifest change).
2. **Request at the exact moment a LAN action is attempted** — before the first network call of each gated action
   (`TEST CONNECTION`, `CONNECT`, port-field IME Done, `SCAN QR` on Connect; `SIGN IN`, password IME Done,
   `PAIR WITH QR` on Login). The action is remembered and **resumed on grant**; on denial the action does not run.
3. **Loopback is exempt**: `127.0.0.1` / `localhost` destinations are not gated (the documented `adb reverse`
   diagnostic path keeps working unchanged). Non-loopback destinations only.
4. **Invalid host/port input skips the gate** so field-validation errors surface first (no network attempt is made
   anyway, and no permission prompt is spent on an invalid address).
5. **Denial is honest**: a `LOCAL NETWORK ACCESS BLOCKED` notice explains the situation, offers an `OPEN SETTINGS`
   escape hatch and `DISMISS`, and the action stays un-attempted. The permission is **never silently granted**, and
   there is no fake fallback. Retrying re-triggers the system prompt (when Android still allows asking).
6. On grant: `granted=true, flags=[USER_SET, ...]` — always a recorded user decision.

Policy reference: Android 17 enforcement applies when `targetSdk >= 37`; TCP symptom without the permission is a
timeout (developer.android.com — "Local network access", permission group *Nearby devices*).

### 2.3 Files (all uncommitted)

| File | Change |
|---|---|
| `Mobile-App/app/src/main/AndroidManifest.xml` | `+ <uses-permission android:name="android.permission.ACCESS_LOCAL_NETWORK" />` |
| `Mobile-App/app/src/main/java/org/pilss/mobile/core/network/LocalNetworkAccess.kt` | **new** — pure policy: permission constant, `LOCAL_NETWORK_PROTECTION_API_LEVEL = 37`, `localNetworkPermissionRequired`, `isLoopbackHost`, `localNetworkAccessRequiredFor`, `localNetworkStep` |
| `Mobile-App/app/src/main/java/org/pilss/mobile/ui/components/LocalNetworkAccessGate.kt` | **new** — `rememberLocalNetworkAccessGate()` / `ensureAccess(host, action)`, `LocalNetworkDeniedNotice` (OPEN SETTINGS + DISMISS) |
| `Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/ConnectScreen.kt` | gate wired into TEST CONNECTION / CONNECT / port IME Done / SCAN QR (`host=null`) / RETRY; denial notice rendered |
| `Mobile-App/app/src/main/java/org/pilss/mobile/ui/screens/LoginScreen.kt` | gate wired into SIGN IN / password IME Done / PAIR WITH QR; host parsed from the configured workstation |

### 2.4 New tests (10, all passing)

| Test class | Tests | Covers |
|---|---|---|
| `LocalNetworkAccessTest` | 5 | policy: API-level eligibility, loopback exemption, non-loopback gating, invalid inputs, step selection |
| `ManualLoginFailClosedTest` | 5 | 404 / malformed body / `authenticated:false` / 500 → failure; valid 200 → success (MockWebServer against `PilssNetwork.okHttpClient()`) |

Full Android gate: `:app:testDebugUnitTest :app:assembleDebug` (`ANDROID_HOME=D:\Android\Sdk`) →
**BUILD SUCCESSFUL, 240 tests, 0 failures / 0 errors / 0 skipped** (was 230 before Stage 4-P, +10), exit 0.
Focused classes: `ConnectionRepositoryTest` 7, `DualLoginTest` 6, `LocalNetworkAccessTest` 5,
`LoginCredentialFlowTest` 3, `ManualLoginFailClosedTest` 5.
APK: `app-debug.apk`, 49,790,042 bytes, SHA-256 `86B97E2232ABEEEC5505B5601FFE1967B6CE3BB0093A8325F1EFD8D45C308CDE`,
built 2026-10-19 09:27:34. Installed with `adb -s emulator-5554 install -r` → `Success` (data preserved:
versionCode 10, versionName `1.0.0-stage12` unchanged).

### 2.5 Runtime verification — `emulator-5554` (AVD `Pixel_10_Pro_XL`, Android 17 / SDK 37)

Evidence directory: `%TEMP%\opencode\s4p-evidence` (8 screenshots + UI dumps). Method: the saved-workstation pref
was **moved aside** to replay onboarding (the app routes straight to Login when a config exists — see §8), then
**restored byte-exact** afterwards (§2.6).

| Step | Result | Evidence |
|---|---|---|
| Onboarding after config removed | Welcome screen → Connect (pairing-first view, manual section) | `s4p-ui-03.xml`, `s4p-ui-04.xml`, `s4p-ui-05.xml` |
| TEST CONNECTION to `10.0.2.2:8000` (LAN, no `adb reverse`) | **System permission dialog** appears ("Allow TARIS to find, connect to, and determine the relative position of nearby devices?") | `03-permission-dialog.png`, `s4p-ui-06.xml` |
| Deny ("Don't allow") | No probe ran (status stays `offline / Not connected yet`), honest notice `LOCAL NETWORK ACCESS BLOCKED` with `OPEN SETTINGS` / `DISMISS` | `04-denied-notice.png`, `s4p-ui-07.xml` |
| Retry → Allow | Dialog re-appeared; after grant the remembered action resumed: **`TARIS WORKSTATION FOUND` — SERVER `10.0.2.2:8000`, STATUS `ONLINE`, PROTOCOL v1** | `05-allowed-result.png`, `s4p-ui-09.xml` |
| Permission state after grant | `ACCESS_LOCAL_NETWORK: granted=true, flags=[USER_SET,...]`; appop `allow` | `dumpsys package` output |
| Post-grant LAN requests reached the backend | `GET /api/v1/mobile/health 200` ×2 (probe + connect pre-check), then `POST /api/v1/mobile/auth/manual-login 404` | platform log (server side) |
| Login with non-real probe credentials over `10.0.2.2` | No permission re-prompt (already granted); honest error **"TARIS is temporarily unavailable. Please try again."**; password field cleared; no authenticated navigation | `07-login-404-honest-error.png`, `s4p-ui-11.xml` |
| PAIR WITH QR (already granted) | No LNP re-prompt → scanner opened → its own camera dialog (denied) | `s4p-ui-12.xml` |
| Fixture restore | App relaunched to the as-found Login screen, workstation `127.0.0.1:8000`; pref byte-exact (SHA-256 `BEBFEFE9…`); permission states reset to as-found (all ungranted, `pm revoke` + `pm reset-permissions`) | `08-final-restored-state.png`, `s4p-ui-final.xml`, `config-backup.xml` |

Pre-fix vs post-fix: Stage 4-O on the same AVD/API had the `10.0.2.2` attempt blocked without any dialog
(timeout + appop `rejectTime`); Stage 4-P shows the dialog, the honest denial, and a **working direct LAN
connection after grant**. No `adb reverse` was used in Stage 4-P; no `adb reverse` entry exists.

### 2.6 Limitations (explicitly not claimed as passing)

- The **QR pairing happy path** (scanning a real code) was not exercised — a camera-fed QR is not achievable on
  this AVD; only the pre-scan gate behavior and the scanner's camera-denial state were observed.
- The **`OPEN SETTINGS`** button in the denial notice was not tapped at runtime (it is a standard
  `ACTION_APPLICATION_DETAILS_SETTINGS` intent); the notice itself is verified.
- The **loopback exemption** is covered by unit tests (`isLoopbackHost`, `localNetworkAccessRequiredFor`), not by a
  Stage 4-P runtime probe (`adb reverse` deliberately not used; it remains a documented diagnostic only).
- The saved-workstation pref was temporarily moved/restored for the onboarding replay; the restore was verified
  byte-exact by SHA-256, and the app's final screen matches the as-found state exactly.

---

## 3. Web frontend — verification-only outcome

No client-side web defect was demonstrated during the Stage 4-P review, so no web source file changed. Areas
re-examined: `NewSessionWizard` validation/error/cancel/retry states, honest empty/error states, the
`/api/v1/sessions/active/all` fetch workaround (shadowed `/sessions/active` route — preserved), session-details
race protection (`sessionDetailsGuard`, Stage 4-N), and shot attribution. **No web runtime session was re-run in
4-P** (no code changed); Stage 4-O runtime results remain the reference for those flows.

Quality gates (all run 2026-10-19, `D:\CXR-AIM-2\frontend`):

| Gate | Command | Result | Exit |
|---|---|---|---|
| Unit tests | `npx vitest run --reporter=dot` | **258/258 passed (45 files)** | 0 |
| Typecheck | `npx tsc --noEmit` | clean | 0 |
| Production build | `npm run build` | succeeded | 0 |
| Lint | `npm run lint` | **179 problems (99 errors, 80 warnings)** | 1 |

Baseline notes: the 179/99/80 totals are **identical to the Stage 4-O record** — unchanged because no web source
changed. `TEST-BASELINE.md` still cites the older 112E/83W snapshot; the growth is pre-existing lint debt
accumulated during stages 4-J…4-O, not a Stage 4-P regression. No mass lint cleanup was attempted (out of scope).

---

## 4. Required backend contracts (backend owner)

### 4.1 `POST /api/v1/mobile/auth/manual-login` — **missing route (BLOCKS mobile login)**

The Android client calls this route for **manual (unpaired) workstation login**. The backend does not define it
(`backend/app/routers/mobile.py` has no such route; `docs/mobile/API_CONTRACT.md` documents only the paired
`/auth/login`), so the deployed backend answers **404** — reproduced at runtime over `10.0.2.2`:
`POST /api/v1/mobile/auth/manual-login → 404 Not Found`. The client fails closed (honest error, no session), but
no manual login can ever succeed until this route exists.

**Exact client contract** (source: `Mobile-App/.../data/dto/AuthDtos.kt`, `data/api/PilssApi.kt:68`):

Request body (`MobileManualLoginRequest`, no `device_id` — the flow is deliberately device-unbound):

```json
{ "username": "<string>", "password": "<string>", "platform": "android", "app_version": "<string|null>" }
```

Success response (`MobileLoginResponse`, HTTP 2xx):

```json
{
  "authenticated": true,
  "access_token": "<opaque bearer token>",
  "token_type": "Bearer",
  "expires_at": "<ISO-8601 UTC, e.g. 2026-10-19T12:00:00Z>",
  "user": { "id": "<string>", "username": "<string>", "role": "<string>", "is_active": true }
}
```

Client-side handling rules the backend must match:

| Backend behavior | Client result |
|---|---|
| 2xx with `authenticated:true`, token, user | Success → session stored (Keystore-backed), navigates to the shell |
| Any non-2xx (401/403/429/5xx/404) | Failure, kind by status; UI shows the honest mapped message (404 currently → "TARIS is temporarily unavailable.") |
| 2xx with `authenticated:false` or missing/invalid body | Treated as **malformed response** (failure) — do not signal failure with a 200 |
| Network failure/timeout | Failure (never success) |

Semantics expected (per the code comment in `AuthDtos.kt`): same strength as paired login — Argon2 password
verification, rate limiting, opaque bearer token (server stores SHA-256 only), TTL, audit logging — but
**without requiring or creating a `MobileDevice` row**.

Do **not** “fix” this by pointing the client at `/api/v1/mobile/auth/login`: that route requires a paired,
active `device_id` (`MobileLoginRequest.device_id` mandatory; 403 when unknown/unpaired), which is exactly what the
manual flow is designed to avoid.

### 4.2 Web session creation (for regression safety)

`POST /api/v1/sessions` with JSON:
`{name, target_type, bullet_caliber, session_range, drill_type, bullets_per_drill, unit_number, session_date}`
→ 2xx with the created `Session` JSON (the dashboard uses the returned object as the active session).
This contract is implemented and worked in Stage 4-O runtime; it is listed here because the mobile Stage 5 flows
will mirror it. No change requested.

### 4.3 Carry-over backend findings (status unchanged, still open)

From the Stage 4-O review (backend-owned): seven read endpoints return 200 without a session cookie; route
shadowing of `/api/v1/sessions/active` (web uses the `/active/all` workaround); login role restrictions; device
response field completeness; statistics session identity; data retention; image linkage; unit modeling.

---

## 5. Verification matrix (evidence type labeled)

| Item | Method | Evidence | Status |
|---|---|---|---|
| LNP policy + gate | unit tests (10 new) | `LocalNetworkAccessTest`, `ManualLoginFailClosedTest` | PASS (unit) |
| Android build + full unit suite | Gradle | 240/240, exit 0, APK hash above | PASS |
| Permission dialog for LAN target | **runtime** (emulator-5554) | `03-permission-dialog.png` | PASS |
| Denial → honest notice, no probe | **runtime** | `04-denied-notice.png`, ui-07 | PASS |
| Grant → direct LAN connect (`10.0.2.2:8000`, no reverse) | **runtime** + server log | `05-allowed-result.png`, ui-09, `GET .../mobile/health 200` ×2 | PASS |
| Login fail-closed on missing route | **runtime** + server log | `07-login-404-honest-error.png`, `POST .../manual-login 404` | PASS (as blocked-by-design) |
| Web tests/tsc/build/lint | static/unit | 258/258 · 0 · 0 · 179 | PASS (baseline) |
| Mobile post-login flows (restore/heartbeat/device screen) | — | requires §4.1 | **BLOCKED** |
| QR pairing happy path | — | not feasible on AVD | **NOT TESTED** |
| Active-session dashboard runtime (create/close/export) | — | no fixture; session creation out of scope | **NOT RUNTIME-TESTED (this stage)** |
| `OPEN SETTINGS` deep link | — | standard intent; not tapped | **NOT TESTED** |

---

## 6. Repo state and merge readiness

- **Staged files: 0.** HEAD and branch unchanged (`main` @ `ade6f1ba…`).
- Worktree delta vs pre-stage: pre-stage **85 entries (34 modified / 51 untracked)** → now **92 entries
  (37 modified / 55 untracked)** = the 7 changed source files in §2.3 (+4 new, +3 modified) — plus this new
  document (93/56 with the doc). All uncommitted by design; nothing is staged or committed.
- Protected files: `start_platform.py` blob unchanged (`6714c926…`); **no dependency, Gradle, or SDK change**.
  `frontend/package.json` / `frontend/package-lock.json` content is **identical to the Stage 4-O baseline diffs**
  (verified with the same comparison used at preflight, line-exact incl. case-sensitive re-check; baseline files
  themselves still hash `D67D5622…` / `C9F53A0A…`). Note: `package-lock.json` **mtime** was touched at 09:28 by
  the launcher's own `npm install` verification step — content unchanged.
- Emulator fixture: `emulator-5554` left running on the as-found app state (Login screen, `127.0.0.1:8000`);
  app data preserved (`install -r`, never cleared); permission states reset to as-found ungranted.
- Merge readiness for Stage 4-P client changes: **ready to commit as-is**; the only outstanding items are
  backend-owned (§4).

---

## 7. Reproduce

```powershell
# Android build + tests (ANDROID_HOME required; no local.properties present)
cd D:\CXR-AIM-2\Mobile-App
$env:ANDROID_HOME = "D:\Android\Sdk"
.\gradlew.bat :app:testDebugUnitTest :app:assembleDebug     # 240 tests, exit 0

# Install (data-preserving) and run on the emulator
D:\Android\Sdk\platform-tools\adb.exe -s emulator-5554 install -r app\build\outputs\apk\debug\app-debug.apk

# Web gates
cd D:\CXR-AIM-2\frontend
npx vitest run --reporter=dot ; npx tsc --noEmit ; npm run build ; npm run lint

# Platform (owner's script; start, then stop and confirm 3000/8000 refused)
cd D:\CXR-AIM-2 ; python start_platform.py
```

Runtime LNP check (as performed): on the Connect screen enter `10.0.2.2` / `8000`, tap `TEST CONNECTION` → the
system permission dialog appears; denying shows the honest notice; retrying and allowing establishes the direct
LAN connection (no `adb reverse`). Evidence: `%TEMP%\opencode\s4p-evidence`.

---

## 8. Observations (recorded, not changed)

- **Login card semantics:** the Login screen's “Workstation online” indicator reflects “a workstation is
  configured” (`workstation != null`), not a live probe — e.g., it showed *online* while loopback was confirmed
  refused (`nc: Connection refused`). Pre-existing designed behavior; not modified in Stage 4-P.
- **Routing:** with a saved workstation, startup routes straight to Login and Back is a no-op (splash is
  `popUpTo`). This is why re-running onboarding requires moving the saved pref aside first.
- **Backend log noise:** periodic `GET /health 404` lines in the backend log are **not** from the web or mobile
  clients (no such request in `frontend/src`; the app uses `/api/v1/mobile/health`); they come from unrelated
  local tooling probing `localhost:8000`.
- `adb reverse` is **not active** and remains strictly a documented diagnostic; direct LAN is the supported path.
