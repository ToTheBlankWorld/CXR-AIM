# TARIS — Stage 4-F: Stage 4-B Authorization Readiness Review

**Date:** 2026-10-17 · **Branch:** `main` · **HEAD:** `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b`
**Type:** documentation-only assessment. **No gate is closed, no decision changed, no implementation authorized.**

This review reflects only the documentation available during Stage 4-F at the HEAD above: the Stage 4-D/4-E decision
register (`DECISION-GATE-REVIEW.md` §§1–13), the requirements (`PRODUCT-REQUIREMENTS.md`), the evidence register
(`REQUIREMENT-GAP-ANALYSIS.md`), the plan (`IMPLEMENTATION-ROADMAP.md`), the protected inventory
(`PROTECTED-CORE.md`), the authorization truth (`ROLE-CAPABILITY-MATRIX.md`), the camera/resource facts
(`RESOURCE-AND-CAMERA-MATRIX.md`) and the test record (`TEST-BASELINE.md`). Every supplied decision remains at its
recorded status: **Owner decision supplied for discussion — formal gate closure and implementation authorization
remain separate.** The Stage 4-B authorization checklist (`DECISION-GATE-REVIEW.md` §12) remains fully unchecked;
§13 (Stage 4-C) stands.

---

## 1. Purpose, method and vocabulary

### 1.1 What this document does

1. Assesses DG-1…DG-8 against the requirements, the evidence register and the roadmap — decision sufficiency,
   missing specifications, required sign-offs, relevant roadmap items, readiness (§3).
2. Builds a blocker matrix covering the Stage 4-B prerequisites and the relevant roadmap items (§5).
3. Separates owner decisions from technical design, authorization and verification (§6).
4. Proposes the smallest coherent Stage 4-B implementation sequence for later explicit approval (§7).
5. Lists documentation-only preparation that can proceed before authorization (§8).
6. Records Stage 4-C status (§9).

### 1.2 Ground rules applied

- Selecting an option is not gate closure, and never counts as implementation authorization.
- No supplied decision is reworded, extended or invented; the §10 records are preserved exactly.
- Roadmap IDs (B1…B8, 4C-1…4C-4) are used only as the documents define them. Where a concern has **no** roadmap ID,
  the entry says so and marks the classification "to confirm".
- "Ready" never means "authorized": every implementation slice still requires the §12 checklist and explicit written
  approval.

### 1.3 Readiness vocabulary

**Gate readiness (§3):**

| Value | Meaning |
|---|---|
| **READY** | The decision is specific enough that implementation planning can proceed; only engineering specification and the normal authorization steps remain. |
| **CONDITIONALLY READY** | Direction is clear, but a named specification and/or sign-off must be produced first. |
| **BLOCKED** | Implementation planning cannot be completed until another unresolved item (gate, design, or confirmation) lands first. |

**Matrix readiness (§5):** `READY FOR PROPOSAL` · `BLOCKED` · `OUT OF SCOPE` — with "classification to confirm" where
the documents do not establish the relationship.

---

## 2. Supplied decisions — preserved as recorded (Stage 4-E, 2026-10-17)

**Status of every record below: Owner decision supplied for discussion — formal gate closure and implementation
authorization remain separate.** They are reproduced here for the readiness assessment only; the authoritative text
and sub-records are `DECISION-GATE-REVIEW.md` §10, unchanged by this document.

| # | Gate | Supplied decision (unchanged) | Roadmap items it bears on |
|---|---|---|---|
| 1 | DG-1 (C1) | Administrator = the existing backend `developer` role; no separate admin role; the mobile restriction still requires Stage 4-B authorization | B1 |
| 2 | DG-2 review (C7) | Dedicated persisted review state, separate from validity/scoring; Approve and Exclude must have explicitly defined, server-verified semantics; no review markers in scoring columns | B2c |
| 3 | DG-2 kiosk (Principle 5) | Anonymous view-only workspace access retained; all mutations require authentication and server-side role authorization; no anonymous mutation bypass | B2b (rollout) |
| 4 | DG-3 identity (C9) | Administrator-managed account↔shooter links; ownership enforced server-side; links preserved or safely reconciled during roster imports; administration/validation/unlink/reassignment still require a technical specification | B2b, B3 |
| 5 | DG-3 message (C10) | Exact message `No active session for your unit` on web and Android, only when the signed-in shooter's unit is reliably shown to have no active session; request failures are never shown as an empty result | B2b, Android text |
| 6 | DG-4 unit model (C4) | First-class Unit entity with stable identity; CSV roster-import behavior reconciled with units, memberships, instructor assignments and account links; data model and migration still require design and authorization | B3 |
| 7 | DG-4 capacity (C5) | Initial capacity model limited to existing camera and lane resources; no invented target-stand/board entities; enforcement unimplemented until authorized | B6 |
| 8 | DG-5 (C2/C3) | `TargetDefinition` JSON only; upload format = validated `TargetDefinition` JSON; required fields/validation/preview/error/safe-import behavior still need specification; technician+administrator permissions eventually enforced server-side; AprilTag-adjacent code untouched without named authorization | B7 |
| 9 | DG-6 (C6) | 30-day TTL; review shots, pending training-batch images and baseline images preserved from automatic deletion until safety is verified; administrator control can disable automatic cleanup; toggle semantics/eligibility/observability/recovery still need specification; baseline handling needs protected-core-owner confirmation; no deletion until the review model, image linkage, preservation rules and baseline safety are settled | B5 |
| 10 | DG-7 (C8) | Existing authenticated per-session WebSocket accepted instead of SSE; requirement wording updated SSE→WebSocket; no new realtime UI/backend work authorized; no invented live application metric | (none identified) |
| 11 | DG-8 (C11) | Defer probing; keep the honest display-only camera mapping list (known mapping vs unknown/not-probed vs request failure); no fabricated online/offline status; do not begin Stage 4-C or alter protected camera/device code | (none in 4-B) |

---

## 3. Gate-by-gate readiness

### 3.0 Summary

| Record | Decision supplied | Sufficient for planning? | Roadmap items | Readiness |
|---|---|---|---|---|
| DG-1 | admin = `developer` | Yes (the mapping) | B1 | **CONDITIONALLY READY** — R2 paired-device policy + B1 sign-off |
| DG-2 review | dedicated persisted review state | Direction only | B2c | **CONDITIONALLY READY** — review-state spec + B2c sign-off |
| DG-2 kiosk | anonymous view-only; mutations authenticated | Direction only | B2b (rollout) | **CONDITIONALLY READY** — boundary spec (§11.9) |
| DG-3 identity | administrator-managed links | Direction only | B2b, B3 | **CONDITIONALLY READY** — identity design (§11.4) |
| DG-3 message | exact string, both surfaces | Yes (the wording) | B2b, Android | **CONDITIONALLY READY** — identity resolution + filtered call |
| DG-4 unit model | first-class Unit entity | Direction only | B3 | **CONDITIONALLY READY** — model/CSV design (§11.5) |
| DG-4 capacity | cameras + lanes only | Direction only | B6 | **CONDITIONALLY READY** — capacity spec |
| DG-5 | `TargetDefinition` JSON only | Direction only | B7 | **CONDITIONALLY READY** — JSON contract + B7 sign-off |
| DG-6 | 30-day TTL + preservation | Direction only | B5 | **BLOCKED** — depends on B2c + B4 + baseline confirmation |
| DG-7 | WebSocket accepted | Yes | (none identified) | **READY** — wording update; confirm "no item" |
| DG-8 | defer probing | Yes (deferral) | (none) | **READY** — no action for 4-B |

No row above is a gate closure. Each entry is expanded below with the six requested fields.

### 3.1 DG-1 — C1: Administrator role

- **Owner decision supplied:** Option A — administrator = existing `developer` role; no separate `admin` role; the
  mobile restriction still requires separate Stage 4-B authorization.
- **Sufficient for implementation planning?** The role mapping itself is unambiguous. What is *not* supplied: the
  R2 paired-device policy (§11.1) — how already-paired administrator devices are handled (R2 acceptance criterion 2
  requires exactly the block-at-auth vs revoke choice).
- **Missing specifications:** mobile-login refusal error semantics (non-leaking, server-side); the D11
  `manual-login` alignment side (backend route vs Android contract fix) — both draftable as technical proposals.
- **Required owner sign-offs:** B1 — enforcement point and error semantics (roadmap 4-B gate; §12 item 3).
- **Relevant roadmap items:** B1 (D10, D11).
- **Readiness: CONDITIONALLY READY** — the mapping is settled; B1 cannot be proposed as final until the R2
  paired-device policy is answered and the B1 sign-off is given.

### 3.2 DG-2 (review) — C7: Review semantics

- **Owner decision supplied:** Option A — dedicated persisted review state, separate from validity/scoring; Approve
  and Exclude must have server-verified semantics; no review markers in scoring columns.
- **Sufficient for implementation planning?** Direction yes; the state model is insufficient as-is: the exact
  transitions (what Approve writes, what Exclude writes), queue membership rule, auditability (who/when), and error
  semantics are unspecified (§11.8).
- **Missing specifications:** the review-state specification, including *where* the state persists — `models.py` and
  `schemas.py` are whole-file protected today (`PROTECTED-CORE.md` §1.2), so the storage location is itself a
  protected-file posture question (see §4, item 5).
- **Required owner sign-offs:** B2c — enforcement point and error semantics.
- **Relevant roadmap items:** B2c (D2, D3, D4); the DG-2 register line also lists B8 (see the B8 row in §5), and
  the 4-A Exclude re-enable is a recorded carry-over.
- **Readiness: CONDITIONALLY READY** — condition: review-state specification drafted and reviewed, then B2c
  sign-off.

### 3.3 DG-2 (kiosk) — anonymous view-only

- **Owner decision supplied:** Option A — anonymous view-only workspace access retained; all mutations require
  authentication and server-side role authorization; no anonymous mutation bypass.
- **Sufficient for implementation planning?** Direction yes; the boundary list is missing: which exact surfaces
  remain publicly viewable (§11.9) and the demonstration that every mutation is (or will be) server-authorized.
  Today session create/start/close, shots, camera, units and targets are all unauthenticated
  (`ROLE-CAPABILITY-MATRIX.md` §4; D13).
- **Missing specifications:** kiosk boundary specification — enumerate anonymous GETs vs mutations, against
  `ROUTE-INVENTORY.md`; confirm signed-out session control ends (technician login required) as the rollout meaning
  of "all mutations authenticated".
- **Required owner sign-offs:** covered by the B2b sign-off (rollout behavior) — no separate named sign-off exists
  in the documents.
- **Relevant roadmap items:** B2b (kiosk rollout); cross-cutting to any route authorization.
- **Readiness: CONDITIONALLY READY** — condition: boundary specification + confirmation that all mutations are
  server-authorized.

### 3.4 DG-3 (identity) — C9: Account↔shooter links

- **Owner decision supplied:** Option A — administrator-managed links between login accounts and existing shooter
  records; ownership enforced server-side; links preserved or safely reconciled during roster imports; the exact
  administration, validation, unlinking and reassignment behavior still requires a technical specification.
- **Sufficient for implementation planning?** Mechanism direction yes; mechanics no: link storage shape, the admin
  surface, how a link is created/verified, reassignment, unlinking, orphaning rules, and import reconciliation
  semantics are all unspecified (§11.4).
- **Missing specifications:** identity-link and ownership-enforcement design — drafted jointly with the DG-4 unit
  model design (units becoming first-class changes what reconciliation means).
- **Required owner sign-offs:** falls within the B2b scope (ownership enforcement) and whatever item carries the
  admin surface; a security review applies to the ownership paths; no separately named sign-off exists beyond
  B2b/B3 authorizations.
- **Relevant roadmap items:** B2b (ownership + "your unit" message), B3 (admin surface likely lands with the unit
  editor; placement to be confirmed in the file-scope pass).
- **Readiness: CONDITIONALLY READY** — condition: the design is drafted; finalization is coupled to the DG-4 unit
  model.

### 3.5 DG-3 (message) — C10: Shooter idle message

- **Owner decision supplied:** Option C — exact string `No active session for your unit` on web and Android; shown
  only when absence is reliably established; request failures never rendered as an empty result.
- **Sufficient for implementation planning?** The text and conditions are final. What the message needs first is
  the server contract that can "reliably establish" unit membership: identity resolution (§3.4) plus the B2b
  filtered call. Implementing the message before the identity link exists would misrepresent real state.
- **Missing specifications:** none product-side; technical: filtered-call contract (interim behavior until B3
  assignments exist) and the Android surface change scope.
- **Required owner sign-offs:** covered by the B2b sign-off; wording is verified by tests.
- **Relevant roadmap items:** B2b (Android `ShooterHomeContent.kt`; web idle states).
- **Readiness: CONDITIONALLY READY** — condition: identity resolution available; B2b authorized.

### 3.6 DG-4 (unit model) — C4: First-class Unit entity

- **Owner decision supplied:** Option B — first-class Unit entity with stable identity; existing CSV roster-import
  behavior reconciled with units, shooter memberships, instructor assignments and account links; the data model and
  migration still require design and implementation authorization.
- **Sufficient for implementation planning?** Direction yes; the model is not specified: fields/keys, stable-ID and
  migration mechanics for existing `unit_number` strings, rename/removal semantics, CSV reconciliation rules
  (§11.5), and the protected-file posture for `models.py` (whole-file protected today).
- **Missing specifications:** unit model + CSV reconciliation design (doc-only, draftable now); migration plan;
  admin endpoint/audit specification.
- **Required owner sign-offs:** owner authorization as a 4-B item; B3 is not among the four named sign-off items
  (B1, B2b, B2c, B7) — the admin endpoint authorization belongs in its security review.
- **Relevant roadmap items:** B3 (requirement register R3/R8 core); feeds the DG-3 identity design and the B2b
  instructor-authorization clause ("once B3 assigns them").
- **Readiness: CONDITIONALLY READY** — condition: unit/CSV design drafted; protected-file posture resolved.

### 3.7 DG-4 (capacity) — C5: Resource capacity scope

- **Owner decision supplied:** Option A — initial capacity limited to existing camera and lane resources; no
  invented target-stand/board entities; enforcement remains unimplemented until authorized.
- **Sufficient for implementation planning?** The resource list is final; mechanics are not: what "configured
  maximum" means per resource (mapped camera sources? lane count?), which counts as allocated/active, where
  enforcement sits (session setup), and the error semantics.
- **Missing specifications:** capacity specification (configured vs allocated; enforcement surface; honest
  errors); UI surface; model posture.
- **Required owner sign-offs:** owner authorization as a 4-B item (B6 is not among the four named sign-off
  items).
- **Relevant roadmap items:** B6.
- **Readiness: CONDITIONALLY READY** — condition: capacity specification drafted.

### 3.8 DG-5 — C2/C3: Target system and package format

- **Owner decision supplied:** Option A for both — scope is `TargetDefinition` JSON only; the upload format is
  validated `TargetDefinition` JSON; required fields, validation rules, preview behavior, error reporting and safe
  import behavior must be specified before implementation; technician+administrator permissions are eventually
  enforced server-side; AprilTag calibration-adjacent code is untouched without the required named authorization.
- **Sufficient for implementation planning?** Scope is final; the contract is not: schema, validation, preview
  generation, duplicate handling, and import-failure behavior (§11.6) are all unspecified.
- **Missing specifications:** the `TargetDefinition` JSON contract; route-gating design; file posture for the
  targets routes in `main.py` (protected, and the creation handler runs AprilTag code) and for the protected
  `configs/targets/*.json` definitions (never overwrite/regenerate existing files; no partial writes).
- **Required owner sign-offs:** B7 — enforcement point and error semantics (named; §12 item 3).
- **Relevant roadmap items:** B7 (R1 core).
- **Readiness: CONDITIONALLY READY** — condition: JSON contract drafted and reviewed; B7 sign-off.

### 3.9 DG-6 — C6: Image retention

- **Owner decision supplied:** 30-day TTL; review shots, pending training-batch images and baseline images are
  preserved from automatic deletion until their safety is verified; an administrator control can disable automatic
  cleanup; toggle meaning, eligibility rules, observability and error/recovery behavior still need specification;
  baseline handling requires explicit protected-core-owner confirmation; **no deletion until the review model,
  image linkage, preservation rules and baseline safety are settled.**
- **Sufficient for implementation planning?** Policy direction yes; everything operative is deferred by the
  decision itself: the decision *forbids* implementation until DG-2 review (B2c) and B4 linkage land, adds a
  protected-core-owner confirmation, and the standing verification duty in `PROTECTED-CORE.md` currently forbids
  creating, deleting or modifying any file under `backend/uploads/**` — the deletion feature needs a formal
  carve-out decision in addition to its spec.
- **Missing specifications:** retention specification (eligibility, toggle semantics, observability, recovery —
  §11.7); baseline safety confirmation; uploads deletion carve-out.
- **Required owner sign-offs:** B5 authorization + protected-core-owner baseline confirmation.
- **Relevant roadmap items:** B5; hard dependency on B2c (review model) and B4 (linkage).
- **Readiness: BLOCKED** — cannot be planned to implementation depth until the review-state model and image
  linkage land (or at least their designs are fixed) and the baseline confirmation and carve-out are supplied.
  Specification drafting may proceed in parallel, docs-only.

### 3.10 DG-7 — C8: Realtime transport

- **Owner decision supplied:** Option A — existing authenticated per-session WebSocket accepted; requirement
  wording updated SSE→WebSocket; decision does not authorize new realtime UI or backend work; no invented live
  application metric.
- **Sufficient for implementation planning?** Yes, for its purpose. Remaining actions: the documentation wording
  update (docs-only) and confirmation that no Stage 4-B implementation item is needed — none is listed in the
  roadmap's 4-B table (row: `OUT OF SCOPE` in §5, classification to confirm).
- **Missing specifications:** none technical.
- **Required owner sign-offs:** none — no enforcement point.
- **Relevant roadmap items:** none identified in 4-B; bears on R12-B wording.
- **Readiness: READY** — a documentation transcription remains; no implementation dependency.

### 3.11 DG-8 — C11: Camera status

- **Owner decision supplied:** Option B — defer probing; keep the current honest display-only camera mapping
  list; continue distinguishing known mappings from unknown/not-probed status and request failures; no fabricated
  online/offline status; do not begin Stage 4-C or alter protected camera/device code.
- **Sufficient for implementation planning?** Complete as a deferral. No Stage 4-B work results from it; Stage 4-C
  stays gated (§9).
- **Missing specifications:** none for the current scope.
- **Required owner sign-offs:** none now; the future 4-C gates (named authorization, protected diff review,
  device-in-the-loop, rollback) are unchanged.
- **Relevant roadmap items:** none active (A5 stays display-only).
- **Readiness: READY (deferral — no action)**.

---

## 4. Blockers preventing Stage 4-B (consolidated)

1. **No Stage 4-B authorization exists.** §12's eleven checklist items are all unsatisfied by design ("nothing here
   is satisfied yet"): formal review of the §10 records against §11, the explicit written authorization, the named
   sign-offs, the B2a separate authorization, five design/specification items, tests and rollback planning, and the
   file-by-file protected-path scope review.
2. **Named owner sign-offs are missing** — B1, B2b, B2c, B7 (enforcement point + error semantics). Independent of
   §11: answering a decision question is not a sign-off.
3. **Nine owner decisions remain open** (§11.1–§11.9): R2 paired-device policy; B4 linkage posture; B8
   drill/round persistence; shooter-account linking details; unit/CSV reconciliation; target JSON contract;
   retention details + baseline safety; review action contract; kiosk boundaries.
4. **Missing technical specifications** (none approved; drafts invited — §6.2): review-state; kiosk boundary;
   identity links; unit model + CSV reconciliation; capacity; target JSON contract; retention; B4 linkage design;
   B8 persistence semantics incl. the replace-all review; B1/B2b error semantics and the session-authorization
   matrix. **B2a needs no gate answer and no new specification** — only authorization and a file-scope
   confirmation.
5. **Protected-file conflicts need a formal posture decision before approval** (`PROTECTED-CORE.md`; §12 item 11):
   - `backend/app/main.py` is whole-file protected ("mixed file → whole file protected… no change is permitted
     without explicit, itemized authorization"). B2a, B2b, B2c, B8 — and, depending on design, B6/B7 — each land
     parts of their change inside it. Each needs an itemized authorization for named regions, with the detection
     invocation points (`main.py:1064/1803/1974`) and camera lifecycle endpoints untouched.
   - `backend/app/models/models.py` and `backend/app/schemas/schemas.py` are protected ("no edits"). The review
     state (B2c), the Unit/assignment model (B3), identity links (DG-3), possibly capacity (B6) and linkage (B4)
     appear to require model/schema changes. A formal decision is required: itemized exception, or a design that
     avoids editing these files. This is the largest unmapped dependency in the register.
   - `backend/uploads/**` — the standing verification duty forbids creating/deleting/modifying files there; B5's
     deletion feature needs an explicit carve-out in addition to its specification.
   - `backend/app/routers/mobile.py`, `auth.py`, `admin.py`, `backend/app/security/**` are CONDITIONAL: written
     justification + authorization + a dedicated security review; never weakened.
   - `backend/configs/targets/*.json` are protected geometry definitions: B7 must never overwrite or regenerate
     existing files, and invalid uploads must be rejected atomically.
   - `backend/app/routers/pipeline.py` (D12) stays outside 4-B; no "package" traffic may route through it.
6. **Verification-environment limits.** pytest/pytest-asyncio are absent; the backend suite cannot run as-is, and
   the destructive suites (`test_postgresql_migration.py` drop_all/create_all; `test_seeding.py`;
   `test_admin_portal.py` DB rebind) must be isolated on a disposable database before any full run (33 test files
   inventoried — `TEST-BASELINE.md` §2.2). Frontend gates are healthy (34 files/166 tests; tsc 0; build 0; lint
   108/82 within the 112/83 baseline). No Android toolchain is available here — Android verification stays static
   until a toolchain run is arranged. Live-backend verification remains unavailable (no credentials; backend
   intentionally not started).
7. **Classification confirmations (do not assume).** R12-B/realtime has no 4-B implementation item identified;
   D12 (`/pipeline/*`) is not a 4-B item; the 4-A carry-over frontend passes (workaround retirement, Exclude
   re-enable) need their own authorization, tied to the corresponding backend-item approvals.

---

## 5. Blocker matrix

One row per Stage 4-B prerequisite and relevant roadmap item. Readiness uses §1.3's matrix vocabulary; rows marked
"classification to confirm" are not established as 4-B items by the current documents. "Sign-off" = "Yes —
mandatory" only where the roadmap names the item (B1, B2b, B2c, B7); every row still requires authorization.

| Item / req ID | User-visible behavior | Current documented state | Missing decision or specification | Required owner sign-off | Backend / DB / Android impact | Protected-core / security risk | Required verification | Readiness | Exact next action |
|---|---|---|---|---|---|---|---|---|---|
| **STAGE-4B** (umbrella) | (gate — none) | Not authorized; §12 checklist fully unchecked; §10 records = supplied-for-discussion only | Explicit written authorization; formal review of §10 against §11; signed-off specifications | Owner (whole stage) | n/a | n/a | Completion of the §12 checklist | **BLOCKED** | Owner works the §12 checklist; authorizes when satisfied |
| **B1** (R2; D10, D11) | Administrator cannot authenticate on mobile; existing paired admin devices handled per chosen policy; Android presents no DEVICES/AUDIT for developer if workstation-only holds; the phantom `manual-login` contract is resolved | Mobile login accepts any active user (`mobile.py:351`); Android grants developer DEVICES/AUDIT; no enforcement anywhere; web admin gating is presentation-only | §11.1 paired-device policy; refusal error semantics (non-leaking); D11 alignment side (backend route vs Android fix) | **Yes — mandatory** (B1) | Backend `mobile.py` (CONDITIONAL — justification + security review); Android `RoleCapabilities.kt`, `AuthenticatedShell.kt`, possibly `PilssApi.kt` | Auth surface; must not leak role policy; must not weaken other auth paths | New role-refusal tests; pairing/device regression; error-semantics tests; Android static review (toolchain later) | **READY FOR PROPOSAL** | Answer §11.1; draft justification + error semantics; request B1 sign-off |
| **B2a** (R10, R12-A; D9) | `GET /sessions/active?unit_number=` stops 404-ing; the existing unit filter becomes reachable | Literal route shadowed by `/sessions/{session_id}` (`main.py:738` before `:748`); frontend workaround over `/active/all` in use | None (mechanical); file-scope confirmation for the route-declaration region | Separate 4-B authorization (§12 item 4); itemized `main.py` authorization | Backend `main.py` route declarations only; later frontend pass retires `lib/activeSession.ts` | Whole-file-protected file; route-matching regressions must not alter other routes; the fix alone does not change authorization (D13 remains until B2b) | Route-resolution tests (literal before parameter; `/active/all`; unknown `{id}` 404); regression suite; protected-path assertion | **READY FOR PROPOSAL** | Prepare itemized `main.py` authorization + route test plan; then approve (§7 P1) |
| **B2b** (R3, R10, R12-A; D13) | Session create/start/close require authentication + authorization; active-session queries are unit-scoped; Android uses the filtered call and the exact message when absence is reliably established | All session routes unauthenticated (`main.py:442,2277,2441,2517,2545`); Android shows the first of all sessions with the wrong idle text | Kiosk boundary spec (§11.9); authorization matrix + error semantics; identity resolution for "your unit" (§11.4) | **Yes — mandatory** (B2b) | Backend `main.py` session routes (protected); Android `ShooterHomeContent.kt`; later frontend workaround retirement | High — session control; kiosk flows change (signed-out start/close ends per DG-2k); denials must not enumerate | Denial-matrix tests per route; unit-filter tests; Android message tests; frontend regression | **BLOCKED** | Draft authorization matrix + kiosk boundary spec; align identity design; then sign-off |
| **B2c** (R5, R12-D; D2–D4) — incl. review-state persistence & Approve/Exclude semantics | Approve and Exclude have defined, server-verified effects; the review queue is authenticated and unit-scoped; review state persists separately from validity/scoring | `boundary_status` computed then dropped (`main.py:333-336`); Approve is a no-op; Exclude keeps the shot (filter self-match); queue unscoped (`main.py:1240-1296`) | Review-state spec: transitions, queue membership, auditability, error semantics (§11.8); storage posture vs protected `models.py`/`schemas.py` | **Yes — mandatory** (B2c) | Backend `main.py` shots routes (protected); model/schema posture; frontend Exclude re-enable (4-A carry-over) | Review markers must never enter scoring columns; evidence surface must be scoped; protected model/schema posture | State-transition tests incl. failure semantics; scope enforcement; serializer contract; migration check; frontend tests | **BLOCKED** | Draft review-state spec (with storage posture); then sign-off |
| **B3** (R3, R8) — incl. first-class Unit model & CSV reconciliation | Administrators edit units, memberships and instructor assignments, audited; CSV import reconciled; instructor-unit assignments persist server-side | Unit is a string only (`UnitShooter.unit_number`); no assignment model; unit routes unauthenticated; status PATCH auto-creates placeholder rows (`main.py:2403-2411`) | Unit model + stable-ID/migration + reconciliation spec (§11.5); endpoint auth + audit spec | Owner authorization (4-B item); security review for admin endpoints | Model posture; admin endpoints; CSV import route (`main.py:2054`); frontend editor (net-new) | Protected model posture; bulk-replace import vs per-member edits must be reconciled; links must survive imports | Migration + import-reconciliation + auth + editor-state tests | **BLOCKED** | Draft unit/CSV design (docs-only; consumes the DG-4 unit decision) |
| **B4** (R5) | The crop for every review-flagged shot is retrievable via API; a dataset read path exists | No crops persisted; no shot↔image link (`image_id=None`, `main.py:273`); full frames exist per capture event | §11.2 posture (derive-only vs authorized write path); linkage design | Named authorization if any write path touches `/shots/detect` or `/camera/fire`; roadmap-preferred design is derive-only | Read-only API path (`main.py` or a new router); preferred design avoids detection-endpoint edits | Detection endpoints are protected; crops must not come from pipeline modifications | Determinism tests for derived crops; read-path contract tests; protected-path assertion | **BLOCKED** | Answer §11.2; draft the derive-only design first |
| **B5** (R6) | Default-temporary image lifecycle (30-day TTL) that never deletes review/training/baseline images; admin disable control; observable cleanup | No policy, TTL, job or toggle exists; the only deletion removes target previews (`main.py:704-711`) | Retention spec (§11.7): eligibility, toggle semantics, observability, recovery; baseline safety confirmation; uploads deletion carve-out | B5 authorization + protected-core-owner confirmation | Scheduler/job (net-new); settings/DB; deletion path under `uploads/**` | Deletion is unsafe until R5/B4 settle; the `uploads/**` protection duty forbids deletion today (carve-out needed); never delete baselines until confirmed | Dry-run/manifest tests; preservation assertions; recovery test; toggle tests | **BLOCKED** | Draft retention design only after review/linkage posture; request baseline confirmation |
| **B6** (R9) | Configured maxima + allocated counts for cameras/lanes; session setup honors maxima with honest errors | No capacity concept anywhere; only per-session `target_count` and the mobile device limit | Capacity spec: configured vs allocated; enforcement surface; error semantics | Owner authorization (4-B item) | Model posture; session-setup route (protected `main.py`); admin UI (net-new) | No invented entities (C5 settled); enforcement must be server-side | Enforcement + honest-error tests; UI states | **BLOCKED** | Draft capacity spec after unit-model semantics land |
| **B7** (R1) — incl. target JSON validation & preview contract | `/api/v1/targets*` role-gated (technician + administrator); validated `TargetDefinition` JSON upload with preview and field-level errors; administrator reaches the designer | No authorization on any `/targets*` route; no package/upload flow; designer reachable only from the technician menu; creation runs AprilTag code (`main.py:500-657`) | JSON contract (§11.6): schema, validation, preview, duplicate handling, atomic failure behavior | **Yes — mandatory** (B7) | Backend targets routes in protected `main.py` (AprilTag-adjacent); protected `configs/targets/*.json`; frontend admin reachability | Calibration-adjacent handler edits need named authorization; never overwrite/regenerate existing definitions; nothing via `/pipeline/*` | Auth tests; validation matrix; preview checks; failure atomicity; designer reachability; protected-path assertion | **BLOCKED** | Draft the JSON contract; then B7 sign-off |
| **B8** (R12-C; D1) | Live lane/shooter swaps persist server-side and affect subsequent attribution; drill/round state per the owner's choice | Live swaps mutate localStorage only (`page.tsx:157-162`); the backend keeps creation-time assignments; attribution reads server rows (`main.py:1006-1014,1880-1897`) | §11.3 persistence scope; replace-all semantics review (`main.py:2441`); authorization mapping for who may swap | Owner authorization (B8); the recorded DG-2 dependency should be re-confirmed in the B8 spec | Backend lane-assignments route (protected `main.py`); frontend live-swap code | Attribution integrity; no detection changes; replace-all must be reviewed for mid-session file safety | Swap→attribution tests; replace-all mid-session regression; frontend tests | **BLOCKED** | Answer §11.3; review replace-all semantics; then authorize |
| **Kiosk boundaries** (no dedicated B item; DG-2 kiosk; §11.9) — classification to confirm | Anonymous visitors can view the retained read-only surfaces; every mutation requires authentication | Signed-out view-role exists; session/shots/camera/units/targets routes are open today | Exact viewable-surface list; mutation inventory + proof of server authorization | Covered by the B2b sign-off (rollout) | Route authorization (with B2b); frontend signed-out UX | No anonymous bypass; do not over-restrict the read-only kiosk | Per-route anonymous tests: mutations 401; allowed GETs exactly per list | **BLOCKED** | Build the read-vs-mutation inventory from `ROUTE-INVENTORY.md`/`ROLE-CAPABILITY-MATRIX.md` §4; owner confirms the list |
| **Account↔shooter identity** (no dedicated B item; DG-3; §11.4) — classification to confirm | A shooter sees only their own data; "your unit" resolves server-side | No account↔`UnitShooter.shooter_id` link exists; profile/history endpoints unscoped | Link storage + administration/verification/reassignment/unlink + import reconciliation design | Falls within B2b/B3 scope; security review of ownership paths | New link model (posture); admin surface; endpoint ownership scoping in protected `main.py` | Ownership/PII; reconciliation must not orphan links silently | Cross-shooter isolation tests; reconciliation tests | **BLOCKED** | Draft the design jointly with the unit model; confirm placement (B2b vs B3) |
| **Realtime WS** (R12-B; DG-7) | Live values come only from the existing WS; no SSE requirement | Authenticated per-session WS exists; no SSE anywhere; no 4-B implementation item listed | Confirm wording-only transcription (SSE→WebSocket); confirm "no 4-B item" classification | None (no enforcement point) | None in 4-B (documentation wording only) | No invented live metrics (DG-7) | None (no code) | **OUT OF SCOPE** (4-B implementation) — classification to confirm | Owner confirms the docs-only wording update; no implementation item |
| **D12 legacy `/pipeline/*`** (not a 4-B item) — classification to confirm | (None committed; separate security backlog) | Double-registered `/pipeline/*`, fully unauthenticated, unused by the web; recorded for a separate authorized security review | Whether to commission a separate security review (not part of 4-B as documented) | n/a until separately scoped | Backend `routers/pipeline.py` (protected) | High sensitivity (pipeline settings surface) | n/a until scoped | **OUT OF SCOPE** (not a 4-B item — confirm) | Owner decides whether to commission a separate review |
| **4-A carry-over frontend passes** (no roadmap ID; recorded in 4-A) — classification to confirm | Retire the `lib/activeSession.ts` workaround after B2a; re-enable Exclude in the review UI after B2c | Workaround in use; Exclude rendered disabled with an explanatory note | Authorization for the frontend passes, tied to the corresponding backend item landing | Owner authorization (frontend pass) | Frontend only | Must not re-introduce fabricated states; fail-closed discipline continues | Frontend regression + new tests per pass | **BLOCKED** (depends on B2a/B2c) | Bundle authorization with the corresponding backend item when approved |
| **4-B test gates** (cross-cutting process) | (Process — no user behavior) | pytest absent; destructive suites need disposable-DB isolation; frontend 34/166 green; no Android toolchain | Environment-restore plan; per-item test matrices; rollback templates; protected-path assertion procedure | Part of §12 (tests/rollback) | Environment only | Destructive suites must never run against live data | The plan itself; executed per item | **READY FOR PROPOSAL** | Draft the environment-restore + test plan (docs-only) |
| **Stage 4-C items** (4C-1…4C-4) | (Camera capabilities — future) | Deferred by DG-8; Stage 4-C not authorized (§13) | Named written authorization, protected diff review, device-in-the-loop verification, rollback plan | Separate owner decision (named authorization) | Camera routes (protected) | Highest protected-core exposure | Device-in-the-loop mandatory | **OUT OF SCOPE** (this review) | None now; excluded from the §7 sequence |

---

## 6. Decisions, design, authorization and verification — kept separate

### 6.1 Owner decisions still required (no inference allowed)

| # | Item | Owner question | Recorded context |
|---|---|---|---|
| 1 | R2 paired-device policy | Block existing paired administrator devices at their next authentication, or revoke them | R2 acceptance criterion 2; §11.1; gates B1 |
| 2 | B4 linkage posture | Derive-only from persisted frames + coordinates, or a separately authorized protected-adjacent write path | §11.2; roadmap's preferred design is derive-only |
| 3 | B8 drill/round persistence | Server-persist per-lane drill/round state, or use session-scoped labeling | §11.3; R12-C |
| 4 | Shooter-account linking details | Administration, verification, reassignment, unlinking, and roster-import reconciliation rules | §11.4; DG-3 record |
| 5 | Unit/CSV reconciliation | Stable unit IDs, renamed/removed units, instructor assignments, membership changes | §11.5; DG-4 record |
| 6 | Target JSON contract | Approve the drafted contract: schema, validation, preview, duplicates, failure behavior | §11.6; DG-5 record |
| 7 | Retention details | Eligibility, observability, toggle behavior, recovery; baseline safety confirmation (protected-core owner) | §11.7; DG-6 record |
| 8 | Review action contract | Approve the drafted transitions, queue membership, auditability, error semantics | §11.8; DG-2 record |
| 9 | Kiosk access policy | Exact publicly viewable surfaces; confirmation that all mutations are server-authorized | §11.9; DG-2 kiosk record |

Two clarifications on how to use this list (from the Stage 4-F brief):

- Items 4–8 are **mixed**: the policy core is the owner's, but the engineering detail should be *proposed* for
  review (§6.2) rather than returned to the owner as open questions.
- The owner pass should also confirm the three classification items flagged in §5 (realtime = no implementation
  item; D12 = separate review or not; 4-A carry-over authorization bundling) and complete the formal review step
  of §12 item 1. Nothing here requires the owner to pick low-level implementation details.

### 6.2 Technical specifications still missing (drafts invited; proposals below are **unapproved**)

The specification documents below are documentation-only work. Each line gives what must be specified and a
proposed, reversible default where the documents support one. **Every "PROPOSAL" label is a suggestion for owner
review — none is approved, and none may be implemented without authorization.**

1. **Review-state specification (B2c).** Must define the persisted state, transitions, queue membership, audit
   fields, and error semantics. PROPOSAL: a dedicated review state (needs-review / approved / excluded) persisted
   outside scoring columns; approve and exclude both leave the queue via the state transition; reviewer identity +
   timestamp recorded; queue = needs-review only; failures reported without state change. (Storage location is a
   protected-file posture question — see §4, item 5.)
2. **Kiosk boundary specification (B2b rollout).** Must enumerate the anonymous GETs exactly and prove every
   mutation is server-authorized. PROPOSAL: anonymous read-only surfaces only; all mutations require
   authentication; signed-out session control (create/start/close) ends — a technician login is required to run a
   session.
3. **Identity-link design (DG-3).** Must define storage, administration, verification, reassignment, unlinking, and
   import reconciliation. PROPOSAL: an administrator-managed link between accounts and existing shooter records
   (unique both ways); no automatic merging; roster imports reconcile by the stable shooter identifier; unlink and
   reassign are audited; unmatched links are flagged, never silently deleted.
4. **Unit model + CSV reconciliation design (B3/DG-4).** Must define the first-class Unit (stable identity),
   membership, instructor assignments, migration from `unit_number` strings, and import semantics. PROPOSAL: a Unit
   entity with a stable ID plus display name and active flag; membership rows referencing shooter records;
   instructor-assignment rows; CSV import upserts by stable keys and never deletes units with history (archive
   instead); renames are administrative actions.
5. **Capacity specification (B6/DG-4).** Must define configured maxima vs allocated counts for the confirmed
   resources (cameras, lanes) and enforcement. PROPOSAL: configured maxima per resource set by administrators;
   allocated counts derived from active sessions' lane assignments; session setup rejects over-limit requests with
   honest errors.
6. **Target JSON contract (B7/DG-5).** Must define schema, validation, preview, duplicate handling, failure
   behavior. PROPOSAL: validate uploaded JSON against the required `TargetDefinition` fields; reject with
   field-level errors and no partial write; duplicate names rejected by default; preview follows the existing
   convention; existing definitions are never overwritten.
7. **Retention specification (B5/DG-6).** Must define eligibility, toggle semantics, observability, recovery; must
   follow the review/linkage designs. PROPOSAL (subject to the owner + protected-core owner): 30-day default TTL;
   the admin toggle disables automatic cleanup; eligibility excludes review, pending-training and baseline images;
   a dry-run + deletion manifest precedes any removal; counts/ages are observable; recovery from the manifest is
   documented. Baseline images excluded until the protected-core owner confirms.
8. **Session-authorization matrix + error semantics (B2b).** PROPOSAL: mutations require authentication;
   technicians may start/close/create for any unit; instructors only for assigned units once assignments exist
   (interim: rejected until B3 lands — to confirm); shooters and anonymous callers rejected; 401 vs 403 without
   enumeration; unit filtering enforced server-side.
9. **B1 error semantics + CONDITIONAL-file justification.** PROPOSAL: mobile login for the administrator role is
   refused with a generic, non-leaking error plus an audit entry; the `mobile.py` change is justified in writing
   and passes a security review. D11 alignment side to be chosen here (backend route vs Android fix) and approved.
10. **B2a file-scope + route tests (engineering only).** Itemized `main.py` region authorization; route-resolution
    tests reusing the ASGI/temporary-database probe pattern already proven safe in `TEST-BASELINE.md` §2.3.
11. **B8 replace-all review + rollback/file-scope templates (engineering).** Review `main.py:2441`'s delete-all +
    insert semantics for mid-session swaps; produce the per-item rollback template and the file-scope checklist
    required by §12.

### 6.3 Authorization requirements (none satisfied today)

- The full `DECISION-GATE-REVIEW.md` §12 checklist — every item unchecked; completion is the precondition for any
  Stage 4-B start.
- Explicit written authorization to begin Stage 4-B; a supplied decision is not authorization.
- Named sign-offs on enforcement point + error semantics for **B1, B2b, B2c, B7**; separate authorization for
  **B2a** (no gate applies, but 4-B authorization does).
- **Itemized authorizations** for every protected-file change (each named `main.py` region; the
  `models.py`/`schemas.py` posture decision; the `uploads/**` deletion carve-out for B5) and **written
  justifications + security reviews** for CONDITIONAL files (`mobile.py`, `auth.py`, `admin.py`,
  `security/**`).
- No protected-path change without named authorization; no detection/scoring/camera/CV modification; no review
  markers in scoring columns; nothing committed or pushed; `start_platform.py` untouched (standing rules).
- Android scope decision for B1/B2b (which client files change; how they are verified given the toolchain
  limitation).

### 6.4 Verification requirements

- **Backend:** restore the test environment first (pytest/pytest-asyncio absent; installation decision belongs to
  the authorized stage); isolate the destructive suites (`test_postgresql_migration.py`, `test_seeding.py`,
  `test_admin_portal.py`) on a disposable database before any full run; add per-item tests (auth/role refusals,
  route resolution, review transitions, migrations, contracts); reuse the safe ASGI/temporary-SQLite probe pattern
  (`TEST-BASELINE.md` §2.3) for contract probes.
- **Frontend:** keep the 4-A baseline green (34 files / 166 tests); add tests per changed behavior; `tsc --noEmit`
  exit 0; lint within the recorded baseline (108/82 vs 112/83); production build exit 0.
- **Android:** static review this environment cannot run Gradle tests; a toolchain run must be arranged before
  B1/B2b Android changes are accepted.
- **Every stage:** protected-path assertion (`git diff --name-only` touches no detection/scoring/camera-core path,
  no `start_platform.py`); blob check `6714c92624e0eedd8d40f685ecc17392389b350d`; no staging/commit/push; rollback
  plan written before authorization, per item.
- **Known limitation, unchanged:** live-backend verification is unavailable (no credentials; backend intentionally
  not started); all evidence remains source-reading plus in-process probes.

---

## 7. Proposed minimal Stage 4-B implementation sequence (approval required — nothing here is authorized)

This sequence respects the roadmap's recommended order (B2a → B1 → B2b → B2c → B8 → B3 → B4 → B5 → B6 → B7), keeps
every item independently authorizable, contains **no Stage 4-C or camera work**, and assumes no answer to any §11
question. "Known files" cite the documentation only; exact line scope for every slice must be verified in the
pre-authorization file-scope pass (§12 item 11) — where that cannot be done from documentation alone, it is said
so.

### P1 — B2a: Route-order repair (the smallest coherent proposal)

- **Intended outcome:** `GET /api/v1/sessions/active?unit_number=` stops 404-ing; the existing unit filter becomes
  reachable; `/active/all` and `/{session_id}` keep working exactly as today.
- **Known files:** `backend/app/main.py` route-declaration region only (documented as `main.py:738-763`); later,
  separate frontend pass: retire `frontend/src/lib/activeSession.ts` (not part of P1).
- **Preconditions / authorization:** §12 item 4 (separate 4-B authorization); itemized protected-file
  authorization for that `main.py` region; file-scope confirmation; rollback note.
- **Security implications:** the repair fixes a 404 — it does not change the authorization posture (D13 remains
  until B2b); the newly reachable filter returns the same class of session data already exposed by
  `/active/all`.
- **Tests / acceptance:** route-resolution tests (literal paths before `{session_id}`; `/active` with
  `unit_number`; `/active/all`; unknown `{id}` still 404); existing regression suite green; protected-path
  assertion.
- **Rollback:** revert the declaration order (single-block change; no data or migration involved).
- **Protected files & behaviors that must not change:** the whole rest of `main.py` (detection invocation points,
  camera lifecycle endpoints), all detection/scoring/camera-core paths, `start_platform.py`.

### P2 — B1: Mobile administrator restriction

- **Intended outcome:** the administrator role cannot authenticate on mobile; already-paired administrator devices
  are handled per the answered R2 policy; Android presents no DEVICES/AUDIT for the developer role if
  workstation-only holds; the phantom `manual-login` contract is resolved (one side chosen and approved).
- **Known files:** `backend/app/routers/mobile.py` (CONDITIONAL — around the documented login at `:351`); Android
  `RoleCapabilities.kt` and `AuthenticatedShell.kt` (documented at `:41` / `:149-158`); `PilssApi.kt` (documented
  at `:68-71`) only if the client side is chosen for D11.
- **Preconditions / authorization:** answer §11.1; B1 sign-off (enforcement point + error semantics); written
  justification + security review for the CONDITIONAL file; Android scope decision.
- **Security implications:** an authentication path changes; refusals must be non-leaking and must not weaken any
  other flow (pairing, heartbeat, device registry); existing devices handled explicitly, never stranded silently.
- **Tests / acceptance:** new tests — developer refused at mobile login; shooter/instructor/technician unaffected;
  pairing and device flows regression; error-shape assertions; Android verified statically now, by toolchain run
  before acceptance.
- **Rollback:** revert the login gate restores prior acceptance behavior (device states unchanged under
  block-at-auth; under revoke, re-pairing follows the normal flow).
- **Protected files & behaviors that must not change:** `/admin/*` authorization; device registry semantics beyond
  policy; no detection/scoring/camera paths.

### P3 — B2b: Session authorization + unit filter + Android message

- **Intended outcome:** session create/start/close require authentication and follow the approved authorization
  matrix; active-session queries are unit-scoped; Android uses the filtered call and shows the exact message
  `No active session for your unit` only when absence is reliably established.
- **Known files:** `backend/app/main.py` session routes (documented at `:442`, `:2277`, `:2441`, `:2517`,
  `:2545`; protected — itemized authorization); Android `ShooterHomeContent.kt` (documented regions `:148-165`,
  `:167`, `:196-199`); later frontend pass: retire the `/active/all` workaround (separate authorization).
- **Preconditions / authorization:** kiosk boundary specification (owner-confirmed); authorization matrix + error
  semantics signed off; identity resolution available for "your unit" (interim behavior until B3 — see §6.2
  item 8); B2b sign-off.
- **Security implications:** the largest behavior change in Stage 4-B — signed-out session control ends per the
  kiosk decision; denials must not enumerate; unit filtering must be server-side, never frontend-only.
- **Tests / acceptance:** denial-matrix tests per route (anonymous 401; unauthorized role 403; authorized roles
  pass); unit-filter tests incl. the literal-route behavior; message tests on both surfaces; frontend regression
  green.
- **Rollback:** per-route revert; message revert; no migration in the minimal scope (none added in this slice).
- **Protected files & behaviors that must not change:** detection/scoring/camera-core; the itemized `main.py`
  regions are the only ones touched.

### P4 — B2c: Review semantics + scoping

- **Intended outcome:** a dedicated persisted review state; Approve and Exclude have defined, server-verified
  effects; the review queue is authenticated and unit-scoped; boundary verdicts persist in the new state (never in
  scoring columns); the frontend re-enables Exclude (4-A carry-over) against the new contract.
- **Known files:** `backend/app/main.py` shots routes (documented `:1240-1296`; protected — itemized
  authorization); the `models.py`/`schemas.py` storage posture decision (protected — "no edits" today); frontend
  `frontend/src/app/page.tsx` (documented `:672-735`) and `ShotTable.tsx` carry-over. Exact schema/route scope
  requires the review-state specification and file-scope pass.
- **Preconditions / authorization:** review-state specification approved (transitions, queue rule, audit, errors);
  storage posture resolved (§4, item 5); B2c sign-off; migration plan; the owner's formal review step of §12 item 1.
- **Security implications:** the review queue is evidence; scoping must be server-side; auditability required;
  review state must never touch scoring outputs; failures must not fabricate success.
- **Tests / acceptance:** transition-matrix tests (approve/leave-queue; exclude/leave-queue; invalidated
  transitions rejected); failure semantics; scope enforcement per assigned units; serializer contract unchanged
  for scoring fields; migration check; frontend tests for the re-enabled action.
- **Rollback:** revert routes and UI to the current verified contract; the persisted state is additive (migration
  rollback documented).
- **Protected files & behaviors that must not change:** scoring columns (`zone_name`, `score`, …), detection/CV,
  camera paths.

### P5 — B8: Live assignment persistence

- **Intended outcome:** live lane/shooter swaps persist through the existing lane-assignment contract with
  reviewed semantics, so shot attribution matches the UI; per-lane drill/round state per the owner's §11.3
  answer.
- **Known files:** frontend live-swap/lane state (documented `page.tsx:157-162`); backend lane-assignments route
  (documented `main.py:2441`; protected — itemized authorization if its semantics change).
- **Preconditions / authorization:** §11.3 answered; the replace-all (delete-all + insert) semantics reviewed for
  mid-session swaps; the recorded DG-2 dependency re-confirmed in the specification; owner authorization for B8;
  authorization mapping for who may swap (aligned with P3).
- **Security implications:** attribution integrity is the point of the change; the endpoint must not become a
  bypass of P3's authorization; no detection-path edits.
- **Tests / acceptance:** swap → subsequent-attribution tests (server rows updated); replace-all mid-session
  regression; frontend tests proving the wizard-time and live paths share one contract.
- **Rollback:** stop persisting from the frontend; revert any route-semantics change if one was made; no data
  migration in the minimal scope.
- **Protected files & behaviors that must not change:** the attribution read path (`main.py:1006-1014`,
  `1880-1897` behavior), detection/scoring, camera paths.

### P6 — B3: Unit & instructor assignment model/editor

- **Intended outcome:** a first-class Unit with stable identity; membership and instructor-assignment persistence;
  administrator-only endpoints with audit; the R8 unit editor (full UI state coverage); CSV import reconciled per
  the approved design.
- **Known files:** the `models.py` posture decision (protected); admin endpoints (`admin.py` is CONDITIONAL —
  justification + security review; or a new module per design); the CSV import region (documented
  `main.py:2054`; protected — itemized); a net-new frontend editor. Exact scope requires the unit/CSV design and
  the file-scope pass.
- **Preconditions / authorization:** unit/CSV design approved (§11.5); owner authorization; migration plan;
  security review for the admin endpoints; reconciliation rules agreed with the roster-import behavior.
- **Security implications:** admin-only enforcement server-side; audit (who/when); the current auto-create
  behavior of the status PATCH (`main.py:2403-2411`) must be reconciled rather than silently preserved; import
  must preserve account links.
- **Tests / acceptance:** migration checks; import-reconciliation tests (re-runs, renames, removals); authorization
  tests; editor state coverage (loading/empty/error/success/confirmation); existing CSV flows remain compatible.
- **Rollback:** migration rollback; revert endpoints/UI; import behavior returns to the current bulk replace.
- **Protected files & behaviors that must not change:** models posture per the formal decision; `main.py` regions
  outside the itemized import block; detection/scoring/camera paths.

### P7 — B4: Review crop / capture↔shot linkage

- **Intended outcome:** for every review-flagged shot, the image region that produced it is retrievable via API; a
  dataset read path exists for future training batches — under the owner's chosen posture (preferred: derive-only
  from persisted full frames + stored coordinates).
- **Known files:** a read-only API path (documented options: a new route in protected `main.py` — itemized — or a
  new router file); **no** edits to `/shots/detect` or `/camera/fire` under the derive-only design; frontend
  viewer support is deferrable and separately authorized.
- **Preconditions / authorization:** §11.2 answered; linkage design approved; authorization for the read path; if
  a write path is chosen instead, named authorization for the detection-adjacent endpoints replaces the
  derive-only plan.
- **Security implications:** evidence images remain governed by session roles; no pipeline modification; no
  storage of new derived artifacts unless the design says so.
- **Tests / acceptance:** crop-derivation determinism tests; read-path contract tests; protected-path assertion
  for detection endpoints.
- **Rollback:** remove the read path (derive-only stores nothing, so no data rollback).
- **Protected files & behaviors that must not change:** `/shots/detect`, `/camera/fire`, pipeline modules,
  scoring — untouched.

### P8 — B5: Image lifecycle policy

- **Intended outcome:** an admin-controlled default-temporary lifecycle (30-day TTL) that removes only eligible
  aged images, never review/training/baseline images; the administrator can disable automatic cleanup; cleanup is
  observable and safe.
- **Known files:** a new scheduled job/settings surface (net-new; the only runtime setting today is AI-verifier,
  documented at `main.py:1416-1447`); the image/`uploads` machinery per the retention design. Exact scope requires
  the retention specification and the `uploads` carve-out.
- **Preconditions / authorization:** the DG-6 dependencies settled (review model from P4, linkage from P7);
  retention specification approved (§11.7); protected-core-owner baseline confirmation; the `uploads/**` deletion
  carve-out; B5 authorization.
- **Security implications:** wrong deletion is irreversible evidence loss — hence dry-run + manifest; the toggle
  semantics must be exact; baseline frames feed live scoring and are excluded until confirmed.
- **Tests / acceptance:** preservation assertions (review/training/baseline untouched); dry-run + manifest
  verification; recovery test per the design; toggle behavior tests; observability output (counts/ages).
- **Rollback:** disable the job; restore from the manifest within the design's recovery window.
- **Protected files & behaviors that must not change:** `backend/uploads/**` until the carve-out is granted;
  `backend/data/**`; detection/baseline consumption paths.

### P9 — B6: Capacity model

- **Intended outcome:** configured maxima and allocated counts for the confirmed resources (cameras, lanes);
  session setup honors maxima with honest error messages.
- **Known files:** model posture; the session-setup region in protected `main.py` (itemized); an admin/technician
  UI surface (net-new). Exact scope requires the capacity specification.
- **Preconditions / authorization:** capacity specification approved; owner authorization; alignment with the
  unit-model semantics (DG-4 coupling).
- **Security implications:** no invented entities; enforcement server-side; no fabricated availability.
- **Tests / acceptance:** enforcement tests at session setup; error semantics; UI states.
- **Rollback:** disable enforcement; configuration data retained.
- **Protected files & behaviors that must not change:** camera-service behavior (single global service), lane
  assignment semantics beyond the itemized change.

### P10 — B7: Target route authorization + JSON contract

- **Intended outcome:** `/api/v1/targets*` role-gated (technician + administrator); upload accepts only validated
  `TargetDefinition` JSON with preview and field-level errors; administrators can reach the designer; existing
  target definitions are never overwritten or regenerated.
- **Known files:** the targets region in protected `main.py` (documented `:474-674`; AprilTag-adjacent — named
  authorization required); protected `configs/targets/*.json`; frontend designer reachability
  (`operations-menu.tsx` region). No route through `/pipeline/*` (D12).
- **Preconditions / authorization:** JSON contract approved (§11.6); B7 sign-off; named authorization for the
  calibration-adjacent handler edits.
- **Security implications:** authorization on a creation surface that runs AprilTag calibration code; atomic
  rejection of invalid uploads; existing definitions treated as sacrosanct.
- **Tests / acceptance:** authorization tests; validation matrix (valid / invalid / partial); preview checks;
  failure atomicity (no partial write); administrator designer reachability; protected-path assertion.
- **Rollback:** revert the route gating; disable the upload additions; existing files were never touched.
- **Protected files & behaviors that must not change:** AprilTag/calibration code, existing
  `configs/targets/*.json`, pipeline router, detection/scoring.

### 7.1 Smallest coherent proposal

**P1 (B2a) alone is the smallest coherent Stage 4-B proposal.** It is the only item with no decision-gate
dependency and no new specification; it is a single-mechanism change (route declaration order) with an existing,
reusable test pattern. It still requires the §12 item-4 authorization and the itemized `main.py` scope approval —
nothing else.

If the owner prefers a first package with a user-visible security outcome, **P1 + P2 (B1)** is the smallest pair
(P2 additionally needs §11.1 answered and the B1 sign-off). P3–P10 stay behind their specifications as listed.
Designs that block later items (identity, unit model) can be drafted in parallel with P1–P2 as documentation-only
work (§8), so P3 is not design-blocked when its turn comes.

---

## 8. Work that can safely happen before authorization (documentation-only)

The list below changes no application behavior and grants no permission. It is explicitly separated from §7:
everything in §7 requires authorization; everything here is documentation, test planning and templates.

1. **Specification drafting** for §6.2 items 1–9 and 11 — proposed for owner review, not approved.
2. **Test-plan design:** environment-restore plan (pytest installation decision, disposable-DB isolation for the
   destructive suites), per-item test matrices, contract-probe descriptions (the ASGI + temporary-database pattern
   proven safe in `TEST-BASELINE.md` §2.3), Android toolchain plan.
3. **Acceptance-criteria drafts** per slice (user-visible behavior + error semantics), traceable to R1–R12.
4. **File-scope checklist:** verify every documented region before authorization (feeds §12 item 11).
5. **Rollback-plan templates** per slice.
6. **Classification confirmations for the owner:** realtime "no item", D12 scope, carry-over bundling (§4, item 7).
7. **Documentation transcription of DG-7's wording update** (SSE → WebSocket) — listed for owner direction; **not
   performed by this stage** (Stage 4-F is limited to this assessment plus one roadmap cross-reference).
8. **Owner actions, not preparation:** the §11 answers and the formal review step of §12 item 1.

**Explicitly not safe to prepare:** any code in backend/frontend/Android/config; any test execution against live
data; any staging/commit/push/revert; any change to protected paths; any deletion behavior.

---

## 9. Stage 4-C status

Unchanged from `DECISION-GATE-REVIEW.md` §13:

- DG-8 selected defer-probing — no probing work; the display-only camera mapping list from Stage 4-A remains
  (known mapping vs unknown/not-probed vs request failure; no fabricated online/offline status).
- **Stage 4-C is not authorized.** Any proposal requires separate named written authorization, protected-core
  diff review, device-in-the-loop verification, and an explicit rollback plan (roadmap 4-C gates;
  `PROTECTED-CORE.md`).
- Nothing in this review authorizes camera/device work; the §7 sequence deliberately contains no 4-C item.

---

## 10. Sources and limitation statement

**Sources reviewed for this assessment (at HEAD `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b`, 2026-10-17):**
`DECISION-GATE-REVIEW.md` (§§1–13, incl. the Stage 4-E records §10–§13), `IMPLEMENTATION-ROADMAP.md` (full),
`PRODUCT-REQUIREMENTS.md` (full), `REQUIREMENT-GAP-ANALYSIS.md` (full), `PROTECTED-CORE.md` (full),
`ROLE-CAPABILITY-MATRIX.md` (full), `RESOURCE-AND-CAMERA-MATRIX.md` (full), `TEST-BASELINE.md` (§§2, 9–10 and the
baseline tables).

**Limitations.** No live-backend verification was possible or attempted (no credentials; backend intentionally not
started); no build or application test was run in this stage; all claims are source-reading evidence at the HEAD
above. This assessment reflects the documentation available during Stage 4-F only. The only files created or
updated by Stage 4-F are this document and a small additive cross-reference in `IMPLEMENTATION-ROADMAP.md`.

**Standing status.** No gate is closed. No decision is changed. The §12 authorization checklist remains fully
unchecked; §13 stands. Nothing in this document authorizes implementation of any kind.

---

Prepared during Stage 4-F (documentation-only) — 2026-10-17.
