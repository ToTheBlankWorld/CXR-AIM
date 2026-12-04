# TARIS — Requirement Gap Analysis (Stage 4, discovery-only)

Date: 2026-10-17 · Branch `main` · HEAD `ade6f1ba98b4` · **Read-only audit — no application file was changed**

Per-requirement findings for R1–R12. Every claim carries `file:line` evidence gathered by direct source reading at
this HEAD. Status vocabulary matches `PRODUCT-REQUIREMENTS.md`. "Tests" lists what exists *today* that would gate a
future change; where the list is empty, the future stage must add coverage. Baseline for all future stages:
28 test files / 129 tests passing, `tsc --noEmit` exit 0 (re-verified this stage — see `TEST-BASELINE.md` §9).

---

## R1 — Target type management

**Evidence.**
- Two distinct target systems: `TargetDefinition` JSON files in `configs/targets/*.json` (`GET /api/v1/targets`, `main.py:474-497`; creation `main.py:500-657` with base64 preview and AprilTag calibration; deletion `main.py:674`); and TBAS vector blueprints in an **external directory** `settings.BLUEPRINTS_DIR = D:\Gitam\...\Target-Blueprint-Authoring-System\blueprints` (`config.py:73-74`), listed by the legacy pipeline router `GET /pipeline/blueprints` (`pipeline.py:165-186`) and selected per-detect via the `blueprint_id` form field (`main.py:1142`).
- **No package format exists.** Target creation is a JSON body incl. `preview_image_base64`; there is no archive/folder upload, no drag-and-drop, no format validation.
- **No authorization** on any `/api/v1/targets*` route (no `Depends(get_current_user)`/role dependency in any handler).
- Web UI: target actions (Create target / Manage targets) appear **only in the technician operations menu** (`operations-menu.tsx`); the developer/administrator role cannot reach the Target Designer from the UI today.

**Frontend.** Target Designer exists (Stage 3B: `ManageTargetsModal.tsx`, `targetTypes.ts`) and is wired to the real endpoints; upload UI absent; role reachability wrong vs R1 (admin excluded, no server gate for others).

**Backend.** Endpoints exist and work; role enforcement absent; package flow absent.

**Tests.** Stage 3B target/wizard tests (28 files / 129 tests overall); nothing tests target-route authorization (none exists to test).

**Risk.** The legacy `/pipeline/*` router (`main.py:436-437` double registration; **no auth on any route**) can alter runtime pipeline settings and is unused by the frontend — any future work on "blueprint packages" must not route through this surface without a security review. Target creation runs AprilTag code — treat handler edits as calibration-adjacent.

**Status:** PARTIAL / **BLOCKED** for role enforcement (backend auth change). Clarifications C2, C3 gate the upload design.

---

## R2 — Administrator access restrictions (workstation-only)

**Evidence.**
- Roles: `shooter | instructor | technician | developer` (`backend/app/core/roles.py`); "administrator" = `developer` (C1). Signup excludes developer (`PUBLIC_SIGNUP_ROLES`).
- Real enforcement that exists: `/admin/*` router requires `require_developer` (`admin.py:23`); mobile device registry/detail/revoke require `require_developer` (`mobile.py:504,536,563`).
- **Mobile is not restricted:** `POST /api/v1/mobile/auth/login` (`mobile.py:351`) authenticates any active user; no role filter. Android grants developer the `DEVICES` and `AUDIT` tabs (`RoleCapabilities.kt:41`; `AuthenticatedShell.kt:64,154-155`) and a developer home (`DeveloperHomeContent`).
- Web presentation gating (not a boundary): role-lock effect (`page.tsx:72-76`), AdminPanel only for `userRole === "developer"` (`page.tsx:1864-1866`).

**Frontend (web).** Correctly hides admin UI from non-developers; nothing else needed.

**Android.** Developer role has full mobile access (login + shell). Fixing via nav-hiding is explicitly disallowed.

**Backend.** The only place a workstation-only rule can hold is mobile authentication (and session issuance). It does not exist.

**Tests.** `backend/tests/test_mobile_pairing.py` covers pairing/device flows but nothing asserts role refusal on mobile login (no such rule exists). No frontend test for role-lock.

**Risk.** Blocking admin mobile access mid-flight would strand already-paired devices; policy must define behavior for existing pairings (revoke vs block-at-auth). Error messages must not leak role policy details.

**Status:** **BLOCKED** — requires authorized security stage (backend + Android). Enforcement point is mobile `auth/login` + (optionally) device registration policy.

---

## R3 — Unit assignments and session permissions

**Evidence.**
- **No instructor→unit assignment model exists** anywhere: no `User.unit*` column, no assignment table, no endpoint (`models.py`; `admin.py` user management sets only role/active flags).
- Session endpoints are unauthenticated with no role checks: legacy create `main.py:442`, wizard create `main.py:2277` (`/api/sessions` and `/api/v1/sessions/setup`), lane assignments `main.py:2441` (POST) / `main.py:2471` (GET), start `main.py:2517`, close `main.py:2545`. Start requires ≥1 lane assignment (`main.py:2529-2530`) but never verifies *who* may start or for which unit.
- Frontend: wizard unit selector lists all units; start/close calls carry no credentials beyond default fetch (`NewSessionWizard.tsx:298,313`; `page.tsx:932`).

**Frontend.** No scoping possible without server data; UI can only mirror future enforcement.

**Backend.** Model + authorization absent. Contract changes were excluded by this stage.

**Tests.** Wizard test asserts the lane-assignments call happens (`NewSessionWizard.test.tsx:156,275`); nothing about permissions (none exist).

**Risk.** Adding authorization to these routes changes behavior for the currently-open kiosk flows (unauthenticated view-role usage) — rollout must decide how signed-out/kiosk mode starts sessions (likely: never; technician login required).

**Status:** **BLOCKED** — new model + route authorization required.

---

## R4 — Role-specific bottom hotbars (proposal)

**Evidence.**
- Web has **no bottom bar**: navigation = header (`app-shell-header.tsx`), operations menu (`operations-menu.tsx`), session context bar (`session-context-bar.tsx`), instructor segmented nav (`instructor-workspace-nav.tsx`). Web routes: `/`, `/login`, `/signup`, `/app-config` (`ROUTE-INVENTORY.md`).
- Android has a role-aware bottom bar today: `ShellTab` enum `HOME · LIVE · HISTORY · TOOLS · DEVICES · AUDIT` (`AuthenticatedShell.kt:66-72`); assembled per role at `:149-158` (shooter/instructor get HISTORY; technician TOOLS; developer DEVICES+AUDIT); rendered through `PilssNavigation.kt:26,51`.

**Frontend.** Nothing to fix for the proposal; implementation is net-new (Stage 4-A) and must map only to real views (see matrix in `IMPLEMENTATION-ROADMAP.md` §A1).

**Tests.** `InstructorWorkspaceNav` has a rendering/click test (currently passing); no bottom-bar tests (none exist on web).

**Risk.** Adding a second navigation surface can double-trigger flows (e.g. start session) or obscure content at small widths; a11y requirements (keyboard, aria, 44px targets) are acceptance criteria, not nice-to-haves.

**Status:** MISSING-UI (proposal delivered). Implementation frontend-only.

---

## R5 — Review shots with image crops

**Evidence (the central review-data findings).**
- Review membership == `SessionPoint.is_valid == False OR SessionPoint.zone_name == "review_required"` (`main.py:1240-1256`).
- Scoring *computes* `boundary_status`/`boundary_flag` (`zone_scoring.py:166-188`; values defined in `boundary_verification.py:30-42`, incl. `review_required`), but **persistence drops them**: `score_shot_record` stores only score/decimal/zone_name (`main.py:333-336`), and the serializer returns `boundary_status=None`, `boundary_flag=None`, `score_confidence=None` (`main.py:291-295`). There is no `boundary_status` column.
- `PATCH /api/v1/shots/{id}` (`main.py:1270-1296`) processes only `x_calibrated, y_calibrated, score, decimal_score, distance_to_center_mm, zone_name, is_valid` — so the frontend's `boundary_status` payloads are silently ignored.
- **No crop is persisted** and **no shot↔image link exists**: `SessionPoint` has no image reference; serializer hardcodes `image_id=None` (`main.py:273`). Full-frame captures do exist per shot event: `capture_fire_{session}_{ts}.jpg` at 100% JPEG (`main.py:1912-1916`, Image row `main.py:1919-1926`) and upload-path `capture_{session}_{ts}.jpg` (`main.py:1024-1041`). No dataset/training export workflow exists (session export is a shots CSV, not image batches).
- Frontend defects: `ShotTable.toggleShotValidity` PATCHes `{is_valid}` with optimistic local update and **no revert on failure** (`ShotTable.tsx:127-146`); `handleMarkForReview` PATCHes `{boundary_status}` (no-op server-side, `ShotTable.tsx:148+`); instructor approve/exclude send `boundary_status` too (`page.tsx:684-720`) — **Approve never removes a shot from review; Exclude adds it** (is_valid=false matches the review filter).

**Frontend.** Toggle path works only for `is_valid`; "mark for review" never persists.

**Backend.** Review state is conflated with validity; boundary verdicts computed and thrown away; capture→shot association absent.

**Tests.** None for review handlers, ShotTable payload semantics, or the review endpoint.

**Risk (protected core).** `zone_name` is a *scoring output*; writing `"review_required"` into it from the UI would pollute scoring data and is adjacent to protected scoring semantics — the correct fix is a dedicated review field, not overloaded scoring columns. Linking images to shots touches detection endpoints (`/shots/detect`, `/camera/fire`) — authorized-change territory.

**Status:** PARTIAL + **DEFECT** (frontend wiring); crop persistence **BLOCKED**.

---

## R6 — Temporary image storage policy

**Evidence.**
- Images live in `settings.UPLOAD_DIR` ("uploads", `config.py:22,85`), served by an unauthenticated static mount `/static/uploads` (`main.py:426`). `Image` rows track `image_type` (baseline/capture) and file paths.
- **No retention/TTL/cleanup job anywhere**; the only deletion in the codebase removes target previews/configs (`main.py:704-711`). The only runtime setting is AI-verifier on/off (`main.py:1416-1447`). No admin storage UI exists.

**Frontend.** Nothing to update; an admin toggle would be net-new (belongs to a future stage with backend support).

**Backend.** No policy, no enforcement, no lifecycle.

**Tests.** None.

**Risk.** Deletion is **not safe** today: review evidence (R5) is unresolved, baseline frames are consumed by live scoring (baseline path resolution in detect/fire paths), and capture frames are the only visual evidence for shots. Any TTL must be designed *after* R5 defines what must be retained.

**Status:** MISSING-BACKEND / **BLOCKED** (storage + model changes; depends on R5; C6).

---

## R7 — Camera access and bandwidth policy

**Evidence.**
- Single global `camera_service`; every camera endpoint is unauthenticated and ungated (matrix in `RESOURCE-AND-CAMERA-MATRIX.md` §3): start with `source/width/height` (`main.py:1523-1535`), ping returning the single service's online state + dimensions (`main.py:1542-1554`), MJPEG stream (`main.py:2047-2049`), fire (`main.py:1870-1926`).
- Web UI exposes camera controls to technician (`TechnicianDashboard.tsx:114-233`), instructor (`InstructorDashboard.tsx:347-408`) and — via the same handler props — shooter (`ShooterDashboard.tsx` props list). Nothing distinguishes these audiences server-side.
- Resolution is *capture-level*: selector values native/3840×2160/1920×1080/1280×720/640×480 (`TechnicianDashboard.tsx:173-176`) → `width/height` on `/camera/start` (`page.tsx:1623-1625`). There is no viewer-scoped low-res stream, no FPS control, and no snapshot-only mode.

**Frontend.** Controls exist; no role-conditional rendering; the feed is the single MJPEG stream.

**Backend / device.** No per-role feed shaping; a "low-res alignment feed" can only exist by capturing lower (pipeline-affecting — protected) or by adding a second encode path (new backend logic; protected route surface).

**Tests.** None for camera flows.

**Risk.** Highest protected-core exposure of all requirements: camera pipeline and its routes are explicitly protected (`PROTECTED-CORE.md`). No fake statuses may be introduced (ping truth only). Any change to `/camera/*` requires explicit authorization.

**Status:** PARTIAL / **BLOCKED** (protected routes + missing modes). "Snapshot-only during session" does not exist in any form.

---

## R8 — Administrator unit editor

**Evidence.**
- Roster = `UnitShooter` rows (unit_number + shooter fields). Bulk replace via CSV import (`main.py:2054`) and seeded demo roster (`main.py:2574-2603`). Per-shooter mutation is only the status PATCH (`main.py:2419-2438`), which **auto-creates** placeholder rows for unknown shooter ids (`main.py:2403-2411`). No unit create/rename; no add/remove member endpoint; no instructor assignment (R3).
- None of the unit routes carry auth or role checks.
- Frontend: `UnitAnalyticsView.tsx` reads units + personnel (`:81,:102-104`) for analytics only — no editing surface. AdminPanel (developer) manages users/account requests and devices; no unit editor.

**Frontend.** No editor exists → all UI states (selection, member list, loading/success/error/empty, confirm) must be built later per R8 acceptance criteria.

**Backend.** Needs endpoints + authorization + audit; instructor assignment needs the R3 model.

**Tests.** None for unit editing (nothing exists).

**Risk.** CSV import semantics (bulk replace) conflict with per-member editing — the future design must reconcile them or the roster becomes unpredictable.

**Status:** MISSING-UI + MISSING-BACKEND / **BLOCKED** (C4).

---

## R9 — Range resource capacity

**Evidence.**
- No capacity concept: repository-wide search finds only the mobile **device limit** (`mobile.py:81`, `_device_limit_reached`) — a different domain. No "max resources" anywhere.
- Real resources that exist: single global camera; `LaneCameraMapping` rows (global, per lane: `main.py:1557-1605`); lanes as integers (UI offers 1–20, `TechnicianDashboard.tsx:647`); `LaneAssignment` rows per session; per-session `target_count` (default 20, `models.py`). "Target stands"/"boards" have no representation; "holes" are detections (`SessionPoint`).

**Frontend.** No capacity UI.

**Backend.** No configured max, no allocation engine, nothing to enforce.

**Tests.** None.

**Risk.** Modeling capacity before the resource list is confirmed (C5) would fabricate domain concepts — explicitly forbidden.

**Status:** MISSING-BACKEND / **BLOCKED** (new model; C5).

---

## R10 — Shooter experience

**Evidence.**
- Web shooter home (no active session) renders `ShooterProfileView` (`ShooterDashboard.tsx:75-79`), a single vertical scroll: profile header + stat tiles + radar + trend + session log. Data comes from `GET /api/v1/shooters/{id}/profile` with `credentials: "include"`; **on non-OK or error it silently renders hardcoded `FALLBACK_PROFILES`** (`ShooterProfileView.tsx:58-111,141-150`).
- Backend: `/api/shooters/{shooter_id}/profile` (and `/api/v1` alias, `main.py:2982-2989`) is **unauthenticated**, returns `HARDCODED_SHOOTER_PROFILES` for known ids (`main.py:2856`, e.g. sample at `:2978`) and DB-derived rows otherwise. No ownership scoping of any kind; no user↔`UnitShooter.shooter_id` link exists.
- Active-session scoping: the `unit_number` filter exists (`main.py:748-757`) but `/api/v1/sessions/{session_id}` is declared first (`main.py:738`) and **shadows** the literal path → 404; the frontend uses the recorded Stage-1 workaround over `/api/v1/sessions/active/all` (`main.py:760`; `lib/activeSession.ts`).
- Android shooter home: shows `activeSessions.first()` (no unit filter, `ShooterHomeContent.kt:80,167`), live CTA via `firstOrNull()` (`:196`), and idle text **"NO ACTIVE SESSION / Waiting for the workstation to start a session."** (`:148-160`) — not the required string.

**Frontend.** Combined home exists structurally; data honesty and scoping do not.

**Backend.** Ownership absent; route-order defect; hardcoded analytics fallbacks.

**Tests.** None for shooter profile/home; Android `ShooterFlowTest.kt` exists (not runnable here).

**Risk.** Removing fallbacks will surface empty states in demo environments — they must be replaced with honest error/empty UI (not fabricated numbers). Frontend-only filtering is insufficient per requirement (and per reality: the endpoint returns everything).

**Status:** PARTIAL / **BLOCKED** (server scoping + identity model; C9, C10). Frontend honesty fixes are Stage 4-A scope.

---

## R11 — Technician experience

**Evidence.**
- Current technician surface = one camera path, not a status list: online/offline dot driven by ping state (`TechnicianDashboard.tsx:119-121`), PING button (`:128`), typed source IP/index + per-lane mapping save (`:141-206`), resolution select (`:173-176`), MJPEG feed (`:228` "LIVE FEED"), calibrate/before-fire/fire controls.
- Backend: `ping` describes the single global service only (`main.py:1542-1554`); per-lane sources are stored mappings readable at `GET /api/v1/camera/mappings` (`main.py:1557-1560`); `test-connection` probes one given source (`main.py:1574-1575`). No endpoint enumerates cameras or reports "all camera statuses".
- "Live tab starts a session": web has no tab; session start today happens in the wizard after lane assignments (`NewSessionWizard.tsx:298-313`), and works for technician-capable users by UI convention only (no server role check). Android has a LIVE tab (`AuthenticatedShell.kt:68,151,253`) and a camera monitor (`CameraMonitorViewModel/Card`) in technician TOOLS.
- Selecting a camera showing "IP + low-FPS/low-quality feed": no camera list exists; the address is the typed `camera_source`/mapping value; the feed is the single full-rate MJPEG stream (R7).

**Frontend.** Camera list/statuses net-new; start-session-from-live net-new (web).

**Backend.** Multi-camera enumeration/status impossible with the single-service design; per-role exposure missing.

**Tests.** None for technician flows.

**Risk.** Building a camera list must not fabricate per-camera statuses: only mapping rows are real; probing multiple sources against a single service has unclear side effects (socket/permission churn) — decide policy (C11) before coding.

**Status:** PARTIAL / **BLOCKED** (multi-camera + gating); list rendering from mappings is a candidate Stage 4-A slice.

---

## R12 — Instructor experience

### (A) Live tab, assigned units only, current active session

**Evidence.** Instructor session tab embeds `LiveTargetView` and camera panels; the review/session tabs are real (`page.tsx:84,1855-1858`; `InstructorWorkspaceNav`). Unit scoping absent (R3). Active session via the `/sessions/active/all` workaround (R10).

**Status:** PARTIAL / **BLOCKED** (assignment model + scoping).

### (B) SSE real-time scores

**Evidence.** **No SSE endpoint exists anywhere** (only MJPEG and CSV/telemetry response streams). Real-time is the authenticated per-session WebSocket `/ws/session/{session_id}` (`main.py:1455`; identity resolution `:1484-1506`; events `SHOT_DETECTED`, `SHOT_UPDATED`, `SHOT_DELETED`, `SHOTS_CLEARED`, `BASELINE_UPLOADED`, consumed at `page.tsx:1171-1253`). Live grouping/total are computed client-side from real shot coordinates (`page.tsx:593-623`); "application score" is **not** a live metric — it exists only in seeded `ShooterSessionRecord` rows surfaced by the profile endpoint (`main.py:2978`). No fabricated live scores were found in the instructor live paths; the known fabricated displays are the roster card "9.8 pts" (below) and the profile fallbacks (R10).

**Status:** NOT-AVAILABLE as SSE; implementable on the existing WS (C8). No fabricated scores in live data path.

### (C) Shooter/drill selection mis-wiring — exact defect trace

**Trace (requested by the requirement):**

1. **Wizard-time (works):** Step 3 saves lane/shooter assignments via `POST /api/sessions/{id}/lane-assignments` (`NewSessionWizard.tsx:298`), then starts via `POST /api/sessions/{id}/start` (`:313`). Server stores `LaneAssignment` rows (delete-all + insert, `main.py:2441`).
2. **Live sessions (broken):** Instructor "Swap Team (Next Shooter)" and lane assignment controls mutate `laneStates` in `page.tsx`; persistence is **localStorage only** (`page.tsx:157-162`, keyed per session). No code path POSTs updated assignments to the backend (frontend-wide search: the only `lane-assignments` caller is the wizard).
3. **Consequence (mis-attribution):** Detection and fire resolve the shooter from server-side `LaneAssignment` rows (`main.py:1006-1014`; `main.py:1880-1897`). After any live swap, the backend still holds the *creation-time* assignment — every subsequent shot is attributed to the old shooter/lane mapping while the UI shows the new pairing. This is the exact "not correctly wired" defect.
4. **Secondary mock hazards:** Review "View on Target" builds candidates from `getUnitCandidates()` mock generator (`page.tsx:725`, def `:630`; also used as the roster fallback: `page.tsx:451,465` seeds and fallback when the roster fetch fails); `InstructorDashboard.tsx:629` renders roster candidates from the same mock when the real list is empty; `InstructorDashboard.tsx:741` displays a hardcoded **"Last Shot: 9.8 pts"** for any Active shooter.
5. **Drill selection:** persists only in `Session.drill_type`/`bullets_per_drill` at creation (`main.py:2317-2318`; legacy path `:463-464`); there is **no session-update endpoint**, and per-lane round/drill state (grouping/application/snap/moving) is client-localStorage only — drill progress is not recorded server-side.

**Status:** **DEFECT** (persistence + fabricated displays). Server-side drill/round persistence is new backend work; mock-removal and payload correctness are Stage 4-A.

### (D) Review-shots tab scoped to assigned units

**Evidence.** `fetchReviewShots` calls unauthenticated, unscoped `GET /api/v1/shots/review` (`page.tsx:672-682`; endpoint `main.py:1240-1264`). Approve/Exclude are mis-wired against the PATCH contract (`page.tsx:684-720`; handler `main.py:1270-1296`; serializer `main.py:291`) — after "Approve" the item stays in the queue (no-op), after "Exclude" it also stays (is_valid=false matches the filter). No unit scoping of any kind; no auth.

**Status:** DEFECT / **BLOCKED** (scoping + review semantics need backend; C7).

---

## Defect register (consolidated)

| # | Defect | Evidence | Fixable frontend-only? |
|---|---|---|---|
| D1 | Live lane/shooter swaps never reach the backend; attribution stays creation-time | `page.tsx:157-162`; `NewSessionWizard.tsx:298` only caller; `main.py:1006-1014,1880-1897` | No (needs backend contract use; frontend can call existing endpoint but semantics/authorization must be decided) |
| D2 | Review "Approve" is a server-side no-op (`boundary_status` ignored; field never persisted/serialized) | `page.tsx:684-699`; `main.py:1270-1296,291`; `zone_scoring.py:166-188` dropped at `main.py:333-336` | Partially (send `is_valid=true`); true model needs backend |
| D3 | Review "Exclude" keeps the shot in the queue (`is_valid=false` matches the review filter) | `page.tsx:703-718`; `main.py:1248-1252` | No (filter semantics = backend) |
| D4 | "Mark for review" from ShotTable never persists | `ShotTable.tsx:148+` (sends `boundary_status`) | Partially (see C7 decision) |
| D5 | Optimistic `is_valid` toggle with no revert on failure | `ShotTable.tsx:127-146` | Yes (Stage 4-A) |
| D6 | Roster falls back to mock data when the real roster is empty; review "View on Target" uses mocks | `page.tsx:630,725`; `InstructorDashboard.tsx:629` | Yes (Stage 4-A) |
| D7 | Hardcoded "Last Shot: 9.8 pts" on the roster card | `InstructorDashboard.tsx:741` | Yes (Stage 4-A) |
| D8 | Shooter profile silently renders hardcoded demo profiles on error/non-OK | `ShooterProfileView.tsx:58-111,141-150` | Yes (replace with honest states; Stage 4-A) |
| D9 | `/api/v1/sessions/active?unit_number=` shadowed by `/{session_id}` (404); workaround in use | `main.py:738` before `:748`; workaround in `lib/activeSession.ts` | No (backend route order) |
| D10 | Mobile login accepts developer (admin) role | `mobile.py:351`; `RoleCapabilities.kt:41` | No (backend) |
| D11 | Android declares `mobile/auth/manual-login`; backend has no such route | `PilssApi.kt:68-71` vs `mobile.py` route list | No (backend or client) |
| D12 | Legacy `/pipeline/*` double-registered and fully unauthenticated (unused by web) | `main.py:436-437`; `pipeline.py` | No (backend security) |
| D13 | Camera/session/units/targets/shots endpoints fully unauthenticated | matrices above | No (backend security) |

## Requirement status summary

| Req | Status | Principal blocker |
|---|---|---|
| R1 | PARTIAL / BLOCKED | Target route roles; package format undecided (C2/C3) |
| R2 | BLOCKED | Mobile auth role gate missing (security stage) |
| R3 | BLOCKED | No assignment model; unauth session routes |
| R4 | MISSING-UI (proposal ready) | None — frontend-only |
| R5 | PARTIAL + DEFECT / BLOCKED | Review field model + crop/link storage (post-decision) |
| R6 | MISSING-BACKEND / BLOCKED | Depends on R5; no policy exists |
| R7 | PARTIAL / BLOCKED | Protected camera routes; no snapshot/low-res modes |
| R8 | MISSING / BLOCKED | Endpoints + unit/instructor model |
| R9 | MISSING-BACKEND / BLOCKED | No capacity domain; C5 |
| R10 | PARTIAL / BLOCKED | Ownership model; route-order defect; honesty fixes in 4-A |
| R11 | PARTIAL / BLOCKED | Single-camera backend; no enumeration |
| R12 | A PARTIAL/BLOCKED · B WS-available · C DEFECT · D DEFECT/BLOCKED | Assignment model; review semantics; scoping |

Cross-references: acceptance criteria and clarifications → `PRODUCT-REQUIREMENTS.md`; authorization truth → `ROLE-CAPABILITY-MATRIX.md` §4; camera/resource facts → `RESOURCE-AND-CAMERA-MATRIX.md`; staged plan → `IMPLEMENTATION-ROADMAP.md`.
