# TARIS — Role-Based Product Requirements (Stage 4, discovery-only)

Date: 2026-10-17 · Branch `main` · HEAD `ade6f1ba98b4` · Status: **discovery/planning only — no code was or will be changed in this stage**

This document restates the twelve product requirements requested for the role-based audit (R1–R12), gives each a
stable ID, proposed acceptance criteria and dependencies, and records the clarification questions that block or shape
implementation. The current implementation reality behind every claim here is recorded with `file:line` evidence in
`REQUIREMENT-GAP-ANALYSIS.md`; role mechanics live in `ROLE-CAPABILITY-MATRIX.md`; camera/resource facts live in
`RESOURCE-AND-CAMERA-MATRIX.md`; the staged plan lives in `IMPLEMENTATION-ROADMAP.md`.

Status legend (used in all Stage 4 documents):

| Status | Meaning |
|---|---|
| SUPPORTED | Requirement is met today by existing code (evidence cited). |
| PARTIAL | Some of the requirement exists; the missing part is identified. |
| MISSING-UI | Backend capability exists; the user-facing surface does not (or is unreachable). |
| MISSING-BACKEND | Frontend cannot honestly implement it; server/data model work is required. |
| DEFECT | A surface exists but is wired incorrectly relative to the requirement. |
| BLOCKED | Requires changes to protected core, backend, storage, or security surfaces — outside this stage's authority; needs separate explicit authorization. |

---

## R1 — Target type management (technician/administrator only; blueprint package upload)

**Statement.** Only technicians and administrators may add new target types. Adding a target type should support
uploading (or drag-and-drop of) a blueprint package. Record the existing formats/endpoints; do not invent a package
format; separate missing UI from missing backend.

**Current reality (summary).** Two distinct "target" systems exist: (a) `TargetDefinition` JSON files in
`configs/targets/*.json` created through the Target Designer (POST `/api/v1/targets`, `backend/app/main.py:500`) with an
optional base64 preview PNG calibrated via AprilTags; (b) TBAS vector blueprints in an external directory
(`settings.BLUEPRINTS_DIR`, `backend/app/core/config.py:74`; listed by the legacy `/pipeline/blueprints` route,
`backend/app/routers/pipeline.py:165`). Neither is a "package"; no upload/validation of a package format exists
anywhere. The web Target Designer is reachable only from the technician operations menu (`operations-menu.tsx`);
the `/api/v1/targets` routes carry **no authentication or role check at all**.

**Acceptance criteria (proposed).**
1. POST target-creation routes reject unauthenticated callers (401) and non-(technician|administrator) roles (403) — server-enforced, not nav-hidden.
2. The web UI exposes target creation to technician **and** administrator roles; hidden for shooter/instructor.
3. Adding a target type accepts the confirmed package/format (see C2/C3) through a file picker and drag-and-drop, with validation errors surfaced in the UI.
4. Existing formats remain readable: `TargetDefinition` JSON schema and the preview-PNG convention are unchanged for stored targets.
5. Missing-backend vs missing-UI are recorded separately in the gap analysis (done — see `REQUIREMENT-GAP-ANALYSIS.md` R1).

**Dependencies.** C2, C3 (format decision). Server-side role enforcement is a backend change → BLOCKED in this stage.

---

## R2 — Administrator access restrictions (workstation-only; no mobile)

**Statement.** Administrator ("admin") access is workstation-only. Administrators must not have mobile access.
Document where enforcement actually occurs; do not implement via navigation-hiding; if the backend cannot enforce it,
record BLOCKED pending an authorized security stage.

**Current reality (summary).** "Administrator" maps to the backend `developer` role (C1). Real enforcement today:
every `/admin/*` API requires `require_developer` (`backend/app/routers/admin.py:23`) and device
registry/revocation endpoints require `require_developer` (`backend/app/routers/mobile.py:504-567`). **No mobile
restriction exists**: `POST /api/v1/mobile/auth/login` (`backend/app/routers/mobile.py:351`) accepts any active user
regardless of role, and the Android shell shows `DEVICES` and `AUDIT` tabs to the developer role
(`Mobile-App/.../RoleCapabilities.kt:41`, `AuthenticatedShell.kt:154-155`). The web side already hides admin UI from
non-developers (`page.tsx:72-76`, `page.tsx:1864-1866`).

**Acceptance criteria (proposed).**
1. Backend: mobile authentication refuses the administrator role with an explicit, non-leaking error (server-side; the sole enforcement point).
2. Existing paired admin devices are handled explicitly (policy decision: blocked at next auth, or revoked).
3. Android: the developer role never reaches the authenticated shell (or, if policy allows workstation pairing only, DEVICES/AUDIT are absent on mobile). No nav-only solution.
4. Web: no behavior change; admin API authorization remains `require_developer`.

**Dependencies.** Backend + Android change → **BLOCKED pending separate authorized security stage** (C1 policy confirmation).

---

## R3 — Unit assignments and session permissions

**Statement.** Instructors may start sessions only for units assigned to them; technicians may start sessions for
any unit. Document whether assignments persist and whether the server enforces them. No contract/permission changes.

**Current reality (summary).** There is **no instructor→unit assignment model** anywhere (no column, table, or
endpoint; `User` has no unit field — `backend/app/models/models.py`, `backend/app/routers/admin.py` user management
only sets role/active). Session management endpoints are entirely unauthenticated: create
(`main.py:442`, `main.py:2277`), lane assignments (`main.py:2441`), start (`main.py:2517`), close (`main.py:2545`).
"Start" requires ≥1 lane assignment (`main.py:2529-2530`) but never checks who started it or for which unit.

**Acceptance criteria (proposed).**
1. A persisted instructor→unit assignment exists (created by an administrator) and is readable by the server.
2. `POST /sessions/{id}/start` (and any create-for-unit path) authenticates the caller and authorizes: technician → any unit; instructor → assigned units only; others → rejected.
3. The web wizard restricts the unit selector to assigned units for instructors (defense in depth, not the boundary).
4. Assignments survive restart (DB-persisted), and updates are audited.

**Dependencies.** New model + endpoint authorization → **BLOCKED** (backend contract change, excluded by this stage's rules).

---

## R4 — Role-specific bottom hotbars (proposal only)

**Statement.** Each role should have an appropriate bottom hotbar. Produce a proposed shortcut matrix for
administrator / technician / instructor / shooter (plus any other roles found), mapping only to real routes/views.
Consider width, accessibility and keyboard use. No UI implementation in this stage.

**Current reality (summary).** The Android app already has a role-aware bottom navigation bar
(`AuthenticatedShell.kt:61-64,149-158`; `PilssNavigation.kt`). The **web app has no bottom bar of any kind** —
navigation is the header (brand/status/theme/account), the operations menu (`operations-menu.tsx`), the session
context bar (`session-context-bar.tsx`) and, for instructors, a segmented tab nav
(`instructor-workspace-nav.tsx`). Web routes are only `/`, `/login`, `/signup`, `/app-config` (`ROUTE-INVENTORY.md`).

**Acceptance criteria (proposal quality bar — for the later implementation stage).**
1. The matrix maps exclusively to real routes/views/actions with cited evidence; no invented destinations.
2. Every hotbar item is reachable by keyboard with visible focus, has an accessible name (`aria-label` where icon-only), and a ≥44×44px touch target; it must not obscure existing content at 390px width.
3. The hotbar is additive navigation (no existing control removed) and reflects real permission state (disabled/hidden states derive from the same role data the UI already uses).
4. No fabricated status in the bar (e.g., no fake "range active" chip — Stage 2 rule, `app-shell-header.tsx` doc comment).

**Dependencies.** None for the proposal; implementation is frontend-only (Stage 4-A). The proposed per-role shortcut matrix and the design bar are in `IMPLEMENTATION-ROADMAP.md` §A1.

---

## R5 — Review shots with image crops for future training

**Statement.** Shots marked for review must store the shot's image crop, so future training batches can be built.
Determine whether the crop is already persisted alongside the review record or whether only metadata is stored;
distinguish existing detection output from the later dataset/export workflow. BLOCKED if persistence is missing.
Do not modify detection/crop/storage/training-data code.

**Current reality (summary).** The review record is only metadata: a `SessionPoint` row flagged via
`is_valid == False` **or** `zone_name == "review_required"` (`main.py:1240-1264`). No crop is stored, and there is no
shot→image link (the serializer hardcodes `image_id=None`, `boundary_status=None`, `main.py:273,291`). Full-frame
captures **are** persisted per session (`Image` rows; `capture_fire_{session}_{ts}.jpg` at `main.py:1914-1926`), but
nothing associates a capture with the shot detected from it. The review UI is additionally mis-wired
(`REQUIREMENT-GAP-ANALYSIS.md` R5/R12-D).

**Acceptance criteria (proposed).**
1. A review mark persists server-side and is distinguishable from "invalid shot" (see C7).
2. For every review-flagged shot, the image region (crop) that produced it is retrievable via API (stored at detection time or derivable deterministically from the persisted full frame + stored coordinates).
3. A dataset/manual-export path can enumerate review shots with their crops (future training batches) — separate from the detection pipeline itself.
4. No change to detection/scoring/crop-generation code: crops are derived/stored alongside, not by modifying the pipeline.

**Dependencies.** Backend storage/API work; capture↔shot association touches detection-adjacent endpoints
(`/shots/detect`, `/camera/fire`) → **BLOCKED pending authorization**; the review-status model decision (C7) gates the rest.

---

## R6 — Temporary image storage policy

**Statement.** Images should be temporary by default; an administrator can disable that. Document the exact current
storage/lifecycle/enforcement. Do not assume deletion is safe for review/training images; no storage changes.

**Current reality (summary).** There is no storage policy, TTL, cleanup job, or admin toggle. Captures and baselines
are written to `settings.UPLOAD_DIR` ("uploads", `config.py:22`) and registered as `Image` rows
(`main.py:1034-1041`, `main.py:1919-1926`); files are served via the `/static/uploads` mount (`main.py:426`). The
only deletion in the codebase is target preview/config deletion (`main.py:704-711`). The only runtime setting
endpoint is AI-verifier on/off (`main.py:1416-1447`).

**Acceptance criteria (proposed).**
1. A persisted, admin-controlled setting defines the image lifecycle policy (default: temporary; admin may disable).
2. Aged images are removed on a defined schedule **only when** safe: never while referenced by review/pending training records (depends on R5).
3. Lifecycle is enforced server-side and observable (counts/ages), not implied by UI.
4. Baseline images required for live scoring are excluded or evidence their removal is safe (detection dependency — confirm with protected-core owner).

**Dependencies.** R5 (safety), storage/jobs → **BLOCKED** (storage + DB changes out of scope; C6 policy).

---

## R7 — Camera access and bandwidth policy

**Statement.** Live feed only for technicians; shooters may use a low-resolution feed for alignment only;
snapshot-only during an active session. Only if the actual backend/device supports it — no fake statuses; no
bandwidth claims unless the server truly delivers lower resolution; no camera-pipeline changes.

**Current reality (summary).** One global camera service drives everything (`camera_service`; start at
`main.py:1523-1535` with `source`, `width`, `height`). The web UI exposes the same camera controls (source field,
resolution select, MJPEG `<img>` on `/api/v1/camera/stream`) to **technician, instructor and shooter dashboards**
(`TechnicianDashboard.tsx:161-229`, `InstructorDashboard.tsx:369-408`; shooter dashboard receives the same props).
No camera endpoint checks authentication or role (verified for start/stop/ping/mappings/test-connection/stream,
`main.py:1523-1620`, `main.py:2047-2049`). Resolution is selectable (native/4K/1080p/720p/640×480 → width/height on
start, `page.tsx:1623-1625`), so *capture-resolution* control exists; there is no role-scoped low-res mode and no
snapshot-only mode — the MJPEG stream always runs while the camera is started.

**Acceptance criteria (proposed).**
1. IEEE enforceable policy: feed/stream endpoints authenticate; role checks live server-side (technician: full; shooter: alignment feed only; snapshot mode during active session if implemented).
2. A "low-resolution alignment" mode is honest only if the server (or device) actually delivers a lower resolution stream — otherwise it is not shown.
3. No fake camera statuses: online/offline derives from real `/camera/ping`/`is_running` state only.
4. Camera pipeline itself is untouched by policy work (policy in the API/auth layer, not in capture code — subject to protected-route authorization).

**Dependencies.** Camera endpoints are protected routes (`PROTECTED-CORE.md`) → **BLOCKED pending explicit authorization**; snapshot-only and multi-camera are missing backend capabilities (R11/R9).

---

## R8 — Administrator unit editor

**Statement.** An admin surface to add/remove shooters from units and assign units to instructors. Map the UI
(selection, member list, controls, loading/success/error/empty states, confirmation). Verify backend support and
admin authorization; do not invent endpoints.

**Current reality (summary).** There is no unit CRUD, no per-shooter add/remove endpoint, and no instructor
assignment. Unit membership is the `UnitShooter` table (unit_number string + shooter fields); rosters are replaced in
bulk by CSV import (`POST /api/v1/units/upload-csv`, `main.py:2054`) or seeded (`main.py:2574`). The only per-shooter
mutation is the status PATCH (`main.py:2419-2438`), which **auto-creates** a placeholder shooter row if the id is
unknown (`main.py:2403-2411`). None of these routes require admin authorization (or any authentication).

**Acceptance criteria (proposed).**
1. Administrator-only endpoints: add shooter to unit, remove shooter from unit, assign/unassign unit to instructor (server-enforced via `require_developer` or a new explicit permission).
2. Unit editor UI states are fully mapped and implemented: loading, empty, error, success, confirmation for destructive removal.
3. Mutations are audited (who changed what, when).
4. Existing CSV import and seeded rosters remain compatible.

**Dependencies.** New endpoints + model (instructor assignment) → **BLOCKED** (C4).

---

## R9 — Range resource capacity (admin-controlled maximums)

**Statement.** An administrator controls the maximum number of available resources (cameras, target stands, boards,
holes — per the actual domain model). Distinguish configured maximum from allocated/active. Do not merge resource
types without evidence; no DB/capacity changes.

**Current reality (summary).** No capacity concept exists anywhere in the backend or frontend. The real resource
concepts found: cameras (a single global `camera_service`; `LaneCameraMapping` rows map lane→source, no ceiling),
lanes (UI offers 1–20; `LaneAssignment` rows per session), targets (`Session.target_count` default 20 is a
per-session field, not a capacity pool), and bullet impacts (`SessionPoint`, i.e. "holes" are detections, not a
resource). "Target stands" and "boards" have no representation in the data model. There is no allocation engine that
could collide with a configured maximum.

**Acceptance criteria (proposed).**
1. Product confirms the real resource list and mapping (C5) before any model work.
2. For each confirmed resource: a configured maximum (admin-editable, persisted) and a live allocated/active count are separately displayed and stored.
3. Session setup honors maxima (server-enforced), with honest error messages.
4. No existing resource types are merged without evidence.

**Dependencies.** Product mapping (C5) + new model/UI → **BLOCKED** (DB/capacity changes excluded).

---

## R10 — Shooter experience

**Statement.** A shooter sees only their own history. The home page combines stats + history + profile in one
vertical scroll. Only their own unit's active session is shown; otherwise the exact message
"No active session for your unit". Frontend filtering alone is insufficient; do not invent data or modify backend
queries.

**Current reality (summary).** Web shooter home (no active session) = `ShooterProfileView` — a single vertical
page (profile header, stat tiles, radar, trend, session log table) fed by
`GET /api/v1/shooters/{id}/profile`; on any non-OK/error response the client silently renders **hardcoded demo
profiles** (`ShooterProfileView.tsx:58-126,144-151`). The profile endpoint returns hardcoded profiles for known ids
and falls back to DB rows otherwise (`main.py:2856-2989`); it is unauthenticated and un-scoped. "Own history" is not
enforced anywhere (no user↔shooter identity link exists). Unit filtering for active sessions exists server-side only
as the `unit_number` query param on `/api/v1/sessions/active` (`main.py:748-757`), which is currently **unreachable**
because `/api/v1/sessions/{session_id}` (`main.py:738`) is declared first and swallows the literal path; the frontend
uses the Stage-1 workaround over `/sessions/active/all` (`main.py:760`). The Android shooter home shows the first of
all active sessions and the text "NO ACTIVE SESSION / Waiting for the workstation to start a session."
(`ShooterHomeContent.kt:148-165`) — not the required per-unit message.

**Acceptance criteria (proposed).**
1. Signed-in shooter identity maps to a shooter/unit record server-side; profile/history endpoints return only that shooter's data (ownership enforced server-side).
2. Web and Android home = one vertical scroll combining stats + history + profile, from real data only (hardcoded fallbacks removed or replaced with honest error/empty states).
3. Active session shown only when it belongs to the shooter's unit (server-enforced filter; frontend may additionally filter), else the exact string "No active session for your unit".
4. No fabricated numbers anywhere in the shooter surfaces (remove demo fallbacks).

**Dependencies.** Ownership model + route-order fix + honest-empty-state work → **BLOCKED** for the server part; the frontend honesty fixes (remove fallback fabrication) are in scope for Stage 4-A. C9, C10.

---

## R11 — Technician experience

**Statement.** The default page shows all camera statuses. A Live tab starts a session. Selecting a camera shows its
IP and a low-FPS/low-quality feed. Identify missing backend/device support; do not expose IPs/feeds to unauthorized
roles.

**Current reality (summary).** The web technician dashboard shows **one** camera path: a ping button with
online/offline (`TechnicianDashboard.tsx:117-128`), a typed source field (IP or index), a resolution select, a MJPEG
feed while connected, and calibrate/before-fire/fire controls (`TechnicianDashboard.tsx:609-860`). There is no camera
list/status overview, no "Live tab", and no low-FPS mode. Backend truth: one global camera service; per-lane camera
sources exist only as stored mappings (`GET /api/v1/camera/mappings`, `main.py:1557-1560`); `test-connection` probes a
source (`main.py:1574`); `ping` reports the single service (`main.py:1542-1554`). The Android app has a LIVE tab
(`AuthenticatedShell.kt:68,150-151`) and a camera monitor (`CameraMonitorViewModel/Card`). Session start is
technician-capable today via the wizard step 3 (`NewSessionWizard.tsx:298-313`).

**Acceptance criteria (proposed).**
1. Technician default view lists every configured camera (from lane mappings) with an honest per-source status (no invented statuses; distinguish "unknown" from "offline").
2. A clearly labeled Live surface can start a session (and remains the only path) — per R3 permissions once they exist.
3. Selecting a camera shows its address and, only if the server/device actually provides it, a reduced-resolution/low-FPS feed for monitoring (no fabricated low-res claims).
4. Camera addresses/feeds are not exposed to shooter/instructor surfaces (server-enforced), or explicitly justified per role.

**Dependencies.** Multi-camera status/feed and per-role gating are backend/device capabilities (single camera service today) → **BLOCKED**; UI-only parts (camera list rendering from existing mappings) mapped in the roadmap.

---

## R12 — Instructor experience

**Statement.** (A) A live tab, restricted to assigned units, showing the currently active session. (B) SSE real-time
scores only if a compatible endpoint exists — never fabricate scores. (C) Shooter/drill selection reportedly exists but
is "not correctly wired" — trace the exact defect through UI/state/payloads/backend contract. (D) The review-shots tab
must be scoped to assigned units only.

**Current reality (summary).**
- (A) Live content exists via `LiveTargetView` embedded in the instructor dashboard (session tab); unit scoping does not exist (R3); the active session comes from the workaround over `/sessions/active/all`.
- (B) **No SSE exists anywhere in the backend** (only MJPEG + CSV/telemetry streams; verified by repository search). Real-time delivery is the authenticated WebSocket `/ws/session/{session_id}` (`main.py:1455`; events `SHOT_DETECTED`, `SHOT_UPDATED`, `SHOT_DELETED`, `SHOTS_CLEARED`, `BASELINE_UPLOADED`, `SESSION_CLOSED`; consumed at `page.tsx:1171-1253`). Grouping and total scores displayed live are computed client-side from real shot data (`page.tsx:593-623`); "application" is not a live metric (exists only in seeded `ShooterSessionRecord.application_score`).
- (C) **Defect traced** (details and lines in the gap analysis): lane/shooter assignments are saved to the backend only at wizard time (`NewSessionWizard.tsx:298`); live reassignments ("Swap Team", next shooter) mutate client state persisted **only to `localStorage`** (`page.tsx:157-162`), while shot attribution reads `LaneAssignment` rows server-side (`main.py:1006-1014`, `main.py:1880-1897`) — so live swaps never affect attributions. The review "View on Target" path uses mock candidate data (`page.tsx:725-726`); the roster falls back to a mock generator when the real list is empty (`InstructorDashboard.tsx:629-634` — recorded in prior reconnaissance); a roster card displays a hardcoded "9.8 pts" (`InstructorDashboard.tsx:741`). Drill selection persists only at session creation (`Session.drill_type`, `main.py:2317`); there is no session-update endpoint, and per-round drill state is client-only.
- (D) The review queue fetches `GET /api/v1/shots/review` (`page.tsx:672-682`) — an **unauthenticated, unscoped** endpoint returning flags across all sessions (`main.py:1240-1264`). Approve sends `{boundary_status: "certain"}` and Exclude sends `{is_valid:false, boundary_status:"certain"}` (`page.tsx:684-720`); the PATCH handler processes only `x_calibrated, y_calibrated, score, decimal_score, distance_to_center_mm, zone_name, is_valid` (`main.py:1283-1296`) — `boundary_status` is silently ignored and is never serialized back (always `None`, `main.py:291`) — so **Approve is a no-op server-side** and **Exclude keeps the shot in the review list** (the filter treats `is_valid == False` as review-required). This is the central review defect.

**Acceptance criteria (proposed).**
1. (A) Assistant-scoped live view: assigned units only (server-enforced), showing exactly the current active session of those units, honest empty state otherwise.
2. (B) Live values come only from real event data (WebSocket today; SSE only if such an endpoint is added). Grouping/total derive from stored shots; no fabricated rows anywhere in the live UI.
3. (C) Live shooter/bullet drill selection persists through the backend contract currently used for attribution (`LaneAssignment`), so swap/next-shooter immediately affects subsequent attributions; review "view on target" uses the real session roster; drill progress is either persisted or explicitly labeled session-scoped.
4. (D) Review queue is authenticated and scoped to the instructor's assigned units; took the review workflow decisions (approve/exclude semantics per C7) so that both actions have well-defined, server-verified effects.

**Dependencies.** (A)/(D)/(C-server-side) → backend authorization + assignment model → **BLOCKED**; (B) available on WebSocket (SSE absent); (C-currently-frontend-partly) and (D-frontend-quality) items for Stage 4-A listed in the roadmap.

---

## Clarifications required before implementation (blocking or shaping)

| # | Question | Why it blocks |
|---|---|---|
| C1 | Confirm "administrator" = the backend `developer` role (no literal `admin` role exists in `UserRole`: shooter/instructor/technician/developer — `backend/app/core/roles.py`). | R2, R4, R8 wording and UI labels. |
| C2 | For R1, which system is in scope: (a) `TargetDefinition` JSON via the existing Target Designer, (b) TBAS vector blueprints (`settings.BLUEPRINTS_DIR`), or (c) both? | Determines endpoints, formats, UI. |
| C3 | What is the "blueprint package" format for R1? No package concept exists in the repo; candidates are a TBAS blueprint folder/JSON or an archive containing a `TargetDefinition` + preview. Do not invent — needs a spec. | R1 upload design. |
| C4 | "Unit editor" scope for R8: membership edits within existing `UnitShooter.unit_number` strings only (no Unit table exists), or does the product want a first-class Unit entity? | Determines model work. |
| C5 | R9 resource list: only cameras and lanes exist as real resources; "target stands", "boards" have no representation; "holes" are bullet detections (`SessionPoint`), not an allocatable resource. Confirm the intended list before any capacity model. | R9 model design. |
| C6 | R6 lifecycle semantics: what does "temporary" mean (delete-on-session-close? N-day TTL? manual purge)? What must never be deleted (review shots, pending training batches)? | Storage policy design. |
| C7 | R5/R12(D) review semantics: is "needs review" distinct from "invalid shot"? Should "exclude" remove an item from the queue? Current backend conflates them and this needs a product decision + schema change. | Review workflow correctness. |
| C8 | R12(B): SSE does not exist; the real channel is the authenticated per-session WebSocket. Confirm WebSocket is acceptable for the real-time score requirements. | Implementation choice. |
| C9 | R10 identity: how does a signed-in shooter account map to a shooter/unit record (`UnitShooter.shooter_id`)? No link exists today. | Ownership enforcement design. |
| C10 | R10 message: confirm the exact string "No active session for your unit" replaces the current web/Android idle texts, and on which surfaces (web, Android, both). | UI strings + tests. |
| C11 | R11: with a single global camera service, "all camera statuses" can only mean "status per mapped lane camera *source*" (requiring a new probe policy). Confirm scope, or defer until multi-camera support exists. | R11 design. |

## Cross-references

- Current-state evidence per requirement: `REQUIREMENT-GAP-ANALYSIS.md`
- Role/authorization analysis: `ROLE-CAPABILITY-MATRIX.md`
- Camera & resource domain: `RESOURCE-AND-CAMERA-MATRIX.md`
- Staged plan: `IMPLEMENTATION-ROADMAP.md`
- Program constraints: `PROTECTED-CORE.md`, `API-INVENTORY.md`, `ROUTE-INVENTORY.md`, `IMPLEMENTATION-PLAN.md` §10, `TEST-BASELINE.md` §9
