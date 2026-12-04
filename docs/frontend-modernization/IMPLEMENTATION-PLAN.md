# TARIS Frontend Modernization — Implementation Plan (recommended)

Based on the Stage 0 audit (sibling documents). Sequence is ordered by risk and dependency, not by visual payoff. Every stage must preserve existing backend contracts and workflows unless a stage explicitly coordinates a backend change.

---

## 0. Design direction (locked for the program)

- **Premium dark tactical interface** as the primary expression; TARIS LIGHT remains a full parity theme (the token table in `frontend/src/app/globals.css:3-27` already maps Web ↔ Android 1:1 — keep it as the single source of truth).
- **TARIS identity preserved**: warm-black surfaces (`#191816` family), terracotta/orange accent (`#E08560` dark / navy `#003366` light), Lora display + Inter body, telemetry values in mono.
- **Restrained orange**: accent for state and action hierarchy — not decoration. Semantic colors (success/warning/error/info) keep their token values.
- Modern login + application shell, consistent forms/tables/dashboards/notifications, meaningful motion, responsive + accessible, **no backend contract changes** beyond the coordinated prerequisite fixes below.

## 1. Prerequisite fixes (small, before or during Stage 1)

These are verifiable defects blocking a trustworthy UI rewrite. They are deliberately small and independently testable.

| # | Fix | Where | Why now |
|---|---|---|---|
| P1 | Make `GET /api/v1/sessions/active` reachable: register the literal route **before** `/api/v1/sessions/{session_id}` (or give it a distinct path), and add a regression test asserting `GET /sessions/active` returns the active session (previously untested). | `backend/app/main.py:738/748` | The new dashboard's session bootstrap depends on it; currently the client silently never finds an active session on load/refresh (verified 404). |
| P2 | Reconcile `POST /api/v1/mobile/auth/manual-login`: implement it server-side (device-unbound session) **or** remove the call from the Android app. | `backend/app/routers/mobile.py`, `Mobile-App …/PilssApi.kt:68` | Android manual-login is currently a guaranteed 404. Coordinate with the mobile track. |
| P3 | Sanitise the pipeline upload filename (`os.path.basename`, collision-safe prefix) — or gate the pipeline router behind auth. | `backend/app/routers/pipeline.py:219-225` | Path traversal/overwrite risk on an unauthenticated router. |
| P4 | Security review backlog item (do **not** rush): the entire session/shot/camera API is unauthenticated on the LAN. Decide with the owner whether to add `get_current_user` dependencies to `main.py` routes; if yes, that must ship with a client migration (mobile + web both carry credentials already, so it is feasible). | `backend/app/main.py` | Flagged in API-INVENTORY.md §7; changing it silently would break workflows — it needs its own stage. |

Do **not** fold P4 into the visual redesign. P1–P3 are safe candidates for a Stage 1 mini-PR each, with tests.

## 2. Component & animation stack (compatibility assessment — nothing installed yet)

| Library | Compatible with current stack? | Recommendation |
|---|---|---|
| **shadcn/ui** | Yes — supports Next.js 16 / React 19 / Tailwind 4; copy-in components (no runtime lock-in; works offline, which matters on the range LAN) | **Adopt as the base layer** (`src/components/ui/`). Drives Button, Input, Select, Dialog, Sheet, Table, Tabs, Tooltip, Form, Badge, Skeleton, DropdownMenu. |
| **ReUI** | Yes — built on shadcn/ui + Tailwind; adds advanced data-grid/table, filters, stepper patterns | **Adopt selectively** (tables/filters/review queue). Stop if patterns overlap shadcn core. |
| **Origin UI** | Yes — copy-in Tailwind/React components | Use as a **pattern source** for forms/settings; copy only what the design system adopts. |
| **21st.dev** | Registry of components (React/TS) | Use as a **reference/copy source**, not a dependency. |
| **Magic UI** | Yes, but marketing/animation-showcase oriented; each component pulls motion deps | **Defer** — consider only if a public landing page is built. |
| **Skiper UI** | Same category (motion-heavy marketing components) | **Defer** for the same reason. |
| **Motion** (`motion/react`, successor of Framer Motion) | Yes — React 19 compatible | **Adopt as the single animation engine** for UI transitions, layout animations, entrance/exit, gesture feedback; respect `prefers-reduced-motion`. |
| **Anime.js** | Standalone, framework-agnostic | **Optional** — only where Motion is a poor fit (bespoke SVG timeline moments, e.g. score/grouping visualizations). Do not introduce both APIs across the same components. |
| **Three.js / React Three Fiber** | Compatible, but heavy | **Not recommended now.** The product is 2D canvas + data UI; there is no 3D data. Revisit only for a specifically designed hero/visualization with a clear payoff. |
| **Sonner** (toasts) | Yes — standard shadcn/ui pairing, React 19 support | **Adopt** to replace the hand-rolled `ToastHost`; one notification system. |
| **TanStack Query** | Yes | **Evaluate in Stage 4**: replaces scattered raw `fetch` with typed queries, fixes duplicate-submission/stale-data patterns (audited in Step 4). Not needed for Stage 1–3 visuals. |
| **Charts** | None installed today (analytics are hand-rolled SVG) | Decide when the analytics stage lands; prefer a light, tree-shakeable option (e.g. Recharts/visx) over a heavy charting suite. |
| Keep | `lucide-react`, `qrcode.react`, `zustand`, Tailwind 4, Vitest | — |

Anti-redundancy rules: one component layer (shadcn/ui base + ReUI extensions), one motion engine (Motion), one toast system (Sonner), no second icon set, no CSS-in-JS.

## 3. Stage sequence

### Stage 1 — Foundations & guardrails
- Land P1–P3 (tiny backend PRs + tests).
- Introduce `src/components/ui/` primitives (shadcn/ui config for Tailwind 4 + CSS variables mapped to the TARIS tokens — do **not** fork the palette).
- Add Motion (used first for shell-level feedback only), Sonner toast host, an error boundary + `error.tsx`/`loading.tsx` for the app router.
- Agree the lint policy for **new/changed files only** (existing 132 errors are grandfathered until their files are rewritten).
- Exit criteria: build/lint green for new code; no visual regression on existing pages; design tokens unchanged externally.

### Stage 2 — App shell & authentication surfaces
- New shell: top bar (brand, connection status, role/view switcher, user menu, theme toggle), context bar (session state, unit, lane), responsive navigation serving all four roles.
- Redesign `/login`, `/signup`, `/app-config` with the new primitives; replace `alert()` feedback there with inline errors/toasts.
- Keep auth semantics identical (`/auth/*`, cookie session, role lock after login).

### Stage 3 — Dashboard decomposition (highest-risk stage)
- Break `page.tsx` (3,854 lines) into feature modules: session wizard, target manager/designer, camera/pipeline controls, review queue, roster/lane flows. Introduce the shell from Stage 2 around them.
- Adopt primitives everywhere in rewritten surfaces (dialog, select, table, form, tabs).
- Delete dead code while rewriting (see API-INVENTORY §6): `CameraFeed.tsx`, unused mock imports/props, unreachable branches.
- Exit criteria: functional parity per role (technician/instructor/shooter/developer) checked against the current build.

### Stage 4 — Data layer & state hygiene
- Single typed API client module (base = the existing `lib/auth.ts` pattern) with endpoint constants generated from API-INVENTORY.md; remove divergent alias usage.
- Remove hardcoded fallback data from profiles/analytics; replace with explicit empty/error states (no fabricated metrics).
- Duplicate-submission guards + optimistic-update rules for shots/review actions; evaluate TanStack Query here.
- Fix the three broken contracts **in the UI**: stop calling or re-point the shadowed `/sessions/active` if P1 has not shipped; surface failures instead of silent console logs.

### Stage 5 — Tables, analytics & review
- Rework `ShotTable`, `StatsPanel`, review queue, `UnitAnalyticsView`, `ShooterProfileView` (filters, sorting, bulk actions) on ReUI/shadcn patterns.
- Charts decision goes live here (real data only).
- Export/import flows (CSV, telemetry) get consistent progress/error feedback.

### Stage 6 — Motion & interaction feedback
- Motion-based page/section transitions, skeletons, optimistic states, shot-capture and calibration feedback, measurement interactions.
- `prefers-reduced-motion` honoured; motion budgets defined (e.g. ≤ 200 ms UI micro, ≤ 400 ms layout), consistent easing tokens.

### Stage 7 — Responsive & accessibility
- Full mobile/tablet layouts for all roles (the current dashboards have ad-hoc mobile variants).
- Focus management, keyboard navigation, ARIA for custom canvas interactions, contrast verification in both themes, target sizes.
- Automated a11y checks in CI (component-level) once component tests exist.

### Stage 8 — Verification & hardening
- Expand Vitest coverage around rewritten modules (session wizard, review queue, camera controls, pairing).
- Cache/CI the `npm run lint` budget; production builds must stay green.
- Final regression pass against backend contracts (this document set is the checklist).

## 4. Risks & constraints to carry through every stage

1. **Backend is the source of truth** — the UI must not depend on client-side role state for authorization, and must not invent endpoints. All future UI work reads from API-INVENTORY.md, updated whenever a route changes.
2. **Single-process realtime** — the WS registry requires one uvicorn worker; the frontend keeps one socket per active session with bounded reconnect (current pattern is sound; preserve it).
3. **Offline LAN operation** — no runtime CDNs (fonts already self-hosted; keep components npm-installed/copy-in).
4. **Windows-first dev environment** — launcher writes `frontend/.env`; avoid tooling that assumes macOS/Linux paths.
5. **The monolith is the risk, not the pixels** — Stage 3 (decomposition) carries the highest regression risk; it needs the functional parity checklist and staged merges.
6. **Mock data must not survive the rewrite** — fabricated fallbacks are a correctness issue for a scoring instrument.
7. **Never weaken auth/PII protections** — security changes (P4) are opt-in, reviewed, and tested (existing suites for auth/mobile are the safety net once pytest tooling is restored).

## 5. Stage 1 objective (precise)

**Stage 1 — Foundations & Guardrails.** Deliver, without altering any existing page's behavior or the backend contracts (beyond the three prerequisite fixes P1–P3 with regression tests):

1. A `src/components/ui/` base layer built on shadcn/ui, wired to the existing TARIS tokens in `globals.css` (Tailwind 4 compatible, dark + light parity), containing at minimum: Button, Input, Label, Select, Dialog, Sheet, Tabs, Badge, Table, Skeleton, Tooltip, DropdownMenu.
2. Motion and Sonner installed and demonstrated behind the existing UI (toast integration replacing ad-hoc alerts where one already fires; no redesign yet).
3. App-router `error.tsx` + `loading.tsx` + a React error boundary for the dashboard tree.
4. A documented lint/test budget for new code and a green `npm run build` + `npm test`.
5. The three prerequisite backend fixes merged with tests: P1 route-ordering fix (+ regression test for `GET /api/v1/sessions/active`), P2 mobile manual-login reconciliation (coordinate with mobile), P3 pipeline upload filename sanitisation.

**Do not** begin Stage 2 (shell/login redesign) until Stage 1 exit criteria are met.

---

## 6. Stage 1 execution log — 2026-10-16 (authorized scope: frontend-only)

The authorized Stage 1 narrowed the scope planned in §5: **no backend changes were permitted** and the detection/scoring/camera core is inviolable. P1–P3 were therefore handled as documented defect dispositions rather than code fixes; item 5 of §5 remains open as backend work for a separately authorized change. All items below were executed and verified in `D:\CXR-AIM-2` at `ade6f1ba` with the pre-existing `start_platform.py` modification preserved (blob hash `6714c926…`, diff hash `263a1b04…` — both unchanged at stage end).

### 6.1 Defect dispositions (documented, verified in Stage 0)

| Defect | Disposition in Stage 1 |
|---|---|
| **P1** — `GET /api/v1/sessions/active` shadowed by `{session_id}` (404) | **Frontend-only mitigation implemented.** New `frontend/src/lib/activeSession.ts` reads the same `status == "active"` data through the verified `GET /api/v1/sessions/active/all` endpoint; all three call sites in `src/app/page.tsx` rewired (session bootstrap, dashboard refresh, post-start confirmation — the last now prefers the just-started session id). Failure-vs-empty semantics preserved; the shadowed path is no longer fetched anywhere. Backend route order (`backend/app/main.py:738-748`) untouched — the backend fix remains recommended. |
| **P2** — `POST /api/v1/mobile/auth/manual-login` missing (called by Android `PilssApi.kt:68`) | **Blocked & documented.** Contract implications recorded; backend router and Android app unchanged per stage rules. Decision (add the route vs. remove the client call) still needs a mobile-coordinated stage. |
| **P3** — `pipeline.upload` filename sanitisation; unauthenticated pipeline router | **Blocked & documented.** Recorded in PROTECTED-CORE.md §4; pipeline code intentionally untouched (PROTECTED CORE). Requires a dedicated authorized security change. |
| **P4** — LAN API largely unauthenticated | Backlog (see API-INVENTORY.md §4); explicitly out of scope. |

### 6.2 Delivered foundation (frontend-only)

- **UI primitives** under `frontend/src/components/ui/`: Button, Input, Label, Card, Dialog, Badge, Skeleton, Alert. Built directly on the existing TARIS token utilities (no forked palette, no shadcn CSS-variable bridge to maintain); `cn()` helper (`src/lib/utils.ts`, clsx + tailwind-merge); `cva` variants where they add value. Dialog is Radix `@radix-ui/react-dialog` (focus trap/Escape/aria) with TARIS styling.
- **Motion** (`motion` 14.3.0): `FadeIn` (entrance) + `Pressable` (tap feedback) + motion tokens in `src/components/motion/`. `useReducedMotion` disables JS motion; Dialog overlay/panel transitions use namespaced CSS keyframes (`animate-overlay-*`, `animate-dialog-*`) that are disabled under `@media (prefers-reduced-motion: reduce)`. **No detection/scoring/camera/streaming surface is animated.** Deliberate decision: the previously-undefined `animate-fade-in` / `animate-in` utility names seen in existing markup were NOT defined, so no existing page's appearance changes.
- **Sonner** (`sonner` 2.0.8): `Toaster` host mounted in `src/app/layout.tsx`; theme bridged to the `.light` class through the existing `pilss-theme-change` event (`useSyncExternalStore` — no second theme store). `src/lib/notify.ts` is the single notification API (success / error / warning / info / loading + `resolve` for real outcomes); documented contract: **a notification always reflects the real result of an operation, never a button press**. Existing `alert()` calls and `ToastHost` usage were deliberately NOT mass-replaced this stage (per instructions).
- **Boundaries**: `src/app/error.tsx` (route errors), `src/app/loading.tsx` (Skeleton-based pending frame), `src/app/global-error.tsx` (root-layout failures). Reusable `ErrorBoundary` (`src/components/error-boundary.tsx`) wraps the dashboard subtree in `page.tsx` (opened after `</header>`, closed before `ToastHost`, which stays outside so toasts survive subtree failures). All boundaries render generic messages only — stacks/details go to the developer console, and errors are never converted into fake successes.
- **CSS**: `globals.css` received an **additive-only** block (4 keyframes + 4 namespaced animation utilities + reduced-motion guard + Sonner icon tints). No existing token, rule, or utility was redefined.
- **New dependencies** (all verified React 19 / Next 16 compatible; frontend-only): `clsx`, `tailwind-merge`, `class-variance-authority`, `@radix-ui/react-slot`, `@radix-ui/react-dialog`, `@radix-ui/react-label`, `motion`, `sonner`. No existing dependency changed version.

### 6.3 Quality gates after Stage 1 (details in TEST-BASELINE.md §5)

- `npm test`: **17 files / 67 tests pass** (baseline 5/20; +47 Stage 1 tests). `npx tsc --noEmit`: exit 0. `npm run build`: pass, same route set.
- `npm run lint`: **132 errors / 96 warnings — identical to baseline**; every new/changed file scores 0/0, and a reconstructed-original lint of `page.tsx` proved per-rule identity (0 introduced, 0 resolved). No lint config weakened; no `eslint-disable` added.
- Backend: untouched; safe unittest subset re-ran 20/20 pass; no file under `backend/data`, `backend/uploads`, `backend/debug` was written during the stage.
- Repository: nothing staged, nothing committed, branch `main` at `ade6f1ba`; working tree contains only this stage's frontend changes, this docs set, and the pre-existing `start_platform.py` modification.

### 6.4 Deferred to later stages (unchanged from §3)

- `alert()`/modal replacements beyond the new primitives and shell/login redesign → Stage 2.
- Dashboard decomposition (including `CameraFeed.tsx` deletion and the remaining `no-explicit-any` cleanup in rewritten files) → Stage 3.
- API client consolidation, empty/error states replacing mock fallbacks, duplicate-submission guards → Stage 4.
- Tables/analytics/review rework → Stage 5; broader motion → Stage 6; responsive & a11y → Stage 7; hardening → Stage 8.

---

## 7. Stage 2 execution log — 2026-10-17 (authorized scope: login, signup, application shell & navigation)

The authorized Stage 2 covered: (1) the sign-in surface, (2) the access-request surface, (3) the application shell and navigation, with (4) role behavior preserved, (5) theme/typography/responsiveness, (6) motion/interaction, (7) integration protection, (8) testing, (9) visual quality review, (10) docs + final verification. Dashboard module redesigns were **explicitly out of scope** — `page.tsx` was not decomposed: the new shell was built **around the existing working content**. Executed in `D:\CXR-AIM-2` at `ade6f1ba` (branch `main`), with the pre-existing `start_platform.py` modification preserved (blob `6714c926…`, numstat 313/106 — unchanged at stage end).

### 7.1 Delivered — authentication surfaces

- **`src/components/auth/auth-layout.tsx`** (new): shared two-panel frame for `/login` + `/signup` — real logo/capability panel on desktop (decorative grid + primary-glow layers are `aria-hidden` and pointer-transparent), compact brand lockup above the form on mobile. Pure TARIS token utilities, so dark/light parity is inherited from `globals.css`.
- **`/login`** (rewritten): same contract — `login()` → `POST /auth/login` (cookie session) → `setAuth` → redirect home; password visibility toggle; submit button reflects the true in-flight request and is double-submit guarded (`submittingRef`); already-authenticated visitors are redirected. Failure reporting is now differentiated and safe: **401 = rejected credential** (backend's non-sensitive message, never "session expired"), **network failure = "Could not reach the TARIS workstation."**, **422** flattened to a readable sentence.
- **`/signup`** (rewritten): same contract — same payload (`username`, `password`, optional `full_name`, `requested_role` ∈ shooter/instructor/technician), same approval-before-sign-in workflow, success message unchanged; duplicate/refused requests surface the backend's deliberately generic 409 detail (no account enumeration). Client checks mirror `SignupRequest` exactly via the **pre-existing, tested** `validateUsername`/`validatePassword` helpers — they never replace the server checks.
- **`src/lib/apiError.ts`**: added `loginFailureMessage` (401-on-login mapping; everything else identical to `apiErrorMessage`). **`src/lib/auth.ts`**: `login`/`signup` now catch transport failures and map HTTP failures through the tested helpers — return shapes unchanged; `apiFetch`/`fetchMe` and every other endpoint untouched.

### 7.2 Delivered — application shell & navigation (wrapping existing content)

- **`src/components/shell/app-shell-header.tsx`** (new): brand + version + tagline, real `ConnectionStatus`, existing refresh action, theme cycle button, account area, operations menu, session context bar. **The hardcoded "RANGE ACTIVE" chip was removed** — the shell must not fabricate operational status; the live backend-derived `ConnectionStatus` is the honest indicator. No auth affordance renders until `authInitialized` (no unauthenticated flash).
- **`user-menu.tsx`** (new): real signed-in identity (username + account role), developer-only workspace-view switcher (same semantics and order as before), sign-out through the existing handler.
- **`operations-menu.tsx`** (new): every action the previous header menu offered, same role gating — unsigned-in workspace-view picker (technician/instructor/shooter) + sign-in link; technician AI-verifier toggle (reflects real backend state) + create/manage target + unit CSV import; technician/instructor session actions (new session always, close session only while a session is live). No dead trigger is rendered for authenticated shooter/developer views.
- **`session-context-bar.tsx`** (new): always-visible operational context — live session name + short id + unit when attached, honest "No active session" when idle, and the shooter/target profile selector (previously buried in the header menu) feeding the same `activeShooterCandidate` state, for shooter/instructor views.
- **`instructor-workspace-nav.tsx`** (new): the two instructor views as an accessible segmented control (`role="tablist"`, arrow-key support) with the real pending-review count badge and the preserved End Session action; the caller keeps the original role-reset (`setActiveShooterCandidate(null)` when returning to Shooter Details).
- **`page.tsx` surgery (structure only)**: the old header block (387 lines, formerly L2043–2429) replaced with `<AppShellHeader …/>` and the old instructor sub-navigation (53 lines) with `<InstructorWorkspaceNav/>`; the now-unused `menuOpen` state and 11 orphaned imports removed (ConnectionStatus, RefreshButton, PlusCircle, Upload, Menu, Sun, Moon, Monitor, LogOut, Shield, UserCircle); two small handlers (`openCreateSession`, `openManageTargets`) added preserving the **exact original sequence** (refresh targets from server, then open the modal). CRLF preserved.
- **Menus on Radix** (`@radix-ui/react-dropdown-menu@^2.2.1`, the only new dependency): keyboard navigation, Escape/outside-click dismissal, focus return — instead of a hand-rolled dropdown. No other dependency changed.
- **Motion**: `FadeIn` used on the auth card and instructor nav; menu open/close uses namespaced keyframes (`--animate-menu-in/out`) added **additively** to `globals.css` with the reduced-motion guard extended. **No motion was added inside detection/scoring/camera/streaming content.** Sonner remains the only toast system (no `notify` call was added that could announce anything before a real outcome).

### 7.3 Quality gates after Stage 2 (details in TEST-BASELINE.md §6)

- `npm test`: **25 files / 106 tests pass** (67 → 106; +8 files / +39 tests, all listed in TEST-BASELINE §6.2). `npx tsc --noEmit`: exit 0. `npm run build`: pass, **same 5 routes** (`/`, `/_not-found`, `/app-config`, `/login`, `/signup`).
- `npm run lint`: **132 errors / 95 warnings** (baseline 132 / 96 — one fewer warning because the extracted header's logo now uses `next/image`, removing one pre-existing `no-img-element`; the `page.tsx` message set was diffed against the pre-change baseline and is identical modulo line shifts: **0 introduced, 0 resolved besides that warning**). Every new/changed Stage 2 file scores 0/0. The 132 errors remain the grandfathered pre-existing debt.
- Backend, detection/scoring core, `start_platform.py`, and all pre-existing tests untouched; nothing staged, nothing committed.

### 7.4 Visual verification (Edge headless via CDP, real browser — backend deliberately NOT started)

9 screenshots captured at desktop (1440×900) and mobile (390×844@2x) in dark and light, against `npm run dev`:

| Scenario | Result |
|---|---|
| `/login` dark + light desktop, dark mobile | Brand panel, form card, token parity; 0 console errors |
| `/signup` light desktop | Same design language; help text; 0 console errors |
| `/login` with backend down → submit real attempt | Destructive alert "Sign-in failed / Could not reach the TARIS workstation." — honest failure state verified in-browser |
| `/` unsigned-in, dark desktop + light mobile | Shell renders (status, sign-in chip, operations menu, context bar, instructor nav) around the untouched existing content |
| `/` operations menu opened by real mouse events | Radix menu renders the workspace-view picker with checked state — verified interactively |
| `/app-config` (light) | Route renders; session-gated page stays on "CHECKING SESSION…" with the backend down (pre-existing offline behavior — see §7.5) |

Console audit: login/signup surfaces produced **0** errors/warnings; the dashboard produced only the pre-existing "Failed to fetch" console errors from existing data effects (7), expected with no backend. No React/hydration exceptions anywhere.

**Not visually verifiable in this environment** (documented, not claimed): the *authenticated* shell states (account menu open, developer view switcher, signed-in header) and live QR pairing/device flow require a running backend with credentials — the backend was intentionally not started (it writes to `backend/data` on import/boot). These states are covered by component tests (§7.3) instead.

### 7.5 Defects found / carried (documented, NOT fixed in this stage)

| Item | Status |
|---|---|
| `/app-config` uses `bg-[var(--accent)]` (2 buttons) and `--accent` is undefined in `globals.css` → transparent button background | **Pre-existing; documented.** Route kept conservative per scope. Fix belongs to a small QA/Stage 3 pass. |
| `/app-config` with an unreachable backend stays on "CHECKING SESSION…" and logs an unhandled `apiFetch` rejection (`fetchMe`) | **Pre-existing; documented.** Deserves a graceful offline state in a later stage (small, isolated). |
| Dashboard offline logs "Failed to fetch" console errors (pre-existing effects) | Pre-existing; evidence only. |
| **P2** mobile manual-login (404) / **P3** pipeline upload sanitisation + unauthenticated router | Unchanged — still blocked on a separately authorized backend/security stage (see §6.1). |
| `/app-config` is not linked from anywhere in the UI | Pre-existing IA observation; unchanged. |

### 7.6 Protection confirmation

- No file under `backend/`, no detection/scoring/camera module, and no `start_platform.py` content was touched: `start_platform.py` blob `6714c926…` + numstat `313/106` re-verified at stage end.
- Auth endpoints, payloads, cookie-session behavior, WebSocket usage, logout/session restoration, role semantics and permission checks are unchanged (frontend presentation only).
- Stage 1 protections intact: the `activeSession.ts` P1 workaround, error/loading boundaries, `notify` contract, UI primitives, and all 67 pre-existing tests pass unchanged.

---

## 8. Stage 3A execution log — 2026-10-17 (authorized scope: fix /app-config QA defects)

Stage 3A fixes the two `/app-config` defects recorded in §7.5 (rows 1–2): the undefined `--accent` token (transparent CTA backgrounds) and the offline session-loading state (stuck "CHECKING SESSION…" + unhandled rejection). Targeted frontend-only changes; **no backend code, no protected detection/scoring/camera code, no API contract change**. Executed at `ade6f1ba` (branch `main`) with the pre-existing `start_platform.py` modification preserved (blob `6714c926…`, numstat 313/106).

### 8.1 A1 — undefined accent token (resolved)

- **Investigation:** `bg-[var(--accent)]` appeared in exactly two places repository-wide — the `/app-config` "Sign In" link and its expired-state "Generate New QR" button — while `--accent` is defined nowhere; both controls rendered with a transparent background.
- **Decision (no shared alias needed):** both controls are primary actions, and the design system already provides the exact semantic token — `--primary` (`bg-primary`), applied by the shared `Button` primitive's default variant as `bg-primary text-white hover:bg-primary-hover active:bg-primary-active`. The global `.bg-primary` white-text rules guarantee contrast in both themes, and the global `:focus-visible` outline supplies the focus state. No new palette, no change to the theme system.
- **Fix:** both buttons now use the Button-primitive token classes (primary + hover + active + `transition-colors`). Verified computed styles in-browser: light `rgb(0, 51, 102)` / dark `rgb(224, 133, 96)` with white text, hover dark `rgb(234, 160, 128)`, keyboard-focus outline 2px solid token colour + 2px offset.

### 8.2 A2 — offline session-loading state (resolved)

- **Defect:** a rejected `fetchMe()` (workstation unreachable) left `authChecked === false` forever → the page was stuck on "Checking session…" and the async IIFE produced an unhandled promise rejection. A transport failure during QR generation had the same shape ("Generating pairing code…" forever + unhandled rejection).
- **Fix — explicit session state machine** (`checking | signed-in | signed-out | offline`):
  - `checking` — lookup in flight (initial state; also shown while Retry runs);
  - `signed-in` — a real `/auth/me` answer with a user → the unchanged QR flow;
  - `signed-out` — a real non-ok/empty answer → the unchanged sign-in panel;
  - `offline` — transport failure → honest retry panel: "Could not reach the TARIS workstation." (the tested `apiErrorMessage(0, …)` string) + a concise hint + **Retry**. The stored auth state is deliberately left untouched — a network failure is never presented as "signed out", and no session or pairing result is fabricated.
- **No unhandled rejections:** the session lookup runs through a module-level `lookupSession()` helper that never throws (failures are values); `generateQr()` now catches transport failures and maps them onto the same tested message (HTTP-error message handling unchanged).
- **Stale-response protection:** monotonic request-id guards on both the session and QR flows; a cleanup effect invalidates both counters on unmount — a late, superseded, or post-unmount answer can never overwrite newer state. Retry re-enters `checking` and resolves through a real request, so its feedback reflects the actual request.
- **QR behavior preserved when the backend is available:** the first QR is still auto-generated exactly once a session is confirmed (now kicked from the post-`await` continuation of the initial lookup); countdown, workstation host:port, protocol version, expired-state and Try-Again flows render from real payload fields exactly as before.
- **Structure note:** the initial-lookup effect only mutates state after its await boundary — which also resolves the file's one pre-existing `react-hooks/set-state-in-effect` grandfathered error (see §8.3). No `eslint-disable`, no rule weakened.

### 8.3 Quality gates after Stage 3A (details in TEST-BASELINE.md §7)

- `npm test`: **26 files / 115 tests pass** (25/106 → +1 file / +9 tests; every prior test still passes). `npx tsc --noEmit`: exit 0.
- `npm run lint`: **131 errors / 95 warnings** — one error *fewer* than the 132/95 baseline: the page's pre-existing `react-hooks/set-state-in-effect` error is eliminated by the restructuring above (reproduced first on a pristine lint of the file's HEAD revision, confirming exactly that 1 pre-existing instance). `src/app/page.tsx` re-verified invariant **49 errors / 34 warnings**; every Stage 3A file scores 0/0. No lint config changed, no `eslint-disable` added.
- `npm run build`: pass, **same 5 routes** (`/`, `/_not-found`, `/app-config`, `/login`, `/signup`, static).
- Backend untouched; nothing staged, nothing committed.

### 8.4 A4 — browser verification (Edge headless via CDP; real browser, backend deliberately not started)

8 scenarios / 11 screenshots at desktop 1440×900 and mobile 390×844, dark and light (artifacts in `%TEMP%\opencode\shots3a`, not committed):

| Scenario | Result |
|---|---|
| `/app-config` offline, dark desktop (real backend down) | Offline retry panel — **not** stuck on "Checking session…", **no** false "signed out", Retry present; 0 console problems (no unhandled rejection) |
| Retry pressed with real mouse events (backend still down) | Re-enters `checking`, then returns to the offline panel from the real failed request; 0 console problems |
| `/app-config` offline, light mobile (390×844) | Panel renders correctly at mobile width; 0 console problems |
| Signed-out light desktop (+ keyboard Tab) | Sign In button `rgb(0, 51, 102)` bg, white text; `:focus-visible` outline 2px solid `rgb(0, 51, 102)`, offset 2px; exactly one real `GET /auth/me` |
| Signed-out dark desktop | Sign In button `rgb(224, 133, 96)` (dark primary), white text |
| Signed-in QR dark desktop (tooling-mocked backend answers) | Real `POST` pairing request issued; QR SVG rendered; `05:00` countdown; `10.0.0.5:8000` / `V3` rows; 0 console problems |
| Signed-in QR light desktop | White QR tile `rgb(255, 255, 255)`; 0 console problems |
| Expired dark desktop (+ hover + Tab) | Button `rgb(224, 133, 96)` → hover `rgb(234, 160, 128)`; keyboard-focus outline 2px solid `rgb(224, 133, 96)`; 0 console problems |
| Expired light desktop | Button `rgb(0, 51, 102)`, white text |

Disclosed honestly: the signed-in / expired states were driven by **tooling-injected fetch answers** (same technique as unit-test mocking — the app code paths, POST method, rendering and state machine are real; the backend answers were not). **Live-backend authenticated pairing remains blocked**: no credentials exist in this environment and the backend was intentionally not started (it writes to `backend/data` on boot). The offline scenarios ran against the real backend-down condition.

### 8.5 A5 exit gate

A1 ✓ implemented and visually verified · A2 ✓ implemented, tested and visually verified · tests ✓ · typecheck ✓ · build ✓ · no backend or protected-core file changed ✓ (changed: `src/app/app-config/page.tsx`, new `src/app/app-config/app-config.test.tsx`, docs). **Stage 3A passed → Stage 3B may begin.**

## 9. Stage 3B execution log — 2026-10-17 (authorized scope: safe dashboard modularization — two extractions)

Stage 3B extracts two coherent, self-contained pieces out of `src/app/page.tsx` — the New Session wizard and the Target Management Portal — preserving behavior byte-for-byte wherever the extraction did not mechanically force a change. Frontend-only; **no backend code, no protected detection/scoring/camera code, no API contract change, no coordinate/frame-dimension/WebSocket/scoring-presentation semantics touched**. Executed at `ade6f1ba` (branch `main`) with the pre-existing `start_platform.py` modification preserved (blob `6714c926…`).

### 9.1 Method — mechanical, count-verified extraction

- One script (`%TEMP%\opencode\stage3b_extract.cjs`, not committed) sliced both component regions **verbatim** out of `page.tsx` and applied only count-verified mechanical substitutions (e.g. `{showManageTargetsModal && (` → `{open && (`, `setShowManageTargetsModal(false)` → `onClose()`, wizard-local identifiers → props). No JSX was hand-copied; a pre-splice backup was kept (`%TEMP%\opencode\stage3b-backup\page.tsx.orig`).
- Hard asserts on every anchor/count; on the final page the script asserted: `setShowCreateModal` = 5, `setShowManageTargetsModal` = 3, no wizard-local identifier remains, `activateSessionFromWizard` present, CRLF-only line endings. Result: `page.tsx` 3,490 → 2,548 lines (+142 / −1,448).

### 9.2 Extraction #1 — ManageTargetsModal (`src/components/dashboard/ManageTargetsModal.tsx`, 137 lines)

- Presentational modal; props `{ open, targetDefinitions, onClose, onDeleteTarget }`. The page keeps ownership of the definitions list and the delete request (`handleDeleteTarget` stays in page.tsx). Built-in IDs still render "Protected"/"Built-in" with no delete affordance; custom targets expose the delete title (unchanged); the empty server list shows the unchanged notice; thumbnails still resolve against `BACKEND_URL`.
- `TargetDefinition` moved to the new shared `src/components/dashboard/targetTypes.ts` (`id` now required so `BUILTIN_IDS.has(target.id)` type-checks; the shape mirrors `TargetPreview`'s local interface — that file was not touched).
- **Documented carried warning:** the thumbnail `<img>` keeps its pre-existing `@next/next/no-img-element` warning (same count as before — net-zero repo-wide). `next/image` and `eslint-disable` were both rejected.

### 9.3 Extraction #2 — NewSessionWizard (`src/components/dashboard/NewSessionWizard.tsx`, 1,007 lines)

- The wizard stays **always mounted** and returns the old `{open && (…)}` gate byte-faithfully, so the observed state-persistence across close/reopen is unchanged. Callbacks: `onClose / onLog / onSyncTargets / onShooterStatusChange / onSessionActivated`; the 14 controlled draft props (unit number, date, target type, range, drill type, rounds, caliber) remain page-owned state — the mount-time date default and the (currently unreferenced) `handleCreateSession` still read/write them exactly as before.
- Step flows kept verbatim: step 1 draft POST + personnel load (`/api/sessions`, `/api/v1/units/personnel`), attendance toggle PATCH + optimistic update (now additionally reported through `onShooterStatusChange`), step 3 lane assignment + `/lane-assignments` + `/start` + active-session lookup (Stage 1 workaround via `fetchActiveSessions`); CANCEL/reset semantics byte-identical (step reset, target-count reset, lane-assignment clear, search reset).
- The start-flow page effects moved into `activateSessionFromWizard(session)` in page.tsx as a verbatim block (activate session, clear shots/candidates/URLs, load target definition and shooters, `setStatistics`); the call moved from inside the wizard reset into the callback — same microtask continuation → one batched render → observably identical.
- Pre-existing lint debt inside the moved ranges was resolved in the new file (behavior-neutral): 17 `@typescript-eslint/no-explicit-any` typed via local interfaces and `as` casts, 2 `react/no-unescaped-entities` via `&quot;` (identical DOM), unused catch bindings → `catch {`.

### 9.4 Lint bookkeeping (why total lint went down)

- The icon import line in page.tsx was pruned to the icons the page actually renders (`Trash`). Evidence: 10 of the 15 imported icons (`Play`, `Terminal`, `CircleCheck`, `AlertTriangle`, `Users`, `ShieldAlert`, `Eye`, `Camera`, `Flame`, `ChevronUp`) were **already dead before Stage 3B** (their only occurrence was the import line itself); 4 more (`X`, `ChevronDown`, `Search`, `Check`) became dead with the extraction; all 14 were confirmed zero-usage post-splice and by `tsc`. `TargetPreview`'s page-side import was also removed — after the extraction the wizard is its only consumer and imports its own copy.
- Net effect vs. baseline: **112 errors / 83 warnings** (baseline 131/95). Every remaining message in page.tsx was verified against the Stage 3A baseline message-set — no message was added; the page's remaining messages are pre-existing (17 `any` + 11 `set-state-in-effect` + 2 immutability errors; 17 unused-vars + 3 exhaustive-deps + 1 img warnings). No `eslint-disable`, no rule changed.

### 9.5 Quality gates after Stage 3B (details in TEST-BASELINE.md §8)

- `npm test`: **28 files / 129 tests pass** (26/115 → +2 files / +14 tests; every prior test still passes). `npx tsc --noEmit`: exit 0.
- `npm run lint`: **112 errors / 83 warnings** (−19 / −12); `NewSessionWizard.tsx`, `targetTypes.ts` and both new test files score 0/0; `ManageTargetsModal.tsx` 0/1 (documented carried img).
- `npm run build`: pass — same 5 routes (`/`, `/_not-found`, `/app-config`, `/login`, `/signup`, static). CRLF preserved (2,546 CRLF / 0 lone LF in page.tsx).

### 9.6 Browser verification (Edge headless via CDP; real browser, backend deliberately not started)

4 scenarios / 8 screenshots (desktop 1440×900, dark + light; artifacts in `%TEMP%\opencode\shots3b`, not committed) driving the real operations menu with real mouse events (Radix):

| Scenario | Result |
|---|---|
| Instructor, operations menu (dark) | Menu items exactly `["New session"]` (role gating intact); wizard opens: step-1 heading, unit toggle, all three field labels, 4 selects, CANCEL present; backdrop `oklab(0 0 0 / 0.7)`, panel `rgb(34, 31, 27)` (dark); CANCEL closes (`wizardClosed: true`) |
| Instructor, operations menu (light) | Same state assertions; panel `rgb(255, 255, 255)` — dark/light token parity confirmed |
| Technician, operations menu (dark) | Menu items `["AI VERIFIER: BYPASSED", "Create target", "Manage targets", "Import unit CSV", "New session"]`; portal opens with empty-state notice (mocked empty targets), Close present; backdrop `oklab(0 0 0 / 0.75)`, panel `rgb(34, 31, 27)`; Close closes (`portalClosed: true`) |
| Technician, operations menu (light) | Same state assertions; panel `rgb(255, 255, 255)` |

Disclosed honestly: `/auth/me` and the empty `/api/v1/…` answers were **tooling-injected fetch answers** (same technique as Stage 3A mocks — the app code paths, role gating, menu → state transitions and rendering are real). Every scenario shows exactly the same 4 pre-existing offline console errors (review shots / camera mappings / camera ping / AI-verifier-status mount effects — backend down; identical before the extraction), **no exceptions, no React errors or warnings**. Wizard steps 2–3 require a live backend for the draft POST and were NOT exercised in the browser — they are covered by the new unit tests against the same wire contracts.

### 9.7 Deferred / recorded, not done in 3B

- `CameraFeed.tsx` — verified **unreferenced**: its only two mentions in `src` are inside the file itself, and there is no `next/dynamic`, `React.lazy`, `await import()`, `require()` or string reference anywhere in `src` (the single dynamic import in the repo is a test helper in `UnitAnalyticsView.test.tsx`). Deletion deferred to a future cleanup with explicit sign-off.
- Dead `handleCreateSession` in page.tsx retained (definition only; posts to `/api/v1/sessions`, different from the wizard's `/api/sessions`) — future-cleanup candidate.
- The Target Designer modal remains in page.tsx (out of 3B scope).

### 9.8 Exit gate

Both extractions ✓ implemented, unit-tested (14 new tests) and visually verified · tests ✓ · typecheck ✓ · build ✓ · lint decreased with no new rules/disables ✓ · protected core, backend, `start_platform.py` and API contracts untouched ✓ (changed: `src/app/page.tsx`, 3 new dashboard files, 2 new test files, docs). **Stage 3B passed → Stage 3 complete; STOP as instructed (Stage 4 not begun).**

---

## 10. Stage 4 — Role-based product requirements audit (discovery-only) — 2026-10-17

**Authorization and scope.** The owner redirected Stage 4: instead of the previously-proposed interaction-audit /
notification-migration stage (never begun — zero files were ever changed during its reconnaissance and no
`INTERACTION-AUDIT.md` exists), Stage 4 is a **role-based product requirements audit**: map twelve product
requirements (R1–R12 — target-type management, administrator workstation-only access, unit/session permissions,
role hotbars, review-shot crops, temporary image policy, camera access/bandwidth, unit editor, resource capacity,
shooter/technician/instructor experiences) against the actual frontend, backend and Android code, and produce a
docs-only implementation map + roadmap. **Nothing was implemented, redesigned or refactored.** The §3-planned
"Stage 4 — data layer & state hygiene" work remains unstarted; its number moved to "next implementation stage" and
is unaffected. All execution evidence, statuses and clause-by-clause findings live in the five new Stage 4
documents (below); this section is the program-log entry.

**Method.** Read-only source reading at `ade6f1ba` (branch `main`): backend `main.py` route inventory (78 routes) and
key handler bodies, models/schemas/security/roles/config, admin/mobile/auth/pipeline routers, scoring boundary logic;
frontend shell dashboards (Instructor/Technician/Shooter), `page.tsx` wiring (review queue, WebSocket, camera,
lane states), ShotTable, wizard, profile view, admin panel; Android shell/capabilities/API/role homes. Every claim in
the Stage 4 docs carries `file:line` evidence.

**Key findings (details in the documents).**
- The only real authorization in the product is `/admin/*` + mobile device registry (`require_developer`) and auth/WS
  routes; sessions, shots, camera, units, targets and analytics endpoints are unauthenticated (R2/R3/R7/R10/R12).
- Mobile login accepts the administrator (developer) role — workstation-only is unenforceable today (R2).
- Review workflow is broken end-to-end: `boundary_status` is computed by scoring then dropped before persistence,
  never serialized, and silently ignored by PATCH; "Approve" is a no-op and "Exclude" re-flags the shot (R5/R12-D).
- Live lane/shooter swaps persist to `localStorage` only while attribution reads server-side `LaneAssignment` rows —
  the exact "mis-wired" defect behind R12-C.
- One global camera service; no multi-camera enumeration, no snapshot-only or per-role streams; camera routes are
  protected surfaces (R7/R11). No capacity model and no SSE exist anywhere (R9/R12-B).

**Deliverables created (all under `docs/frontend-modernization/`).** `PRODUCT-REQUIREMENTS.md` (R1–R12 with acceptance
criteria, dependencies, clarifications C1–C11); `ROLE-CAPABILITY-MATRIX.md` (visibility vs. wiring vs. backend
authorization, web + Android); `RESOURCE-AND-CAMERA-MATRIX.md` (real domain entities, camera endpoint matrix,
storage/lifecycle facts); `REQUIREMENT-GAP-ANALYSIS.md` (per-requirement evidence/status + consolidated defect
register D1–D13); `IMPLEMENTATION-ROADMAP.md` (Stage 4-A frontend-only, 4-B authorized backend/security, 4-C
protected camera/device; R4 hotbar proposal; decision gates DG-1…DG-8).

**Protection confirmation.** No application file was modified; backend, protected core, Android and `start_platform.py`
are byte-identical to the Stage 3B exit state (`start_platform.py` blob `6714c926…` re-verified). Nothing staged,
nothing committed, nothing pushed. Gates re-verified at stage end: `npm test` 28 files / 129 tests pass;
`npx tsc --noEmit` exit 0 (see `TEST-BASELINE.md` §9).

**Exit gate.** **STOP after the audit as instructed.** Implementation begins at the owner's discretion: Stage 4-A can
start on plan approval; Stage 4-B requires explicit written authorization plus the decision gates; Stage 4-C requires
named protected-core authorization.

