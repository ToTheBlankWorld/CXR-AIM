# Stage 4-W — Production-Policy Closure (CORS, Proxy Trust, Device Roles, Status Honesty, Wizard Accessibility)

Scope: close the production-policy gaps recorded by Stage 4-V — CORS origin trust, forwarded-header/rate-limit integrity, mobile device-registry least privilege, honest status indicators on web/Android, and the NewSessionWizard dialog semantics — then re-run the regression gates against the 4-V baseline. This report is the deliverable; Stage 4-X was **not** started.

Date: 2026-10-19 · Branch: `main` · HEAD: `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b`

---

## 1. Executive verdict

| 4-W objective | Verdict | Evidence |
| --- | --- | --- |
| CORS: no wildcard trust, production-safe configuration | **PASS** | 18 tests in `tests/test_security_csrf_cors.py` (11 added), fail-closed validation in `config.py`/`middleware.py`; full suite green |
| Proxy trust: no `X-Forwarded-For` spoofing of audit/rate-limit | **PASS** | New `tests/test_trusted_proxy.py` (10 tests); `get_client_ip` rewritten; full suite green |
| Device registry: least privilege preserved (developer-only admin) | **PASS** | `tests/test_mobile_devices.py` extended (detail 403 for non-developers); 83-test focused run green |
| Status honesty: config ≠ reachability, auth ≠ live session | **PASS (unit level)** | Android `WorkstationStatus` mapping + badge probes; `StatusHonestyTest` (8 tests) + 4 `ManualConnectionTest` additions; 260 Android tests green |
| NewSessionWizard dialog semantics + keyboard/focus | **PASS** | `role="dialog"`, accessible name, `aria-modal`, focus trap, Escape, focus restore; 3 new component tests (13 in file) green |
| Regression gates vs 4-V baseline | **PASS with known limitations** | Web 261/261, tsc clean, production build green, ESLint 99E/80W unchanged; backend full protocol 307 passed / 2 known fixture failures; Android 260 tests + debug build green |
| Production deployment values (real origins, proxy topology) | **OWNER DECISION** | Code fails safe/warns; exact values are deployment-specific and were not invented (§10) |
| Android emulator / camera hardware verification | **NOT VERIFIED** | `adb devices` empty; no emulator relaunch attempted (environment terminates it) |

**Overall verdict: PARTIAL — scoped policy closure is complete and verified at test level; final production sign-off stays blocked on operator deployment values and device/hardware verification, exactly as scoped in 4-V.**

No authorization was loosened, no session-creation contract changed, no protected code touched, and nothing was staged/committed/pushed.

---

## 2. Repository baseline, integrity, and method

### 2.1 Git baseline and diff

| Item | Value |
| --- | --- |
| Branch / HEAD | `main` / `ade6f1b` (unchanged since 4-V) |
| Working-tree entries | 134 (all uncommitted; preserved, none staged) |
| 4-W edits (tracked files) | 11 files, +555 / −45 (`diffstat-4w.txt`) |
| 4-W edits (untracked files) | `NewSessionWizard.tsx`, `NewSessionWizard.test.tsx` (edited in place, already untracked), `test_security_csrf_cors.py` (extended), `test_trusted_proxy.py` (new), `StatusHonestyTest.kt` (new) |
| Commit / stage / push | none; no reset, clean, stash, or branch switch performed |

### 2.2 Protected and identity-critical files

| File | 4-W result |
| --- | --- |
| `start_platform.py` | blob `6714c92624e0eedd8d40f685ecc17392389b350d` — identical, untouched |
| `frontend/package.json` | SHA-256 `16890DC2…A9345` — identical to the hash recorded in the 4-V report; untouched |
| `frontend/package-lock.json` | SHA-256 `311C897C…256E1` — identical to 4-V; untouched |
| CV/detection/scoring/localization/camera/frame/streaming/image code, result-collection backend | untouched |
| New dependencies | none (proxy parsing uses Python stdlib `ipaddress`) |

### 2.3 Test-data hygiene

- The suite's SQLite side-effect file `backend/data/target_analysis.db` was absent at the 4-W baseline. Verification used the 4-V scratch-DB protocol (`s4w-tests/full-4w.db` under the approved temp dir); the 0-byte fallback side-effect was deleted and the final state is **absent again** (`Test-Path` = False). The personal legacy fixture was **not fabricated**.
- **Finding (pre-existing, not a 4-W regression):** running the suite against a *persisted* default `backend/data/target_analysis.db` is not idempotent. A second run fails order-dependently because `test_auth_endpoints` deactivates "every other active developer" (users created by the previous run), which then breaks developer logins in later modules. Verified mechanism + reproduction; mitigated by the scratch-DB protocol. Recommend an owner follow-up (test isolation), out of 4-W scope.

### 2.4 Method

Every policy item below was (a) read in source, (b) changed only where the policy required, and (c) pinned by new/updated tests, then re-run through focused + full gates. Claims separate **verified facts** (commands/hashes/test output) from **hypotheses** and **owner decisions**.

---

## 3. CORS policy closure

### 3.1 Verified behavior after 4-W

| Dimension | Behavior |
| --- | --- |
| Same-host origin | always trusted |
| Explicit `CORS_ORIGINS` entries | always trusted (normalized exact match) |
| Private-network origins (private IPs, loopback, `.local`) | trusted only when `APP_ENV != production` (LAN development convenience preserved) |
| `"*"` entry | **never** trusted as trust-any; stops production startup |
| Production with empty / wildcard / malformed origins | raises at startup (fail closed, `validate_security_configuration`) |
| Production with only development origins | starts with a warning (configuration smell made visible) |
| Unknown `APP_ENV` | fails closed (treated as production restrictions) |

### 3.2 Implementation

- `backend/app/core/config.py`: `APP_ENV`, explicit `CORS_ORIGINS` (JSON array, default `["http://localhost:3000","http://127.0.0.1:3000"]`), `TRUSTED_PROXY_IPS`, and `validate_security_configuration()` called during `SecurityMiddleware.__init__` → fail-fast at startup for production misconfiguration.
- `backend/app/security/middleware.py`: normalized allowed-origin set; production disables private-network auto-trust; wildcard/malformed warnings; startup validation invoked.
- `backend/.env.example`: documented `APP_ENV`, `CORS_ORIGINS`, `TRUSTED_PROXY_IPS` with deployment guidance and an explicit "do not use `*`".

### 3.3 Tests (11 new functions in `tests/test_security_csrf_cors.py`; 28 with proxy module)

Trusted origin accepted; untrusted origin rejected; preflight (OPTIONS) handled; credentialed requests restricted to trusted origins; missing/short production configuration raises; wildcard production configuration raises; development defaults keep LAN origins; wildcard never bypasses verification; unknown environment fails closed. The pre-existing assertion that `CORS_ORIGINS=["*"]` must not bypass origin verification is retained.

---

## 4. Proxy trust and rate-limit integrity

### 4.1 Verified behavior after 4-W

| Dimension | Behavior |
| --- | --- |
| Default (no `TRUSTED_PROXY_IPS`) | immediate peer address is the client IP; `X-Forwarded-For` from anyone is ignored |
| Configured proxy | `X-Forwarded-For` honored only when the immediate peer matches a configured IP or CIDR (IPv4/IPv6) |
| Chain handling | walked right-to-left; the rightmost non-trusted hop is the client |
| Malformed chain | fails closed to the peer address |
| RFC 7239 `Forwarded` | intentionally not consumed (documented) |
| Rate-limit key | `login_key(get_client_ip(request), username)` — spoofed headers can no longer manufacture fresh buckets |
| Audit accuracy | `ip_address` recorded from the same trusted resolution |

### 4.2 Tests (`tests/test_trusted_proxy.py`, 10 tests)

Spoofed `X-Forwarded-For` ignored by default; trusted proxy honored; CIDR trust; multi-hop chain right-to-left; malformed header falls back to peer; IPv6 addresses; forwarded header from untrusted peer ignored; rate-limit key stability under identical client/username; chain with trusted suffix. Focused run: `test_security_csrf_cors.py + test_trusted_proxy.py` → **28 passed**.

---

## 5. Mobile device registry — least privilege preserved

### 5.1 Policy (frozen, no endpoint change)

- List / detail / revoke of the device registry remain **developer-only**.
- Non-developer roles got an explicit **detail-403** assertion added to `tests/test_mobile_devices.py` (previously only list/revoke were pinned), closing the "detail leaks identifiers" gap in coverage.
- No broad technician access was granted to make a screen work.
- Paired-device vs manual unpaired login: **manual login still creates no `MobileDevice` row** (existing contract untouched and covered).
- Local pairing info (the device's own workstation) remains available to ordinary roles on the device; backend inventory/identifiers/revocation do not.

### 5.2 Evidence

Focused device/auth run (7 modules incl. `test_mobile_devices.py`, `test_authorization_coverage.py`, `test_mobile_profile.py`, `test_mobile_manual_login.py`, `test_mobile_health.py`): **83 passed** in 37.74s.

---

## 6. Status-indicator honesty

### 6.1 Android — Login / Profile

| Indicator | Before | After |
| --- | --- | --- |
| Login "Workstation" badge | `ONLINE` whenever a host string was configured | derived from a real `/mobile/health` probe for **that exact address** (`WorkstationStatus`: NOT_CONFIGURED / UNKNOWN / CHECKING / ONLINE / OFFLINE) |
| Login "Paired workstation" | `PilssStatus.ONLINE` (registration mistaken for liveness) | `PAIRED` badge (neutral pending status) + "Reachability is shown above" |
| Profile "SESSION" | hardcoded `ONLINE` | "AUTH SESSION" derived from `AuthState` (+ user present); caption states it is authentication only, live session status lives on the Live tab |
| Probing | none | one explicit probe per configured address on entry (no polling; `ConnectionManager` semantics unchanged) |

### 6.2 Tests

- New `StatusHonestyTest.kt` (8 tests): no-configuration → NOT_CONFIGURED; config without matching probe → UNKNOWN; CHECKING/CONNECTING/RECONNECTING → CHECKING; CONNECTED → ONLINE; TIMEOUT/UNREACHABLE/INVALID_SERVER/SERVER_ERROR → OFFLINE; badge mapping never turns unknown/offline into online; detail strings honest; Profile mapping reflects auth state only.
- `ManualConnectionTest.kt` (+4 tests): status UNKNOWN until a probe succeeds (and 0 health calls before it); OFFLINE on timeout and malformed responses; paired workstation probed instead of stale manual config; no-workstation case never probes.
- Web `ConnectionStatus.tsx` was inspected and needs no change (already reads real `camera_status`/`wsStatus`); session/active distinction on web is unchanged from 4-V.

### 6.3 Verified limitation

No emulator/device was attached (`adb devices` empty), so the Android indicators are verified at unit/logic level only — no interactive UI claim is made.

---

## 7. NewSessionWizard accessibility

| Requirement | Implementation |
| --- | --- |
| `role="dialog"` | outer wizard panel; assignment sub-panel also gets dialog semantics |
| Accessible name | `aria-labelledby` → step title (`Step N: …`); assignment panel → "Assign Shooter (Lane NN)" |
| `aria-modal="true"` | on both modal panels |
| Keyboard / focus | panel receives initial focus; Tab and Shift+Tab wrap within the dialog; Escape closes the assignment sub-dialog first, then cancels the wizard (same path as CANCEL: reset step, clear search, `onClose`); opener focus restored on close |
| Contracts | session-creation payloads, steps, and callbacks unchanged |

Tests added to `frontend/src/components/dashboard/NewSessionWizard.test.tsx`: modal semantics + accessible name; focus enters dialog and restores the opener on Escape (spy `onClose` called once); Tab wrap (last ⇄ first). Focused file run: **13 passed**.

---

## 8. Regression gates — exact commands, exit codes, counts

### 8.1 Backend

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Focused policy/device/auth (7 modules) | `python -m pytest tests/test_security_csrf_cors.py tests/test_trusted_proxy.py tests/test_mobile_devices.py tests/test_authorization_coverage.py tests/test_mobile_profile.py tests/test_mobile_manual_login.py tests/test_mobile_health.py -q` | **83 passed**, 37.74s | 0 |
| Full protocol (32 modules, fresh scratch DB) | `…\s4w\run_fullsuite_4w.ps1` | **307 passed, 2 failed**, 70.11s | 1 (known) |
| Fallback (last) | same script, `tests/test_database_fallback.py` | **1 passed**, 0.53s | 0 |
| Extended CV/calibration (5 modules) | `pytest tests/test_cv_engine.py tests/test_full_calibration_pipeline.py tests/test_rectified_zones.py tests/test_rifle_match.py tests/test_rifle_zones.py -q` | **4 passed**, 6.08s | 0 |
| Upload-serving module | `pytest tests/test_upload_serving.py -q` | collection error (`serve_upload` import) — pre-existing stale test | 2 (known) |

**Known failures (identical to 4-T/4-U/4-V, not hidden or skipped):**

```
FAILED tests/test_migrate_sqlite_to_pg.py::test_guard_identity_accepts_authoritative
FAILED tests/test_migrate_sqlite_to_pg.py::test_sync_cli_against_real_source
```

Cause: the personal legacy fixture `backend/data/target_analysis.db` is absent on this machine; it was not fabricated. Backend delta vs 4-V: **+21 passed** (10 proxy tests, 11 new CORS tests), same 2 known failures.

### 8.2 Web

Run from `D:\CXR-AIM-2\frontend`:

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Unit/component | `npx vitest run` | **45 files / 261 tests passed**, 23.25s (+3 vs 4-V's 258) | 0 |
| Types | `npx tsc --noEmit` | no output | 0 |
| Production build | `npm run build` | Next.js 16.2.7 (Turbopack), compiled 3.5s, 7/7 static pages | 0 |
| Lint | `npx eslint . -f json` | **99 errors / 80 warnings = 179** — exact 4-V baseline; edited wizard file introduced no delta | 1 (pre-existing) |

### 8.3 Android

Run from `D:\CXR-AIM-2\Mobile-App` with `ANDROID_HOME=ANDROID_SDK_ROOT=D:\Android\Sdk`:

| Gate | Command | Result | Exit |
| --- | --- | --- | --- |
| Unit tests | `.\gradlew.bat :app:testDebugUnitTest` | **260 tests, 0 failures/errors/skipped** (41 result files) — +12 vs 4-V's 248 | 0 |
| Build | `.\gradlew.bat :app:assembleDebug` | BUILD SUCCESSFUL (36 tasks) | 0 |
| Device | `adb devices` | no devices attached | — |

### 8.4 Live/browser

No live-server or browser run was needed for 4-W: the changes are backend policy (fully covered by tests), Android status mapping (unit level), and wizard a11y (component level). The 4-V live E2E 66/66 evidence remains the latest interactive proof; 4-W did not alter session/auth contracts.

---

## 9. Files changed and justification

| File | Change |
| --- | --- |
| `backend/app/core/config.py` | `APP_ENV`, explicit `CORS_ORIGINS`, `TRUSTED_PROXY_IPS`, `validate_security_configuration()` |
| `backend/app/security/middleware.py` | production-safe origin trust, startup validation, warnings |
| `backend/app/security/dependencies.py` | trusted-proxy `get_client_ip` (right-to-left chain, fail-closed) |
| `backend/.env.example` | deployment documentation for the three settings |
| `backend/tests/test_security_csrf_cors.py` (untracked) | +11 policy tests (prod/dev validation, origin/preflight/credentials/wildcard) |
| `backend/tests/test_trusted_proxy.py` (new) | 10 spoofing/trust/chain/IPv6/rate-limit-key tests |
| `backend/tests/test_mobile_devices.py` | +detail-403 assertion for non-developers |
| `docs/mobile/SECURITY.md` / `AUDIT.md` | stale wildcard/private-trust statements replaced with the 4-W policy |
| `Mobile-App/…/LoginViewModel.kt` | `WorkstationStatus`, `resolveWorkstationStatus`, probe mirror, `verifyWorkstation()` |
| `Mobile-App/…/LoginScreen.kt` | badge from real probe, honest detail text, probe trigger, PAIRED instead of ONLINE |
| `Mobile-App/…/ProfileContent.kt` | "AUTH SESSION" from `AuthState` (+ caption) |
| `Mobile-App/…/ManualConnectionTest.kt` | +4 probe/status tests |
| `Mobile-App/…/StatusHonestyTest.kt` (new) | 8 pure-mapping tests (success/offline/timeout/malformed/unavailable/auth) |
| `frontend/src/components/dashboard/NewSessionWizard.tsx` (untracked) | dialog semantics, focus trap, Escape, focus restore, mini-dialog semantics/validation |
| `frontend/src/components/dashboard/NewSessionWizard.test.tsx` (untracked) | +3 accessibility/interaction tests; harness gained controlled-open support |

Everything else in the 134-entry working tree is pre-existing work from earlier stages and was preserved untouched.

---

## 10. Remaining risks, external dependencies, and decisions

| # | Type | Item |
| --- | --- | --- |
| R1 | FACT / accepted | Two migration tests require the absent personal fixture `backend/data/target_analysis.db`; same as 4-T/4-U/4-V. Owner may supply the legacy snapshot; do not fabricate/skip. |
| R2 | FACT / accepted | `tests/test_upload_serving.py` is a stale, uncollectable test (`serve_upload` no longer exists); pre-existing. |
| R3 | OWNER DECISION | **Real production CORS origins**: set `APP_ENV=production` and the exact deployed frontend origin(s) in `CORS_ORIGINS` (JSON array). Code fails closed until then; no domain was invented. |
| R4 | OWNER DECISION | **Reverse-proxy topology**: if a proxy is deployed, set `TRUSTED_PROXY_IPS` (IP/CIDR list). Default is direct-client mode, which is correct without a proxy. |
| R5 | OWNER DECISION | **Device-registry roles**: 4-W keeps list/detail/revoke developer-only. If a dedicated device-admin role is wanted, it is a new role-design task; do not grant technicians broad access. |
| R6 | HYPOTHESIS → follow-up | The backend test suite is not idempotent against a persisted default SQLite DB (§2.3). The scratch-DB protocol is the workaround; a test-isolation fix is recommended but out of scope. |
| R7 | FACT / unverified | Android interactive UI, camera hardware/stream/detection remain unverified (no device/emulator; not relaunched). Evidence stays at unit + build level. |
| R8 | FACT / pre-existing | ESLint 99 errors / 80 warnings unchanged from the 4-T/4-U/4-V baseline. |

**Next action (Stage 4-X, not started):** obtain R3/R4 deployment values and the legacy fixture (R1), then run one interactive Android pass on real hardware; only then can the 4-V PARTIAL verdict be re-scoped.

---

## Appendix A — Evidence index (all under `C:\Users\naree\AppData\Local\Temp\opencode\`)

| Artifact | Content |
| --- | --- |
| `s4w\run_fullsuite_4w.ps1` | scratch-DB full protocol (32 modules) |
| `s4w\fullsuite-4w.log` | 307 passed / 2 failed, 70.11s, failures named |
| `s4w\fallback-4w.log` | 1 passed |
| `s4w\focused-4w.log` | 83 passed (policy/device/auth focus) |
| `s4w\vitest-4w.log` | 45 files / 261 tests passed |
| `s4w\eslint-4w.json` | 99 errors / 80 warnings (JSON) |
| `s4w\porcelain-4w.txt`, `s4w\diffstat-4w.txt` | working-tree snapshot and 4-W diffstat |
| `s4w-tests\full-4w.db` | scratch database used by the protocol (outside the repo) |
