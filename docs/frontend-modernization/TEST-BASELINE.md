# TARIS Frontend Modernization — Test & Build Baseline

All checks were run on 2026-10-16 in `D:\CXR-AIM-2` at commit `ade6f1b` with the pre-existing `start_platform.py` modification untouched. Environment: Windows, Node v24.18.0 / npm 11.16.0, Python 3.12.10 (`pilssVenv`).

Nothing below changed application code, dependencies, or lockfiles. Results distinguish **existing failures** from **environmental limitations** and **untested behavior**.

---

## 1. Frontend checks (all executed)

### 1.1 Unit / integration tests — PASS

```
cd frontend
npm test          # "vitest run"  (vitest 3.2.7)
```

Result: **exit 0** — `Test Files 5 passed (5)`, `Tests 20 passed (20)`, duration 12.36 s.

| File | Tests | Coverage area |
|---|---|---|
| `src/lib/apiError.test.ts` | 8 | Error-shape mapping (409/404/422/401/429/500/network) + client validators mirroring backend constraints |
| `src/lib/theme.test.ts` | 4 | TARIS theme preference (localStorage `pilss-theme`, class application) |
| `src/components/dashboard/PairDeviceModal.test.tsx` | 4 | Repeated-pairing lifecycle regression (QR #1 → device A → fresh QR #2 → device B; limit behaviour) |
| `src/components/dashboard/RefreshButton.test.tsx` | 3 | Refresh button states/aria |
| `src/components/dashboard/UnitAnalyticsView.test.tsx` | 1 | Canonical-host fetch regression (no stale `NEXT_PUBLIC_BACKEND_URL`) |

Notes: no `setupFiles`/globals in `vitest.config.ts` (tests import explicitly from `vitest`); jsdom environment; no warnings emitted.

### 1.2 TypeScript — PASS

```
npx tsc --noEmit
```

Result: **exit 0**, no diagnostics. `strict: true`, `noEmit`, `@/*` alias (`frontend/tsconfig.json`). `noUncheckedIndexedAccess`/`exactOptionalPropertyTypes` are **not** enabled.

### 1.3 ESLint — FAIL (pre-existing debt; nothing was changed to make it pass)

```
cd frontend
npm run lint      # "eslint"  (ESLint 9 flat config: eslint-config-next core-web-vitals + typescript)
```

Result: **exit 1** — `✖ 228 problems (132 errors, 96 warnings)`.

Top error rules (from the JSON formatter run `npx eslint . -f json`):

| Count | Rule |
|---|---|
| 84 | `@typescript-eslint/no-explicit-any` |
| 21 | `react-hooks/set-state-in-effect` |
| 16 | `react/no-unescaped-entities` |
| 5 | `react-hooks/refs` |
| 3 | `react-hooks/immutability` |
| 2 | `react-hooks/purity` |
| 1 | `prefer-const` |

Top warning rules: `@typescript-eslint/no-unused-vars` ×75, `@next/next/no-img-element` ×13, `react-hooks/exhaustive-deps` ×8.

Top files by error count: `src/app/page.tsx` 49, `LiveTargetView.tsx` 32, `ShooterDashboard.tsx` 13, `InstructorDashboard.tsx` 12, `UnitAnalyticsView.tsx` 6.

Interpretation: **lint debt is an existing failure of the current codebase**, concentrated in the pre-modernization monolith. It is baseline evidence, not an environmental problem.

### 1.4 Production build — PASS

```
cd frontend
npm run build     # next build (Turbopack)
```

Result: **exit 0** — "Compiled successfully in 2.6s", TypeScript step finished (3.5 s), 7 static pages generated.

```
Route (app)                 
┌ ○ /
├ ○ /_not-found
├ ○ /app-config
├ ○ /login
└ ○ /signup
○  (Static)  prerendered as static content
```

`Environmental note:` the build read `frontend/.env` ("Environments: .env"); its contents were not printed. Build artefact written to the gitignored `.next/`.

### 1.5 Frontend dependency/configuration check

No separate `npm ci`/`npm audit` was run (dependency installation and lockfile changes are out of scope for this stage). `node_modules/` was already present; `package-lock.json` was not modified.

---

## 2. Backend checks

### 2.1 Safe unit-test subset — PASS (executed)

The README's documented runner was `python -m unittest` when this baseline was captured; it now warns against broad discovery and points to explicit pytest modules. The following pure-algorithm suites were run individually from the repository root with the project venv (avoiding all DB-touching suites):

| Command | Result |
|---|---|
| `.\pilssVenv\Scripts\python.exe -m unittest backend/tests/test_scoring.py` | **OK — 9 tests** (0.006 s) |
| `.\pilssVenv\Scripts\python.exe -m unittest backend/tests/test_target_motion.py` | **OK — 2 tests** (0.522 s) |
| `.\pilssVenv\Scripts\python.exe -m unittest backend/tests/test_dedup_coordinate_space.py` | **OK — 5 tests** (0.004 s) |
| `.\pilssVenv\Scripts\python.exe -m unittest backend/tests/test_cv_engine.py` | **OK — 4 tests** (13.2 s) |

**Total executed: 20 tests, 20 passed, exit 0 for each command.** Significant log noise in the CV suite (caught, non-fatal): `FileNotFoundError: Missing blueprint.json in D:\CXR-AIM-2\backend\data\blueprints\bp_target_lab` (blueprint adapter fallback), and the startup log `AprilTagProvider module not available: No module named 'apriltag'` (expected — `pupil-apriltags` is commented out in requirements).

### 2.2 Full backend suite / pytest-style suites — NOT RUN (environmental + safety reasons)

| Reason | Detail |
|---|---|
| **pytest not installed** | `python -m pytest --version` → `No module named pytest`; `pytest_asyncio` also absent in `pilssVenv` (verified). Installing test dependencies is out of scope for this read-only stage. |
| **Destructive tests guarded** | `backend/tests/test_postgresql_migration.py` and `test_seeding.py` call `Base.metadata.drop_all()` + `create_all()`; both now validate the effective database URL through `backend/tests/pilss_test_db_safety.py` and fail closed unless it is a positively identified disposable test database. `test_admin_portal.py` no longer has a hardcoded URL or credential default; it requires an explicitly configured disposable `DATABASE_URL` and applies the same guard. Broad discovery (`-m unittest discover -s backend/tests` or bare pytest collection) is unsupported and documented as unsafe because it bypasses the pytest `conftest.py` isolation. |
| **Script-style files** | Four files named `test_*.py` (`test_full_calibration_pipeline.py`, `test_rectified_zones.py`, `test_rifle_match.py`, `test_rifle_zones.py`) are executables that perform heavy CV work at import time against hardcoded session IDs/images — unsafe/unavailable inputs on this machine. |

**Untested behavior to keep in mind:** auth flows, admin portal, mobile pairing/auth/device lifecycle, session CRUD, CSV import/export, WebSocket contracts, and the database fallback path all have test coverage in the repository, but none of it was executed during this audit.

Test inventory for future runs: 33 `test_*.py` files in `backend/tests/` (~20 of which use httpx `ASGITransport` or FastAPI `TestClient`; the remainder are unittest/anyio or plain pytest). Running them requires adding `pytest`, `pytest-asyncio`, `httpx`, `anyio` to the environment (httpx 0.28.1 and anyio **are** present; pytest is not) and isolating the destructive suites onto a disposable database.

### 2.3 Safe in-process API probe (executed)

A throwaway script (kept outside the repository) imported the real FastAPI app and issued requests through `httpx.ASGITransport` against a **temporary SQLite database in `%TEMP%`** (created for the probe; deleted afterwards). No user data was read or written.

```
GET  /api/v1/sessions/active          -> 404 {"detail":"Session not found"}     ← defect (route shadowing)
GET  /api/v1/sessions/active/all      -> 200 []
GET  /api/v1/sessions/abc123          -> 404 {"detail":"Session not found"}
GET  /api/v1/pipeline/config          -> 200 {...}                              ← unauthenticated reachable
GET  /pipeline/config                 -> 200 {...}
GET  /api/v1/mobile/health            -> 200 {"service":"PILSS",...}
POST /api/v1/mobile/auth/manual-login -> 404 {"detail":"Not Found"}             ← defect (missing route)
```

### 2.4 Backend import smoke

Importing `app.main` succeeds with the venv (warnings: AprilTag module absent → paper-contour fallback mode). The app boots with a fresh SQLite DB (used by the probe above).

---

## 3. Android (Mobile-App) — NOT RUN

The Android project (Gradle 9.8 wrapper, AGP 9.4.1, Kotlin/Compose, 26 JVM test files under `app/src/test`) was not built or tested: no Android SDK/toolchain was verified on this machine and execution would require dependency downloads. Its 18 declared API endpoints were audited statically against the backend (see API-INVENTORY.md §2.6).

---

## 4. Baseline summary table

| # | Check | Command | Exit | Result | Classification |
|---|---|---|---|---|---|
| 1 | Frontend tests | `npm test` | 0 | 5 files / **20 passed** | ✅ healthy |
| 2 | Typecheck | `npx tsc --noEmit` | 0 | No diagnostics | ✅ healthy |
| 3 | Lint | `npm run lint` | 1 | **132 errors / 96 warnings** | ❌ existing debt (baseline) |
| 4 | Production build | `npm run build` | 0 | 7 pages, static | ✅ healthy |
| 5 | Backend unit subset | `python -m unittest …` (4 files) | 0 | **20 passed** | ✅ healthy (subset) |
| 6 | Backend full suite | *(not run)* | — | pytest absent; destructive suites | ⏸️ not run (explained) |
| 7 | API probe | in-process ASGI, temp SQLite | — | 2 defects confirmed | 🔴 findings |
| 8 | Android tests | *(not run)* | — | toolchain unavailable | ⏸️ not run (explained) |

**Rule of this audit honoured:** no application code was modified to make any check pass.

---

## 5. Stage 1 re-run results — 2026-10-16 (post-foundation, frontend-only changes)

Re-run at the same commit (`ade6f1ba`) with the Stage 1 foundation applied (see IMPLEMENTATION-PLAN §6). The pre-existing `start_platform.py` modification was again preserved (hash-verified; protection rules in PROTECTED-CORE.md §5). **No backend code was modified.**

### 5.1 Frontend — baseline vs. Stage 1

| Check | Baseline (§1) | Stage 1 re-run | Delta |
|---|---|---|---|
| `npm test` (`vitest run`) | 5 files / 20 tests pass | **17 files / 67 tests pass** | +12 test files / +47 tests (all Stage 1) |
| `npx tsc --noEmit` | exit 0 | exit 0 | none |
| `npm run lint` (`eslint`) | 132 errors / 96 warnings | **132 errors / 96 warnings** | none (verification in §5.2) |
| `npm run build` | pass | pass — same route set (`/`, `/_not-found`, `/app-config`, `/login`, `/signup`, static) | none |

### 5.2 Lint — "zero newly introduced errors in changed files" verification

Current totals are identical to the Stage 0 baseline (132 errors / 96 warnings), and **every file created or changed in Stage 1 scores 0 errors and 0 warnings** (31 files checked from the eslint JSON report).

For `page.tsx` — the only pre-existing application file changed — the original was reconstructed (`git show HEAD:frontend/src/app/page.tsx`) and linted as an isolated temp file (deleted afterwards; verified absent). Per-rule issue counts of original vs. current are **identical: 0 introduced, 0 resolved**. The 13 messages that fall inside this stage's edited line ranges are all pre-existing: ten unused-icon-import warnings on line 15, the `react-hooks/immutability` "accessed before it is declared" error on the pre-existing `fetchSessionDetails(session.id)` call (line 1096), the `react-hooks/exhaustive-deps` warning (line 1113), and the `catch (err: any)` error shifted by this stage's net line delta (line 1578). `frontend/eslint.config.mjs` is unchanged.

### 5.3 New test files (47 tests, all passing)

| File | Tests | Covers |
|---|---|---|
| `src/lib/activeSession.test.ts` | 6 | P1 workaround: calls `/sessions/active/all`, never the shadowed path; failure vs. empty distinction; malformed bodies |
| `src/lib/notify.test.ts` | 6 | notification semantics: correct toast types; loading → `resolve(id)` wiring; success is never self-fired |
| `src/components/ui/button.test.tsx` | 6 | variants, disabled state, className merge, `asChild` |
| `src/components/ui/primitives.test.tsx` | 7 | Input, Label association, Card composition, Badge variants, Skeleton a11y |
| `src/components/ui/dialog.test.tsx` | 3 | Radix open/close, Escape → `onOpenChange(false)`, accessible close action |
| `src/components/ui/alert.test.tsx` | 3 | alert role, semantic variants, non-critical `role="status"` |
| `src/components/ui/toaster.test.tsx` | 3 | Sonner host mounts; a real toast renders; TARIS dark default + live theme-change follow |
| `src/components/motion/fade-in.test.tsx` | 3 | renders children; className; `prefers-reduced-motion` renders final state immediately |
| `src/components/motion/pressable.test.tsx` | 3 | click fires, disabled blocks, `type="button"` default |
| `src/components/error-boundary.test.tsx` | 3 | fallback on child throw; Retry restores subtree; details logged, never rendered |
| `src/app/error.test.tsx` | 3 | generic message + digest only, reset action, raw error never in DOM |
| `src/app/loading.test.tsx` | 1 | loading frame renders with `aria-busy` |

### 5.4 Backend — unchanged (safe subset re-run)

Same four non-destructive unittest files as §2.2, run individually from the repository root with `.\pilssVenv\Scripts\python.exe -m unittest …`:

| File | Result |
|---|---|
| `backend/tests/test_scoring.py` | OK — 9 tests |
| `backend/tests/test_target_motion.py` | OK — 2 tests |
| `backend/tests/test_dedup_coordinate_space.py` | OK — 5 tests |
| `backend/tests/test_cv_engine.py` | OK — 4 tests |

**20/20 pass — identical to baseline.** `cv_engine` again logs the expected pre-existing fallbacks (no `blueprint.json` package present; AprilTag provider module absent) while passing. Full backend suite still not run (pytest absent; destructive suites — §2.3). Android still not run (§3).

### 5.5 Dependency advisories (informational)

`npm audit`: 17 advisories (2 moderate / 12 high / 3 critical) — all pre-existing (`next`, `vitest`, `eslint-config-next` and transitive dependencies such as `postcss`, `sharp`, `brace-expansion`, `js-yaml`). **None of the eight packages added in Stage 1** (`clsx`, `tailwind-merge`, `class-variance-authority`, `@radix-ui/react-slot`, `@radix-ui/react-dialog`, `@radix-ui/react-label`, `motion`, `sonner`) appears in any advisory path. `npm audit fix` was deliberately NOT run (it would alter pinned versions beyond this stage's scope). The `package-lock.json` delta contains only additions plus one marker change — `@types/react-dom` `"dev": true` → `"devOptional": true` (Sonner declares it as an optional peer) — with no version change to any pre-existing package.

### 5.6 Unchanged limitations

- No coverage tooling was added (`@vitest/coverage-v8` not installed); test counts — not coverage percentages — are reported.
- Backend full suite and Android build remain out of scope for the same reasons as §2.3 / §3.
- No application code was modified to make any check pass; nothing was disabled or weakened.

---

## 6. Stage 2 re-run results — 2026-10-17 (auth surfaces + application shell, frontend-only changes)

Re-run at the same commit (`ade6f1ba`, branch `main`) with the Stage 2 work applied (see IMPLEMENTATION-PLAN §7). The pre-existing `start_platform.py` modification was again preserved — blob `6714c926…` and numstat `313/106` byte-identical at stage end. **No backend code was modified** (frontend presentation + frontend tests only).

### 6.1 Frontend — Stage 1 vs. Stage 2

| Check | Stage 1 (§5) | Stage 2 re-run | Delta |
|---|---|---|---|
| `npm test` (`vitest run`) | 17 files / 67 tests pass | **25 files / 106 tests pass** | +8 files / +39 tests (all Stage 2); every Stage 0/1 test still passes |
| `npx tsc --noEmit` | exit 0 | exit 0 | none |
| `npm run lint` (`eslint`) | 132 errors / 96 warnings | **132 errors / 95 warnings** | −1 warning, 0 errors (explained in §6.3). Every new/changed Stage 2 file scores **0 / 0** |
| `npm run build` | pass — same route set | pass — same 5 routes (`/`, `/_not-found`, `/app-config`, `/login`, `/signup`, static) | none |

### 6.2 New test files (39 tests, all passing)

| File | Tests | Covers |
|---|---|---|
| `src/app/login/login.test.tsx` | 7 | real `POST /auth/login` contract (URL, method, exact payload, cookie credentials), `setAuth` + redirect on success, 401 = backend's rejection message (**never** "session expired"), network failure reported distinctly, 422 flattened, single-flight double-submit guard, password-visibility toggle, already-authenticated redirect |
| `src/app/signup/signup.test.tsx` | 5 | client checks mirror backend rules and **block before any network call**; real payload (`username`/`password`/`full_name`/`requested_role`) + approval message + form clearing; generic 409 surfaced verbatim (**no account enumeration**); 422 flattened; offline message + form re-enabled |
| `src/components/auth/auth-layout.test.tsx` | 1 | brand lockup (desktop + mobile), official subtitle, capability list, form slot, "Authorized personnel only" note |
| `src/components/shell/app-shell-header.test.tsx` | 6 | unsigned-in sign-in + operations affordances, **no auth affordance before `authInitialized`**, signed-in identity + live session context, theme cycle via real handler (current pref in title), refresh handler, sign-out from account menu |
| `src/components/shell/user-menu.test.tsx` | 3 | real identity + sign-out handler; **no workspace switcher for non-developer roles**; developer view switch fires with the chosen role |
| `src/components/shell/operations-menu.test.tsx` | 6 | unsigned-in view picker (radio items + sign-in link), technician AI-verifier state (ACTIVE/BYPASSED) + create target, hidden CSV file input (`.csv`) + manage targets, instructor gating (no technician tools) + close session, new session routing, **no dead trigger for shooter/developer views** |
| `src/components/shell/session-context-bar.test.tsx` | 4 | live session + short id + unit, honest "No active session", profile selection feeds the existing shooter-candidate state, no selector in the technician view |
| `src/components/shell/instructor-workspace-nav.test.tsx` | 4 | active state + click switch, real pending-review count badge, arrow-key navigation with focus move, End Session gating |
| `src/lib/apiError.test.ts` *(extended)* | +3 (8→11) | `loginFailureMessage`: 401 mapping (detail + fallback), never "expired session", transport/rate-limit/server/403 parity with `apiErrorMessage` |

Test infrastructure added: `frontend/vitest.setup.ts` (PointerEvent polyfill for Radix triggers in jsdom + ResizeObserver/IntersectionObserver stubs) registered via `setupFiles` in `vitest.config.ts`.

### 6.3 Lint delta — explained

Totals moved 132/96 → **132/95**: the only change is the removal of one pre-existing `@next/next/no-img-element` warning, because the extracted header now uses `next/image` for the logo (a strict improvement; `page.tsx` itself went 49 errors / 35 warnings → 49 / 34). A rule-level diff of the `page.tsx` message set against the pre-change baseline showed the set is **identical modulo line-number shifts: 0 introduced, 0 resolved besides that one warning**. No lint rule was disabled, no `eslint-disable` added, `frontend/eslint.config.mjs` unchanged. The 132 errors remain the grandfathered pre-existing debt (unchanged files).

### 6.4 Visual verification (real browser — Edge headless via CDP)

9 screenshots at desktop (1440×900) and mobile (390×844 @2×) in dark and light against `npm run dev`, driven by a Node 24 CDP script (global `WebSocket`, no packages installed). Login/signup surfaces produced **0 console errors/warnings**; the dashboard produced only the pre-existing "Failed to fetch" console errors from existing data effects (7), expected with the backend intentionally not started. The offline sign-in attempt was exercised for real: filling the form and submitting with the backend down rendered the honest "Could not reach the TARIS workstation." alert. The operations menu was opened with real mouse events (Radix verified interactively). Artifacts live in `%TEMP%\opencode\shots` (not committed).

**Not visually verifiable without a running backend** (documented, not claimed): authenticated shell states (account menu open, developer view switcher, signed-in header) and live QR pairing/device flow — the backend was deliberately not started. Component tests (§6.2) cover these states instead.

### 6.5 Backend — unchanged (safe subset re-run)

Same four non-destructive unittest files as §2.2 / §5.4, from the repository root:

```
.\pilssVenv\Scripts\python.exe -m unittest backend.tests.test_scoring backend.tests.test_target_motion backend.tests.test_dedup_coordinate_space backend.tests.test_cv_engine
```

Result: **exit 0 — `Ran 20 tests … OK` (20/20 pass, identical to baseline)**. `cv_engine` again logs the expected pre-existing fallbacks (no `blueprint.json` package present; AprilTag provider absent) while passing. Full backend suite and Android remain not run for the same reasons as §2.3 / §3.

### 6.6 Dependency advisories (informational)

`npm audit` unchanged: 17 advisories (2 moderate / 12 high / 3 critical), all pre-existing. The single Stage 2 addition, `@radix-ui/react-dropdown-menu@^2.2.1`, does **not** appear in any advisory path. `npm install` output showed only the pre-existing allow-scripts warnings. `npm audit fix` was deliberately NOT run.

### 6.7 Unchanged limitations

- No coverage tooling added; counts reported, not coverage.
- No application code was modified to make any check pass; nothing disabled or weakened.
- Repository: nothing staged, nothing committed; `git status` contains only the stage's frontend changes, the docs set, and the pre-existing `start_platform.py` modification.

---

## 7. Stage 3A re-run results — 2026-10-17 (/app-config QA fixes, frontend-only)

Re-run at the same commit (`ade6f1ba`, branch `main`) with the Stage 3A work applied (see IMPLEMENTATION-PLAN §8). `start_platform.py` preserved (blob `6714c926…`, numstat `313/106`). **No backend code modified.**

### 7.1 Frontend — Stage 2 vs. Stage 3A

| Check | Stage 2 | Stage 3A re-run | Delta |
|---|---|---|---|
| `npm test` (`vitest run`) | 25 files / 106 tests pass | **26 files / 115 tests pass** | +1 file / +9 tests; every Stage 0–2 test still passes |
| `npx tsc --noEmit` | exit 0 | exit 0 | none |
| `npm run lint` (`eslint`) | 132 errors / 95 warnings | **131 errors / 95 warnings** | **−1 error** — the `/app-config` page's pre-existing `react-hooks/set-state-in-effect` error is resolved by the Stage 3A restructuring (verified against a pristine lint of the file's HEAD revision, which reproduces exactly that 1 error at the old auto-QR effect). `src/app/page.tsx` invariant re-verified **49/34**; both app-config files 0/0 |
| `npm run build` | pass — same route set | pass — same 5 routes (`/`, `/_not-found`, `/app-config`, `/login`, `/signup`, static) | none |

### 7.2 New test file (9 tests, all passing)

| File | Tests | Covers |
|---|---|---|
| `src/app/app-config/app-config.test.tsx` | 9 | button token/class pinning on both fixed CTAs (incl. explicit "no `--accent`") via rendered states; initial "Checking session…" while the lookup is pending; successful lookup → real user stored + auto `POST` pairing create with rendered countdown/host/protocol + QR SVG; non-ok lookup = signed-out with **no** pairing request; transport failure = offline panel, no false sign-out, **explicit unhandled-rejection listener asserting zero**; Retry recovery incl. in-flight "checking" feedback and a real second request; stale session answer after **unmount** dropped (store never touched); QR transport failure → tested message + Try Again recovery; expired-state button tokens |

### 7.3 Visual verification (real browser — Edge headless via CDP)

8 scenarios / 11 screenshots (desktop 1440×900, mobile 390×844; dark + light) in `%TEMP%\opencode\shots3a` (not committed). All scenarios: **0 console problems** (errors / warnings / exceptions). Offline + Retry ran against the real backend-down condition (real failed requests, honest offline panel, no stuck state, no unhandled rejection). Signed-in/expired states driven by tooling-injected fetch answers (disclosed — app code paths real; backend answers mocked). Live-backend authenticated pairing remains **blocked** (no credentials; backend intentionally not started). Computed-style evidence in IMPLEMENTATION-PLAN §8.4.

### 7.4 Unchanged limitations

- Live-backend authenticated pairing/device flow not exercised (no credentials; backend not started).
- No coverage tooling added; test counts reported, not coverage.
- No application code was modified to make any check pass; nothing disabled or weakened.
- Repository: nothing staged, nothing committed; `git status` = the two Stage 3A frontend files, the docs set, and the pre-existing `start_platform.py` modification.

## 8. Stage 3B re-run results — 2026-10-17 (dashboard extraction ×2, frontend-only)

Re-run at the same commit (`ade6f1ba`, branch `main`) with the Stage 3B work applied (see IMPLEMENTATION-PLAN §9). `start_platform.py` preserved (blob `6714c926…`). **No backend code modified.**

### 8.1 Frontend — Stage 3A vs. Stage 3B

| Check | Stage 3A | Stage 3B re-run | Delta |
|---|---|---|---|
| `npm test` (`vitest run`) | 26 files / 115 tests pass | **28 files / 129 tests pass** | +2 files / +14 tests; every Stage 0–3A test still passes |
| `npx tsc --noEmit` | exit 0 | exit 0 | none |
| `npm run lint` (`eslint`) | 131 errors / 95 warnings | **112 errors / 83 warnings** | **−19 errors / −12 warnings** — explained below; no message added, nothing disabled |
| `npm run build` | pass — same 5 routes | pass — same 5 routes (`/`, `/_not-found`, `/app-config`, `/login`, `/signup`, static) | none |

Lint delta explanation (full accounting in IMPLEMENTATION-PLAN §9.4): the −19 errors are the 19 moved-and-resolved messages (17 `@typescript-eslint/no-explicit-any` typed in the new component + 2 `react/no-unescaped-entities` fixed with `&quot;` — identical DOM); the −12 warnings are 10 already-dead icon imports pruned from the line that had to change anyway + 2 unused catch bindings resolved in the new component, offset by the one `<img>` warning carried into `ManageTargetsModal.tsx` (net zero). `src/app/page.tsx` now scores **30 errors / 21 warnings** (49/34 before the splice) and every remaining message was diffed against the Stage 3A baseline message-set — all pre-existing. New files: `NewSessionWizard.tsx` 0/0, `targetTypes.ts` 0/0, `ManageTargetsModal.tsx` 0/1 (documented carry), both new test files 0/0.

### 8.2 New test files (14 tests, all passing)

| File | Tests | Covers |
|---|---|---|
| `src/components/dashboard/ManageTargetsModal.test.tsx` | 5 | closed render (gate stays page-owned); empty-server notice; built-in "Protected"/"Built-in" with no delete vs. custom delete reporting the exact target id; thumbnail `src` = `BACKEND_URL` + `preview_url` and the no-preview placeholder; both close affordances (header X, Close) call `onClose` |
| `src/components/dashboard/NewSessionWizard.test.tsx` | 9 | closed render with zero fetches; server units merged into the dropdown + custom unit entry (controlled-prop round-trip); step-1 draft POST body driven by the 14 controlled draft props (incl. ISO date → space-separated wire format); personnel normalization + PRESENT badges; attendance toggle PATCH + `onShooterStatusChange("p1","Absent")` + optimistic UI; step-2 → step-3 gating; START disabled without assignments → lane-assignment payload `[{lane:1,targetId:"T01",shooterId:"p1"}]` → `/start` → `onSessionActivated(active session)` → close + reset to step 1; step-3 CANCEL closes and resets while staying mounted; offline draft-creation alert branch wording; target select fallback options vs. server definitions + `onSyncTargets` on focus |

Conventions match the existing suite: Testing Library + `fireEvent`, `vi.stubGlobal("fetch")` with per-endpoint route stubs, a `Harness` component owning the draft `useState` (mirrors the real page contract), `vi.spyOn(window, "alert")`, no jest-dom. Notable pin discovered while writing them: the step-1 date field is `required`, and the real page seeds it on mount (`toISOString().slice(0, 16)`) — the harness mirrors that seeding so the submit path runs exactly as in the browser.

### 8.3 Visual verification (real browser — Edge headless via CDP)

4 scenarios / 8 screenshots (desktop 1440×900; dark + light) in `%TEMP%\opencode\shots3b` (not committed). All evals passed: instructor menu = `["New session"]` only (role gating), technician menu includes the full tool set; wizard opens with heading/labels/4 selects/CANCEL and closes via CANCEL; portal opens with the empty-state notice and closes via Close. Dark/light token parity confirmed by computed styles: wizard + portal panels `rgb(34, 31, 27)` dark / `rgb(255, 255, 255)` light, backdrops `oklab(0 0 0 / 0.7)` and `oklab(0 0 0 / 0.75)` respectively. **No exceptions, no React errors or warnings.** Each scenario reports exactly the same 4 pre-existing offline console errors (review shots / camera mappings / camera ping / AI-verifier-status mount effects, backend down) — identical before the extraction. Signed-in states were driven by tooling-injected fetch answers (disclosed; app paths real). Wizard steps 2–3 need a live backend for the draft POST and were not exercised in-browser — covered by the unit tests above instead.

### 8.4 Unchanged limitations

- Live-backend wizard steps 2–3 and authenticated device flows not exercised in-browser (no credentials; backend intentionally not started).
- No coverage tooling added; test counts reported, not coverage.
- No application code was modified to make any check pass; nothing disabled or weakened; no lint rule changed.
- Repository: nothing staged, nothing committed; `git status` = the Stage 3B frontend files (modified `src/app/page.tsx`; new `NewSessionWizard.tsx`, `ManageTargetsModal.tsx`, `targetTypes.ts` + 2 test files), the docs set, and the pre-existing `start_platform.py` modification.

---

## 9. Stage 4 discovery re-verification — 2026-10-17 (docs-only; no application code changed)

Stage 4 is a role-based product requirements audit (see `IMPLEMENTATION-PLAN.md` §10). It created only documentation;
this section records the checks re-run at its end and the exact repository state.

### 9.1 Re-run at stage end (fresh, in-session)

| Check | Result |
|---|---|
| `npm test -- --run` | **28 files / 129 tests pass** — identical to the Stage 3B baseline (no test added/removed) |
| `npx tsc --noEmit` | **exit 0** |

### 9.2 Not re-run, with reasons

- `npm run lint` and `npm run build`: **not re-run** — zero application files changed in this stage. §8's results
  (112 errors / 83 warnings; build pass, same 5 routes) remain the operative baseline; a lint/build delta is
  impossible without a file edit, and `git status` below shows the tracked application tree exactly as the previous
  stage left it.
- Backend suites / pytest-style tests and Android Gradle tests: not runnable in this environment (no `pytest`, no
  Kotlin toolchain) and nothing changed on those sides. Unchanged limitation, recorded honestly.

### 9.3 Repository state at stage end (verified)

- Branch `main` · HEAD `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b` · no stashes.
- **Nothing staged** (`git diff --cached` empty), nothing committed, nothing pushed.
- 39 `git status` entries, all pre-existing user work: 13 modified files (`frontend/package.json`,
  `frontend/package-lock.json`, `frontend/src/app/app-config/page.tsx`, `globals.css`, `layout.tsx`, `login/page.tsx`,
  `page.tsx`, `signup/page.tsx`, `frontend/src/lib/apiError.test.ts`, `apiError.ts`, `auth.ts`, `vitest.config.ts`,
  `start_platform.py`) plus untracked frontend files (auth/shell/ui/motion components, wizard/target/modal files,
  error/loading boundaries, lib helpers, tests) and the untracked `docs/frontend-modernization/` directory itself.
- `start_platform.py` blob `6714c92624e0eedd8d40f685ecc17392389b350d` — **unchanged** (its modification is the
  owner's, untouched by this stage).

### 9.4 Documentation set after Stage 4

New: `PRODUCT-REQUIREMENTS.md`, `ROLE-CAPABILITY-MATRIX.md`, `RESOURCE-AND-CAMERA-MATRIX.md`,
`REQUIREMENT-GAP-ANALYSIS.md`, `IMPLEMENTATION-ROADMAP.md`. Updated additively: `IMPLEMENTATION-PLAN.md` §10,
`TEST-BASELINE.md` §9 (this section).

### 9.5 Unchanged limitations

- No live-backend verification was possible or attempted (no credentials; backend intentionally not started). All
  Stage 4 claims are source-reading evidence at the recorded HEAD, not runtime observations.
- No coverage tooling added; test counts reported, not coverage.
- No application code was modified, disabled or weakened; no lint rule changed (lint not re-run — see §9.2).

---

## 10. Stage 4-A re-run results — 2026-10-17 (web, frontend-only)

Stage 4-A implemented the role hotbar, the fabricated-data removals, the review-action hygiene and the honest
loading/empty/error/offline states (see `IMPLEMENTATION-ROADMAP.md` → "Stage 4-A implementation record"). Every gate
below was run in-session at the end of the stage, in `D:\CXR-AIM-2\frontend`, at HEAD
`ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b` (unchanged by the stage).

### 10.1 Gates

| Check | Command | Result |
|---|---|---|
| Unit / integration tests | `npm test -- --run` | **exit 0** — `Test Files 34 passed (34)`, `Tests 166 passed (166)` (baseline 28/129; +6 files, +37 tests) |
| Type check | `npx tsc --noEmit` | **exit 0** |
| Lint | `npm run lint` | **exit 1** (pre-existing error class only) — **108 errors / 82 warnings** vs. §8 baseline 112/83 (net −4 / −1). Every message remaining in a Stage 4-A-touched file was audited entry-by-entry and verified to originate from pre-existing untouched code (unused imports/params, `any`s, `react-hooks` compiler findings on untouched effects, JSX apostrophes, `<img>`); all 9 new files (3 source + 6 tests) report **zero** messages (`npx eslint` exit 0) |
| Production build | `npm run build` | **exit 0** — compiled successfully; same 5 static routes (`/`, `/_not-found`, `/app-config`, `/login`, `/signup`) |

### 10.2 New test files (Stage 4-A) — 6 files / 37 tests

| File | Tests | Covers |
|---|---|---|
| `src/lib/reviewActions.test.ts` | 6 | PATCH body is exactly `{is_valid}` (no `boundary_status`); HTTP failure and network failure resolve as honest failure outcomes (no throw, no fabricated success); queue fetch returns the server list, surfaces 401, surfaces offline |
| `src/components/shell/role-hotbar.test.tsx` | 11 | Fail-closed render for an unrecognized role; technician idle (Session → wizard) vs. active (single Session → Close morph); Cameras/Targets/Import/AI-verify act on real surfaces; `aria-pressed` reflects the real verifier flag; instructor Live/Review with the real pending badge and `aria-current`; session-dependent items disabled with a stated reason; shooter no-session vs. active-session item sets; developer AdminPanel tabs + Pairing link `href="/app-config"`; enabled items focusable, disabled items not |
| `src/components/dashboard/CameraMappingList.test.tsx` | 3 | Real stored mappings + unmapped-lane note; honest empty state; request-failure state distinct from empty; never an online/offline claim |
| `src/components/dashboard/ShotTable.test.tsx` | 4 | Success keeps the flip and reports the real outcome; failed PATCH reverts to the server-confirmed value and surfaces the error; in-flight button disabled and a repeat click sends no second request; shooter mark-for-review visibly unavailable (fires no request) |
| `src/components/dashboard/ShooterProfileView.test.tsx` | 6 | Real server profile only (no demo-fallback identity); 404 not-found state with Retry; offline state + real retry (second fetch succeeds); server-failure state; honest radar/trend empty states (no hardcoded series/labels); 401 unauthorized state + back navigation |
| `src/components/dashboard/InstructorDashboard.test.tsx` | 7 | Review tab: real shots + disabled Exclude + header hint; empty queue state; queue-failure panel + working Retry; approve per-shot pending guard (no duplicate submission; button restores); session roster: real unit shooters + real last-shot value from the store + honest "—", no "9.8", no mock names; honest empty roster; failed roster request distinguished from empty |

Existing regression suites remain untouched and green, pinning the Stage 3 protections: `app-config.test.tsx`
(four-state machine, retry, request-id guard) and `activeSession.test.ts` (`/api/v1/sessions/active/all` workaround).

### 10.3 What was NOT run, with reasons

- Live-backend verification: impossible here (no credentials; backend intentionally not started). The review-approve
  path is unit-tested against its real request shape; its server-side persistence semantics remain a B2c/DG-2 item.
- Backend pytest-style suites and Android Gradle tests: not runnable in this environment and untouched by this stage.
- No coverage tooling added; test counts reported, not coverage.

### 10.4 Repository state at stage end (verified)

- Branch `main` · HEAD `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b` (unchanged) · no stashes · **nothing staged**
  (`git diff --cached` empty) · nothing committed or pushed.
- `start_platform.py` blob `6714c92624e0eedd8d40f685ecc17392389b350d` — **unchanged**.
- Files owned by Stage 4-A: modified `frontend/src/app/page.tsx` and 6 dashboard components (`AdminPanel`,
  `InstructorDashboard`, `ShooterDashboard`, `ShooterProfileView`, `ShotTable`, `TechnicianDashboard`); new
  `frontend/src/components/shell/role-hotbar.tsx`, `frontend/src/lib/reviewActions.ts`,
  `frontend/src/components/dashboard/CameraMappingList.tsx` plus the 6 test files in §10.2; additive edits to this
  docs set. No backend, detection/scoring, camera-service, Android, dependency/lockfile, config or
  `start_platform.py` change.
- All other `git status` entries are pre-existing user work from earlier stages (§9.3), left untouched.
