# TARIS — `userManagement` Bug Log

> Living document. Every entry is a bug found **on the `userManagement` branch** (the branch that adds the user/admin roles and the account-request flow).
> Focus: **bullet-hole detection / scoring correctness**. Entries are appended as they are found; nothing is removed, status is updated instead.
>
> - Branch audited: `userManagement` (in sync with `origin/userManagement` at `983a75c`-era; local wizard fix is uncommitted).
> - Audit date: 2026-12-03
> - How to read severity: **Critical** = corrupts scores/data or lies to the operator; **High** = wrong/incomplete results in normal use; **Medium** = wrong under realistic conditions, or data/security issue; **Low** = cosmetic/robustness/dead code.
> - Verification column: **Reproduced** = executed on this machine; **Inspection** = statically confirmed from code; **Suspected** = strong suspicion, not yet exercised.

---

## Summary table

| ID | Sev | Area | One-line | Status |
|---|---|---|---|---|
| HOLE-01 | Critical | detect API | Empty/failed detection fabricates a 10-point bullseye at (0,0) | Open |
| HOLE-02 | Critical | pipeline | Default filter discards shape-approved holes; only YOLO holes are saved | Open |
| HOLE-03 | High | detect API | Session-wide 15 px dedupe merges distinct holes / drops other lanes | Open |
| HOLE-04 | High | pipeline | Global engine state is shared; per-shot full mode wipes history so "new shot" is always true | Open |
| HOLE-05 | High | differencing | Hessian threshold is relative to frame max → noise passes, weak holes missed | Open |
| HOLE-06 | Medium | differencing | `fit_caliber_circle` has a constant diagonal bias | Reproduced |
| HOLE-07 | Medium | differencing | Weighted subpixel center always falls back for dark holes | Reproduced |
| HOLE-08 | High | pipeline | Physical distances use a nominal scale; calibrated mm uses the wrong (camera) scale | Open |
| HOLE-09 | Medium | scoring | First-match zone scoring can pick the wrong ring | Open |
| HOLE-10 | Medium | calibration | Silent identity/scale fallback still reports success and scores | Open |
| HOLE-11 | Medium | YOLO | Batch length mismatch silently drops candidates; box quality ignored | Open |
| HOLE-12 | High | CSV import | Imported shooters get fake (0,0) "bullseye" shots | Open |
| HOLE-13 | Medium | security | detect / clear / get-shots are not scoped to the caller's unit | Open |
| HOLE-14 | Medium | API | Unbounded upload read; undecodable file still persisted | Open |
| HOLE-15 | Medium | API | Baseline picked with unordered `.first()` | Open |
| HOLE-16 | Medium | DB | `shot_number = count(*)+1` can collide / duplicate | Open |
| HOLE-17 | Medium | frontend | Shots attributed to shooters via `shot_number % 3` | Open |
| HOLE-18 | Medium | frontend | Caliber filter mixes mm/px; persisted shots have diameter 0 | Open |
| HOLE-19 | Low | pipeline | Per-frame "accuracy" is meaningless; dead payload bloats replies | Open |
| HOLE-20 | Low | API | Clear-shots does not reset engine history or visual artifacts | Open |
| HOLE-21 | Low | scoring | `score_shot_record` fallback awards bullseye/10 | Open |
| HOLE-22 | Low | pipeline | Frame resize ignores aspect ratio on resolution change | Open |
| HOLE-23 | High | detect API | `shooter_id` FK checked against `unit_shooters`, not `shooters` → 500 | Open |
| HOLE-24 | Medium | frontend | Detection error text can still render `[object Object]` in other call sites | Open |
| HOLE-25 | High | alignment | Failed motion registration silently returns the unaligned frame | Open |
| HOLE-26 | High | pipeline | Full mode re-calibrates every shot, resets history → `is_new_shot` always true | Open |
| HOLE-27 | Critical | coordinates | `x_calibrated` = rectified px × **camera** mm/px (wrong factor) | Open |
| HOLE-28 | High | scoring | `recalculate` scores wrong mm coords against a default target | Open |
| HOLE-29 | Medium | scoring | Bullseye assumed to be `zones_camera[0]`; fallback center is frame center | Open |
| HOLE-30 | High | differencing | Stage-2 edge acceptance is permissive → printed-line jitter becomes holes | Open |
| HOLE-31 | Medium | differencing | Stage-2 reports ≥0.70 confidence even when YOLO rejects the patch | Open |
| HOLE-32 | Medium | differencing | Stage-1/Stage-2 candidate dicts have inconsistent fields | Open |
| HOLE-33 | High | differencing | Method A/B thresholds are self-relative → miss weak holes / pass noise | Open |
| HOLE-34 | Medium | detect API | `float(cand["x_calibrated"])` raises when the key is `None` | Open |
| HOLE-35 | Medium | differencing | Hessian path accepts 4 px blobs as punctures | Open |
| HOLE-36 | Medium | security | Review/recalculate endpoints are unscoped and trust arbitrary payloads | Open |
| HOLE-37 | Medium | calibration | Session caliber default is 4.5 in detection but 5.56 in the model/schema | Open |
| HOLE-38 | Low | scoring | `decimal_score` is forced to the integer score (no decimal scoring) | Open |
| HOLE-39 | Critical | differencing | `method_ab` returns 0 candidates; Stage-2 edge pool is always empty | Reproduced |
| HOLE-40 | High | pipeline | `cal_radius_px` uses blueprint scale (3.48 px, should be 6.69 px) | Measured |
| HOLE-41 | Medium | silhouette | Acceptance margin under-scaled (4 px vs 7 px) rejects edge hits | Measured |
| HOLE-42 | Low | differencing | Silhouette margin is dilated twice | Open |
| HOLE-43 | High | pipeline | `is_valid` always True; review queue unreachable; weak `is_verified` | Reproduced |
| HOLE-44 | High | scoring | ES / total score computed over the filtered set (ES=0 for 2 holes) | Reproduced |
| HOLE-45 | Medium | frontend | Virtual tab mixes ROI-local rings with absolute-space shots | Measured |
| HOLE-46 | Medium | differencing | Touching holes merge into one Hessian blob | Open |
| HOLE-47 | High | API | `x_warped` falls back to camera pixels / another session's baseline | Open |
| HOLE-48 | Low | calibration | Line snapper assumes string `zone_id` | Open |

---

## HOLE-01 — Empty or failed detection fabricates a 10-point bullseye

- **Severity:** Critical
- **Location:** `backend/app/main.py:1592-1610` (`_process_detect_shot`)
- **Verification:** Inspection (deterministic from code path)

```python
if not saved_points and (file or image_path):
    sp = models.SessionPoint(
        session_id=session_id, shooter_id=resolved_shooter_id, lane=resolved_lane,
        shot_number=shot_sequence_counter,
        x_raw=0.0, y_raw=0.0, x_calibrated=0.0, y_calibrated=0.0,
        score=10, decimal_score=10.0, zone_name="bullseye",
        distance_to_center_mm=0.0, is_valid=True,
    )
```

**What goes wrong.** Whenever the pipeline produces **no new points**, the handler still commits a shot at pixel `(0,0)`, scores it **10**, marks it valid, and broadcasts `SHOT_DETECTED`. It fires in every one of these normal situations:

1. no baseline exists yet / baseline file missing (`if file_path and baseline_path and ...` body skipped),
2. pipeline threw and was swallowed (`logger.warning(...); pipe_res = None`),
3. all candidates were rejected/filtered,
4. all candidates were deduped as already-recorded holes.

**Impact.** Every empty capture (or failed capture) adds a phantom bullseye. Total score, review queue, analytics, and the live overlay all become wrong. This is the single most damaging hole-finding defect on this branch.

**Suggested fix.** Delete the fallback insert. When nothing is detected, record the capture but return an empty `saved_points` list and surface `new_shots_count: 0`; let the caller decide. At minimum, never assign score/zone without coordinates.

---

## HOLE-02 — Default scorecard filter discards real holes; only YOLO-approved holes are persisted

- **Severity:** Critical (combined with HOLE-01)
- **Location:** `backend/app/main.py:1544` + `backend/modules/pipeline_engine.py:1332-1340, 1531`
- **Verification:** Inspection

`_process_detect_shot` saves `pipe_res.get("records")`, and `records` is `display_records`, which is filtered by `scorecard_filter`:

```python
if scorecard_filter in ("YOLO Verified Only", ...):
    display_records = [r for r in verified_records if r["is_yolo"]]
```

The default is `SCORECARD_FILTER = "YOLO Verified Only"`. Any candidate that passed the geometric/contrast checks but was **not** confirmed by the YOLO model is dropped before persistence. It still exists in `all_records` — but that list is only sent to `cv_engine.last_candidates` for the debug panel (`main.py:1545`).

**Impact.** Shape-verified holes are detected, scored, drawn in the pipeline debug view, and then silently not saved. Because of HOLE-01, the operator instead receives a fake 10-point bullseye. This makes the effective recall of the hole pipeline equal to YOLO recall on 64×64 patches, despite all the differencing work.

**Suggested fix.** Persist `all_records` (filter only the *scorecard display*), or make the persistence filter explicit and independent of the UI filter; persist `is_valid=False` for unverified candidates so they land in the instructor review queue instead of being discarded.

---

## HOLE-03 — Session-wide 15 px dedupe merges distinct holes and drops other lanes

- **Severity:** High
- **Location:** `backend/app/main.py:1559-1566`
- **Verification:** Inspection

```python
if math.hypot(cx - ex_x, cy - ex_y) < 15.0:
    is_new = False; break
```

- 15 px is a hard-coded pixel radius. At the default `0.8 mm/px` that is **~12 mm**: two distinct bullet holes in a tight group that are closer than 12 mm on the target are treated as the same hole, and the second one is silently discarded.
- `existing_pts` is every `SessionPoint` of the **session** — not scoped by `lane` or `shooter_id`. If two lanes share a capture frame (or a target image), a hole at a similar coordinate on the other lane is dropped.
- Newly inserted points in the same frame are not added to `existing_pts`, so two candidates from the **same** frame are never compared with each other (only with previously stored points).
- The threshold is in aligned-image pixels, so a resolution change (the frame is resized to baseline size, HOLE-22) changes the physical meaning of 15 px.

**Impact.** Missing holes; undercounted scores; non-deterministic results.

**Suggested fix.** Make the radius physical (`margin_mm / live_mm_px`), scale it by caliber, scope it to `(session_id, lane, shooter_id)`, and add accepted candidates to the comparison set as they are created. Persist detection details so dedupe can use the stored diameter.

---

## HOLE-04 — Global pipeline engine state is shared; per-shot full mode wipes history

- **Severity:** High
- **Location:** `backend/modules/pipeline_engine.py:240-243, 630-633, 1447, 1451-1462, 1527-1532`; `backend/app/main.py:396-425`
- **Verification:** Inspection

`modern_pipeline_engine` is a process-wide singleton with **one** `_baseline_session`, **one** `_previous_shots`, and **one** `_session_shot_history`.

- **Correction to the initial reading:** `_process_detect_shot` calls `run_pipeline(..., pipeline_mode="full")`, and full mode runs `calibrate_baseline()` **on every shot**, which resets `_previous_shots = []`, `_session_shot_history = []` and `_run_counter = 0` (`pipeline_engine.py:630-633`). So the history does **not** grow without bound on the detection path — but the consequences are still bad: see HOLE-26. On the `tiered` path (if any caller uses it) the history *does* grow forever and is serialized into every response (`session_history`, see HOLE-19).
- `_previous_shots` is used for `is_new_shot`, which `_process_detect_shot` never consumes (it saves `records`), so incremental detection is dead on every path.
- `session_point_to_shot_response()` and `score_shot_record()` reproject `x_calibrated` back to pixels using `modern_pipeline_engine._baseline_session.H_bp`. `GET /sessions/{id}/shots` calls this **without** loading that session's baseline, so if the globally-active baseline belongs to a different session (very likely when browsing history), `x_warped`/`y_warped` are computed with the **wrong homography**. If the engine has no baseline at all (e.g. after a backend restart) the response falls back to `x_warped = x_raw` — camera pixels — which the UI then draws on the blueprint image. See HOLE-47 for the measured fallback path.

**Impact.** Wrong rectified-overlay positions when viewing any session other than the one most recently calibrated, or after a restart; cross-session "new shot" semantics; on the tiered path, unbounded memory/response growth.

**Suggested fix.** Key cached baseline/history by `session_id`; never reproject stored shots with the current global baseline — store the homography (or `warped_x/y`) used at detection time.

---

## HOLE-05 — Hessian threshold is relative to each frame's maximum

- **Severity:** High
- **Location:** `backend/modules/differencing_engine.py:533-538`
- **Verification:** Inspection

```python
doh_diff = np.maximum(0.0, doh_c - doh_b)
max_val = float(np.max(doh_diff))
doh_diff_norm = (doh_diff / max_val) if max_val > 1e-5 else np.zeros_like(doh_diff)
doh_binary = np.where(doh_diff_norm >= thresh_norm, 255, 0)
```

`thresh_norm=0.05` is 5 % of **that frame's strongest response**. On an empty/clean frame the strongest response is sensor noise, so 5 % of it selects a large noise area (false holes). On a frame containing one strong artifact (glare, tear, big smudge), a genuine small puncture can fall below 5 % of the artifact and be lost. There is no absolute floor.

**Impact.** Sensitivity depends on the frame content; false positives on empty frames and false negatives next to artifacts.

**Suggested fix.** Use an absolute, calibrated threshold (e.g. raw DoH normalized by image contrast/scale) with a per-frame noise floor, or scale by a robust statistic (median + k·MAD) rather than the maximum.

---

## HOLE-06 — `fit_caliber_circle` has a constant diagonal bias

- **Severity:** Medium
- **Location:** `backend/modules/differencing_engine.py:777`
- **Verification:** **Reproduced**

```python
factor = np.where(far, 1.0 - (caliber_radius_px / np.maximum(dist, 1e-6)), 0.0)
grad = -(factor[:, None] * delta).sum(axis=0)
grad -= caliber_radius_px * float(np.count_nonzero(~far))   # <-- constant on both axes
```

Points closer than 0.01 px contribute `factor = 0` to the geometric gradient, but the next line still subtracts a positive constant from **both** `grad[0]` and `grad[1]` for each such point. The update therefore drifts diagonally by `alpha * caliber_radius * count(~far) * 2 / n` per iteration.

**Reproduction (executed):** a degenerate 30-point contour at the same location as the initial center moved the fitted center from `(100,100)` to `(104.24, 104.24)` — a **4.24 px** systematic offset.

**Impact.** Any contour with duplicate/near-duplicate points is pulled toward the bottom-right; the caliber-fitted center feeds scoring and extreme spread.

**Suggested fix.** Remove the `grad -= ...` line (near points already contribute zero). Optionally dedupe contour points before the iteration.

---

## HOLE-07 — Intensity-weighted subpixel center never works for dark holes

- **Severity:** Medium
- **Location:** `backend/modules/differencing_engine.py:1040-1051`
- **Verification:** **Reproduced**

```python
intensity_weight = comp_vals if is_dark_bg else (255.0 - patch[...])
patch_mask = c_mask[y - y0:y - y0 + h, x - x0:x - x0 + w]
weights = np.where(patch_mask == 255, intensity_weight, 0.0)
```

For a dark hole on light paper (`is_dark_bg=True`), `comp_vals` is a **1-D array of length `countNonZero(c_mask)`**, while `patch_mask` is `(h, w)`. `np.where` raises `ValueError: operands could not be broadcast together`, which is swallowed by the surrounding `except`, so `weighted_center` silently falls back to the raw contour centroid. The bright-on-dark branch happens to broadcast because `255 - patch[...]` is `(h, w)`.

**Reproduction (executed):** `np.where(np.ones((20,20)), np.ones(50), 0.0)` → `ValueError`.

**Impact.** The intended subpixel localization is inactive for the common case (holes on paper); centers are noisier, which propagates into score ring boundaries and ES.

**Suggested fix.** Use a `(h, w)` weight image: `intensity_weight = np.where(c_mask == 255, patch_region, 0)` (or build it from `patch` directly), then normalize.

---

## HOLE-08 — Physical distances use a nominal scale; calibrated mm uses the wrong scale

- **Severity:** High
- **Location:** `backend/modules/pipeline_engine.py:1229, 1255-1257, 1361, 1367`
- **Verification:** Inspection

Two different and both-incorrect scale conversions are in play:

```python
# distance / grouping, in camera pixels
dist_to_center_mm = dist_to_center_px * mm_per_px_nom
extreme_spread_mm = max_d_px * mm_per_px_nom
mean_radius_mm   = np.mean(radii_px) * mm_per_px_nom

# calibrated coordinates, in rectified blueprint pixels
x_warped = (H_bp^-1 · p_cam)          # blueprint pixel space
x_cal_mm = x_warped * session.live_mm_px   # <-- camera mm/px, not blueprint mm/px
```

- `mm_per_px_nom` is the blueprint's single nominal scale, not the local per-pixel scale `session.scale_map`. ES / distance are therefore off by the perspective ratio, most at the target edges.
- `x_calibrated` is in **rectified blueprint pixels** but is multiplied by `live_mm_px` (the **camera's** mm/px, derived from the target's top edge only). The correct factor is `blueprint.mm_per_pixel`. The two differ whenever the camera resolution/framing differs from the blueprint reference image, so every stored mm coordinate is off by `live_mm_px / blueprint.mm_per_pixel`. See HOLE-27 for the downstream scoring impact.
- The frontend then treats `x_calibrated` as millimetres: it draws the virtual-target overlay as `x_calibrated * naturalWidth/target_width_mm` and computes on-screen ES as `hypot(Δx_calibrated, Δy_calibrated)` (`LiveTargetView.tsx:319-322, 494-495`). The scale error is therefore visible to the operator.
- **Measured inconsistency:** for shot 1 the pipeline reports `dist_to_center_mm = 67.0` (camera px × blueprint scale), while the stored coordinates `(190.4, 283.0)` and the ROI-local zone centre `(306.7, 589.7)` in the same record imply a distance of ~328 mm. The two fields disagree by ~5×, so no consumer can reconcile them.

**Impact.** Grouping metrics, virtual-target overlay, and any mm-based scoring are wrong; the ES shown on the live view is not in true millimetres, and `dist_to_center_mm` is inconsistent with `x_calibrated`.

**Suggested fix.** Define one canonical coordinate space. Rectified blueprint pixels → mm should be `* blueprint.mm_per_pixel`; camera pixels → mm should use `session.scale_map` at that point (or the stored per-candidate `local_scale_mm_per_px`). Compute ES/mean radius from the rectified mm coordinates, not camera pixels.

---

## HOLE-09 — First-match zone scoring can award the wrong ring

- **Severity:** Medium
- **Location:** `backend/modules/pipeline_engine.py:1209-1219` vs `backend/modules/blueprint_adapter.py:821-827`
- **Verification:** Inspection

`process_shot` iterates `zones_camera` and `break`s on the **first** polygon that contains the center, *or* whose edge is within one caliber radius (`dist >= -cal_radius_px`). `filter_bullets_by_silhouette` scores the same candidate by choosing the **highest-score** containing polygon. If zones are not sorted strictly by descending score, the two disagree. Also, the "line break inward" tolerance uses the global `cal_radius_px` (user caliber) not the local one, so on a zoomed/perspective area the tolerance is in the wrong physical units.

**Impact.** Wrong ring/points on borderline shots; score differs from the adapter's own computation (`cand["score"]`, `cand["zone_name"]` are available but unused).

**Suggested fix.** Reuse the adapter's `score`/`zone_name` (or sort zones by score and use the same tolerance in live mm), and use `int()` only for integer display, not for the authoritative score.

---

## HOLE-10 — Silent registration failure still "succeeds" and scores

- **Severity:** Medium
- **Location:** `backend/modules/blueprint_adapter.py:394-407`; caller `backend/modules/pipeline_engine.py:404-418`
- **Verification:** Inspection

When SIFT/AprilTag registration fails, `compute_homography_detailed` returns either a scale-only homography or `np.eye(3)` with `inliers = 0` and mode `PAPER_EXTENTS_FALLBACK`. `calibrate_baseline` accepts that result, sets the baseline session, and the pipeline proceeds to score holes against zones mapped through the fallback homography. Nothing in the response marks the session as unreliable; the frontend only prints a log line.

**Impact.** Holes are mapped to the wrong zones (or rejected by the silhouette mask) while the UI looks healthy; all subsequent scores are suspect.

**Suggested fix.** Treat `inliers == 0` / fallback mode as a calibration failure (or a hard "degraded" flag) and block/flag scoring until a valid calibration is re-run.

---

## HOLE-11 — YOLO batch results can silently drop candidates; box quality ignored

- **Severity:** Medium
- **Location:** `backend/modules/pipeline_engine.py:1196` (`zip(accepted_bullets, candidate_patches, yolo_outputs)`); `backend/modules/yolo_verifier.py:135-151`
- **Verification:** Inspection

- `zip(...)` truncates to the shortest list. If `verify_patches_batch` ever returns fewer entries than patches (custom model, exception path, empty patch), the remaining accepted candidates are silently discarded instead of being kept as shape-verified.
- The verifier takes `class_scores.max()` over **all anchors** without checking the corresponding box confidence/size, so a patch can be labeled a hole from a poorly localized anchor. It also bypasses the model's normal NMS/letterbox pipeline.

**Impact.** Occasional missing holes; false YOLO confirmations.

**Suggested fix.** Assert/pad the outputs to the patch count; fall back to the per-candidate shape verdict on mismatch. Use `model.predict` (or apply box-confidence gating) instead of raw anchor class scores.

---

## HOLE-12 — CSV import creates fake bullseye shots at (0,0)

- **Severity:** High (data integrity)
- **Location:** `backend/app/main.py:4567-4579`
- **Verification:** Inspection

```python
sp = models.SessionPoint(
    session_id=new_session.id, shooter_id=s_id, lane=lane_no,
    shot_number=shots_created,
    x_calibrated=0.0, y_calibrated=0.0,
    distance_to_center_mm=0.0,
    score=int(tot_marks // 10) if tot_marks > 0 else 10,
    decimal_score=float(tot_marks),
    zone_name="bullseye", is_valid=True,
)
```

For each CSV row (one per shooter) this inserts a "shot" at `(0,0)` labelled bullseye. `score` is `int(total_marks // 10)` while `decimal_score` is the full total, so the two disagree (e.g. 76 → `score=7`, `decimal_score=76.0`). `(0,0)` is the top-left of the camera image, not the target center.

**Impact.** Imported sessions show phantom holes at the frame corner, bogus bullseyes, and inconsistent score/decimal_score; analytics and the live overlay are polluted.

**Suggested fix.** Represent imported aggregate marks as session records (or a dedicated aggregate field), not as `SessionPoint`s. If a shot row is unavoidable, store `x/y = NULL` and `is_valid=False`, and never label it bullseye.

---

## HOLE-13 — Detection / clear / read endpoints are not scoped to the caller's unit

- **Severity:** Medium (security/tenant isolation)
- **Location:** `backend/app/main.py:1626, 1657, 1727, 1904`
- **Verification:** Inspection

`POST /shots/detect`, `POST /sessions/{id}/detect`, `GET /sessions/{id}/shots`, and `DELETE /sessions/{id}/shots` only depend on a role (`require_session_operator` / `require_technician` / `get_current_user`). They do **not** call `check_unit_access(current_user, session.unit_number, db)` like `create_session` does. Any instructor/technician can read, detect on, or wipe another unit's session by guessing/knowing its UUID.

**Impact.** Cross-unit data access and destruction; unauthenticated scoping assumptions in the UI are false.

**Suggested fix.** Load the session and call `check_unit_access` (and verify session status) in every session-scoped endpoint.

---

## HOLE-14 — Unbounded upload read; invalid file still persisted

- **Severity:** Medium
- **Location:** `backend/app/main.py:1435-1458`
- **Verification:** Inspection

`contents = await file.read()` reads the whole upload into memory with no size limit; the file is written to `uploads/` even when `cv2.imdecode` returns `None` (it falls back to `buffer.write(contents)`), and a `models.Image` row is created regardless.

**Impact.** Memory exhaustion from a large upload; arbitrary bytes stored on disk; failed decodes later produce empty detections (which then hit HOLE-01).

**Suggested fix.** Bound `UploadFile` size, validate content type/signature and decodability before persisting, and return 400 on invalid images.

---

## HOLE-15 — Baseline chosen with unordered `.first()`

- **Severity:** Medium
- **Location:** `backend/app/main.py:1423-1429`
- **Verification:** Inspection

```python
select(models.Image)
 .where(Image.session_id == session_id, Image.image_type == "baseline")
```

with no `order_by`. If a session has more than one baseline (re-calibration), the DB returns an arbitrary row; the pipeline may diff against a stale/wrong baseline.

**Impact.** Non-deterministic detections after recalibration; holes measured against the wrong reference.

**Suggested fix.** `ORDER BY created_at DESC LIMIT 1` and, ideally, mark the active baseline explicitly.

---

## HOLE-16 — `shot_number = count(*)+1` can collide / duplicate

- **Severity:** Medium
- **Location:** `backend/app/main.py:1462-1465`; model `backend/app/models/models.py:48-73`
- **Verification:** Inspection

The next shot number is `count(session_points for session) + 1`. There is no unique constraint on `(session_id, shot_number)` (only a non-unique index). Deleting shots (clear/review) makes the count go backwards, so the next insertion reuses numbers; two concurrent detections can both compute the same value.

**Impact.** Duplicate/incorrect shot numbering; ordering and per-shot lookups become ambiguous.

**Suggested fix.** Use a sequence per session (`max(shot_number)+1` locked, or a DB sequence) and add a unique constraint on `(session_id, shot_number)`.

---

## HOLE-17 — Shots attributed to shooters via `shot_number % 3`

- **Severity:** Medium
- **Location:** `frontend/src/components/dashboard/LiveTargetView.tsx:150-159`
- **Verification:** Inspection

```ts
if (shots.some(s => s.shooter_id)) { ...filter by id... }
if (shooterId.endsWith("-01") || shooterId.endsWith("-A")) return shots.filter(s => s.shot_number % 3 === 1);
...
```

When no shot in the session carries a `shooter_id` (common for unattributed detections and CSV imports), the UI *invents* attribution by round-robin over `shot_number`. The selected shooter then sees holes that belong to someone else (or to nobody).

**Impact.** Shooter dashboards show fabricated shot ownership; scores per shooter are wrong.

**Suggested fix.** Remove the modulo heuristic; treat unattributed shots as unattributed and filter only on real `shooter_id` (optionally show an "unassigned" bucket).

---

## HOLE-18 — Caliber filter mixes mm and px; persisted shots have diameter 0

- **Severity:** Medium
- **Location:** `frontend/src/components/dashboard/LiveTargetView.tsx:172`, `frontend/src/components/dashboard/ShotTable.tsx:98`, `backend/app/main.py:432,445-447`
- **Verification:** Inspection

The API's `session_point_to_shot_response` sets `diameter_px = 0.0` (unless an in-memory detection is passed) and `diameter_mm = None` for every shot read back from the DB. The UI then does:

```ts
const caliber = shot.diameter_mm ?? shot.diameter_px;   // falls through to 0
if (minCaliber !== "" && caliber < parseFloat(minCaliber)) return false;
```

So any caliber filter hides **all** persisted shots. On the fresh-detection path `diameter_mm` is still always `null`, so the filter compares pixels against a mm value. Additionally `confidence` defaults to `1.0` for DB shots, so the table displays 100 % confidence for shots whose confidence was never stored.

**Impact.** Caliber/size filtering is unusable; shot table shows fake 0 px and 100 % confidence.

**Suggested fix.** Persist diameter and confidence in `SessionPoint` (or a detection table) and use explicit units in the API (`diameter_mm` computed from stored local scale); never default confidence to 1.0 for historical rows.

---

## HOLE-19 — Per-frame "accuracy" is meaningless; dead payload bloats responses

- **Severity:** Low
- **Location:** `backend/modules/pipeline_engine.py:1342-1344, 1507-1532`
- **Verification:** Inspection

`max_possible = len(display_records) * 10` and `accuracy_pct = total_score / max_possible`, computed over the *current frame's* records only. It is not a session or shooter accuracy. `kpis`, `session_history` (unbounded, HOLE-04), and `new_hits` are serialized on every response but no frontend consumes them.

**Impact.** Misleading metric if ever surfaced; growing response size (every historical shot is re-sent on every detection) and memory growth.

**Suggested fix.** Compute accuracy from the session's persisted shots and the session's planned round count, or remove it; drop unused fields from the response; bound/clear history.

---

## HOLE-20 — Clear-shots does not reset engine history or artifacts

- **Severity:** Low
- **Location:** `backend/app/main.py:1904-1914`; `backend/modules/pipeline_engine.py:251-258`
- **Verification:** Inspection

`DELETE /sessions/{id}/shots` deletes DB rows and broadcasts `SHOTS_CLEARED`, but does not call `modern_pipeline_engine.clear_shot_history()`, does not clear `_cache`/`_previous_shots`, and leaves `real_frame_*`/`debug_*` images on disk. If any consumer relies on engine-side history, cleared shots reappear.

**Impact.** Stale overlays/debug frames after a clear; inconsistent state between DB and engine.

**Suggested fix.** Clear the engine state for that session and remove (or version) the per-session artifacts on clear.

---

## HOLE-21 — `score_shot_record` fallback awards bullseye/10

- **Severity:** Low
- **Location:** `backend/app/main.py:520-523`
- **Verification:** Inspection

If no `detection_dict` is supplied, the function sets `score=10`, `zone="bullseye"`, `distance=0` regardless of the actual coordinates. It is currently only referenced by its own definition in this branch, so impact is latent — but it is the same "default to a perfect bullseye" anti-pattern as HOLE-01 and will corrupt scores if re-wired.

**Suggested fix.** Default to `score=None` / `zone="unscored"` and require an explicit scoring step.

---

## HOLE-22 — Frame resize ignores aspect ratio on resolution change

- **Severity:** Low
- **Location:** `backend/modules/pipeline_engine.py:773-774`
- **Verification:** Inspection

```python
if img_current.shape[:2] != (session.h_b, session.w_b):
    img_current = cv2.resize(img_current, (session.w_b, session.h_b), interpolation=cv2.INTER_LINEAR)
```

If the camera changes resolution/aspect (or a manually uploaded frame has a different aspect), the image is stretched to the baseline size, shifting every hole and blurring small punctures. A changed aspect ratio cannot be fixed by uniform scaling; detection/dedup/coords are all wrong.

**Impact.** Misaligned holes after any resolution change; false dedupe matches or missed dedupe.

**Suggested fix.** Reject frames whose aspect ratio differs beyond a tolerance, or letterbox + record the transform; at least use `INTER_AREA` for downscaling.

---

## HOLE-23 — `shooter_id` FK validated against the wrong table → 500 on shot insert

- **Severity:** High
- **Location:** `backend/app/main.py:1389-1409`; model `backend/app/models/models.py:53`
- **Verification:** Inspection; fix exists on `mobile-app` (`9cab966`) but **not** on `userManagement`

`SessionPoint.shooter_id` is `ForeignKey("shooters.shooter_id")`. The detect handler, however, checks/creates a row in `UnitShooter`:

```python
shooter_row = (await db.execute(
    select(models.UnitShooter).where(models.UnitShooter.shooter_id == resolved_shooter_id)
)).scalars().first()
if not shooter_row:
    db.add(models.UnitShooter(...)); await db.flush()
```

Creating a `UnitShooter` does not create a `Shooter`. Any lane assignment / client that names a shooter id with no `shooters` row (demo lanes, imported CSVs, mobile devices) makes the first `SessionPoint` insert violate the FK: `IntegrityError` → unhandled 500 → the browser shows "Failed to fetch" (CORS headers are lost on server errors) and the whole frame is discarded.

**Impact.** Shot capture fails entirely for such ids; the operator loses frames.

**Suggested fix.** Check/create `models.Shooter` (guarded by savepoint), and if the unit is unknown record the shot unattributed instead of failing (this is exactly the `mobile-app` fix).

---

## HOLE-24 — Other error paths still stringify `detail` arrays as `[object Object]`

- **Severity:** Medium (UX/diagnostics)
- **Location:** `frontend/src/app/page.tsx:1822-1830` (and similar `errorData.detail || ...` sites)
- **Verification:** Inspection

The wizard's error formatting was fixed (uncommitted on this branch; committed on `mobile-app`), but other call sites still do:

```ts
const errorData = await res.json();
errorDetail = errorData.detail || errorDetail;
```

For FastAPI validation errors (422), `detail` is an array, so the log/toast renders `[object Object]`. This is the same symptom that was reported for "Create New Session → Continue", just on the detection path.

**Impact.** Operators cannot tell why detection failed; bugs are misdiagnosed as network errors.

**Suggested fix.** Centralize a `formatApiError(detail)` helper (the wizard now has one inline) and use it in every `!res.ok` branch.

---

## HOLE-25 — Failed motion registration silently returns the unaligned frame

- **Severity:** High
- **Location:** `backend/modules/target_motion.py:309-311`; caller `backend/modules/pipeline_engine.py:791-798`
- **Verification:** Inspection

```python
# target_motion.align_target_frame
aligned = warp_matrix(current_image, res.transform, (w, h))
return aligned, res, match_artifacts
return current_image.copy(), res, match_artifacts   # <-- if not res.accepted
```

`process_shot` uses the returned image unconditionally:

```python
img_aligned, motion_res, match_artifacts = align_target_frame(...)
blur_curr = cv2.GaussianBlur(as_gray(img_aligned), (3, 3), 0)   # no motion_res.accepted check
```

When ORB/SIFT registration fails (featureless target, motion blur, occlusion, wrong baseline), the frame is **not** aligned. Everything downstream then diffs two frames in different poses: printed rings shift by many pixels and every ring edge becomes a "change". Method A's edge suppression helps, but the Hessian/SSIM paths still fire along the whole shifted pattern.

**Impact.** A single bad-registration frame produces a burst of false holes (or, if thresholds rise, a miss). Nothing in the API response or `saved_points` says registration failed — the operator sees a normal detection result. The `stage3` visual shows the raw/unwarped frame with no warning.

**Suggested fix.** Fail the shot (or mark it `is_valid=False`/`review_required`) when `not motion_res.accepted`, or at minimum require `ecc_correlation`/inlier counts above a floor and return the registration metrics with the shot.

---

## HOLE-26 — Full mode re-calibrates every shot and wipes shot history

- **Severity:** High
- **Location:** `backend/modules/pipeline_engine.py:1541-1572, 630-633, 1232-1240, 1447-1448`; `backend/app/main.py:1495`
- **Verification:** Inspection

`_process_detect_shot` always calls `run_pipeline(pipe_params, pipeline_mode="full")`. Full mode does:

```python
self.calibrate_baseline(params)          # re-runs Tier A on every shot
shot_res = self.process_shot(..., is_full_recompute=True)
```

`calibrate_baseline` ends with:

```python
self._previous_shots = []
self._session_shot_history = []
self._run_counter = 0
```

Then `process_shot` computes `is_new_shot` by comparing against that just-emptied `_previous_shots`, so **every** candidate is "new", `new_hits` equals the whole frame, and `session_history` only ever contains the current frame. The reset also means `uid`/`run_id` are always `r1_s…` / `1`.

**Impact.** Incremental "new shot" detection is permanently disabled; `new_hits*`, `session_history`, and `total_session_shots` are misleading; every detection pays full baseline calibration (registration, SIFT, DoH) instead of the intended per-shot path. It also makes the cross-session history leak in HOLE-04 invisible rather than proving it is safe.

**Suggested fix.** Keep a per-session baseline cache and only (re)calibrate when the baseline changes; never reset shot history inside calibration; compute `is_new_shot` against the session's persisted shots (or delete the field).

---

## HOLE-27 — `x_calibrated` multiplies rectified pixels by the camera scale

- **Severity:** Critical (all stored mm coordinates / scoring)
- **Location:** `backend/modules/pipeline_engine.py:1249-1257`; `backend/modules/blueprint_adapter.py:461-464`; `backend/app/main.py:269-314, 1817-1834`
- **Verification:** **Measured** on the real session baseline

```python
H_inv = np.linalg.inv(session.H_bp)
p_bp = H_inv @ p_cam                    # blueprint (reference-image) pixel coords
x_warped = p_bp[0] / p_bp[2]
scale_mm_px = session.live_mm_px        # camera mm per camera pixel
x_cal_mm = x_warped * scale_mm_px
```

`x_warped` is in **blueprint reference-image pixels**. The conversion to millimetres must use the blueprint's own `blueprint.mm_per_pixel` (that is exactly what `load_target_definition` does at `main.py:293`: `poly_pts * mm_per_px`). Instead the code multiplies by `live_mm_px`, which `calibrate_session` derives from the **camera** target width (`live_mm_per_px = 1 / (live_w_px / target_w_mm)`).

For the shipped blueprints `blueprint.mm_per_pixel = 0.798783` (`bp_target_lab`). Measured on the real session baseline (2592×1944, `bp_target_lab`): `live_w_px = 997.02`, `target_w_mm = 414.6`, so `live_mm_px = 0.4158` — a ratio of **0.5206**. The stored shots confirm it:

| shot | `x_warped` (bp px) | stored `x_calibrated` | `x_warped*live_mm_px` | correct `x_warped*blueprint.mm_per_px` |
|---|---|---|---|---|
| 1 | 456.49 | 190.39 | 189.83 | **364.64** |
| 2 | 425.04 | 177.50 | 176.75 | **339.52** |

Every stored mm coordinate is ~48 % of its true value. The frontend contract confirms the correct factor: `load_target_definition` sets `width_mm = 800 * 0.7988 = 639` and the Virtual tab maps `x_calibrated * naturalWidth / width_mm`, i.e. it expects `x_calibrated = blueprint_px * blueprint.mm_per_pixel`. A session re-calibrated at a different zoom also makes old shots non-comparable (the stored mm value depends on the zoom at detection time).

**Impact.** Every stored `x_calibrated/y_calibrated` is scaled wrong; distances and any mm-based rescoring are wrong by `live_mm_px / blueprint.mm_per_pixel`; on the measured session a real 365 mm offset is stored as 190 mm.

**Suggested fix.** Multiply rectified blueprint pixels by `blueprint.mm_per_pixel` (and subtract the blueprint/target origin), or store rectified pixels and convert at the edge with the blueprint scale. Never mix camera and blueprint scales.

---

## HOLE-28 — `recalculate` scores wrong mm coordinates against a default target

- **Severity:** High
- **Location:** `backend/app/main.py:1817-1836`; target loader `242-334`
- **Verification:** Inspection

```python
dist = float(np.sqrt((sp.x_calibrated or 0.0)**2 + (sp.y_calibrated or 0.0)**2))
sp.distance_to_center_mm = dist
target = load_target_definition(session.target_type if session else "figure_eleven")
scores = scoring_engine.score_hole_in_mm(
    x_mm=sp.x_calibrated or 0.0, y_mm=sp.y_calibrated or 0.0, target=target, ...)
sp.score = scores.get("score", sp.score)
```

Three independent problems:

1. `x_calibrated/y_calibrated` are already wrong-scaled (HOLE-27).
2. **Wrong origin.** The pipeline's `x_warped` is in **absolute** blueprint-reference pixels: `H_bp` maps absolute blueprint px → camera (the SIFT branch composes `H_roi_to_live @ T_ref_to_roi` at `blueprint_adapter.py:388-390`, and the AprilTag branch matches absolute tag corners). `ZoneScoringEngine`, however, is fed polygons from `load_target_definition`, which scales the **ROI-local** `zones[].polygon` directly (`main.py:290-293`) with origin at the ROI corner. For `bp_target_lab` the ROI is `(61, 3)`, so every rescored shot is offset by `(61×0.799, 3×0.799) ≈ (48.7 mm, 2.4 mm)` before the scale error even applies. Verified: the blueprint JSON's `silhouette`/`zones` are ROI-local (chamfer distance to reference-image edges is 0.44 px after adding the ROI origin, 17.2 px without), while its `april_tags` are absolute (detected tag squares match to <1.1 px).
3. If `session.target_type` cannot be resolved by `load_target_definition`, it silently falls back to `figure_eleven.json`, a different target geometry from the `bp_target_lab`/outdoor blueprint used for detection — so a valid shot can be rescored against the wrong rings.

**Impact.** Any edit of a shot's coordinates (the review/override workflow) can change its score and distance to wrong values, then broadcast the wrong result to every client.

**Suggested fix.** Convert to the same canonical mm space as the scoring target (subtract the blueprint ROI origin, multiply by `blueprint.mm_per_pixel`), resolve the target by the same blueprint id used for detection, and refuse to rescore if the target cannot be resolved.

---

## HOLE-29 — Bullseye assumed to be `zones_camera[0]`; fallback centre is the frame centre

- **Severity:** Medium
- **Location:** `backend/modules/pipeline_engine.py:1221-1226`
- **Verification:** Inspection

```python
target_center_cam = (session.w_b / 2.0, session.h_b / 2.0)   # image centre
if len(session.transformed_geom.zones_camera) > 0:
    bull_poly = session.transformed_geom.zones_camera[0][1]
    M = cv2.moments(bull_poly)
```

`zones_camera` preserves blueprint authoring order (the shipped blueprints happen to list bull first, but nothing enforces it). If a blueprint lists rings outside-in, or has a non-scoring first zone, the "target centre" becomes that zone's centroid and every `dist_to_center_mm` (and the ES overlay centred on it) is wrong. When there are no zones, the code falls back to the **image** centre, which is only the target centre if the target is perfectly framed.

**Impact.** Wrong distance-to-centre/group metrics on any blueprint not ordered bullseye-first or not centred in frame.

**Suggested fix.** Identify the bullseye by blueprint metadata (`is_bullseye`, highest score, or the innermost ring), and fall back to the blueprint target origin rather than the camera frame centre.

---

## HOLE-30 — Stage-2 edge acceptance is permissive; printed-line jitter becomes holes

- **Severity:** High
- **Location:** `backend/modules/differencing_engine.py:1317-1326, 1414-1435`
- **Verification:** Inspection

```python
if a < min_cand_area * 0.60 or a > max_cand_area * 1.40: continue
...
is_shape_accepted = (circ >= 0.35 and solid >= 0.55 and 0.45 <= asp <= 2.2
                     and a >= min_cand_area and grad_balance >= 0.20 and radial_enc >= 0.50)
if is_true_hole or is_shape_accepted: ...
```

With a 7.62 mm bullet at `0.798 mm/px`, `min_cand_area ≈ 17.9 px`, so the pre-filter admits blobs of **~10.7 px²**. The Stage-2 mask is `diff_a_edge | diff_b_edge` inside the **dilated printed-line strip**, i.e. exactly where sub-pixel camera jitter creates elongated fragments. Those fragments can pass `circ/solid/asp` (a short line segment of 6×2 px has circularity ≈ 0.65 and solidity 1.0), `grad_balance ≥ 0.20`, and `radial_enc ≥ 0.50`, so a pure registration residual on a ring line is accepted as an "edge-break" hole. The YOLO branch does not protect against this because the shape branch is an OR.

**Impact.** False holes along all printed rings/edges whenever the target moves by a fraction of a pixel between baseline and shot — exactly the common case. This is a primary source of spurious 10s/9s near ring lines.

**Suggested fix.** Require a physical minimum area (e.g. `nominal_area * 0.5`) and a minimum number of distinct angular octants; require the blob to straddle the *actual* printed line (not a dilated band); and require YOLO confirmation (or a much stronger radial-enclosure + contrast check) for the edge domain. Also use `>=` on the pre-filter area only after the caliber-aware minimum.

---

## HOLE-31 — Stage-2 reports ≥0.70 confidence even when YOLO rejects the patch

- **Severity:** Medium
- **Location:** `backend/modules/differencing_engine.py:1431`; `backend/modules/pipeline_engine.py:1308`
- **Verification:** Inspection

```python
"hole_confidence": max(yolo_score, 0.70),
```

A Stage-2 candidate accepted purely by `is_shape_accepted` but explicitly scored `0.0` by YOLO still gets `hole_confidence ≥ 0.70`. Downstream, `is_verified = is_yolo or shape_score >= 0.40` (`pipeline_engine.py:1308`) uses a different, very weak metric; a candidate with `circularity=0.35, solidity=0.55` already reaches `0.45`. So weak edge fragments are stored with `is_valid=True` and a high confidence, and never reach the review queue.

**Impact.** Reviewers see fake "high-confidence" holes; the confidence field cannot be used to filter.

**Suggested fix.** Keep `hole_confidence` honest (`yolo_score` for the YOLO branch, the actual shape score for the shape branch); separate "accepted for scoring" from "high confidence"; set `is_valid=False` for shape-only edge candidates.

---

## HOLE-32 — Stage-1 and Stage-2 candidate dicts have inconsistent fields

- **Severity:** Medium
- **Location:** `backend/modules/differencing_engine.py:1094-1135` vs `1418-1435`
- **Verification:** Inspection

Stage 1 emits `weighted_center`, `ellipse_center`, `edt_center`, `inscribed_radius`, `diameter_px`, `equiv_diameter_mm`, `matched_caliber_mm`, `local_scale_mm_per_px`, `contrast_delta`, `shape_score`, `score_breakdown`, etc. Stage 2 emits only `centroid/caliber_center/area/perimeter/bbox/circularity/solidity/aspect_ratio/contour/grad_balance/radial_enclosure/hole_confidence/stage/yolo_*`.

Every consumer uses `.get(...)` defaults, so Stage-2 records silently lose: subpixel-weighted centre (falls back to contour centroid), ellipse/EDT centres, matched caliber, physical diameter/scale, contrast, and the score breakdown. `stage_type` is also never set for Stage 2, so it defaults to `"interior"` in `verified_records` even though it came from the edge domain.

**Impact.** Stage-2 holes are localized/measured/displayed with different (worse) data than Stage-1 holes for no reason; debug panels and any per-candidate analytics are inconsistent; the edge-domain label is lost.

**Suggested fix.** Build a single candidate constructor / dataclass and fill it from both stages; at minimum set `stage_type="edge"` and compute the same geometric/intensity fields for Stage 2.

---

## HOLE-33 — Method A/B thresholds are self-relative (miss weak holes, pass noise)

- **Severity:** High
- **Location:** `backend/modules/differencing_engine.py:134-151, 185-187`
- **Verification:** Inspection

```python
p_dark = float(np.percentile(dark_changes, percentile))   # 98.5th pct of this frame
tau_dark_norm = np.clip(p_dark, 0.02, 0.45)
```

The threshold is the **98.5th percentile of the frame's own positive differences inside the silhouette**, clipped to `[0.02, 0.45]`.

- On a busy frame (shadows, many rings, registration residual, a large tear), the 98.5th percentile is dominated by those large changes, so a genuine small puncture (weak `signed_diff`) falls below it and is discarded.
- On a nearly clean frame, the percentile collapses toward `min_dark_norm = 0.02` (≈5 grey levels), so sensor noise and JPEG artifacts pass.
- `compute_gradient_adaptive_threshold_map` normalizes the gradient by the **frame maximum** (`grad_norm = grad_mag / max_grad`), so one specular edge or crease down-scales the adaptive term everywhere else, reintroducing the same problem on the remaining area.

**Impact.** Method A/B (`method_ab`, `method_b_only`) recall/specificity depend on whatever else is in the frame; holes are missed on dirty targets and noise is detected on clean ones.

**Suggested fix.** Use an absolute contrast floor calibrated to the camera's noise level (median + k·MAD of the *baseline* residual), and normalize the gradient map by a robust statistic (e.g. 95th percentile) rather than the max. Keep the per-shot percentile as a floor, not the sole threshold.

---

## HOLE-34 — `float(cand.get(...))` raises when a key exists with `None`

- **Severity:** Medium
- **Location:** `backend/app/main.py:1579-1584`
- **Verification:** Inspection

```python
x_calibrated=float(cand.get("x_calibrated", cx)),
y_calibrated=float(cand.get("y_calibrated", cy)),
score=int(cand.get("score_pts", 0)),
distance_to_center_mm=float(cand.get("dist_to_center_mm", 0.0)),
```

`.get(key, default)` only uses the default when the key is **absent**. If the pipeline (or a future differencing mode) emits `"x_calibrated": None`, `float(None)` raises `TypeError` after some points may already have been flushed; the request 500s and the capture is lost. The pipeline currently always sets these keys, so the exposure is a contract change or a `None` from a degenerate H_bp branch (the `except: pass` at `1247-1259` leaves the values as floats, so today it is latent).

**Impact.** A single malformed candidate aborts the whole frame and, because of the per-point flush, may leave a partial commit depending on the transaction state.

**Suggested fix.** Coerce defensively (`v if v is not None else default`) or use a helper; validate the candidate schema before insertion.

---

## HOLE-35 — Hessian path accepts 4-pixel blobs as punctures

- **Severity:** Medium
- **Location:** `backend/modules/differencing_engine.py:556, 588`; `backend/modules/pipeline_engine.py:859-866`
- **Verification:** Inspection

```python
min_a = max(min_absolute_px, min_nom_area * min_area_ratio)   # min_absolute_px = 4.0
...
candidates = extract_hole_candidates(clean_mask, min_area=4.0, max_area=10000.0, ...)
```

The Hessian path's "zero-loss" design allows components as small as 4 px², then passes `min_area=4.0` into candidate extraction. The **effective** floor is `max(4, 0.10 * nominal_area)`: measured live scale `0.4158 mm/px` gives a 5.56 mm hole ≈ 140 px², so blobs of ~14 px² (≈1.4 mm equivalent diameter, 3× smaller than the bullet) are admitted. Combined with the frame-relative Hessian threshold (HOLE-05) and the permissive silhouette acceptance, small sensor-noise/JPEG blocks qualify as holes. The geometric gate in `extract_hole_candidates` (`circularity >= 0.10`, `solidity >= 0.20`) is satisfied by almost any 2×2 square.

**Impact.** Speckle false positives, especially on low-contrast/dark backgrounds.

**Suggested fix.** Raise `min_absolute_px` to a fraction of the smallest expected caliber area (e.g. `π*(2.78/scale/2)²*0.25`), and require the blob to be dark relative to its local ring (contrast gate) before scoring.

---

## HOLE-36 — Review/recalculate endpoints are unscoped and trust arbitrary payloads

- **Severity:** Medium (security + data integrity)
- **Location:** `backend/app/main.py:1766-1783, 1788-1836`
- **Verification:** Inspection

- `GET /shots/review` requires only `get_current_user` and returns **every** `is_valid=False` shot across **all** sessions/units. Any logged-in shooter can read other units' flagged shots.
- `PATCH /shots/{shot_id}` requires `require_instructor` but loads the shot by id with no unit check, so any instructor can edit any unit's shot, including setting `score`, `is_valid`, coordinates, `zone_name`.
- The handler accepts those fields verbatim and, when coordinates change, re-derives score/distance using the wrong mm space (HOLE-27/28). A payload can also set `score` without coordinates, bypassing any geometric check entirely.

**Impact.** Cross-unit data exposure and tampering; inconsistent score/coordinates that are then broadcast as `SHOT_UPDATED` to all clients.

**Suggested fix.** Scope both endpoints through `check_unit_access` (load the shot's session), whitelist/validate fields, and derive authoritative score/distance on the server from a canonical coordinate space.

---

## HOLE-37 — Session caliber defaults disagree (4.5 vs 5.56)

- **Severity:** Medium
- **Location:** `backend/app/main.py:1484` vs `backend/app/models/models.py:21` vs `backend/app/schemas/schemas.py:9`
- **Verification:** Inspection

```python
# detection
"bullet_caliber_mm": float(session.bullet_caliber or 4.5),
# model default           bullet_caliber = Column(Float, default=5.56)
# create schema default   bullet_caliber: Optional[float] = Field(4.5, ...)
# create_session          bullet_caliber=session_in.bullet_caliber or 5.56
```

The detection path falls back to **4.5 mm** while the model and the session-create path use **5.56 mm**. `cal_radius_px`, the morphology kernel sizes (`clean_and_mask_difference`), the "line break inward" tolerance, and the Stage-2 min/max area are all derived from this value. A missing/zero caliber therefore produces a smaller kernel and a tighter ring-line tolerance than intended, changing both noise rejection and borderline scores.

**Impact.** Different detection/scoring behaviour for sessions created through different routes; calibers below 5.56 can under-size the search/cleanup kernels.

**Suggested fix.** Use one default (the blueprint/model value) everywhere; derive from `blueprint.bullet_compatibility` when the session value is missing; never silently substitute 4.5.

---

## HOLE-38 — `decimal_score` is forced to the integer score

- **Severity:** Low
- **Location:** `backend/app/main.py:1581-1582, 1812-1813`
- **Verification:** Inspection

```python
score=int(cand.get("score_pts", 0)),
decimal_score=float(cand.get("score_pts", 0)),
```

The pipeline computes `score_pts` as an `int`, and persistence assigns the same value to both columns. `decimal_score` exists to support decimal scoring (e.g. inner-ten X-ring) but is never populated with anything fractional, and any decimal passed through `recalculate` is overwritten on the next detection/save. The schema/target advertises `decimal_scoring_supported=True` (`main.py:326`).

**Impact.** Decimal scoring is effectively disabled; totals built from `decimal_score` equal the integer totals.

**Suggested fix.** Have the pipeline emit a separate `decimal_score_pts` (float) and persist it, or drop the decimal-score claim.

---

## HOLE-39 — Method A/B (`method_ab`) returns zero candidates; the Stage-2 edge pool is always empty

- **Severity:** Critical (documented edge-break detector is inert)
- **Location:** `backend/modules/differencing_engine.py:1247-1254, 1259-1274, 1304`; `backend/modules/pipeline_engine.py:1007-1039, 1079-1096`
- **Verification:** **Reproduced** on a real capture

`process_shot` computes Method A and Method B with `suppress_edges=True` and the same `session.dilated_edges`:

```python
signed_diff, dark_mask, diff_a = compute_directed_diff_mask(..., dilated_edges=session.dilated_edges, ...)
ssim_map, diff_b = compute_ssim_diff_mask(..., dilated_edges=session.dilated_edges, suppress_edges=True)
```

Both functions zero their output inside `dilated_edges` (`differencing_engine.py:338-340, 389-392`). `extract_2stage_hole_candidates` then takes the "fast path" and builds the Stage-2 edge pool as:

```python
diff_a_edge = cv2.bitwise_and(diff_a, edge_domain_mask)   # edge_domain_mask = expanded_sil & dilated_edges
diff_b_edge = cv2.bitwise_and(diff_b, edge_domain_mask)
```

Intersecting an edge-suppressed mask with the edge band is identically zero. Measured on the real session capture:

| quantity | value |
|---|---|
| `edge_domain_mask` | 227,398 px |
| `diff_a & edge_domain` | **0 px** |
| `diff_b & edge_domain` | **0 px** |
| `diff_a & interior` | 147 px |
| `diff_b & interior` | 183 px |
| full pipeline `method_ab` | `total_candidates=0`, `records=0` |
| same capture `hessian_only` | **2 candidates** (1 YOLO, 1 shape) |

Stage 1 also collapses: the 147/183 interior pixels are destroyed by the 3×3 open and the `min_cand_area` (~18 px) component gate (`differencing_engine.py:1276-1286`).

**Impact.** The entire 2-stage "line-break" architecture — the only mode designed to catch holes on printed lines — detects nothing. Combined with the Hessian path's 1-D line suppression, a hole centred on a ring is under-detected in every mode.

**Suggested fix.** Build the Stage-2 edge masks from the unsuppressed `signed_diff`/SSIM fields (or run `compute_directed_diff_mask(..., suppress_edges=False)` for the edge domain) instead of ANDing already-suppressed outputs; add a regression test that a synthetic hole straddling a printed line is found in `method_ab`.

---

## HOLE-40 — `cal_radius_px` uses the blueprint scale, not the camera scale

- **Severity:** High
- **Location:** `backend/modules/pipeline_engine.py:812-815, 1202-1203, 1215, 1238, 1296`; `backend/modules/differencing_engine.py:1004-1007`
- **Verification:** **Measured** on the real baseline

```python
mm_per_px_nom = session.blueprint.mm_per_pixel          # 0.7988
cal_radius_px = (user_caliber_mm / 2.0) / mm_per_px_nom # 5.56 -> 3.48 px
```

The camera, however, images the same target at `live_mm_px = 0.4158 mm/px` (measured: `live_w_px = 997`, `target_w_mm = 414.6`). A 5.56 mm bullet is therefore **6.69 px** in radius, but the pipeline uses **3.48 px** — a 1.92× error. Consequences:

- `elif dist >= -cal_radius_px` (`1215`): a legitimate border hit whose centre is 4–7 px outside a ring is scored as the next-lower zone.
- `fit_caliber_circle(c, cal_radius_px, ...)` (`1202`) fits a circle about half the true hole radius; for irregular holes this biases the only centre used for scoring.
- `compute_radial_enclosure(..., cal_radius_px)` (`1006`) samples at `1.6 × 3.48 = 5.6 px`, i.e. **inside** a real 6.7 px hole, so true holes get a low enclosure score.
- `is_new_shot` uses `cal_radius_px * 0.85 = 2.96 px` (`1238`) (unused today because of HOLE-26, but wrong).
- `verified_records["diameter_px"] = 2 * sp_radius = 2 * cal_radius_px` (`1296`) is a constant per caliber for **every** shot — it is not the measured hole diameter, yet the UI uses it to draw and filter holes.

**Impact.** Border/line-break shots are scored low; the caliper-fit centre is biased; hole size and the caliber filter are fake.

**Suggested fix.** Compute the radius from `session.live_mm_px` / `session.scale_map` (and the candidate's `local_scale_mm_per_px`), not `blueprint.mm_per_pixel`; store the measured equivalent diameter.

---

## HOLE-41 — Silhouette acceptance margin is under-scaled, rejecting real edge hits

- **Severity:** Medium
- **Location:** `backend/modules/blueprint_adapter.py:653-668, 799-808`; `backend/modules/pipeline_engine.py:429-440`
- **Verification:** **Measured**

```python
mm_per_px = blueprint.mm_per_pixel                 # 0.7988
margin_px = int(round(3.0 / mm_per_px))            # 4 px
...
is_inside = (dist >= -float(margin_tol_px))        # dist is in CAMERA pixels
```

The silhouette is in camera pixels, where 3 mm is `3 / 0.4158 = 7.2 px`; the code allows only 4 px. A normal edge hit (hole centre on the paper edge, half the hole outside) is routinely 4–7 px outside the silhouette and is rejected as `outside_silhouette_mask` — before YOLO or scoring sees it.

**Impact.** Legitimate hits on the target border are dropped; the `silhouette_margin_mm` setting is effectively 1.7 mm, not 3 mm.

**Suggested fix.** Convert the margin with `live_mm_px` (or the local `scale_map`) at the point of use.

---

## HOLE-42 — Silhouette margin is dilated twice

- **Severity:** Low/Medium
- **Location:** `backend/modules/pipeline_engine.py:826, 923, 945, 1000, 1013, 1037, 1059, 1086`; `backend/modules/differencing_engine.py:85-93, 266, 378, 542, 648`
- **Verification:** Inspection

Every differencing/scoring helper is called with `session.transformed_geom.expanded_silhouette_mask` — a mask already dilated by `margin_mm` — and then calls `build_expanded_silhouette_mask(mask, margin_mm, mm_per_px)` again. The ROI is dilated twice (~8 px ≈ 3.3 mm here). That only looks correct because HOLE-41 makes each single dilation half-size: fixing HOLE-41 alone would double the ROI to ~6 mm; removing the double dilation alone would shrink it to ~1.7 mm.

**Impact.** The effective ROI depends on which bug is fixed first; detections 2–3 mm outside the paper can leak in or out.

**Suggested fix.** Pass the raw silhouette into `build_expanded_silhouette_mask`, or make the helpers treat the input as already expanded.

---

## HOLE-43 — `is_valid` is effectively always True; the review queue is unreachable from detection

- **Severity:** High
- **Location:** `backend/modules/pipeline_engine.py:1201, 1308, 1332-1340`; `backend/app/main.py:1544-1585`; `backend/modules/differencing_engine.py:1062-1092`
- **Verification:** **Reproduced** on the real capture

```python
shape_score = 0.5 * cand.get('circularity', 0.0) + 0.5 * cand.get('solidity', 0.0)
...
"is_verified": bool(is_yolo or shape_score >= 0.40)
```

- This is **not** the `robust_shape_score` computed in `extract_hole_candidates` (which multiplies by `contrast_factor` and `radial_enclosure`). Contrast, darkness, black-hat, SSIM and difference-support evidence are all computed, then ignored for acceptance.
- Stage-2's shape gate already requires `circularity >= 0.35` and `solidity >= 0.55`, i.e. `shape_score >= 0.45`, so a shape-accepted candidate is **always** "verified". A zero-contrast flat blob with a round outline passes.
- The default `SCORECARD_FILTER = "YOLO Verified Only"` persists only `is_yolo` records, which are always `is_verified=True`. Therefore every persisted shot has `is_valid=True`, and `GET /shots/review` (which selects `is_valid=False`) never returns anything produced by detection.
- Measured: `all_records` = 2 (one YOLO, one shape with `is_verified=False`); `records` = 1 (YOLO). The unverified candidate was discarded, not queued.
- `"Shape Approved Only"` selects `not is_yolo`, which includes `is_verified=False` candidates — the label and the contents disagree.

**Impact.** The human-review workflow is dead on the default configuration; low-evidence blobs are silently accepted as verified; reviewers cannot correct detection errors.

**Suggested fix.** Accept on the robust, contrast/radial-aware score; mark low-evidence candidates `is_valid=False` and persist them (or change the default filter) so they reach the review queue; make the "Shape Approved" filter mean `is_verified and not is_yolo`.

---

## HOLE-44 — Scorecard totals and ES are computed over the filtered display set

- **Severity:** High
- **Location:** `backend/modules/pipeline_engine.py:1332-1344, 1351-1367`
- **Verification:** **Reproduced** on the real capture

`total_score`, `max_possible`, `accuracy_pct`, `extreme_spread_mm/in`, `mean_radius_mm` and the drawn ES line all use `display_records` (the scorecard filter), not `verified_records`. Measured with the default `"YOLO Verified Only"` filter: two detected holes → `shots_count=1`, `total_score=5`, **`extreme_spread_mm=0.0`**. The operator is shown a group size of zero for a two-hole group, and real (shape-approved) impacts are omitted from the total.

**Impact.** Scoring and group metrics are wrong whenever any detected hole is not in the selected filter — the normal case.

**Suggested fix.** Compute grouping/ES from `all_records` (or a geometric-acceptance set) and use `display_records` only for the visible scorecard list.

---

## HOLE-45 — Virtual-target overlay mixes ROI-local rings with absolute-space shots

- **Severity:** Medium
- **Location:** `backend/app/main.py:269-314`; `frontend/src/components/dashboard/LiveTargetView.tsx:318-322, 330-340`
- **Verification:** **Measured**

- `load_target_definition` builds `polygon_regions` from `zones[].polygon`, which are **ROI-local** blueprint pixels (`roi_bounds = [61, 3, 716, 1570]`), multiplied by `mm_per_pixel` with **no ROI offset**. `preview_url` is the full 800×1600 reference image, and `width_mm/height_mm` are `w_px*mm_per_px = 639/1278 mm`. So the drawn rings are shifted by `(61, 3) px ≈ (48.7, 2.4) mm`.
- Shots are drawn as `x_calibrated * naturalWidth/width_mm`, i.e. as if `x_calibrated` were absolute blueprint mm. Combined with HOLE-27, a shot at blueprint x≈456 px is stored as 190 mm and drawn at 367 px instead of 456 px.
- The same ROI-local polygons are fed to `ZoneScoringEngine` in the recalculate path (HOLE-28), so distances/scores are measured against a target shifted ~49 mm.

**Impact.** In the Virtual tab, the scoring rings and shot markers are both displaced (and displaced differently), so the view is not a faithful target; the recalculate score is computed in the wrong frame.

**Suggested fix.** Add the ROI origin when converting blueprint pixels to mm (rings and shots), or emit ROI-local coordinates consistently and map with `target_width_mm/height_mm`.

---

## HOLE-46 — Touching holes merge into one Hessian blob

- **Severity:** Medium
- **Location:** `backend/modules/differencing_engine.py:569-610, 857`; `backend/modules/pipeline_engine.py:851-866`
- **Verification:** Inspection

`filter_hessian_by_perspective_scale` treats each 8-connected component as one candidate, and `max_area_ratio=5.0` admits components up to ~5× a single bullet's area. Two touching/overlapping holes (tight group, doubled shot) form one component, pass the area gate, and are emitted as a single candidate. `extract_hole_candidates` uses `RETR_EXTERNAL` and never splits blobs.

**Impact.** Clustered shots are under-counted (one score instead of two); ES and biometrics are wrong.

**Suggested fix.** For components larger than ~1.5× the nominal area, run a distance-transform/watershed split and emit one candidate per basin.

---

## HOLE-47 — `x_warped` falls back to raw camera pixels when no/other baseline is loaded

- **Severity:** High
- **Location:** `backend/app/main.py:392-430`
- **Verification:** Inspection + real data model

`SessionPoint` does not store warped coordinates, so `session_point_to_shot_response` recomputes them with `modern_pipeline_engine._baseline_session.H_bp`. If the engine has no baseline (e.g. backend restarted since the last detection), `warped_x` stays `None` and the function substitutes `warped_x = raw_x` — **camera pixels** — which the "Rectified" tab then draws on the 800×1600 blueprint image (`x_warped ?? x_calibrated ?? x_raw`). If a baseline from a different session is loaded, the shot is projected with the wrong homography (HOLE-04). `score_shot_record` has the same problem and falls back to `x_mm = raw_x` (camera px treated as mm) when no baseline exists.

**Impact.** After any restart (or when browsing another session), the rectified overlay shows shots at completely wrong positions; any rescore in that state is meaningless.

**Suggested fix.** Persist `x_warped/y_warped` (and the homography/session id) at detection time; never recompute historical shots with the current global baseline; return null and hide the overlay instead of substituting a different coordinate space.

---

## HOLE-48 — Line snapper assumes string zone ids

- **Severity:** Low
- **Location:** `backend/modules/adaptive_line_snapper.py:85`
- **Verification:** Inspection

```python
if z.zone_id.lower() in ("outer silhouette", "silhouette", "outer", ...):
```

`zone_id` is read straight from `blueprint.json` and is not required to be a string. A blueprint authored with numeric zone ids raises `AttributeError` inside `run_5stage_pipeline` → `snap_zones`, aborting calibration. The shipped blueprints use strings, so this is latent.

**Suggested fix.** `str(z.zone_id).lower()` or normalise zone ids at load time.

---

## Already fixed in this working tree (not part of the branch history)

- **WIZ-01 — Create-session wizard posted to the legacy endpoint.** `POST /api/v1/sessions` validates `SessionCreate`, which requires `name`; the wizard never sent it, so the server returned 422 and the UI showed `[object Object]`. Fixed locally: endpoint switched to `/api/v1/sessions/setup`, and `detail` arrays are formatted. (Tests: `NewSessionWizard.test.tsx` 13/13 pass.) Not yet committed on `userManagement`.

## Checks performed / clean areas

- `POST /pipeline/*` router is protected by `require_technician` (no auth hole there).
- SSIM and directed-differencing functions are masked to the silhouette and edge-suppressed as documented.
- `shot_sequence_counter`, dedupe and scoring were traced end-to-end from HTTP → pipeline → `SessionPoint` → response.
- `compute_ssim_map` pads the cropped SSIM map back to the input size, so the shape checks in `extract_hole_candidates` do pass — not a bug.
- `extract_hole_candidates(..., mm_per_pixel=session.scale_map)` (hessian path) **does** handle the 2-D scale map correctly (`differencing_engine.py:887-890`); first reading was wrong.
- `compute_dense_scale_map` uses the Jacobian of `H_bp^-1` and the blueprint nominal scale, so its `scale_map` is dimensionally correct (camera mm/px), indexed `[y, x]` on the baseline frame size.
- `compute_ssim_map` returns `np.clip(..., 0, 1)` and the SSIM/diff masks are confined to the expanded silhouette.
- Reconciliation: full-mode detection re-calibrates and clears `_previous_shots` every shot (`pipeline_engine.py:630-633, 1567`), so the "unbounded history" claim only applies to the tiered path.

### Runtime evidence collected (this session)

- Live backend + DB: session `f711075d…` (`bp_target_lab`, 5.56 mm) with 1 baseline + 6 captures (2592×1944).
- Real baseline calibration: `live_mm_px = 0.4158`, `blueprint.mm_per_pixel = 0.7988` (ratio 0.5206); `margin_px = 4` (should be 7); `cal_radius_px = 3.48` (should be 6.69).
- Stored shots confirm HOLE-27: `(x_warped=456.49 → stored 190.39, correct 364.64)` and `(425.04 → 177.50, correct 339.52)`.
- Full pipeline on the latest real capture: `hessian_only` → `total_candidates=2`, one YOLO (Bull, 5) + one shape (Inner line-break, `is_verified=False`); `records` (persisted) = 1. `method_ab` on the same capture → **0 candidates**, with `diff_a & edge_domain = diff_b & edge_domain = 0` (HOLE-39).
- ES on that capture with the default filter = **0.0 mm** despite two detected holes (HOLE-44).

---

## Next audit targets (to append)

1. `modules/silhouette_mask_correlator.py` (`correlate_masks` / `_fuse_silhouette`) — can a failed mask correlation produce an inverted or empty silhouette that suppresses all holes?
2. `modules/apriltag_helper.build_paper_mask/get_target_paper_corners` failure modes when tags are partially visible; the `AprilTagProvider module not available` runtime warning (tagless SIFT is used instead).
3. `src/localization/cv_engine.py` legacy path is dead for detection (`main.py` only touches `cv_engine.last_*`/`ai_verifier_enabled`); confirm the evaluation runner is the only remaining caller.
4. Real-camera reproductions still to run: empty frame → confirm HOLE-01; tight group → confirm HOLE-03/HOLE-46; deliberately shifted frame → confirm HOLE-25.
5. Confirm the ROI-origin bug end-to-end: `PATCH /shots/{id}` with a small coordinate change, then compare the stored `distance_to_center_mm`/`score` against a manual computation in the absolute blueprint frame (HOLE-28/HOLE-45).
6. Review-queue round trip with `scorecard_filter="All Approved (Both)"`: confirm the shape-only candidate is persisted with `is_valid=False` and appears in `GET /shots/review` (HOLE-43).
7. Check whether `filter_bullets_by_silhouette`'s `margin_px` can be fixed independently of the double dilation (HOLE-41/HOLE-42).


