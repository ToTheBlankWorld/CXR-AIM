# TARIS — Stage 4-D: Product Decision Gates & Backend Authorization Readiness

Date: 2026-10-17 · Branch `main` · HEAD `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b`

**Purpose.** A decision-ready review of every unresolved product clarification (C1–C11) and decision gate (DG-1–DG-8)
recorded in the Stage 4 discovery set, prepared **before** any Stage 4-B or Stage 4-C implementation. This document
changes no application code and answers nothing itself: **no gate below is resolved** — none of the source documents
records a decision for any of them.

**Sources (all read at this HEAD for this review).** `PRODUCT-REQUIREMENTS.md` (requirements R1–R12 + clarifications
C1–C11), `ROLE-CAPABILITY-MATRIX.md` (authorization truth), `RESOURCE-AND-CAMERA-MATRIX.md` (camera/resource/storage
facts), `REQUIREMENT-GAP-ANALYSIS.md` (evidence + defect register D1–D13), `IMPLEMENTATION-ROADMAP.md` (stages 4-A/-B/-C
+ gate register). Where an option is not enumerated by those documents, that is stated explicitly rather than
invented: the discovery set repeatedly requires the product owner to supply the decision (e.g. C3 "Do not invent — needs
a spec", C5 "Confirm the intended list before any capacity model").

**Status vocabulary.** OPEN = no decision is documented anywhere; the gate blocks what its register row says.

**ID-collision note.** The roadmap's Stage 4-C work items are also labeled C1–C4 in `IMPLEMENTATION-ROADMAP.md`. They are
**unrelated** to the clarifications C1–C11. This document refers to the 4-C work items as **4C-1 … 4C-4** (in roadmap
order: camera endpoint auth · multi-camera enumeration/status · snapshot/low-res mode · Android camera parity).

**Stage 4-E update (2026-10-17).** The product owner has since supplied decisions for discussion on all eight gates and
their clarifications (DG-1–DG-8 / C1–C11). They are recorded in **§10 — Recorded owner decisions** with the status
*Owner decision supplied for discussion — formal gate closure and implementation authorization remain separate.*
Outstanding owner decisions are listed in **§11**, the Stage 4-B authorization checklist is in **§12**, and Stage 4-C
status is in **§13**. Sections 1–9 below are preserved as the original Stage 4-D review artifact and have not been
retroactively rewritten.

---

## 1. Gate register (verbatim from `IMPLEMENTATION-ROADMAP.md`)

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

All eight gates are **OPEN**. Two implementation-level outcomes recorded during Stage 4-A constrain the options
(they are not decisions of the gates): A3 was shipped "within the verified contract" (only `is_valid` is ever sent;
Exclude and mark-for-review are disabled pending DG-2), and the web hotbar uses the "administrator = developer"
working assumption for labels pending DG-1 (see §8).

**Stage 4-E note (2026-10-17):** decisions for all eight gates have since been supplied **for discussion** (see §10);
the gates remain **formally open** until closed through the checks in §12 — a supplied decision is not closure and
grants no implementation authorization.

---

## 2. Gate detail sheets

Each sheet: verbatim register row · the clarification question(s) it carries · current documented status · the precise
decision required · options and consequences (security / privacy / data integrity / UX) · dependent requirements ·
implementation scope · whether explicit authorization is required.

### DG-1 — C1 (administrator = developer)

> **DG-1** · Clarification: C1 (administrator = developer) · Blocks: R2/R4/R8 labels and endpoints · Needed by:
> before 4-B (B1) and before 4-A hotbar labels (A1/A6).

> **C1** — Confirm "administrator" = the backend `developer` role (no literal `admin` role exists in `UserRole`:
> shooter/instructor/technician/developer — `backend/app/core/roles.py`). — Why it blocks: R2, R4, R8 wording and
> UI labels.

**Current documented status.** OPEN. The docs record the mapping as *current reality* ("Administrator" maps to the
backend `developer` role (C1); all `/admin/*` APIs require `require_developer`), but the confirmation itself is an
unanswered product question. Stage 4-A shipped the hotbar label "Administrator" for `developer` and recorded it as a
pending-assumption deviation.

**Decision required.** Confirm — or reject — that "administrator" in every requirement means the backend `developer`
role. No alternative role design exists in the documentation.

**Options and consequences.**

| Option | Description | Security | Data integrity / privacy | UX and scope |
|---|---|---|---|---|
| **A — Confirm** | "Administrator" = `developer`; all acceptance criteria keep their established meaning. | No change: `require_developer` remains the admin boundary; the mobile gap (D10) remains for B1 to close. | No role-model change; no migration. | Labels ("Administrator" hotbar item, AdminPanel wording, mobile DEVICES/AUDIT) stay consistent; B1 = block `developer` on mobile login. |
| **B — Reject / require a different or literal role** | The product wants an `admin` role distinct from `developer` (no design exists in the docs). | Creates a second privileged identity that must be gated everywhere `require_developer` is used today, plus signup exclusions and Android capability mapping — a new security spec. | Role rows/authorization model change; no migration plan exists. | Every R1/R2/R4/R8 "administrator" reference must be re-read against the new role; Android mapping redone. Cannot be implemented without a new specification. |

**Dependent requirements.** R2, R4, R8 (labels/endpoints); R1 (administrator access to the Target Designer is part of
R1's acceptance criteria); the already-shipped A1/A6 hotbar labels (a contrary answer would require a label follow-up,
frontend-only).

**Implementation scope.** The answer itself changes no code. Option A unblocks B1 as planned (backend mobile auth gate +
Android policy per DG-1/B1). Option B is out of the current 4-B plan and would add backend + DB + Android + spec work.

**Explicit authorization required?** The decision: product-owner answer (this gate's "Needed by" is before 4-B/B1).
Implementation of B1: Stage 4-B explicit written authorization (security item — owner sign-off on the enforcement point
and error semantics). Option B: its own authorization, beyond 4-B as scoped.

---

### DG-2 — C7 (review semantics) + kiosk fate (Principle 5)

> **DG-2** · Clarification: C7 (review semantics) + kiosk fate (Principle 5) · Blocks: B2c, B8, 4-A A3 payload
> design · Needed by: before 4-B; A3 lands after it.

> **C7** — R5/R12(D) review semantics: is "needs review" distinct from "invalid shot"? Should "exclude" remove an
> item from the queue? Current backend conflates them and this needs a product decision + schema change. — Why it
> blocks: review workflow correctness.

**Current documented status.** OPEN (both parts). Recorded facts: review membership today is
`is_valid == False OR zone_name == "review_required"` (`main.py:1240-1256`); `boundary_status` is computed by scoring
but dropped at persistence and never serialized; the PATCH handler ignores it (D2 — "Approve" is a server-side no-op;
D3 — "Exclude" keeps the shot in the queue). Roadmap Principle 2 forbids ever writing review markers into scoring
columns; B2c recommends a dedicated review field. Stage 4-A shipped the conservative frontend: Approve sends only
`is_valid: true` and verifies via queue re-read; Exclude and mark-for-review are disabled with explanations. The
**kiosk part is wholly unanswered**: the web app supports an unauthenticated "view role" mode, and 4-B authorization
will change what signed-out mode may do (roadmap Principle 5: "the rollout must decide the fate of kiosk session
control explicitly").

**Decision required.**
1. **Review field model.** Is "needs review" a state distinct from "invalid shot"? Which persisted field models review
   state — the recommended dedicated field, or a documented convention? (The scoring-column overload is explicitly
   excluded by Principle 2.)
2. **Action semantics.** What does "approve" write, and what does "exclude" do — in particular, must exclude remove
   the item from the queue, and what state records that answer?
3. **Kiosk fate.** With session/camera/shot routes authenticated (4-B), what may the signed-out "view role" mode do —
   view only, or nothing at all?

**Options and consequences.**

*Review model:*

| Option | Description | Data integrity / security | UX and effort |
|---|---|---|---|
| **A — Dedicated review field** (B2c's recommendation) | New persisted review state on the shot record (schema/migration in 4-B); boundary verdicts computed by scoring are persisted into it; approve/exclude get well-defined, server-verified effects. | Review state is first-class evidence; scoring columns untouched; training-data value of review shots is preserved (R5). | Schema + API semantics + tests (4-B); the frontend re-enables Exclude with the decided semantics (small follow-up). Closes D2/D3/D4 correctly. |
| **B — Documented convention** | Keep conflation with `is_valid` and document it. | "Needs review" and "invalid" remain indistinguishable; the queue filter cannot distinguish them; D3 (exclude cannot remove) stays structural. | No migration; but the review workflow's ambiguity and the R5 training-evidence ambiguity persist permanently. |

*Kiosk fate:*

| Option | Description | Security | UX |
|---|---|---|---|
| **A — View-only kiosk** | Signed-out mode may render dashboards but every mutating control (session start/close, camera, shots, review) requires an authenticated technician/other role; matches the recorded R3 risk note ("likely: never; technician login required") and the Stage 4-A fail-closed hotbar decision. | Session/camera/shot routes become authenticated for mutations; the largest D13 hole shrinks; viewing stays open or is separately decided. | Demo/classroom viewing retained; acting requires accounts. |
| **B — Retire signed-out workspace mode** | All workspace access requires login. | Simplest and strongest posture; no anonymous surface to reason about. | Loses account-free viewing entirely; needs rollout communication. |

*Not available without new security work:* keeping the kiosk fully functional after route authentication would require
dedicated unauthenticated routes or a bypass — it contradicts 4-B's purpose and is not proposed anywhere in the docs;
treat it as unavailable unless the owner specifically commissions and security-reviews an equivalent.

**Dependent requirements.** B2c, B8 (roadmap: DG-2 blocks both; B8's live-swap persistence needs the session/review
session semantics settled); R5, R12-D; defect cluster D2/D3/D4, plus the session-route part of D13 via the kiosk
decision; R3 rollout ("how signed-out/kiosk mode starts sessions").

**Implementation scope.** Backend + DB (review field/migration; route authorization; the queue's membership rule);
frontend follow-ups (re-enable Exclude per decision; small); kiosk part touches frontend gating + backend
authorization interplay. No Android change required by this gate (mobile has no kiosk mode).

**Explicit authorization required?** Yes — Stage 4-B explicit written authorization; B2c is explicitly listed as a
security item requiring owner sign-off on "the enforcement point and its error semantics before implementation".

---

### DG-3 — C9/C10 (shooter identity + exact message surfaces)

> **DG-3** · Clarification: C9/C10 (shooter identity + exact message surfaces) · Blocks: B2b, Android text · Needed
> by: before 4-B.

> **C9** — R10 identity: how does a signed-in shooter account map to a shooter/unit record
> (`UnitShooter.shooter_id`)? No link exists today. — Why it blocks: ownership enforcement design.

> **C10** — R10 message: confirm the exact string "No active session for your unit" replaces the current web/Android
> idle texts, and on which surfaces (web, Android, both). — Why it blocks: UI strings + tests.

**Current documented status.** OPEN. Recorded facts: **no user↔shooter link exists** anywhere (no column, table, or
endpoint — R10, C9); the profile endpoint is unauthenticated and unscoped (returns any shooter's data, plus hardcoded
profiles for known ids); web keeps no identity scoping at all; Android shows the first of all active sessions with the
text "NO ACTIVE SESSION / Waiting for the workstation to start a session." — not the required string (R10, C10).
Stage 4-A removed the fabricated fallbacks on the web surface, but scoping remains impossible without the identity
model.

**Decision required.**
1. The **mechanism** by which a signed-in shooter account maps to a `UnitShooter` record (`shooter_id`) — including
   where that mapping is administered (the docs define the requirement and constraints, but enumerate no candidate
   design: "No link exists today").
2. Confirmation of the **exact string** "No active session for your unit" and its **surfaces** (web, Android, both).

**Options and consequences.**

*Identity mechanism:* the documentation intentionally lists **no candidate**; this is an owner-supplied design
("Do not invent"). Any choice must satisfy the documented constraints:

- ownership enforced **server-side** (R10 acceptance criterion 1) — frontend filtering is explicitly insufficient;
- the mapping must survive roster operations: rosters today are replaced in bulk by CSV import, and per-member
  editing is R8/DG-4 territory (R8's recorded risk: CSV bulk-replace vs per-member editing "must reconcile" or the
  roster becomes unpredictable);
- the mapping must be administrable somewhere (admin tooling is part of B3/DG-4's surface, not yet designed).

*Consequences:* **privacy** — today any caller can read any shooter's analytics (unscoped, unauthenticated endpoint);
ownership scoping is the fix and its absence is a live privacy defect. **Security** — until identity exists, "own
history only" is unenforceable and any frontend-only claim would be dishonest. **Data integrity** — the profile
endpoint serves hardcoded profiles for known ids; the chosen mapping determines how real identity resolves.
**UX** — profile/history becomes truthful per account; error/empty behavior when no roster row is linked must be
defined (Stage 4-A's honest error states are the placeholder).

*Message surfaces:* Option A web only · Option B Android only · Option C both. The docs record that both clients
currently show different, non-conforming texts, and B2b bundles the Android text application with the filtered call
("apply the exact message ... once filtering is real"). Choosing surfaces determines test updates and Android string
resources.

**Dependent requirements.** B2b (session authorization + unit-scoped active sessions + Android migration), R10,
Android text; C10 explicitly gates "UI strings + tests".

**Implementation scope.** Backend + DB (identity link, ownership scoping, route-order fix B2a adjacent); Android
(filtered call + exact message); frontend (message/filter follow-up once the server filter is real; retire nothing in
Stage 4-A's honest states).

**Explicit authorization required?** Yes — Stage 4-B explicit written authorization (B2b is a security item requiring
owner sign-off on the enforcement point and error semantics).

---

### DG-4 — C4/C5 (unit model, resource list)

> **DG-4** · Clarification: C4/C5 (unit model, resource list) · Blocks: B3, B6 · Needed by: before 4-B.

> **C4** — "Unit editor" scope for R8: membership edits within existing `UnitShooter.unit_number` strings only (no
> Unit table exists), or does the product want a first-class Unit entity? — Why it blocks: determines model work.

> **C5** — R9 resource list: only cameras and lanes exist as real resources; "target stands", "boards" have no
> representation; "holes" are bullet detections (`SessionPoint`), not an allocatable resource. Confirm the intended
> list before any capacity model. — Why it blocks: R9 model design.

**Current documented status.** OPEN. Recorded facts: no Unit entity — "a unit is a string
(`UnitShooter.unit_number`)" with no CRUD and no instructor assignment; no capacity concept anywhere (the only
counting mechanisms are per-session `target_count`, per-session lane assignments, and the mobile device limit — a
different domain); "target stands"/"boards" have no representation; "holes" are detections.

**Decision required.**
1. **Unit model.** Strings-only membership editing vs a first-class Unit entity (which would also carry the
   instructor→unit assignments the R3/B3 model needs).
2. **Resource list** for R9 capacity — confirm, add definitions for, or defer the non-existent resource types.

**Options and consequences.**

| Option | Description | Security / integrity | UX and effort |
|---|---|---|---|
| **C4-A — Strings-only** | The editor works on `UnitShooter.unit_number` strings; no Unit table. | Smaller change; but unit rename/merge stays impossible and instructor assignments (B3) would key on strings that CSV bulk-replace can rewrite — fragile integrity. | Editor ships sooner; CSV reconciliation still needed (R8 risk). |
| **C4-B — First-class Unit entity** | Net-new model + migration; stable keys for membership and instructor assignment. | Cleaner integrity for assignments; new model + migration surface. | Larger effort; CSV import must be reconciled with the entity. |
| **C5-A — Confirm real list only** (cameras + lanes) | Capacity (B6) models only entities that exist; nothing is invented. | No fabricated domain concepts (explicitly forbidden). | A useful subset of R9 ships; "target stands/boards" stay unmapped. |
| **C5-B — Product adds definitions** | Owner supplies definitions/specs for target stands, boards (and decides whether "holes" ever become allocatable). | Needs new domain specs; modeling before definitions would fabricate concepts. | R9 grows accordingly; schedule risk. |
| **C5-C — Defer R9** | No capacity model until the domain exists. | Nothing changes. | R9 stays MISSING-BACKEND; B6 unscheduled. |

**Dependent requirements.** B3, B6; R3, R8, R9.

**Implementation scope.** Backend + DB (model/endpoints/audit) + frontend editor UI (all states per R8's acceptance
criteria); no Android; no protected code.

**Explicit authorization required?** Yes — Stage 4-B explicit written authorization (B3's admin-only endpoints are
security-relevant even though B3 is not on the short "sign-off" list; B6 follows C5).

---

### DG-5 — C2/C3 (target package format)

> **DG-5** · Clarification: C2/C3 (target package format) · Blocks: B7 · Needed by: before 4-B.

> **C2** — For R1, which system is in scope: (a) `TargetDefinition` JSON via the existing Target Designer, (b) TBAS
> vector blueprints (`settings.BLUEPRINTS_DIR`), or (c) both? — Why it blocks: determines endpoints, formats, UI.

> **C3** — What is the "blueprint package" format for R1? No package concept exists in the repo; candidates are a
> TBAS blueprint folder/JSON or an archive containing a `TargetDefinition` + preview. Do not invent — needs a spec. —
> Why it blocks: R1 upload design.

**Current documented status.** OPEN. Recorded facts: two distinct systems exist (TargetDefinition JSON in
`configs/targets/*.json` via the Target Designer; TBAS vector blueprints in an external directory listed only by the
legacy `/pipeline/blueprints` route); **neither is a "package"** — there is no archive/folder upload, no
drag-and-drop, no format validation; `/api/v1/targets*` routes carry no authentication or role check; the Target
Designer is reachable only from the technician operations menu (administrator cannot reach it — R1's acceptance
criteria would expose it to technician **and** administrator, which also depends on DG-1).

**Decision required.**
1. Which target system is in scope (a / b / c above).
2. The exact package definition — owner-supplied spec; the docs list candidates but explicitly refuse to invent one.

**Options and consequences.**

| Option | Description | Security / integrity | UX and effort |
|---|---|---|---|
| **C2-a — TargetDefinition JSON only** | Upload extends the existing designer format. | Existing stored targets remain readable (R1 AC4); no new external dependency. | Smallest scope; validated JSON + preview convention. |
| **C2-b — TBAS blueprints only** | Package work targets the external blueprint directory. | Cross-repo/external-directory dependency; the only current access path is the unauthenticated, double-registered `/pipeline/*` router (D12) — package traffic must **not** route through it without a security review. | Potentially larger integration surface; designer relationship must be defined. |
| **C2-c — Both** | Unifies the two systems or packages both. | Highest complexity; format conflicts must be reconciled. | Largest effort; needs the most specification. |

*Format consequences (C3):* folder/JSON vs archive-with-`TargetDefinition`+preview determine validation rules and
error surfacing (R1 AC3 requires validation errors in the UI); archive upload is a file-parsing surface and must be
validated. **Calibration adjacency:** target creation runs AprilTag calibration code — the gap analysis says to treat
handler edits as calibration-adjacent.

**Dependent requirements.** B7 (role-gating `/api/v1/targets*` + implementing the confirmed format + administrator
access), R1.

**Implementation scope.** Backend (format validation + endpoints) + frontend upload UI (file picker + drag-and-drop,
validation errors); possibly an external directory integration; no Android.

**Explicit authorization required?** Yes — Stage 4-B explicit written authorization; B7 is a named security item
(owner sign-off on enforcement point and error semantics).

---

### DG-6 — C6 (lifecycle semantics)

> **DG-6** · Clarification: C6 (lifecycle semantics) · Blocks: B5 · Needed by: before 4-B.

> **C6** — R6 lifecycle semantics: what does "temporary" mean (delete-on-session-close? N-day TTL? manual purge)?
> What must never be deleted (review shots, pending training batches)? — Why it blocks: storage policy design.

**Current documented status.** OPEN. Recorded facts: no storage policy, TTL, cleanup job, or admin toggle exists;
images are written to `uploads/` and served by an unauthenticated static mount; the only deletion in the codebase is
target preview/config removal. The requirement sets the intent: "Images should be temporary by default; an
administrator can disable that." The requirement also demands that deletion never touches review/training images
(depends on R5) and that baseline images consumed by live scoring are excluded "or evidence their removal is safe
(detection dependency — confirm with protected-core owner)".

**Decision required.**
1. What "temporary" means: delete-on-session-close, N-day TTL, manual purge (or a combination).
2. The **never-delete list** (review shots, pending training batches, and the baseline/session-scoring dependencies).
3. Who enforces and observes it (server-side job; admin toggle; counts/ages observable).

**Options and consequences.**

| Option | Description | Privacy / integrity | Operational effort |
|---|---|---|---|
| **A — Delete on session close** | Immediate reclaim after a session ends. | Most aggressive; must exclude all evidence classes (review marks, training batches, baselines) — complex safety rules; highest risk of destroying pre-classification evidence. | Small job, high correctness burden. |
| **B — N-day TTL** | Scheduled deletion after N days. | Middle ground; requires the same never-delete rules plus a retention window policy. | Scheduled job + observability (R6 AC3). |
| **C — Manual purge** | Admin-triggered cleanup only. | Safest; nothing disappears automatically. | No auto-reclaim; storage grows; human process. |

**Blocking safety note:** the roadmap's do-not list says "do not delete images while R5/B4 is unresolved" — so the
review model (DG-2) and the crop/link design (B4) must land before deletion logic is implemented at all.

**Dependent requirements.** B5; R5/B4 (safety rules); protected-core confirmation for baseline handling; R6.

**Implementation scope.** Backend + DB (persisted setting + lifecycle job + observability) + a small
admin-toggle UI; no Android; protected-core **confirmation** required for the baseline-class question (not a
pipeline change).

**Explicit authorization required?** Yes — Stage 4-B explicit written authorization (B5); plus the protected-core
owner's confirmation on baseline removal safety.

---

### DG-7 — C8 (WS accepted for realtime)

> **DG-7** · Clarification: C8 (WS accepted for realtime) · Blocks: R12-B implementation choice · Needed by: before
> any realtime UI work.

> **C8** — R12(B): SSE does not exist; the real channel is the authenticated per-session WebSocket. Confirm
> WebSocket is acceptable for the real-time score requirements. — Why it blocks: implementation choice.

**Current documented status.** OPEN (unanswered). Recorded facts: **no SSE endpoint exists anywhere** in the
backend; real-time delivery is the authenticated per-session WebSocket `/ws/session/{session_id}` with events
`SHOT_DETECTED`, `SHOT_UPDATED`, `SHOT_DELETED`, `SHOTS_CLEARED`, `BASELINE_UPLOADED`, `SESSION_CLOSED`; the web
client already consumes it; Android consumes the same realtime events; live grouping/total are computed client-side
from real shot data; "application" is not a live metric.

**Decision required.** Confirm WebSocket as the realtime mechanism for R12-B (retiring the SSE wording), or mandate
adding an SSE endpoint.

**Options and consequences.**

| Option | Description | Security | Effort / UX |
|---|---|---|---|
| **A — Accept WS** | R12-B's acceptance criteria are interpreted against the existing authenticated WS. | No new surface; the channel already authenticates (session or bearer identity resolution). | Zero backend work; R12-B is already functionally real; only the requirement's wording changes. |
| **B — Mandate SSE** | Add a new server-push endpoint in addition to / instead of WS. | New streaming surface that must carry its own authentication and authorization — additional risk area. | New backend endpoint + client migration + Android parity; no documented functional gain over WS. |

**Dependent requirements.** R12-B; "before any realtime UI work" — i.e., before any new realtime surface is built on
either choice.

**Implementation scope.** Option A: no code (documentation/acceptance reword only). Option B: backend + both clients;
no DB, no protected code required by the choice itself.

**Explicit authorization required?** Option A: none beyond standing stage rules. Option B: Stage 4-B (new backend
endpoint) with its own auth review.

---

### DG-8 — C11 (camera status scope)

> **DG-8** · Clarification: C11 (camera status scope) · Blocks: A5 probing, C2 · Needed by: before A5 upgrade / 4-C.

> **C11** — R11: with a single global camera service, "all camera statuses" can only mean "status per mapped lane
> camera *source*" (requiring a new probe policy). Confirm scope, or defer until multi-camera support exists. — Why
> it blocks: R11 design.

**Current documented status.** OPEN. Recorded facts: one global `camera_service`; `ping` reports the single service
only; per-lane sources exist as stored mappings; `test-connection` probes a source but all camera endpoints are
unauthenticated and ungated; there is no enumeration endpoint and no per-camera truth to display. Stage 4-A shipped
the display-only mapping list with "known mapping" + "not configured / not probed" states — explicitly not a status
system, pending this gate.

**Decision required.** Whether "all camera statuses" is scoped to *per-mapped-lane-source status with a new probe
policy* (and what that policy is), or deferred until multi-camera support exists.

**Options and consequences.**

| Option | Description | Security / reliability | UX and effort |
|---|---|---|---|
| **A — Per-source status with a new probe policy** | Statuses derive from real probes of mapped sources; "unknown" must remain distinct from "offline"; probing policy (which sources, when, how often) must be specified. | Probing multiple sources against a single-service architecture has recorded side-effect risks (socket/permission churn — R11 risk); probe capability must not remain anonymously callable (4C-1 auth); no fabricated statuses allowed. | Honest technician overview; requires backend probe/registry work (4C-2's architectural decision: probe service vs registry) + frontend upgrade. |
| **B — Defer** | Keep the display-only list (current 4-A state) until multi-camera support exists. | No device-churn risk; no new unauthenticated surface. | No statuses until 4-C; the list honestly says "not probed". |

**Dependent requirements.** A5 upgrade (probing), 4C-2 (multi-camera enumeration/status architecture); R11, R7 (feed
scoping) — all in Stage 4-C.

**Implementation scope.** Backend (probe policy/service or registry) + frontend list upgrade; protected camera-route
surface.

**Explicit authorization required?** Yes — Stage 4-C: named written authorization for the protected routes (4C-1
"Modifies protected routes → named written authorization"; 4-C gates require device-in-the-loop verification and an
explicit rollback plan). DG-8 itself must be answered **before** 4-C work starts.

---

## 3. Clarification register (verbatim) and coverage

Every clarification C1–C11, exactly as recorded in `PRODUCT-REQUIREMENTS.md`, and the gate that carries it:

| # | Question (verbatim) | Why it blocks (verbatim) | Gate |
|---|---|---|---|
| C1 | Confirm "administrator" = the backend `developer` role (no literal `admin` role exists in `UserRole`: shooter/instructor/technician/developer — `backend/app/core/roles.py`). | R2, R4, R8 wording and UI labels. | DG-1 |
| C2 | For R1, which system is in scope: (a) `TargetDefinition` JSON via the existing Target Designer, (b) TBAS vector blueprints (`settings.BLUEPRINTS_DIR`), or (c) both? | Determines endpoints, formats, UI. | DG-5 |
| C3 | What is the "blueprint package" format for R1? No package concept exists in the repo; candidates are a TBAS blueprint folder/JSON or an archive containing a `TargetDefinition` + preview. Do not invent — needs a spec. | R1 upload design. | DG-5 |
| C4 | "Unit editor" scope for R8: membership edits within existing `UnitShooter.unit_number` strings only (no Unit table exists), or does the product want a first-class Unit entity? | Determines model work. | DG-4 |
| C5 | R9 resource list: only cameras and lanes exist as real resources; "target stands", "boards" have no representation; "holes" are bullet detections (`SessionPoint`), not an allocatable resource. Confirm the intended list before any capacity model. | R9 model design. | DG-4 |
| C6 | R6 lifecycle semantics: what does "temporary" mean (delete-on-session-close? N-day TTL? manual purge)? What must never be deleted (review shots, pending training batches)? | Storage policy design. | DG-6 |
| C7 | R5/R12(D) review semantics: is "needs review" distinct from "invalid shot"? Should "exclude" remove an item from the queue? Current backend conflates them and this needs a product decision + schema change. | Review workflow correctness. | DG-2 |
| C8 | R12(B): SSE does not exist; the real channel is the authenticated per-session WebSocket. Confirm WebSocket is acceptable for the real-time score requirements. | Implementation choice. | DG-7 |
| C9 | R10 identity: how does a signed-in shooter account map to a shooter/unit record (`UnitShooter.shooter_id`)? No link exists today. | Ownership enforcement design. | DG-3 |
| C10 | R10 message: confirm the exact string "No active session for your unit" replaces the current web/Android idle texts, and on which surfaces (web, Android, both). | UI strings + tests. | DG-3 |
| C11 | R11: with a single global camera service, "all camera statuses" can only mean "status per mapped lane camera source" (requiring a new probe policy). Confirm scope, or defer until multi-camera support exists. | R11 design. | DG-8 |

Coverage check: every clarification C1–C11 is carried by exactly one gate; every gate carries at least one
clarification; DG-2 additionally carries the kiosk-fate question from roadmap Principle 5 (it has no C-number).

---

## 4. Stage classification — what must be decided before 4-B vs what gates 4-C

**Prerequisites for Stage 4-B** (per the register's "Needed by" column and the 4-B items they block):

| Gate | Blocks (4-B items) | Note |
|---|---|---|
| DG-1 | B1 (mobile administrator restriction) | also re-checks the already-shipped A1/A6 labels |
| DG-2 | B2c, B8 (+ A3 payload design, already handled conservatively) | review model + kiosk fate |
| DG-3 | B2b (+ Android text) | identity + exact message |
| DG-4 | B3, B6 | unit model + resource list |
| DG-5 | B7 | target system + package spec |
| DG-6 | B5 | lifecycle semantics |

**Not required for 4-B:** DG-7 (needed "before any realtime UI work" — can be answered any time; the existing
realtime surfaces already use the WS), DG-8 (camera scope — 4-C prerequisite).

**Authorization still required for 4-B itself** (independent of the gates): Stage 4-B "requires explicit written
authorization"; "None may be started on the strength of this document alone"; every security item — **B1, B2b, B2c,
B7 — requires the owner to sign off on the enforcement point and its error semantics before implementation**. B2a
(route-order fix) needs no gate but still needs 4-B authorization; B2b/B2c also require the DG-2/DG-3 answers as
inputs.

**What requires separate written authorization for Stage 4-C:** all of it. Stage 4-C is "Camera/device capabilities
(protected; last)"; its items modify protected routes/behavior (4C-1 explicitly "named written authorization");
4-C gates require device-in-the-loop verification (no simulated statuses), protected-core diff review by the owner,
and an explicit rollback plan. **DG-8 is the only gate listed as a 4-C prerequisite** ("before A5 upgrade / 4-C").
Additionally, two 4-B items touch protected-adjacent code and carry their own named-authorization conditions: B4
("if linkage must be written by `/shots/detect` or `/camera/fire`, treat as protected-adjacent and require named
authorization") and B7 (target creation runs AprilTag calibration code — "treat handler edits as calibration-adjacent").

---

## 5. Gate dependencies and recommended decision order

**Documented and derived dependencies.**

- **DG-1 → everything labeled "administrator":** DG-4 (B3 admin-only endpoints), DG-5 (R1 administrator access),
  DG-2/B1 policy. Cheapest to answer; wording ripples everywhere.
- **DG-4 → DG-3 (soft):** the identity mapping keys on the roster/unit model DG-4 settles (strings vs first-class
  Unit entity affects how stable the `shooter_id` mapping and its administration are). C9's mechanism can be decided
  at concept level first, but finalizing it should follow DG-4.
- **DG-2 → DG-6:** lifecycle safety rules are defined by "what must never be deleted", which depends on the review
  model DG-2 settles; the roadmap additionally forbids deletion work while R5/B4 is unresolved.
- **DG-2 ↔ kiosk ↔ DG-3 (rollout):** the kiosk decision changes what signed-out callers can do on the same routes
  B2b authenticates; both feed the same rollout.
- **DG-5, DG-7 independent** of the others.
- **DG-8 last** (4-C; depends on 4C-2's architecture decision which it informs).

**Recommended order** (aligned with the roadmap's 4-B execution order B2a → B1 → B2b → B2c → B8 → B3 → B4 → B5 →
B6 → B7):

1. **DG-1** — identity of "administrator"; unblocks B1 and stabilizes all wording.
2. **DG-2** — review semantics + kiosk fate; unblocks B2c, B8 and the rollout behavior of B2b; closes the largest
   defect cluster (D2/D3/D4).
3. **DG-3** — shooter identity mechanism + exact-message surfaces; unblocks B2b.
4. **DG-4** — unit model + resource list; unblocks B3/B6; feeds DG-3's finalization.
5. **DG-5** — target system + package spec; unblocks B7.
6. **DG-6** — lifecycle semantics; unblocks B5 (after DG-2).
7. **DG-7** — WS ratification; answer any time before new realtime UI work.
8. **DG-8** — camera status scope; before any A5 upgrade / 4-C.

Item 1 of the execution order (Stage 4-A) is already complete; no 4-B item may start until its gate(s) above are
answered **and** 4-B authorization is granted.

---

## 6. Frontend-only vs backend / database / Android / protected work

Per requirement, what can remain frontend-only (as of the Stage 4-A record) and what cannot honestly be done without
the other layers:

| Req | Frontend-only (status) | Backend / DB | Android | Protected camera/device |
|---|---|---|---|---|
| R1 | Administrator reachability of the Target Designer is a UI change, but only meaningful with server role enforcement | Route authorization + package implementation (B7) | — | AprilTag calibration-adjacent code — care/named decision if edited |
| R2 | Web: nothing left (admin UI already developer-only) | Mobile auth role gate (B1) | Remove/dev-restrict DEVICES/AUDIT if workstation-only holds; align the phantom `manual-login` contract (D11) | — |
| R3 | Nothing honest (scoping must be server-side) | Assignment model + session-route authorization (B2b/B3) | — | — |
| R4 | **Done** (Stage 4-A hotbar); labels revisited only if DG-1 resolves differently | — | Already ships a bar; no change | — |
| R5 | Frontend quality done (4-A) | Review field + crop/link persistence + export path (B2c/B4) | — | Linkage written by `/shots/detect` or `/camera/fire` → named authorization |
| R6 | Admin toggle UI (small) | Policy + lifecycle job + observability (B5) | — | Baseline-safety confirmation with protected-core owner |
| R7 | — | Policy in the API/auth layer (4C-1) | Consumes the result (4C-4) | **Yes — protected camera routes, named written authorization** |
| R8 | Editor UI after endpoints exist | Endpoints + authorization + model + audit (B3) | — | — |
| R9 | Capacity UI after the model exists | Capacity model + enforcement (B6, after C5) | — | — |
| R10 | Honesty fixes done (4-A); message/filter follow-up | Ownership model + route-order fix (B2a/B2b) | Exact message + filtered call (B2b) | — |
| R11 | Display-only mapping list done (4-A) | Multi-camera enumeration/status (4C-2) | Technician parity (4C-4) | **Yes — probing/auth (4C-1/4C-2)** |
| R12 | (C) view-on-target/roster honesty done (4-A); B already uses WS | (A/D) scoping + review semantics (B2b/B2c); (C) decide whether per-lane drill/round state must persist server-side; B2a | — | — |

Summary: **only R4 is fully frontend-only and complete.** R10/R11/R12's honesty slices were delivered in 4-A as
frontend-only work; **every remaining acceptance criterion across R1–R3, R5–R9, R10–R12 requires backend, database,
Android, and/or protected camera work**, all of which is 4-B/4-C territory and unauthorized today.

---

## 7. Decisions reserved to the product owner (must not be guessed by the implementer)

1. **C1 / DG-1** — confirm "administrator" = `developer` (or specify an alternative; none exists).
2. **C7 / DG-2** — review-state model (dedicated field vs documented convention) and approve/exclude semantics
   (does exclude remove from the queue; which state records it).
3. **Kiosk fate / DG-2** — view-only kiosk vs retirement (Principle 5 explicitly requires this decision).
4. **C9 / DG-3** — the shooter↔roster identity mechanism (docs list no candidates; needs owner design + where it is
   administered).
5. **C10 / DG-3** — exact message surfaces (web / Android / both).
6. **C4 / DG-4** — unit editor scope (strings-only vs first-class Unit entity).
7. **C5 / DG-4** — R9 resource list (confirm real entities; add specs; or defer).
8. **C2/C3 / DG-5** — target system scope and the package format spec.
9. **C6 / DG-6** — "temporary" definition + the never-delete list (incl. the baseline-class question shared with the
   protected-core owner).
10. **C8 / DG-7** — WS acceptance (or commission SSE).
11. **C11 / DG-8** — camera status scope (per-source probing policy vs defer).
12. **R2 policy (B1 input)** — how existing paired administrator devices are handled: blocked at next auth, or
    revoked (R2 acceptance criterion 2 offers exactly these two, and requires an explicit choice).
13. **B4 authorization posture** — may shot↔capture linkage be written by `/shots/detect` or `/camera/fire` (named
    authorization), or must the design be derive-only from persisted frames + coordinates (the roadmap's preferred
    design)?
14. **B8 scope** — must per-lane drill/round state be persisted server-side ("if required by the product"), or does
    session-scoped labeling suffice?

Everything above is a product (or protected-core-owner) answer; the discovery set contains no recorded decision for
any of them, and the implementation constraints (Principles 1–6, no fabricated data, no navigation-only enforcement,
no review markers in scoring columns) do not substitute for the answers.

---

## 8. Not gates — documented outcomes that must not be re-litigated accidentally

These are implementation-level decisions already recorded (Stage 4-A / roadmap principles); they constrain gate
options but do not resolve any gate:

- **A6 signed-out bar:** the web hotbar renders nothing when signed out (fail-closed) — this is about the *bar*, not
  the kiosk-fate gate (DG-2), which is about session control on authenticated routes.
- **A3 payload hygiene:** the frontend now sends only `is_valid` and verifies outcomes by queue re-read; Exclude and
  mark-for-review are disabled pending DG-2. Nothing unpersisted is ever sent.
- **Standing principles:** protected core untouchable without named authorization; no fabricated data/statuses; no
  navigation-only enforcement; no review state in scoring columns; nothing committed/pushed; `start_platform.py`
  untouched.
- **Defect items already closed by 4-A** (D5–D8 frontend halves) and **not requiring any gate:** B2a (route-order
  fix) needs no gate answer — only 4-B authorization.

---

## 9. Answer sheet (blank — for the product owner)

No row below is filled: nothing in this document decides a gate.

| Gate | Decision (owner) | Option chosen | Date | Initials |
|---|---|---|---|---|
| DG-1 | | | | |
| DG-2 (review) | | | | |
| DG-2 (kiosk) | | | | |
| DG-3 (C9 identity) | | | | |
| DG-3 (C10 surfaces) | | | | |
| DG-4 (C4 unit model) | | | | |
| DG-4 (C5 resource list) | | | | |
| DG-5 (C2/C3) | | | | |
| DG-6 (C6) | | | | |
| DG-7 (C8) | | | | |
| DG-8 (C11) | | | | |
| R2 paired-device policy | | | | |
| B4 linkage authorization posture | | | | |
| B8 drill/round persistence | | | | |

**Stage 4-E note (2026-10-17):** decisions for DG-1–DG-8 have since been supplied by the product owner and recorded
in §10 (status: *supplied for discussion — not formal closure; no implementation authorization*). The R2/B4/B8 rows
above and the other items in §11 remain open. The blank rows are preserved as the Stage 4-D template.

---

## 10. Recorded owner decisions — supplied 2026-10-17

**Status of every record in this section:**
**Owner decision supplied for discussion — formal gate closure and implementation authorization remain separate.**

The product owner supplied the decisions below on 2026-10-17. They are recorded as supplied; they do not close a gate,
do not satisfy the Stage 4-B sign-off requirements (§12), and do not authorize Stage 4-B or Stage 4-C work.

| Gate | Clarification | Supplied decision |
|---|---|---|
| DG-1 | C1 | Option A — administrator = existing backend `developer` role |
| DG-2 (review) | C7 | Option A — dedicated persisted review state |
| DG-2 (kiosk) | kiosk fate (Principle 5) | Option A — anonymous view-only retained; all mutations authenticated |
| DG-3 (identity) | C9 | Option A — administrator-managed account↔shooter links |
| DG-3 (message) | C10 | Option C — exact message on both web and Android |
| DG-4 (unit model) | C4 | Option B — first-class Unit entity |
| DG-4 (resources) | C5 | Option A — existing camera/lane resources only |
| DG-5 | C2/C3 | Option A for both — `TargetDefinition` JSON only |
| DG-6 | C6 | 30-day TTL with preservation rules and an admin disable control |
| DG-7 | C8 | Option A — existing authenticated WebSocket accepted |
| DG-8 | C11 | Option B — defer probing; keep display-only list |

### DG-1 — C1: Administrator role

**Decision supplied (2026-10-17): Option A.**

- Administrator means the existing backend `developer` role.
- No separate `admin` role is requested under this decision.
- The mobile administrator restriction still requires separate Stage 4-B authorization.

### DG-2 — C7: Review semantics

**Decision supplied (2026-10-17): Option A.**

- Introduce a dedicated persisted review state, separate from shot validity and scoring fields.
- Approve and Exclude must have explicitly defined, server-verified semantics.
- Do not write review markers into scoring columns.

### DG-2 — Kiosk fate

**Decision supplied (2026-10-17): Option A.**

- Retain anonymous view-only workspace access.
- All mutations require authentication and appropriate server-side role authorization.
- Do not implement an anonymous mutation bypass.

### DG-3 — C9: Shooter identity mapping

**Decision supplied (2026-10-17): Option A.**

- Use administrator-managed links between login accounts and existing shooter records.
- Enforce ownership server-side.
- Preserve or safely reconcile links during roster imports.
- The exact administration, validation, unlinking, and reassignment behavior still requires a technical specification.

### DG-3 — C10: Shooter idle message

**Decision supplied (2026-10-17): Option C.**

- Use the exact message `No active session for your unit` on both web and Android.
- Display this only when the system can reliably establish that the signed-in shooter's unit has no active session.
- Do not represent request failures as an empty session result.

### DG-4 — C4: Unit model

**Decision supplied (2026-10-17): Option B.**

- Introduce a first-class Unit entity with stable identity.
- Reconcile existing CSV roster-import behavior with units, shooter memberships, instructor assignments, and account
  links.
- The data model and migration still require design and implementation authorization.

### DG-4 — C5: Resource capacity

**Decision supplied (2026-10-17): Option A.**

- Limit the initial capacity model to existing camera and lane resources.
- Do not invent target-stand or board entities.
- Capacity enforcement remains unimplemented until authorized.

### DG-5 — C2/C3: Target system and package format

**Decision supplied (2026-10-17): Option A for both decisions.**

- Scope the workflow to `TargetDefinition` JSON only.
- The upload format is validated `TargetDefinition` JSON.
- Required fields, validation rules, preview behavior, error reporting, and safe import behavior must be specified
  before implementation.
- Technician and administrator permissions must eventually be enforced server-side.
- Do not modify AprilTag calibration-adjacent code without the required named authorization.

### DG-6 — C6: Image retention

**Decision supplied (2026-10-17): 30-day TTL.**

- Preserve review shots, pending training-batch images, and baseline images from automatic deletion until their
  safety is verified.
- Include an administrator control to disable automatic cleanup.
- The meaning of the toggle, retention eligibility rules, cleanup observability, and error/recovery behavior still
  need specification.
- Baseline-image handling requires explicit confirmation from the protected-core owner.
- Do not implement deletion until the review model, image linkage, preservation rules, and baseline safety are
  settled.

### DG-7 — C8: Realtime transport

**Decision supplied (2026-10-17): Option A.**

- Accept the existing authenticated per-session WebSocket instead of requiring SSE.
- Update the requirement wording from SSE to WebSocket.
- This decision does not authorize new realtime UI or backend work.
- Do not invent a live application metric that the existing event/data model does not provide.

### DG-8 — C11: Camera status

**Decision supplied (2026-10-17): Option B.**

- Defer probing.
- Keep the current honest, display-only camera mapping list until multi-camera architecture and probe safety are
  designed.
- Continue distinguishing known mappings from unknown/not-probed status and request failures.
- Do not display fabricated online/offline status.
- Do not begin Stage 4-C or alter protected camera/device code.

---

## 11. Outstanding owner decisions (still open — do not infer answers)

**Status: OPEN — not decided by the supplied 2026-10-17 decisions.** These remain reserved to the product owner. This
section reflects the post-supply state and supplements §7 (the Stage 4-D reserved-decisions list); §7's items not
covered by the supplied decisions remain open with it.

1. **R2 paired-device policy:** block existing paired administrator devices at their next authentication or revoke
   them.
2. **B4 image linkage posture:** derive linkage only from persisted frames and coordinates, or separately consider
   explicitly authorized protected-adjacent write paths.
3. **B8 drill/round persistence:** server-persist per-lane drill/round state or use session-scoped labeling.
4. **Shooter-account linking details:** administration, verification, reassignment, unlinking, and roster-import
   reconciliation.
5. **Unit/CSV reconciliation:** stable unit IDs, renamed/removed units, instructor assignments, and membership
   changes.
6. **Target JSON contract:** required schema, validation, preview generation, duplicate handling, and import failure
   behavior.
7. **Retention policy details:** eligibility, cleanup observability, toggle behavior, recovery, and baseline safety
   confirmation.
8. **Review action contract:** precise state transitions for Approve and Exclude, queue membership, auditability, and
   error semantics.
9. **Kiosk access policy:** exact publicly viewable surfaces and confirmation that all mutations are server-authorized.

---

## 12. Stage 4-B authorization checklist (nothing here is satisfied yet)

**Recording a product decision does not grant implementation authorization.** Every item below must be completed
before Stage 4-B may begin. None of them is satisfied by this document.

- [ ] Formal review of the supplied product decisions and outstanding specifications (the §10 records are *supplied
      for discussion* only until formally closed against §11).
- [ ] Explicit written authorization to begin Stage 4-B.
- [ ] Named owner sign-off on enforcement points and error semantics for **B1, B2b, B2c, and B7**.
- [ ] Separate authorization for the **B2a** route-order repair (no decision gate applies; 4-B authorization does).
- [ ] DG-2 review-state and kiosk specifications (exact server semantics; exact publicly viewable surfaces; proof
      that all mutations are server-authorized).
- [ ] DG-3 identity-link and ownership-enforcement design.
- [ ] DG-4 Unit model and CSV reconciliation design.
- [ ] DG-5 validated `TargetDefinition` JSON contract.
- [ ] DG-6 image-linkage and retention safety design, including protected-core-owner confirmation for baseline
      handling.
- [ ] Tests and rollback planning appropriate to each authorized change.
- [ ] File-by-file scope review ensuring detection/scoring and camera-core paths remain protected.

---

## 13. Stage 4-C status — separately gated; not authorized

- **DG-8 (C11) selected defer-probing (2026-10-17):** no probing work; the display-only camera mapping list stays as
  shipped in Stage 4-A, still distinguishing known mappings from unknown/not-probed status and request failures, with
  no fabricated online/offline status.
- **Stage 4-C is not authorized.** Nothing in this document authorizes camera/device work.
- Any future Stage 4-C proposal requires **separate named written authorization**, protected-core diff review,
  device-in-the-loop verification, and an explicit rollback plan (roadmap 4-C gates; `PROTECTED-CORE.md`).
- **Do not change:** protected camera routes, capture behavior, stream quality, multi-camera enumeration, CV/OpenCV,
  YOLO, detection, localization, scoring, or image preprocessing.

---

Cross-references: `PRODUCT-REQUIREMENTS.md` (requirements + clarifications) · `REQUIREMENT-GAP-ANALYSIS.md`
(evidence + defect register) · `ROLE-CAPABILITY-MATRIX.md` (authorization truth) · `RESOURCE-AND-CAMERA-MATRIX.md`
(camera/resource/storage facts) · `IMPLEMENTATION-ROADMAP.md` (stages, gates, execution order) · `TEST-BASELINE.md`
§9–§10 (gate numbers to date).
