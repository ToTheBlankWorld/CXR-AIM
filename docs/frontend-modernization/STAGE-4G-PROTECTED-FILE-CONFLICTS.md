# TARIS — Stage 4-G: Protected-File Conflict Resolution (documentation-only)

**Date:** 2026-10-17 · **Branch:** `main` · **HEAD:** `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b`
**Type:** documentation-only conflict assessment. **It does not authorize implementation, does not relax any
protected-file restriction, and does not close any decision gate.**

Purpose: a file-by-file analysis of the proposed Stage 4-B work against the protected-core rules — to determine which
features can be implemented safely within the current boundaries, which require a revised scope proposal, and which
must remain blocked pending explicit owner authorization.

This assessment reflects the repository documentation available during Stage 4-G at the HEAD above:
`PROTECTED-CORE.md` (the protected inventory), `STAGE-4F-READINESS-REVIEW.md` (Stage 4-B readiness, blocker matrix,
proposed sequence P1–P10), `DECISION-GATE-REVIEW.md` §§10–13 (recorded decisions, outstanding decisions, the
authorization checklist, Stage 4-C status), `IMPLEMENTATION-ROADMAP.md` (B1–B8, 4-C items, gates, do-not list) and
`REQUIREMENT-GAP-ANALYSIS.md` (R1–R12 evidence and the D1–D13 defect register). Every supplied decision keeps its
recorded status: **Owner decision supplied for discussion — formal gate closure and implementation authorization
remain separate.**

Conventions: `§11.n` refers to `DECISION-GATE-REVIEW.md` §11; D-numbers refer to the defect register in
`REQUIREMENT-GAP-ANALYSIS.md`; any path or dependency the documentation does not establish is marked **UNVERIFIED**
— never guessed.

---

## A. Governing restrictions

### A.1 Classification keys (preserved from `PROTECTED-CORE.md`)

| Class | Meaning (as recorded) |
|---|---|
| **PROTECTED CORE** | Never modify in this program. No refactor, rename, optimization, dependency change, or configuration edit. Defects found here are documented and left untouched. |
| **CONDITIONAL** | Not part of the detection math, but changing it could affect detection outputs, their timing, their contracts, or user data. Every proposed change requires written justification and explicit authorization. |
| **FRONTEND SAFE** | Eligible for the frontend modernization. Changes here cannot alter detection/scoring/camera behavior as long as the API contracts they call stay identical. |

### A.2 File-level rules that govern every Stage 4-B proposal

- **Whole-file protection on mixed files:** `backend/app/main.py` — "No change is permitted without explicit,
  itemized authorization"; `backend/app/models/models.py` and `backend/app/schemas/schemas.py` — mixed files
  "treated as protected (no edits)".
- **CONDITIONAL files** (written justification + explicit authorization required): `backend/app/core/database.py`;
  `backend/app/routers/auth.py`, `admin.py`, `mobile.py`; `backend/app/security/**` and `backend/app/core/roles.py`
  (never weakened; dedicated security review); `backend/app/cli.py`; `backend/run.py`;
  `backend/scripts/migrate_sqlite_to_pg.py` (must not be run); `docker-compose.yml`, `pytest.ini`,
  `START_TARIS.bat`, `.gitignore`; `Mobile-App/**` (incl. `PilssApi.kt`, `AuthRepository.kt` — the Android client).
- **PROTECTED CORE paths relevant here:** `backend/app/routers/pipeline.py`, `backend/app/core/config.py`,
  `backend/configs/targets/*.json` (12 files), `backend/data/**`, `backend/uploads/**`,
  `backend/debug/alignment/**`, and the entire detection/scoring/calibration/camera stack (inventory §1.1).
- **Standing verification duties:** 1) no change inside any PROTECTED CORE path; 2) no dependency change; 3) **no
  file under `backend/data/`, `backend/uploads/` or `backend/debug/` may be created, deleted, or modified**;
  4) detection/scoring tests may be run but never edited; 5) `start_platform.py` blob must remain
  `6714c92624e0eedd8d40f685ecc17392389b350d`.
- **Parked defects** (documented, not to be fixed inside the frontend program): D9 route shadowing
  (`main.py:738/748`); D11 Android `manual-login` (`PilssApi.kt:68` vs `mobile.py`); D12 the unauthenticated legacy
  `/pipeline/*` router (`pipeline.py:219-225`) — recorded for a separate authorized security review; D13 the
  LAN-wide unauthenticated API — a security-backlog item.

### A.3 Boundaries this assessment explicitly affirms

1. Protected files remain protected unless their owner grants **separately scoped written authorization** — per
   file, per region, per item.
2. **A feature requirement does not override a file restriction.** Where a requirement meets a restriction, the
   restriction stands until the owner resolves it.
3. **This assessment grants no authorization** of any kind and closes no gate. It is an analysis deliverable.
4. **No bypasses:** frontend changes, alternate endpoints, or indirect writes must not be used to get around backend
   security or persistence requirements. Client-side authorization, navigation-only enforcement, fake success,
   shadow tables, duplicate identity systems, and duplicate endpoints are not acceptable substitutes.
5. **Detection, scoring, camera capture, image processing, localization, calibration, and the protected backend
   pipeline remain off-limits** regardless of any roadmap item.

---

## B. File-by-file conflict matrix

Rows are grouped by feature/item; a feature spanning several protection classes appears in several rows. Line
numbers are as recorded by earlier stages at this HEAD — this stage did not re-inspect source, and the §12
file-scope pass re-verifies every region before any authorization. Every "authorization" cell lists what is still
**missing**; no cell grants anything.

| Feature / item | Required behavior | Exact file/path evidence (documentation) | Protection classification | Conflict or dependency | Safe frontend-only work | Required authorization / owner confirmation | Readiness |
|---|---|---|---|---|---|---|---|
| **B1** — mobile administrator restriction (server enforcement) | Refuse the `developer` role at mobile login per the R2 policy | `backend/app/routers/mobile.py:351` (login accepts any active user); existing `require_developer` precedent `mobile.py:504,536,563`; `admin.py:23` | CONDITIONAL (`routers/auth.py`, `admin.py`, `mobile.py`; auth/PII surfaces — never weakened; dedicated security review) | CONDITIONAL change needs written justification + explicit authorization + security review; R2 paired-device policy still open (§11.1) | None — navigation-only enforcement is disallowed; no client-side gate may substitute | B1 sign-off (enforcement point + error semantics); §11.1 answer; CONDITIONAL justification; security review; 4-B authorization | **CONFLICT** |
| **B1** — Android client effects | Remove DEVICES/AUDIT for `developer` if workstation-only holds; align the `manual-login` contract (D11) | `Mobile-App/**` (incl. `PilssApi.kt:68-71`, `AuthRepository.kt`); role tabs `RoleCapabilities.kt:41`, `AuthenticatedShell.kt:64,154-155`; D11 | CONDITIONAL (`Mobile-App/**`; documented as out of scope for the current stages; D11 documented, not fixed) | Android sits outside the verified web-frontend scope; the D11 alignment side (backend route vs client fix) is undecided; no Android toolchain available here | None | B1 sign-off; Android scope decision; device-verification plan | **CONFLICT** |
| **B2a** — route-order repair (D9) | Declare `/sessions/active` and `/active/all` before `/sessions/{session_id}` so the `unit_number` filter is reachable | `main.py:738` (parameter route declared first) vs `:748-757` (filter), `:760` (`/active/all`); workaround `lib/activeSession.ts` | PROTECTED CORE — `main.py` mixed, whole-file protected; "no change without explicit, itemized authorization"; the route-order defect is parked in the inventory §4 | Itemized authorization needed for the route-declaration region; no decision gate applies — only separate 4-B authorization (§12 item 4) | None for the repair; the existing frontend workaround stays meanwhile | Separate B2a authorization (§12); itemized `main.py` scope; file-scope confirmation; test/rollback plan | **CONFLICT** |
| **B2b** — session authentication + authorization + unit filter | Authenticate/authorize create/start/close; unit-scoped active-session queries | `main.py:442`, `:2277` (create), `:2441` (lane assignments POST), `:2517` (start), `:2545` (close); start requires ≥1 lane assignment (`:2529-2530`); D13 | PROTECTED CORE (`main.py`) | Itemized authorization; the kiosk rollout spec (§11.9) changes signed-out flows; identity resolution (DG-3) still unspecified | None — must be server-side | B2b sign-off; §11.9 kiosk boundary; identity design; itemized `main.py`; 4-B authorization | **CONFLICT** |
| **B2b** — Android filtered call + exact message (DG-3/C10) | Call the filtered active-session endpoint; show the exact `No active session for your unit` only when reliably established | `ShooterHomeContent.kt:80,167` (first session), `:196-199` (live CTA), `:148-160` (current wrong idle text); no Android identity-link integration documented | CONDITIONAL (`Mobile-App/**`) | Depends on DG-3 identity + B2b backend; Android toolchain absent; the exact Android files for any link integration are UNVERIFIED | None | B2b sign-off; identity design; Android scope + verification plan | **CONFLICT** |
| **B2c** — review semantics + scoping (D2–D4) | Dedicated persisted review state; defined server-verified Approve/Exclude; authenticated, unit-scoped queue | `main.py:1240-1264` (review GET), `:1270-1296` (PATCH), `:291-295` and `:333-336` (verdicts dropped); `zone_scoring.py:166-188` (verdicts computed) | PROTECTED CORE (`main.py`; `zone_scoring.py`); persistence would need `models.py`/`schemas.py` — "no edits" | Review-state storage has no verified compliant location; scoring columns must never carry review markers; §11.8 open | None (semantics are server-side) | B2c sign-off; §11.8 review-state spec; model/schema posture; itemized `main.py`; 4-B authorization | **CONFLICT** |
| **B2c** — frontend review wiring (4-A carry-over) | Re-enable Exclude with real semantics; keep payload hygiene and honest failure states | `page.tsx:672-720`; `ShotTable.tsx:127-146,148+`; 4-A shipped a disabled Exclude with explanation | FRONTEND SAFE (`page.tsx`, `components/dashboard/**` presentation) | Depends on B2c backend semantics; must never fake persistence or success | Only the truthful states already shipped in 4-A; nothing further until B2c lands | Bundled with B2c (frontend pass) | **CONFLICT** (upstream dependency; not isolated work) |
| **B3** — first-class Unit model + assignments | Persisted Unit entity with stable identity; memberships; instructor→unit assignments | `models.py` (`UnitShooter.unit_number` string only; no Unit entity, no assignment table); no unit create/rename endpoint; seed `main.py:2574-2603` | PROTECTED CORE — `models.py` "no edits"; a new model is a schema change | Model/schema posture unresolved; the migration mechanism is not documented (UNVERIFIED); CSV reconciliation (§11.5) unspecified | Design spec only (docs) | DG-4 unit/CSV design; model/schema posture decision; migration approach; B3 authorization | **CONFLICT** |
| **B3** — admin endpoints + audit | Admin-only membership/assignment endpoints with an audit trail | `admin.py:23` (`require_developer` pattern; CONDITIONAL file); unit routes today live in `main.py` unauthenticated | CONDITIONAL (`admin.py`) or PROTECTED (`main.py`) — placement undecided | Either placement needs written justification + security review (CONDITIONAL) or itemized authorization (`main.py`) | None | B3 authorization; endpoint placement design; security review | **CONFLICT** |
| **B3** — CSV import reconciliation | Imports reconcile with units, memberships and account links | `main.py:2054` (bulk replace), `:2574-2603` (seed) | PROTECTED CORE (`main.py`) | Bulk-replace semantics vs per-member edits must be reconciled; DG-3 links must survive imports; itemized authorization | Design spec only (docs) | Unit/CSV design; itemized `main.py`; B3 authorization | **CONFLICT** |
| **B3** — frontend unit editor (R8) | Administrator editor covering all UI states | No editor exists (`UnitAnalyticsView.tsx:81,102-104` read-only analytics); AdminPanel manages users/requests/devices/audit only | FRONTEND SAFE surfaces exist (`components/dashboard/**`) | Cannot function without the B3 endpoints; building it on fake data is forbidden | UI/UX design specs in docs only | Part of the B3 authorization | **CONFLICT** (upstream dependency) |
| **B4** — capture↔shot linkage and crops (R5) | Crops retrievable per review shot; a dataset read path exists | `main.py:273` (`image_id` hardcoded `None`), `:1024-1041` (upload capture), `:1912-1926` (fire capture + Image row); detection endpoints `:1064/1803/1974`; `SessionPoint` has no image reference | PROTECTED CORE (`models.py` "no edits"; detection endpoints; `main.py`) | Write-linkage is protected-adjacent (named authorization); the derive-only design still needs a read path whose placement is UNVERIFIED; §11.2 posture open | Design/validation drafts only (docs) | §11.2 answer; named authorization if a write path is chosen; read-path placement + authorization | **CONFLICT** |
| **B5** — retention, protected classes, cleanup, admin toggle (R6) | 30-day default TTL; never delete review/training/baseline; admin disable control; observable cleanup | `backend/uploads/**` (PROTECTED; `config.py:22,85` `UPLOAD_DIR`); verification duty 3 (no create/delete/modify under `uploads/`, `data/`, `debug/`); only existing deletion `main.py:704-711`; only runtime setting `main.py:1416-1447`; DG-6 defers deletion | PROTECTED CORE (`uploads/**`, `main.py`, `config.py`) | Deletion conflicts with verification duty 3 → explicit carve-out required; the job mechanism is not documented (UNVERIFIED); depends on B2c/B4 designs | Retention design document only | DG-6 details; protected-core-owner baseline confirmation; `uploads` carve-out; B5 authorization | **CONFLICT** |
| **B6** — capacity (R9) | Configured maxima + allocated counts for cameras/lanes; enforcement at session setup | `models.py` (`LaneCameraMapping`, `LaneAssignment`, per-session `target_count`); mappings `main.py:1557-1605`; setup `main.py:2277` | PROTECTED CORE (`models.py`; `main.py`) | New model + setup enforcement need posture + itemized authorization; capacity spec missing; no documented configuration surface | Capacity spec draft (docs) | Capacity spec; model posture; B6 authorization | **CONFLICT** |
| **B7** — target route authorization (R1) | Role-gate `/api/v1/targets*` (technician + administrator) | `main.py:474-497` (GET), `:500-657` (create, runs AprilTag calibration code), `:674` (delete) | PROTECTED CORE (`main.py`); creation is calibration-adjacent | Itemized + named authorization required (DG-5 record: AprilTag-adjacent code untouched without it) | None (server auth) | B7 sign-off; named authorization; itemized `main.py` | **CONFLICT** |
| **B7** — validated `TargetDefinition` JSON (C2/C3) | Upload accepts only validated `TargetDefinition` JSON; atomic failure; previews; no overwrite of existing definitions | `backend/configs/targets/*.json` (12 files, PROTECTED CORE); handlers in `main.py`; D12 risk note (blueprint traffic must not use `/pipeline/*`) | PROTECTED CORE (`configs/targets/**`; `main.py`) | Upload must never overwrite/regenerate the protected definitions; §11.6 contract missing | Contract drafting (docs) | §11.6 contract; B7 sign-off; itemized authorization | **CONFLICT** |
| **B7** — administrator designer reachability (UI only) | `developer` role sees the existing target actions in the UI | `operations-menu.tsx` (target actions technician-only; R1 gap: administrator cannot reach the Target Designer); DECISION-GATE-REVIEW §6 R1 row: "a UI change, but only meaningful with server role enforcement" | Frontend presentation area — exact shell-path listing **UNVERIFIED** (see row 22) | Coupled to B7's product meaning; must never be presented as completing R1's security half; exact file path not given in the documentation | This is the one identified isolated candidate (§F.1), subject to owner timing and inventory clarification | Owner timing confirmation; frontend pass authorization if shipped isolated | **NO CONFLICT IDENTIFIED** (candidate — pending shell-path listing + owner timing) |
| **B8** — live assignment persistence (R12-C, D1) | Live swaps persist server-side with safe mid-session semantics; drill/round per §11.3 | `page.tsx:157-162` (localStorage only); `main.py:2441` (delete-all + insert); attribution `main.py:1006-1014,1880-1897` | PROTECTED CORE (`main.py`); FRONTEND SAFE (`page.tsx`) | Replace-all semantics review missing; an endpoint change needs itemized authorization; §11.3 open; the DG-2 register coupling must be re-confirmed | None isolated — a frontend call alone leaves semantics and authorization undecided | §11.3; semantics review; itemized `main.py`; B8 authorization | **CONFLICT** |
| **DG-3** — account↔shooter identity links | Administrator-managed links; ownership enforced server-side; links preserved through roster imports | No user↔`UnitShooter.shooter_id` link exists (R10 evidence); no link-management surface | Would live in `models.py` (PROTECTED, "no edits") or a new file — new-file policy **UNVERIFIED** | Model/file posture unresolved; §11.4 details; duplicate identity data is forbidden | Design draft only (docs) | Identity design; posture; B2b/B3 authorization | **CONFLICT** (file placement UNVERIFIED) |
| **DG-3** — ownership scoping of shooter endpoints | A shooter sees only their own data; ownership enforced server-side | `main.py:2982-2989` (profile endpoint unauthenticated); hardcoded profiles `main.py:2856,2978` | PROTECTED CORE (`main.py`) | Itemized authorization; the hardcoded profile fallback is part of the same handler | None | As the identity-links row | **CONFLICT** |
| **DG-7** — realtime transport (C8) | No change needed — the existing authenticated per-session WebSocket is accepted; requirement wording updated SSE→WebSocket | WS at `main.py:1455` (identity `:1484-1506`; events consumed `page.tsx:1171-1253`); no SSE anywhere (R12-B) | `main.py` PROTECTED CORE — but no change is required, only documentation wording | None for 4-B; the wording transcription is docs-only and not performed in this stage | Documentation wording update (listed, owner-directed) | Owner direction for the docs transcription only (no enforcement point) | **NO CONFLICT IDENTIFIED** |
| **Frontend shell / menus** (`operations-menu.tsx`, role hotbar, navigation components) | Presentation navigation (existing behavior) | Not individually listed in `PROTECTED-CORE.md` §3, which names `components/dashboard/**` and `components/ui/**`; the accepted Stage 4-A record changed/added shell files (`role-hotbar.tsx`, spacers) | **UNVERIFIED** — the inventory gives no individual listing for this sub-path | Inventory clarification needed; this is a missing path mapping (§H). The camera-control carve-out applies to dashboard surfaces | Existing behavior unchanged; no item proposes edits here except the B7 reachability candidate | One-line owner/inventory confirmation that shell presentation components are frontend-safe | **UNVERIFIED** |
| **Frontend dashboard / lib group** (hotbar, review actions, camera mapping list, session UI) | Presentation and client state for existing flows | `page.tsx`, `components/dashboard/**`, `lib/**`, `store/**` FRONTEND SAFE; LiveTargetView / camera-control surfaces are treated as detection-touching; A5 `CameraMappingList` (display-only) and session UI (`NewSessionWizard.tsx:298,313`; `page.tsx:932`) are presentation | FRONTEND SAFE — with the camera-control carve-out | Must not touch camera-control surfaces, payloads or calibration calls; no fake data; auth-dependent flows (session start, unit filter, review) stay blocked by their B-items | Truthful loading/error/empty/disabled states that never pretend unsupported backend success; the display-only mapping list stays per DG-8 | Continues the 4-A discipline; no new authorization implied by this row | **NO CONFLICT IDENTIFIED** (presentation-only; dependent behaviors remain blocked) |
| **Schema + migration mechanism** (cross-cutting: B2c, B3, B4, B6, DG-3) | Persist review state, Unit/assignments, capacity, linkage and identity links | `models.py` "no edits"; `core/database.py` CONDITIONAL; `scripts/migrate_sqlite_to_pg.py` CONDITIONAL (must not be run); no migration framework documented anywhere | PROTECTED + CONDITIONAL mix; the migration mechanism itself is **UNVERIFIED** | Every schema-bearing item depends on the posture decision and a migration path | None | Model/schema posture decision; migration approach; per-item authorization | **CONFLICT** (migration mechanism UNVERIFIED) |
| **New-file policy** (cross-cutting) | Create new backend modules (e.g., B4 read path, B5 cleanup job) without editing protected files | No documentation classifies newly created files | **UNVERIFIED** | Blocks placement decisions for B4/B5 net-new code; must not be assumed editable | None | Policy decision: may new non-protected files be created, under what review? | **UNVERIFIED** |
| **Camera / detection / scoring / calibration / preprocessing paths** | (no Stage 4-B change proposed) | `PROTECTED-CORE.md` §1.1 paths (`cv_engine`, `ai_verifier`, `camera/**`, calibration services, scoring modules, coordinate transformer, `ws_manager`, …); frontend camera-control surfaces inside dashboard components | PROTECTED CORE | Off-limits regardless of any roadmap item | None | n/a — no proposal exists | **OUT OF SCOPE** |
| **D12** — legacy `/pipeline/*` surface (not a 4-B item) | (none committed; separate authorized security review) | `main.py:436-437` (double registration); `pipeline.py:219-225`; parked in the inventory §4 | PROTECTED CORE (`pipeline.py`) | None for 4-B — traffic must not be routed through it | None | Separate security-review decision by the owner | **OUT OF SCOPE** |
| **Stage 4-C items 4C-1…4C-4** (roadmap C1–C4) | Camera auth/gating; multi-camera enumeration; snapshot/low-res viewer; Android camera parity | Camera routes `main.py:1523-2049`; capture stack; roadmap §4-C | PROTECTED CORE | Not authorized; DG-8 deferral stands | None | Separate named written authorization (future, with device-in-the-loop and rollback) | **OUT OF SCOPE** |

**Matrix summary:** 20 rows **CONFLICT** · 3 rows **NO CONFLICT IDENTIFIED** (one is the §F.1 candidate; two are
no-change rows) · 2 rows **UNVERIFIED** (missing path mappings — §H) · 3 rows **OUT OF SCOPE**. No Stage 4-B roadmap
item is implementable today without conflict resolution or authorization; the only isolated candidate identified is
the B7 UI-visibility sliver (§F.1).

---

## C. Conflict analysis by feature

Each block separates what the product decision establishes, what the technical design proposes, which paths are
verified protected, which remain unknown, what can be prepared safely, and what must remain blocked. "Verified
protected" means named PROTECTED CORE in `PROTECTED-CORE.md`; every "unknown" item is UNVERIFIED and is a blocker,
never a permission. No route or service may be treated as safely editable because a change looks small.

### C.1 B1 — Role semantics and the administrator mobile restriction

- **Product decision establishes:** administrator = the existing `developer` role (DG-1, supplied 2026-10-17); the
  mobile restriction still requires its own 4-B authorization, enforcement design and handling of already-paired
  devices; the R2 paired-device policy remains open (§11.1).
- **Technical design proposes:** only the roadmap essence — a server-side role refusal at mobile login
  (`mobile.py:351`), a paired-device policy, and Android tab effects if workstation-only holds. No design document
  exists.
- **Verified protected paths:** none of B1's targets are PROTECTED CORE. They are CONDITIONAL:
  `backend/app/routers/mobile.py`; `Mobile-App/**` (incl. `PilssApi.kt`, `AuthRepository.kt`); `admin.py` is the
  documented precedent surface, not a B1 edit target.
- **Unknown paths:** the exact Android files for any tab removal beyond documented examples; the final enforcement
  point (login refusal vs session issuance); which side of D11 alignment changes. All UNVERIFIED.
- **Safe preparation:** written justification for the CONDITIONAL change; security-review scope draft; non-leaking
  error-semantics draft; test matrix (role refusal, pairing regression, kiosk coexistence). No code.
- **Must remain blocked:** every enforcement change and every Android change — until §11.1 is answered, the
  CONDITIONAL justification and security review exist, and B1 sign-off plus 4-B authorization name B1 explicitly.

### C.2 B2a — Route-order repair (D9)

- **Product decision establishes:** nothing — B2a is a no-gate defect fix; `DECISION-GATE-REVIEW.md` §8 records that
  it needs no gate answer, only 4-B authorization.
- **Technical design proposes:** a reorder inside the session-route declarations (`main.py:738-763` region per the
  documented anchors). The precise minimal region is undetermined.
- **Verified protected paths:** `backend/app/main.py` — whole-file protected; "no change is permitted without
  explicit, itemized authorization".
- **Unknown paths:** whether the documented anchors bound an exact itemizable region; route-registration order
  interactions. UNVERIFIED until the file-scope pass.
- **Safe preparation:** route test plan (literal routes vs parameter route; regression for existing declarations);
  draft the itemized authorization request. No code.
- **Must remain blocked:** the edit itself — until the separate §12 B2a authorization, the itemized file scope, and
  the file-scope verification exist. A small, well-understood reorder is still a protected-file change.

### C.3 B2b / B2c — Authentication, authorization, review-state persistence, Approve/Exclude

- **Product decision establishes:** all mutations authenticated and server-authorized while the kiosk stays
  view-only (DG-2 kiosk); a dedicated persisted review state with server-verified Approve/Exclude and no review
  markers written into scoring columns (DG-2 review); identity resolved server-side (DG-3); user-visible truth only
  when reliably established (DG-3/C10).
- **Technical design proposes:** session-route auth plus the unit filter (B2b); a single filtered Android call with
  the exact message; a review-state model with a defined transition contract and a scoped queue (B2c). No design
  exists — §11.8, §11.9 and the 4-F §6.2 specification set are all open.
- **Verified protected paths:** `backend/app/main.py` session and shots routes (whole-file protected);
  `zone_scoring.py` computed verdicts (PROTECTED CORE — never edited); `models.py`/`schemas.py` protected by
  "no edits".
- **Unknown paths:** the compliant persistence location for review state — no location outside
  `models.py`/`schemas.py` is documented (UNVERIFIED; technical validation required); the exact kiosk-visible
  surface list.
- **Safe preparation:** review-state specification draft; kiosk boundary inventory; authorization-matrix and
  error-semantics drafts; test and rollback plans. No code.
- **Must remain blocked:** route authentication, filter rollout, review-state persistence, Approve/Exclude
  semantics, and the Android message — until the specs, the model/schema posture, and itemized authorizations exist.

### C.4 B3 — First-class Unit model and CSV reconciliation

- **Product decision establishes:** a first-class Unit entity with stable identity; memberships and
  instructor→unit assignments; server-side ownership; roster-import reconciliation (DG-4, supplied).
- **Technical design proposes:** a persisted Unit model, admin endpoints, import reconciliation, and the R8
  administrator editor (roadmap B3 essence). No design documents exist; §11.5 is open.
- **Verified protected paths:** `models.py` (no edits); `main.py` CSV import and the unit-number routes
  (whole-file protected); `admin.py` (CONDITIONAL) as a possible endpoint placement.
- **Unknown paths:** the migration mechanism (none documented — UNVERIFIED); the identity-link model placement
  (DG-3 dependency); the endpoint placement decision; shell-path listing for any editor UI (§B row 22).
- **Safe preparation:** unit/CSV design draft (§11.5); reconciliation-rules draft (bulk replace vs per-member
  edits; link preservation); test plan. No code.
- **Must remain blocked:** model, endpoints, import changes, and editor implementation — until design, posture, and
  authorizations exist.

### C.5 B4 — Persisted image/frame linkage and review crops

- **Product decision establishes:** the linkage posture is still open — the answer sheet row "B4 linkage
  authorization posture" is blank; DG-6 (retention) presumes review/training/baseline images can be preserved for
  R5 use.
- **Technical design proposes:** two candidate directions — (a) persist crops or link each shot to its stored frame
  at capture time, or (b) derive crops from already-persisted frames plus stored coordinates (read-only
  derivation). Neither is designed or approved; 4-F discussed the derive-only direction.
- **Verified protected paths:** detection endpoints (`main.py:1064/1803/1974` regions; `:1912-1926` fire capture),
  `models.py` (no edits), `main.py` whole-file protected; frontend camera-control surfaces are treated as
  detection-touching and must not be modified.
- **Unknown paths:** where a derive-only read path would live (new-file policy UNVERIFIED); whether derivation is
  deterministic and data-complete (technical validation required); whether any write linkage can avoid
  protected-adjacent endpoints (UNVERIFIED).
- **Safe preparation:** derivation-feasibility notes at documentation level; dataset/API contract draft;
  validation plan. No code.
- **Must remain blocked:** all linkage writes, crop-serving implementation, and any detection-endpoint-adjacent
  change — until §11.2, design validation, and named authorization.

### C.6 B5 — 30-day retention, protected image classes, cleanup, administrator toggle

- **Product decision establishes:** 30-day TTL; preserve review/training/baseline images; an administrator disable
  control; deletion is not implemented until safety is verified (DG-6 — recorded as BLOCKED in 4-F pending the
  review model, B4 linkage and baseline-safety confirmation).
- **Technical design proposes:** a retention/cleanup design with observability and a runtime toggle. No design
  exists; the only documented runtime-setting precedent is the AI-verifier toggle (`main.py:1416-1447`).
- **Verified protected paths:** `backend/uploads/**` (PROTECTED CORE; verification duty 3 forbids create, delete or
  modify under it); `main.py` (whole-file); `config.py` (PROTECTED); `backend/data/**`.
- **Unknown paths:** the cleanup job mechanism and its location (UNVERIFIED — no scheduler is documented); the shape
  of the `uploads/**` deletion carve-out (not documented; owner input required).
- **Safe preparation:** retention design draft (classification rules, TTL policy, disable semantics,
  observability); rollback plan for any future deletion. No code, no data.
- **Must remain blocked:** cleanup implementation, TTL enforcement, any deletion path, and any `uploads/**` change —
  until DG-6 unblocks, the carve-out exists, and authorization is granted.

### C.7 B6 — Capacity using existing camera and lane resources

- **Product decision establishes:** capacity uses the existing cameras and lanes only; no invented entities
  (DG-4 capacity).
- **Technical design proposes:** configured maxima plus allocated-count computation enforced at session setup
  (roadmap B6 essence). No design exists.
- **Verified protected paths:** `models.py` (no edits — `LaneCameraMapping`, `LaneAssignment` and the per-session
  `target_count` live there); `main.py` session-setup and mappings routes (whole-file protected).
- **Unknown paths:** where capacity configuration would persist (model posture UNVERIFIED); the enforcement point's
  exact region; whether existing `target_count` participates. UNVERIFIED until the file-scope pass.
- **Safe preparation:** capacity spec draft; test plan (setup refusal, honest error states). No code.
- **Must remain blocked:** model change, enforcement, and allocation-count computation — until spec, posture, and
  authorization.

### C.8 B7 — Validated `TargetDefinition` JSON creation/import

- **Product decision establishes:** validated `TargetDefinition` JSON only (DG-5); AprilTag-adjacent code is not
  touched without named authorization; the administrator (= `developer`) should reach the Target Designer (R1 with
  DG-1).
- **Technical design proposes:** role-gated target routes and a validated upload flow with atomic failure and
  previews (roadmap B7 essence). No design exists; §11.6 is open.
- **Verified protected paths:** `main.py:474-497` (GET), `:500-657` (creation runs AprilTag calibration code),
  `:674` (deletion) — whole-file protected; `backend/configs/targets/*.json` (12 files, PROTECTED CORE).
- **Unknown paths:** the exact contract surface (§11.6 open); the file-scope region for route gating; guarantees
  that uploads create new files and never overwrite protected definitions (design must prove it — UNVERIFIED
  today).
- **Safe preparation:** JSON contract draft; validation-rules draft; test plan; the §F.1 UI-visibility candidate.
  No code.
- **Must remain blocked:** route gating, upload implementation, any `configs/targets/**` write, and any
  AprilTag-adjacent edit — until the contract, sign-off, named authorization and itemized `main.py` scope exist.

### C.9 B8 — Drill/round persistence

- **Product decision establishes:** open — §11.3's answer-sheet row ("B8 drill/round persistence") has no supplied
  decision recorded.
- **Technical design proposes:** persist live assignment swaps server-side with safe mid-session semantics
  (roadmap B8; D1). No design exists.
- **Verified protected paths:** `main.py:2441` (delete-all + insert; whole-file protected); attribution logic
  `main.py:1006-1014,1880-1897`; `page.tsx` is FRONTEND SAFE.
- **Unknown paths:** whether the existing endpoint's replace-all semantics are safe for live swaps (documented as
  replace-all; not confirmed safe); what drill/round means for persistence (§11.3 open).
- **Safe preparation:** semantics-review notes; comparison of frontend options (call existing endpoint vs new
  endpoint); test and rollback plan. No code.
- **Must remain blocked:** endpoint changes, persistence rollout, and migration away from localStorage — until
  §11.3 answers, the semantics review confirms safety, and itemized authorization exists. A one-line handler region
  is still `main.py`, and a protected-file change of any size follows the same rule.

### C.10 DG-3 — Account-to-shooter identity and the web/Android idle message

- **Product decision establishes:** administrator-managed account↔shooter links; server-side ownership;
  roster-import reconciliation (C9 identity); the exact message `No active session for your unit` on web and
  Android, rendered only when absence is reliably established (C10 surfaces).
- **Technical design proposes:** a link model plus admin surface, server-side identity resolution, and message
  rendering on both clients. No design exists; §11.4 is open.
- **Verified protected paths:** `main.py:2982-2989` (profile endpoint unauthenticated), `:2856/2978` (hardcoded
  profiles) — whole-file protected; `models.py` (no edits); `Mobile-App/**` (CONDITIONAL).
- **Unknown paths:** link-model placement (`models.py` vs a new file — new-file policy UNVERIFIED); Android
  integration files; whether "reliably established" can be satisfied without new backend state (UNVERIFIED).
- **Safe preparation:** identity design draft (§11.4); message-condition decision table; reconciliation rules.
  No code.
- **Must remain blocked:** link persistence, ownership enforcement, and message changes on either client — until
  §11.4, the model posture, and B2b/B3 authorizations.

### C.11 DG-7 — Existing WebSocket requirement

- **Product decision establishes:** the existing authenticated per-session WebSocket is accepted; the SSE wording
  is retired (DG-7).
- **Technical design proposes:** no implementation — a wording update in requirement documents only.
- **Verified protected paths:** `main.py:1455` WS endpoint (PROTECTED CORE; untouched — no change is required);
  `page.tsx` consumer is FRONTEND SAFE.
- **Unknown paths:** none material; the wording transcription target is listed but not performed in this stage.
- **Safe preparation:** the documentation wording update — owner-directed, not performed here.
- **Must remain blocked:** nothing; there is no 4-B item for realtime, and none is proposed.

### C.12 DG-8 — Deferred camera probing

- **Product decision establishes:** probing is deferred; the display-only mapping list stays honest (DG-8); A5's
  list ships as display-only.
- **Technical design proposes:** nothing now; multi-camera capability is future 4-C work.
- **Verified protected paths:** camera routes `main.py:1523-2049`; camera service paths (PROTECTED CORE); frontend
  camera-control surfaces (detection-touching).
- **Unknown paths:** the future multi-camera architecture — UNVERIFIED and out of scope for 4-B.
- **Safe preparation:** none needed for 4-B; the mapping list already conforms as display-only.
- **Must remain blocked:** all probing and status upgrades — they belong to 4-C and are excluded (§F.3).

**Feature-level verdict:** B1, B2a, B2b, B2c, B3, B4, B5, B6, B7 (backend half), B8 and DG-3 carry **CONFLICT** in
their current documented form; DG-7 carries no conflict (documentation wording only) and DG-8 is deferred (out of
scope). The only items-level candidate for isolated frontend-only work is the B7 UI-visibility sliver (§F.1);
everything else on the road to R1–R12 requires protected-file resolution and explicit authorization first.

---

## D. Alternative implementation boundaries

Alternatives are offered only where the existing architecture and documentation support them. Labels:

- **SAFE TO PROPOSE** — analysis, drafts or truthful UI states that change no runtime behavior and touch no
  restricted surface; proposing still grants nothing.
- **REQUIRES TECHNICAL VALIDATION** — plausibly within the rules, but the documentation cannot confirm data,
  determinism, placement or semantics; must be validated before it can even be proposed for authorization.
- **REQUIRES EXPLICIT AUTHORIZATION** — a real, bounded change that cannot proceed until the owner grants it by
  file and by item.
- **NOT ACCEPTABLE UNDER CURRENT RESTRICTIONS** — a substitute that bypasses security, persistence, ownership or a
  documented restriction. Shadow tables, duplicate identity systems, frontend-only security, and alternate
  endpoints that bypass existing controls are barred regardless of label.

| Alternative | Applies to | Label | Constraint / notes |
|---|---|---|---|
| Truthful loading / error / empty / disabled states inside FRONTEND SAFE files that never claim unsupported backend success | Frontend-dependent items generally | **SAFE TO PROPOSE** | Must not fake persistence, authorization or success; camera-control surfaces excluded |
| Test plans, API-contract drafts and design documents (docs only) | Every blocked item | **SAFE TO PROPOSE** | No runtime change; no gate closure; nothing here is implementation |
| Keep the existing frontend workaround while B2a stays unapproved | B2a | **SAFE TO PROPOSE** | Status quo only; the defect remains documented (D9) |
| Server-side role refusal at mobile login | B1 | **REQUIRES EXPLICIT AUTHORIZATION** | CONDITIONAL file: written justification + security review + §11.1 + sign-off |
| Client-only hiding of DEVICES/AUDIT (navigation-only enforcement) | B1 | **NOT ACCEPTABLE** | Prohibited substitute for server authorization (§A.3.4) |
| Frontend-only scoping/filtering presented as unit-scoped results | B2b | **NOT ACCEPTABLE** | A frontend request cannot substitute missing server-side authorization |
| Review state persisted only in the browser/frontend | B2c | **NOT ACCEPTABLE** | Persistence bypass; contradicts the durable, server-verified decision |
| Review state in a new table that avoids editing `models.py` | B2c | **REQUIRES TECHNICAL VALIDATION** | ORM/metadata wiring unknown from documentation; must never touch scoring columns; then authorization |
| String-only unit handling (keep `unit_number`) instead of a Unit entity | B3 | **NOT ACCEPTABLE** | Contradicts the supplied DG-4 direction; reversal would be a product decision, not a workaround |
| Derive-only crop read path from persisted frames + stored coordinates | B4 | **REQUIRES TECHNICAL VALIDATION** | Data availability and determinism unproven; read-path placement blocked by the new-file policy; then authorization |
| Write linkage inside detection/capture endpoints | B4 | **REQUIRES EXPLICIT AUTHORIZATION** | Protected-adjacent; named authorization required |
| No crops / status quo | B4 | **SAFE TO PROPOSE** as interim | Does not satisfy R5; must be described honestly |
| Retention design, classification rules and a dry-run/observability plan in docs | B5 | **SAFE TO PROPOSE** | Docs only; touches no file under `uploads/`, `data/` or `debug/` |
| Deletion/cleanup inside `backend/uploads/**` | B5 | **REQUIRES EXPLICIT AUTHORIZATION** | Plus the deletion carve-out and baseline-safety confirmation; verification duty 3 bars it until then |
| Manual cleanup outside any policy | B5 | **NOT ACCEPTABLE** | Duty 3 binds manual actions too |
| Display-only capacity numbers before a model exists | B6 | **NOT ACCEPTABLE** | Would be fabricated data |
| Capacity model + setup enforcement | B6 | **REQUIRES EXPLICIT AUTHORIZATION** | After the spec and model/schema posture exist |
| Administrator designer reachability (menu visibility only) | B7 (UI half) | **SAFE TO PROPOSE** | The §F.1 candidate; fixes no authorization; owner timing / bundling decision |
| Validated `TargetDefinition` JSON upload implementation | B7 | **REQUIRES EXPLICIT AUTHORIZATION** | Itemized + calibration-adjacent named authorization; contract first |
| Routing blueprint traffic through the legacy `/pipeline/*` surface | B7 | **NOT ACCEPTABLE** | Unauthenticated legacy surface (D12); a bypass |
| Frontend posts live swaps to the existing endpoint without the semantics review | B8 | **REQUIRES TECHNICAL VALIDATION** | Replace-all semantics and authorization undecided (§11.3) |
| Administrator-managed identity links persisted properly | DG-3 | **REQUIRES EXPLICIT AUTHORIZATION** | Model/file posture + §11.4 first |
| Automatic/derived identity matching (email/heuristic linking) | DG-3 | **NOT ACCEPTABLE** | Contradicts the admin-managed decision |
| Message-rendering change alone before identity exists | DG-3 | **NOT ACCEPTABLE** | Would claim a server truth that cannot yet be established |
| Re-implementing SSE or rewriting the realtime transport | DG-7 | **NOT ACCEPTABLE** | SSE retired; the existing WebSocket is accepted |
| Frontend request or client store substituted for missing server-side authorization or durable persistence | General | **NOT ACCEPTABLE** | Explicit boundary of this assessment (§A.3.4) |
| A separate service or migration that changes protected behavior or bypasses ownership enforcement | General | **NOT ACCEPTABLE** as an automatic workaround; **REQUIRES EXPLICIT AUTHORIZATION** if ever desired | Still protected behavior; ownership bypasses remain barrable |
| Shadow tables or duplicate identity systems | General | **NOT ACCEPTABLE** | Barred; they recreate the problems the decisions exist to solve |

---

## E. Authorization boundary register

Six distinct approval categories. They are not interchangeable: a specification approval is not a file approval; an
implementation-stage authorization is not a per-file authorization; none of the cells below is granted by this
document or by any recorded decision.

| Feature / item | 1. Product-owner decision or specification approval | 2. Named protected-file owner approval | 3. Explicit implementation-stage authorization | 4. Per-item file/path authorization | 5. Test environment and rollback approval | 6. Device-in-the-loop approval |
|---|---|---|---|---|---|---|
| **B1** (server + Android) | §11.1 answer; enforcement-point and error-semantics spec; Android-effects scope | Owner sign-off of the CONDITIONAL justification + security review (no protected-core file) | Yes — 4-B authorization naming B1 | `mobile.py` login region (conditional item): justification + review reference | Test matrix + rollback for pairing regressions | Yes for the Android half (tab removal, pairing flows) |
| **B2a** | Not required — no gate; defect fix only | `main.py` itemized approval (route-declaration region) | Yes — the separate §12 B2a authorization | Exact `main.py` route region (file-scope pass) | Route regression tests + rollback plan | — |
| **B2b** | §11.9 kiosk boundaries; identity requirements (with DG-3) | `main.py` itemized approval (session routes) | Yes — 4-B authorization naming B2b | Per-route itemization (create/start/close/lane assignments) | Test plan (authn/authz negatives) + rollback | Yes for the Android message half |
| **B2c** | §11.8 review-state spec (states, transitions, scoping) | `main.py` itemized approval + model/schema posture decision (owner) | Yes — 4-B authorization naming B2c | Review GET/PATCH routes + chosen persistence location | Test plan incl. scoring-column non-interference + rollback | — |
| **B3** | §11.5 unit/CSV design + reconciliation rules | `models.py` posture decision; `main.py` itemized; `admin.py` justification if used | Yes — 4-B authorization naming B3 | Model additions, endpoint placement, CSV-import region | Test plan (import idempotence, reconciliation) + rollback | — |
| **B4** | §11.2 linkage posture (derive-only vs write) | Named authorization for any protected-adjacent write; owner decision for read-path placement | Yes — 4-B authorization naming B4 | Chosen read/write paths (file-scope pass first) | Dataset validation + rollback | — (camera capture itself must not change) |
| **B5** | DG-6 details + baseline-safety confirmation + retention spec | `uploads/**` deletion carve-out (owner); `main.py` itemized (toggle) | Yes — 4-B authorization naming B5 | Cleanup job location; toggle route region | Dry-run/observability acceptance + deletion rollback design | — |
| **B6** | Capacity spec (maxima, allocation rules, error states) | `models.py` posture decision; `main.py` itemized (setup) | Yes — 4-B authorization naming B6 | Model additions + setup route region | Test plan (setup refusal, honest errors) + rollback | — |
| **B7** (backend half) | §11.6 contract approval | Named authorization (calibration-adjacent); `main.py` itemized (targets routes) | Yes — B7 sign-off + 4-B authorization | Route-gating region + upload-handler region | Test plan (validation, atomic failure) + rollback | — |
| **B7-UI** (§F.1 candidate) | Owner timing confirmation (bundling with B7 or isolation) | Inventory confirmation listing shell paths (frontend-safe) | Frontend pass authorization if shipped isolated | — (no protected file) | Standard UI tests + revert | — |
| **B8** | §11.3 drill/round persistence answer | `main.py` itemized approval (lane-assignment route) | Yes — 4-B authorization naming B8 | Assignment-route region (file-scope pass) | Live-session semantics tests + rollback | — |
| **DG-3** (identity + message) | §11.4 identity design + message-reliability rule | `models.py` posture decision; `main.py` itemized (profile routes) | As part of B2b/B3 authorizations | Link model placement + profile-route regions | Test plan (ownership negatives) + rollback | Yes for the Android message verification |
| **DG-7** (docs wording) | Owner direction to transcribe the decision into requirement wording | — | — (documentation-only) | — | — | — |
| **4-C / DG-8** (future) | 4-C spec set when proposed | Named authorization for camera/protected paths | Separate named written authorization (not yet requested) | Per-file, per-item when proposed | Rollback + device checks mandatory | Yes (hardware-in-the-loop) |

**Register notes.** (i) A CONDITIONAL file additionally requires its written justification and the dedicated security
review before any owner approval is meaningful. (ii) `models.py`/`schemas.py` "no edits" means every schema-bearing
item needs an owner posture decision first — file exceptions and design-avoidance are both decisions only the owner
can make. (iii) Device-in-the-loop approvals apply to the Android halves of B1/B2b/DG-3 and to all future 4-C work.
(iv) One general authorization never covers every protected file; the §12 checklist and this register are per-item
by design.

---

## F. Revised Stage 4-B scope proposal

Proposal only. Selecting, ranking or approving anything here remains the owner's action; nothing in this document
authorizes it.

### F.1 Category 1 — Candidate for isolated frontend-only work

**One candidate was identified. No other item qualifies.**

**F1 — Administrator reachability of the Target Designer (UI visibility only).**

- **What it is:** the existing technician-only target actions in the frontend operations menu become visible to the
  `developer` (administrator) role, consistent with DG-1 and R1's intent. No endpoint, payload, data or
  authorization change; the designer talks to the same routes it already uses.
- **Documented basis:** `IMPLEMENTATION-ROADMAP.md` R1 evidence — "role reachability wrong vs R1 (admin excluded)";
  `DECISION-GATE-REVIEW.md` §6 R1 row — "Administrator reachability of the Target Designer is a UI change, but only
  meaningful with server role enforcement".
- **Prerequisites:** (a) owner confirms timing — shipped isolated or bundled with B7 (the roadmap currently bundles
  it); (b) inventory clarification that the shell presentation paths are frontend-safe (§B row 22, UNVERIFIED
  listing); (c) a frontend-pass authorization if shipped isolated.
- **Acceptance criteria:** the administrator role sees the existing target actions; the technician experience is
  unchanged; no request payload, endpoint or camera-control surface changes; the change is not described anywhere as
  completing R1's authorization half.
- **Tests:** role-menu rendering tests (administrator sees, technician unchanged, other roles unaffected) added to
  the existing frontend suite; the standing suites stay green (34 files / 166 tests, `tsc`, lint, build baselines).
- **Rollback:** revert the menu-visibility change — a single-component revert with no data or contract surface.
- **Remaining risks:** (i) misread as "R1 done" while `/api/v1/targets*` remains unauthenticated — mitigated by
  documentation notes; (ii) if the owner prefers strict bundling with B7, this candidate disappears and Category 1 is
  empty; (iii) the shell-path listing gap must close first.
- **Honest floor:** if (a) or (b) is not confirmed, do not ship it — Category 1 then contains **no** safe
  implementation candidate from the available evidence. Documentation preparation (per §D) is not an implementation
  candidate and is not counted here.

### F.2 Category 2 — Blocked pending design and authorization

Each row lists what must exist before the item can even be proposed for 4-B authorization. Full field detail for the
sequence items lives in `STAGE-4F-READINESS-REVIEW.md` §7 (P1–P10); this table is the scope-level roll-up.

| Item | Prerequisites | Acceptance (summary) | Tests (summary) | Rollback (summary) | Remaining risks |
|---|---|---|---|---|---|
| **B1** | §11.1; CONDITIONAL justification + security review; enforcement spec; Android scope | Developer refused at mobile entry per policy; paired-device policy honored | Role-refusal + pairing regression matrix | Config-revert / code revert; no data migration | Paired devices in the field; kiosk coexistence |
| **B2a** | §12 B2a authorization; itemized `main.py` region; file-scope pass | Literal routes reachable before the parameter route | Unit + integration route tests | Single-region revert | Route-order interactions undiscovered by docs alone |
| **B2b** | B2b sign-off; §11.9 kiosk; identity design; itemized routes | Mutations authenticated/authorized; kiosk view-only; unit filter truthful | Authn/authz negatives; kiosk flows | Per-route revert | Kiosk rollout behavior; D13 adjacency |
| **B2c** | B2c sign-off; §11.8 spec; model posture; itemized routes | Persisted review state; defined Approve/Exclude; scoped queue; scoring columns untouched | Transition + scoping + scoring non-interference tests | State-table revert plan | Persistence placement unresolved; legacy data semantics |
| **B3** | DG-4 design (§11.5); model posture; migration approach; endpoint placement | Unit entity + memberships + assignments; reconciliation rules honored | Import idempotence; reconciliation; negative ownership | Migration rollback plan (first-of-kind — must be designed) | Migration mechanism undocumented; link preservation |
| **B4** | §11.2 posture; derivation validation or named write authorization; read-path placement | Crops/dataset retrievable per R5 without detection changes | Derivation determinism; dataset reads | Read-path revert; no capture changes to undo | Determinism/data completeness unproven |
| **B5** | DG-6 unblocked (review model + B4 linkage + baseline safety); carve-out; job location | TTL + preservation rules + admin toggle; observable cleanup | Dry-run acceptance; preservation assertions | Deletion must be reversible-by-design before enabling | Irreversible deletion vs protected classes |
| **B6** | Capacity spec; model posture | Maxima enforced at setup with honest errors; existing resources only | Setup refusal + allocation counts | Model + setup revert | Spec absent; `target_count` semantics |
| **B7 (backend)** | §11.6 contract; B7 sign-off; named authorization; itemized routes | Role-gated routes; validated JSON only; atomic failure; no definition overwrite | Validation + permission + atomicity tests | Per-route revert; no config writes to undo (pre-prod) | AprilTag adjacency; configs directory protection |
| **B8** | §11.3; semantics review | Live swaps persist safely mid-session | Live-swap semantics tests | Revert to localStorage behavior (frontend flag) | Replace-all semantics; session integrity |
| **DG-3** | §11.4; model posture; B2b/B3 bundling | Admin-managed links; server-side ownership; exact message when reliable | Ownership negatives; message-condition tests | Link-table revert plan | Link-model placement; import reconciliation |
| **4-A carry-overs** (workaround retirement, Exclude re-enable) | Landing of B2a and B2c respectively | Frontend uses the repaired/replaced contracts truthfully | Existing suites + new role/review tests | Trivial frontend revert | Must not land before their backend halves |

### F.3 Category 3 — Explicitly excluded

- **Stage 4-C items 4C-1…4C-4** (camera auth/gating, multi-camera enumeration, snapshot/low-res viewer, Android
  camera parity) — protected core + hardware; not part of 4-B; DG-8 defers probing.
- **Detection, scoring, camera-core, calibration and image-preprocessing changes** — off-limits regardless of any
  roadmap item (`PROTECTED-CORE.md` §1; §A.3.5).
- **The legacy `/pipeline/*` surface (D12)** — parked for a separate authorized security review; traffic must not be
  routed to it.
- **Any undocumented path whose protection status is unknown** — including creating new backend files under the
  current policy gap (§B row 25). Excluded until the owner classifies it; never silently inferred editable.

---

## G. Owner action list

Ordered by the priorities that unblock everything else. No item asks the owner to re-decide a recorded product
choice — this review found no product-level contradiction requiring re-decision; where a decision exists, only the
restriction it meets must be resolved.

1. **Resolve protected-file ownership and scope rules.**
   1. Name the protected-file owner(s) for `main.py`, `models.py`, `schemas.py`, `config.py`, `pipeline.py` and the
      conditional surfaces (the documentation refers to "the project owner" / protected-core owner without naming
      delegates).
   2. Decide the itemized-authorization process for mixed files — what an acceptable itemization looks like, and who
      verifies the region boundaries (the §12 file-scope pass).
   3. Decide the new-file classification policy: may new non-protected backend modules be created, and under what
      review? (Currently UNVERIFIED; blocks B4/B5 placement.)
   4. Decide the `uploads/**` deletion carve-out process for B5 — not the deletion itself, only how it may ever be
      requested (verification duty 3 blocks it today).
   5. Decide the AprilTag-adjacent named-authorization process for B7.
2. **Establish the exact file mappings for the blocked roadmap items** (one file-scope pass, §12 item 11):
   B2a route region; B2b session routes; B2c review routes + chosen persistence location; B3 model, endpoints and
   CSV-import region; B4 read/write path; B5 job location + toggle region; B6 model + setup region; B7
   route/upload regions; B8 assignment route; DG-3 profile routes + link model + Android files; the frontend
   shell-path listing (§B row 22).
3. **Approve, reject, or redirect individual protected-path exceptions, item by item.** For each: itemized `main.py`
   regions (B2a, B2b, B2c, B6, B7, B8, DG-3); the `models.py`/`schemas.py` posture (review state, Unit, capacity,
   linkage, identity links) — file exception or design-avoidance; the `uploads/**` carve-out (B5); the
   `configs/targets/**` write boundary (B7); the new-file policy. A rejection is as useful as an approval — it
   redirects design to avoidance.
4. **Complete the missing technical specifications:** the nine §11 answers; the 4-F §6.2 design set (review-state,
   kiosk boundaries, identity, unit/CSV, capacity, JSON contract, retention, authorization matrix, error semantics,
   test-environment/rollback templates, B1 semantics); the formal §12.1 review step over §10–§11.
5. **Authorize an explicitly bounded implementation stage only after 1–4 are complete.** The readiest starting set
   remains `STAGE-4F-READINESS-REVIEW.md` §7.1 (P1 = B2a; add P2 = B1 if a user-visible security outcome should lead
   instead), each with its per-item approvals, tests and rollback from §E of this document.

---

## H. Open questions and limitations

Everything below cannot be resolved from documentation alone in this stage. Nothing unlisted should be assumed
editable.

- **New-file classification policy** — UNVERIFIED; blocks placement for B4's read path, the B5 cleanup job, and any
  link model outside `models.py`.
- **Migration mechanism** — no migration framework or process is documented anywhere; every schema-bearing item
  (B2c, B3, B4, B6, DG-3) is blocked on both the posture decision and this mechanism.
- **Compliant review-state persistence location** — no location outside `models.py`/`schemas.py` is documented;
  whether one exists is a technical-validation question, not a documentation fact.
- **B5 cleanup job location** — not documented (no scheduler surface exists in the inventory).
- **Frontend shell sub-path listing** — `operations-menu.tsx`, the role hotbar and navigation components are not
  individually listed in `PROTECTED-CORE.md` §3; the listing gap is recorded, not inferred away.
- **Android toolchain and verification environment** — absent here; no device-in-the-loop plan exists yet for the
  B1/B2b/DG-3 Android halves.
- **Destructive backend test isolation** — the plan for isolating `test_postgresql_migration.py`, `test_seeding.py`
  and `test_admin_portal.py` remains absent (carried from 4-F).
- **Line numbers and regions** — all `file:line` anchors were gathered by earlier stages at this HEAD; this stage
  performed no source inspection, so every region is subject to the §12 file-scope pass.
- **No runtime verification** — this stage ran no builds, no tests and no backend; runtime behavior is not claimed.
- **Live-backend verification remains unavailable** — no credentials; the backend is intentionally not started.
- **Owner identity** — the documents reference "the project owner" and a "protected-core owner" without naming
  delegates for per-file approvals (§G.1.1).

Prepared during Stage 4-G (documentation-only) — 2026-10-17. Nothing in this document authorizes implementation,
relaxes any protected-file restriction, changes any gate's status, or permits Stage 4-B or Stage 4-C work to begin.
