# TARIS — Implementation Roadmap for Requirements R1–R12 (Stage 4, proposal)

Date: 2026-10-17 · Branch `main` · HEAD `ade6f1ba98b4` · **Plan only — nothing in this document has been implemented**

Dependency-ordered, split by authority: **4-A frontend-only** (no backend, no protected code), **4-B backend/security**
(requires a separately authorized stage with explicit written approval), **4-C camera/device capabilities** (protected
core + hardware; hardest, last). Every work item names the requirements it advances, the acceptance bar, and its
existing/new test coverage. Statuses and evidence: `REQUIREMENT-GAP-ANALYSIS.md`.

---

## 0. Principles and hard constraints

1. **Protected core is untouchable** (`PROTECTED-CORE.md`): detection (YOLO/OpenCV), scoring
   (`backend/src/scoring/*`), camera pipeline/service, coordinates, and the protected routes. A change *inside* those
   surfaces requires explicit written authorization from the project owner — no stage may assume it.
2. **Review state must not be written into scoring output fields.** Today's review defect tempts a quick fix by
   writing `zone_name = "review_required"`; that column is a scoring product (`zone_scoring.py:166-188`) and
   overloading it corrupts scoring data. The correct fix is a dedicated review field (4-B).
3. **No fabricated data or statuses** (established Stage 2/3 rules): removing existing fakes is in scope for 4-A;
   adding any new one is never allowed.
4. **No navigation-only enforcement.** Role restrictions are server work (4-B); the UI may reflect them, never
   substitute for them.
5. **Kiosk reality check.** Session/camera/shots routes are currently unauthenticated and the web app supports an
   unauthenticated "view role" mode. 4-B authorization will change how signed-out mode behaves; the rollout must
   decide the fate of kiosk session control explicitly (decision gate DG-2).
6. **Nothing gets committed/pushed and `start_platform.py` stays untouched** in any future stage unless the owner
   says otherwise.

---

## A1 (R4) — Proposed role hotbar matrix (web)

Real navigation targets only. Web has four surfaces to draw from: role dashboards (`page.tsx:1850-1990`), the
instructor workspace tabs (`InstructorWorkspaceNav`), the operations menu actions (`operations-menu.tsx`), and the
AdminPanel tabs (`AdminPanel.tsx:32,405-413` — Users / Account Requests / Devices / Audit Logs, with in-panel
pairing QR). Android already ships an equivalent bottom bar (`AuthenticatedShell.kt:149-158`) — the web bar is the
new surface; Android parity work is only the message/labels, not a new control.

| Role | Proposed items (left → right) | Each maps to | Notes |
|---|---|---|---|
| **Administrator** (`developer`) | Admin · Requests · Devices · Audit · Pairing | AdminPanel tabs `users`/`requests`/`devices`/`audit` (`AdminPanel.tsx:405-413`); Pairing = the Devices-tab QR action (`AdminPanel.tsx:668`) | Shown only inside the developer workspace (`page.tsx:1864-1866`) |
| **Technician** | Session · Cameras · Targets · Import · AI Verify | New-session wizard & Close-session (`operations-menu.tsx`, `page.tsx:932`); technician camera panel (`TechnicianDashboard.tsx:114-233`); Manage Targets (`ManageTargetsModal`); unit CSV import (`page.tsx:488`); AI-verifier toggle (`main.py:1416`) | "Session" becomes disabled/label-changes to "Close" while a session is active (never two entry points in one state) |
| **Instructor** | Live · Review · Roster · New Session · End Session | Instructor session tab (`page.tsx:84`); review queue tab (same nav); roster panel (`InstructorDashboard.tsx:591-634`); wizard; close (`page.tsx:932`) | Review badge count may be shown only from real `reviewShots` length — never a fabricated number |
| **Shooter** | Session · Shots · Stats · Profile | Shooter dashboard tabs `shots`/`candidates`/`stats` (`ShooterDashboard.tsx:162-188`); profile/home view (`:75-79`) | When no session exists, Session item routes to the profile home (current behavior) |

Design bar (acceptance criteria, not suggestions): keyboard reachable with visible focus; accessible names
(`aria-label` icons); ≥44×44px targets; no content obscured at 390px width; additive only (no existing control
removed); state reflects real data the surface already has (active session, review count) — disabled states instead
of hidden beacons; rendered per workspace so a view-role kiosk sees only its own role's bar.

---

## Stage 4-A — Frontend-only work (no backend change, no protected code)

Ordered by value; all items are implementable against endpoints that exist today.

| # | Item | Reqs | Scope (files) | Acceptance | Tests |
|---|---|---|---|---|---|
| **A2** | **Kill fabricated data in instructor surfaces**: remove the hardcoded "Last Shot: 9.8 pts" (`InstructorDashboard.tsx:741` → real last-shot value or honest "—"); replace mock roster fallback (`:629`) and review "View on Target" mock candidates (`page.tsx:725`) with real roster data or an explicit empty state | R12-C/D | `InstructorDashboard.tsx`, `page.tsx` | No hardcoded score strings remain; empty states honest | New RTL tests: roster renders real fetch data; empty roster shows message, not mocks |
| **A3** | **Review queue payload hygiene**: stop sending fields the backend ignores (`boundary_status`) *and* fix the optimistic toggle to revert on failure (`ShotTable.tsx:127-146`); wire `fetchReviewShots` errors to a visible state instead of `console.error` only (`page.tsx:672-682`) | R5, R12-D | `ShotTable.tsx`, `page.tsx` | Failed PATCH leaves UI consistent with server; no dead payload fields | New tests: PATCH failure reverts toggle; review fetch error visible |
| **A4** | **Shooter profile honesty**: replace silent `FALLBACK_PROFILES` rendering (`ShooterProfileView.tsx:58-111,141-150`) with an explicit error/empty state while keeping the single-vertical-scroll home layout | R10 | `ShooterProfileView.tsx` | No demo profiles ever render; honest failure state | New tests: 500/network error → error card; success → real data |
| **A5** | **Technician camera list (display-only)**: render every lane→source mapping from `GET /api/v1/camera/mappings` (`main.py:1557-1560`) with states limited to *known mapping* + *unknown/not probed* — no fabricated online/offline per source; probing policy is deferred (C11) | R11 | `TechnicianDashboard.tsx` | List matches stored mappings exactly; unknown is labeled unknown | Tests: mappings fetch → rows; empty → empty state |
| **A6** | **Web hotbar** (A1 matrix) | R4 | new component + shell wiring | A1 design bar fully met | RTL: renders per role, keyboard navigation, no-op when unauth (kiosk shows none or a sign-in CTA — decide in implementation review) |

**Not in 4-A (deliberately):** any scoping/filtering that pretends to enforce (R10 "own history", R12-D review
scoping, R3 unit filtering), any camera probing, any Android change that implies unit filtering it cannot do
(the R10 exact message on Android moves to 4-B with the unit filter — see B2b/B8).

**4-A test gates.** `npm test -- --run` (baseline 28 files/129 tests must remain green plus new tests); `npx tsc --noEmit`
exit 0; lint must not exceed the recorded baseline (112 errors/83 warnings, `TEST-BASELINE.md` §8); production build
exit 0; protected-path assertion: `git diff --name-only` touches no `backend/src/detection|scoring`, no camera
service, no `start_platform.py`; browser smoke via the recorded CDP harness where a flow is affected.

### Stage 4-A implementation record — 2026-10-17 (web, frontend-only)

**Status: implemented and verified. Nothing in Stage 4-B or 4-C was started.** All changes stayed inside `frontend/`
plus this docs set — no backend, detection/scoring, camera, Android, API-contract, auth-semantics, dependency or
`start_platform.py` change (exact gates, counts and file inventory in `TEST-BASELINE.md` §10).

| Item | Status | Notes (deviations recorded honestly) |
|---|---|---|
| **A2** fabricated instructor data | **Done** | "Last Shot: 9.8 pts" removed — the roster cell now shows the real last shot from the session store only when the shot carries a real `shooter_id`, otherwise "—". The mock roster fallback (`getUnitCandidates`) is deleted; the roster is exactly the unit-shooters response, with distinct empty ("No shooters are assigned to this session's unit.") and failure ("Could not load shooters for unit …") states. "View on Target" no longer invents candidates ("Shooter Alpha"/"Shooter Review"): it selects the first real roster shooter, or opens the live view without a monitored shooter. Additionally discovered and removed while implementing the same requirement: the `DEMO001` identity fallback in `ShooterDashboard.tsx` (now an honest "No Shooter Selected" state). |
| **A3** review queue payload hygiene | **Done within the verified contract** | Approve sends only `PATCH /api/v1/shots/{id}` with `{"is_valid": true}` — the one transition the backend actually persists. `boundary_status` payloads are gone. The outcome is verified by re-reading the review queue afterwards: removed = success; "still listed" = reported as info (never a false success); failure = visible error toast + log, no state left claiming success. Per-shot pending guards block duplicate submissions. Queue-fetch failures are a visible state with Retry. **Exclude is rendered disabled** with an explanatory title and header hint: with today's backend filter, excluding cannot remove the shot from the queue (D3), so it cannot honestly succeed — its semantics are a B2c/DG-2 decision, deliberately deferred. The shooter "mark for review" control in `ShotTable` is likewise visibly unavailable (D4/C7). |
| **A4** shooter profile honesty | **Done** | `FALLBACK_PROFILES`/`getFallbackProfile` deleted. Failures render the real failure distinguished by cause (not-found / unauthorized / offline / server) with Retry + Back to Roster. Radar and trend charts render only real server series, with honest empty states otherwise; the hardcoded demo radar/trend defaults, "top 10%", "Last session: 2 days ago · Avg 3.1 sessions/week" and "Feb"/"Jul (latest)" copy are removed. The single-vertical-scroll home layout is unchanged. |
| **A5** technician camera list (display-only) | **Done (display-only)** | New `CameraMappingList` renders the stored lane→source mappings with exactly two states — known mapping + "not configured / not probed" — and never a per-camera online/offline claim. Request failure is a distinct third state ("could not load"). Probing/probing policy remains deferred (DG-8/C11). |
| **A6** web hotbar | **Done** | New `role-hotbar.tsx`: fixed bottom bar, `env(safe-area-inset-bottom)` padding, z-40 (below modals), ≥52px targets, keyboard-focusable with a visible focus ring, `aria-current` active-route indication, `aria-pressed` for the AI-verify toggle, real pending-review badge count only when > 0, and a matching content spacer so nothing is covered. **Implementation-review decision (per the A6 note): signed-out/kiosk renders no bar** — the bar mounts only when auth is initialized, the session is authenticated and a role is established (fail closed); developers may preview any workspace role, every other account's view role must equal its real role. Android hotbar untouched. |

**Recorded deviations from the A1 matrix (intentional; every item still maps to a real destination):** the developer
item 1 is labeled "Users" (matrix says "Admin" — the panel tab is Users); the shooter stats item is labeled "Metrics"
(the real tab label; matrix says "Stats"); the technician "Session" item morphs to "Close" while a session is active
per the A1 note (single session entry point per state — never both); **Pairing** is a link to the real `/app-config`
route instead of the in-panel Devices-tab modal (the dedicated route is the canonical web pairing surface built in
Stage 3A; the in-panel QR remains available on the Devices tab). **DG-1/DG-2 status:** labels use the matrix's working
assumption (administrator = developer) pending DG-1 confirmation; per DG-2, A3 landed with verified payloads only —
the review-semantics redesign (B2c) remains blocked and no unpersisted field is ever sent.

**Explicitly still open (not marked complete):** D3 exclude semantics and D4 review-state persistence (B2c / DG-2);
review-queue scoping (R12-D); live-backend verification (no credentials; backend intentionally not started); Android
surfaces. Stage 4-B and 4-C remain not-started until their decision gates are answered and explicit written
authorization is given.

---

## Stage 4-B — Backend & authorization (requires explicit written authorization)

Grouped so each item can be authorized independently. None may be started on the strength of this document alone.

| # | Item | Reqs | Essence | Blocked defects |
|---|---|---|---|---|
| **B1** | **Mobile administrator restriction** | R2 | Role gate on `POST /api/v1/mobile/auth/login` (`mobile.py:351`); policy for existing paired admin devices (revoke vs refuse-at-auth); Android removes DEVICES/AUDIT for developer only if policy keeps workstation-only; align the phantom `manual-login` contract while in this surface (`PilssApi.kt:68-71` vs `mobile.py`) | D10, D11 |
| **B2a** | **Route-order fix** | R10, R12-A | Declare `/api/v1/sessions/active` and `/active/all` before `/sessions/{session_id}` (`main.py:738-763`) so the existing `unit_number` filter is reachable; retire the `lib/activeSession.ts` workaround in a later frontend pass | D9 |
| **B2b** | **Session authorization + unit filter** | R3, R10, R12-A | Authenticate + authorize start/close/create (technician any unit; instructor assigned units once B3 assigns them); unit-scoped active-session queries; migrate the Android "first session" behavior to the filtered call; apply the exact message "No active session for your unit" once filtering is real | R3 core, Android text |
| **B2c** | **Review semantics + scoping** | R5, R12-D | Decide C7: dedicated review field (recommended) vs documented convention; authenticate + unit-scope `GET /shots/review`; make approve/exclude have well-defined server effects; persist the boundary verdicts already computed by scoring **into the new field** (never `zone_name`) | D2, D3, D4 |
| **B3** | **Unit & instructor assignment model/editor** | R3, R8 | Persisted instructor→unit assignments + admin-only endpoints (add/remove shooter, assign units) with audit; UI editor per R8 acceptance criteria | R8 core |
| **B4** | **Review crop / capture↔shot linkage** | R5 | Store crops or link `Image` captures to `SessionPoint` (new column) plus a dataset-facing read path. Preferred design: derive crops on demand from persisted full frames + stored coordinates — **no changes inside detection endpoints**; if linkage must be written by `/shots/detect` or `/camera/fire`, treat as protected-adjacent and require named authorization | R5 core |
| **B5** | **Image lifecycle policy** | R6 | Admin-controlled retention (default temporary) with safe-deletion rules that never touch review/evidence images; scheduled job + observability | R6 core |
| **B6** | **Capacity model** | R9 | After C5: persisted configured maxima + allocated counts per confirmed resource; enforcement in session setup | R9 core |
| **B7** | **Target route authorization + package decision** | R1 | Role-gate `/api/v1/targets*`; implement the confirmed package/format (C2/C3); administrator access to the designer | R1 core |
| **B8** | **Live assignment persistence** | R12-C | Frontend calls the existing lane-assignment endpoint on live swap **and** the endpoint returns/updates safely mid-session (replace-all semantics at `main.py:2441` must be reviewed for live swaps); store per-lane drill/round state if required by the product | D1 |

**4-B test gates.** Backend: pytest suites for auth/mobile/admin (new tests per item; environment must be restored —
`pytest` absent today); contract probes for changed endpoints; migration checks for new columns/models; regression
pass of the 4-A frontend suite; protected-path assertion as above. Every security item (B1, B2b, B2c, B7) requires
the owner to sign off on the enforcement point and its error semantics before implementation.

---

## Stage 4-C — Camera/device capabilities (protected; last)

| # | Item | Reqs | Notes |
|---|---|---|---|
| **C1** | Camera endpoint authentication & role gating (feed/stream/controls) | R7, R11 | Modifies protected routes (`main.py:1523-2049`) → named written authorization; must not touch capture logic itself |
| **C2** | Multi-camera enumeration/status policy and endpoint | R11, R9 | Single `camera_service` cannot report per-camera truth; requires architectural decision (probe service vs registry) — C11 |
| **C3** | Snapshot-only / low-resolution viewer mode | R7 | Only if actually deliverable (device/server side); never claim low-res that does not exist; capture-resolution changes affect detection input — protected |
| **C4** | Android technician camera monitor parity | R11 | Consumes whatever C1/C2 produce; no standalone invention |

**4-C test gates.** Device-in-the-loop verification is mandatory (no simulated statuses), protected-core diff review
by the owner, and an explicit rollback plan for camera behavior.

---

## Decision gates (from `PRODUCT-REQUIREMENTS.md` clarifications)

| Gate | Clarification | Blocks | Needed by |
|---|---|---|---|
| DG-1 | C1 (administrator = developer) | R2/R4/R8 labels and endpoints | before 4-B (B1) and before 4-A hotbar labels (A1/A6) |
| DG-2 | C7 (review semantics) + kiosk fate (Principle 5) | B2c, B8, 4-A A3 payload design | before 4-B; A3 lands after it |
| DG-3 | C9/C10 (shooter identity + exact message surfaces) | B2b, Android text | before 4-B |
| DG-4 | C4/C5 (unit model, resource list) | B3, B6 | before 4-B |
| DG-5 | C2/C3 (target package format) | B7 | before 4-B |
| DG-6 | C6 (lifecycle semantics) | B5 | before 4-B |
| DG-7 | C8 (WS accepted for realtime) | R12-B implementation choice | before any realtime UI work |
| DG-8 | C11 (camera status scope) | A5 probing, C2 | before A5 upgrade / 4-C |

**Stage 4-E update — recorded decisions (2026-10-17).** The product owner has supplied decisions **for discussion** on
all eight gates above; the exact records, the still-outstanding owner decisions, and the Stage 4-B authorization
checklist are in `DECISION-GATE-REVIEW.md` §10–§12 (Stage 4-C status in §13). Status of every supplied decision:
**Owner decision supplied for discussion — formal gate closure and implementation authorization remain separate.**
The gate rows above are preserved as the Stage 4-D register; a supplied decision is not formal gate closure, does not
satisfy the named sign-offs (B1, B2b, B2c, B7), and does not authorize Stage 4-B or Stage 4-C work.

**Stage 4-F update — authorization readiness review (2026-10-17).** A Stage 4-B readiness assessment derived from
this roadmap, the requirements, the gap analysis and `PROTECTED-CORE.md` is recorded in
`STAGE-4F-READINESS-REVIEW.md` (gate readiness, blocker matrix, decisions-vs-design separation, and a proposed
minimal implementation sequence). It closes no gate, grants no authorization, and leaves the §12 checklist and
every Stage 4-C restriction unchanged.

**Stage 4-G update — protected-file conflict resolution (2026-10-17).** A file-by-file analysis of the proposed
Stage 4-B work against the protected-core rules is recorded in `STAGE-4G-PROTECTED-FILE-CONFLICTS.md` (conflict
matrix, alternative boundaries, authorization boundary register, and a revised scope proposal with one candidate
frontend-only item). It is an analysis deliverable only: it relaxes no restriction, grants no authorization, closes
no gate, and all existing protected-file restrictions and authorization gates remain in force.

---

## Recommended execution order

1. **Now, after this audit's approval:** Stage 4-A (A2 → A4 → A3 → A5 → A6 in that order — honesty fixes before new
   surfaces; hotbar last because it should link to surfaces that no longer lie). No backend or protected file is
   touched.
2. **After explicit authorization + decision gates DG-1..DG-6:** Stage 4-B in the order B2a → B1 → B2b → B2c → B8 → B3
   → B4 → B5 → B6 → B7 (infrastructure and security first, models second, features last).
3. **Last, with named protected-core authorization:** Stage 4-C.

**Status update (2026-10-17):** Stage 4-A was implemented and verified (record above; gate numbers in
`TEST-BASELINE.md` §10). Stages 4-B and 4-C remain not-started and stay gated behind the decision gates and explicit
written authorization.

**Explicit do-not list for every future stage until individually authorized:** do not modify `backend/src/detection/*`,
`backend/src/scoring/*`, the camera service/pipeline, `coordinates` handling, protected routes, `start_platform.py`;
do not write review markers into scoring columns; do not "fix" scoping by frontend filtering alone; do not enable
administrator flows on mobile through navigation changes; do not delete images while R5/B4 is unresolved.

Cross-references: `PRODUCT-REQUIREMENTS.md` (criteria), `REQUIREMENT-GAP-ANALYSIS.md` (evidence + defect register),
`ROLE-CAPABILITY-MATRIX.md` (authorization truth), `RESOURCE-AND-CAMERA-MATRIX.md` (camera/storage facts),
`PROTECTED-CORE.md` (protected inventory), `TEST-BASELINE.md` §9–§10 (stage gate numbers),
`DECISION-GATE-REVIEW.md` (gate options and required owner decisions).
