# TARIS Frontend Modernization — Protected Core Inventory (Stage 1)

**Created:** 2026-10-16 · **Baseline commit:** `ade6f1ba98b4f306b9b76329cc9ff5b3fe77441b` (branch `main`, pre-existing `start_platform.py` modification preserved)
**Purpose:** Classify every area of the repository that participates in hole detection, computer vision, target geometry, camera capture, impact localization, scoring, or the storage/transport of their results — so that the frontend modernization cannot silently change detection behavior.

Classification keys:

| Class | Meaning |
|---|---|
| **PROTECTED CORE** | Never modify in this program. No refactor, rename, optimization, dependency change, or configuration edit. Defects found here are documented and left untouched. |
| **CONDITIONAL** | Not part of the detection math, but changing it could affect detection outputs, their timing, their contracts, or user data. Every proposed change requires written justification and explicit authorization; none is made in Stage 1. |
| **FRONTEND SAFE** | Eligible for the frontend modernization. Changes here cannot alter detection/scoring/camera behavior as long as the API contracts they call stay identical. |

Derivation: the classification below was produced by tracing real imports and call edges from `backend/app/main.py` (the FastAPI surface), `backend/app/routers/pipeline.py`, `backend/modules/pipeline_engine.py`, `backend/src/localization/cv_engine.py`, and `backend/modules/yolo_verifier.py` — not by filename alone.

---

## 1. PROTECTED CORE

### 1.1 Hole detection & CV pipeline (backend)

| Path | Why it is protected |
|---|---|
| `backend/src/localization/cv_engine.py` | The hole-detection engine itself: `detect_holes()`, contour analysis, candidate filtering, binarization; called directly by `main.py:1064,1803,1974`. Owns `ai_verifier_enabled`. |
| `backend/src/localization/ai_verifier.py` | YOLO verification + SAHI tiling; loads `custom_yolov8s.pt` / `yolov8s.pt` (`ai_verifier.py:44-51`). |
| `backend/src/localization/target_motion.py` | Frame alignment used during detection. |
| `backend/modules/pipeline_engine.py` | The modern 12-stage differencing pipeline (`modern_pipeline_engine`); resolves YOLO weight paths (`pipeline_engine.py:211-216`). |
| `backend/modules/differencing_engine.py` | Image differencing (Hessian Method C / AB fusion / SSIM Method B). |
| `backend/modules/yolo_verifier.py` | YOLOv8s patch verification; imports `ultralytics.YOLO` (`yolo_verifier.py:19`). |
| `backend/modules/target_motion.py` | Registration/alignment math for the modern pipeline. |
| `backend/modules/sift_zone_aligner.py` | SIFT-based tagless registration. |
| `backend/modules/silhouette_mask_correlator.py` | Blueprint silhouette correlation. |
| `backend/modules/tps_warper.py` | Thin-plate-spline warping (coordinate transformation of images). |
| `backend/modules/rectified_anchor_tracker.py` | Rectified anchor tracking. |
| `backend/modules/adaptive_line_snapper.py` | Line snapping for the blueprint overlay. |
| `backend/modules/apriltag_helper.py` | AprilTag/paper-corner helpers for registration. |
| `backend/modules/blueprint_adapter.py` | Blueprint (TBAS) → target geometry adapter; feature matching. |
| `backend/modules/registration_models.py` | Data structures for registration state. |
| `backend/modules/advanced_geometry.py`, `backend/modules/ellipse_hough_detector.py`, `backend/modules/hessian_hough_verifier.py` | Geometric detection/verification math. |
| `backend/modules/camera/**` (gst_capture, appsink_handler, camera_stream, decoder, pipeline_builder, gstreamer_runtime, camera_config, `__init__`) | Frame acquisition/decoding stack (GStreamer). Changing any of it can change image data reaching detection. |
| `backend/src/calibration/camera_service.py` | OpenCV `VideoCapture`, frame loops, MJPEG frames, calibration capture. |
| `backend/src/calibration/apriltag_service.py` | Homography, tag detection, scoring-zone quad/ellipse detection used to project zones. |
| `backend/src/calibration/calibration_persistence.py` | Loads/saves shift/scale calibration adjustments — directly changes projected scoring geometry. |
| `backend/src/calibration/debug_draw_calibration.py`, `inspect_all_tag_families.py`, `inspect_corners_and_reprojection.py`, `inspect_warped_tags.py`, `update_apriltag_service.py` | Calibration inspection/debug scripts. |
| `backend/src/scoring/scoring_engine.py` | Score computation for each shot. |
| `backend/src/scoring/zone_scoring.py` | Ring/zone value assignment. |
| `backend/src/scoring/boundary_verification.py` | Boundary/edge-case decisions on scoring. |
| `backend/src/transformation/coordinate_transformer.py` | Pixel↔mm coordinate transforms, `session_points_to_pixel_shots`. |
| `backend/src/target_definition/target_definition.py` | Ring geometry math for targets. |
| `backend/src/differencing/**` (`inspect_both_images.py`, `save_warped_baselines.py`) | Differencing support scripts. |
| `backend/src/registration/scratch_test_zone_detection.py` | Registration/zone scratch tool. |
| `backend/src/evaluation/**` (`evaluation_runner.py`, `generate_test_images.py`) | Detection evaluation harness. |
| `backend/src/utils/image_io.py` | Image read/write used by the engine. |
| `backend/src/visualization/ws_manager.py` | Real-time transport of detection/session events (`SHOT_DETECTED`, `CANDIDATES_DETECTED`, …) — timing-sensitive. |
| `backend/src/visualization/pipeline_logger.py` | Pipeline stage logging. |
| `backend/app/services/camera_service.py`, `backend/app/services/apriltag_service.py` | Forwarding shims (`from src.calibration.… import *`) — changing them changes the calibration services' public surface. |

### 1.2 Detection wiring in the FastAPI application

| Path | Why it is protected |
|---|---|
| `backend/app/main.py` | **Mixed file → whole file protected.** Contains ordinary session/unit CRUD *and* the detection invocation points (`cv_engine.detect_holes` at `1064/1803/1974`), camera lifecycle endpoints, scoring/transform usage, dedup, baseline handling. No change is permitted without explicit, itemized authorization. |
| `backend/app/routers/pipeline.py` | Modern pipeline endpoints (`run`, `calibrate`, `config`, `upload`, …) — direct control surface of the detection engine. |
| `backend/app/core/config.py` | Owns detection-related settings: `USE_MODERN_PIPELINE`, `PIPELINE_MODE`, `DIFFERENCING_MODE`, `REGISTRATION_MODE`, `YOLO_CONF_THRESH`, `SCORECARD_FILTER`, `SHOW_EXTREME_SPREAD`, `SILHOUETTE_MARGIN_MM`, `BLUEPRINT_ID`, `BLUEPRINTS_DIR`, `SAHI_*`, `AI_VERIFIER_ENABLED`, `CAMERA_WIDTH/HEIGHT`, `ROTATE_90_CW`. |
| `backend/app/models/models.py` | Contains `session_points` (shots) with score/coordinate columns and `images` — stored detection results. Mixed file → treated as protected (no edits). |
| `backend/app/schemas/schemas.py` | Contains `ShotResponse`/candidate schemas that are the detection/scoring data contract. Mixed file → treated as protected (no edits). |
| `backend/dry_check.py` | Detection pipeline dry-check (executes the real pipeline against a session). |

### 1.3 Models, weights, fixtures, configuration, stored data

| Path | Why it is protected |
|---|---|
| `backend/custom_yolov8s.pt`, `backend/yolov8s.pt`, `yolov8s.pt` | YOLO weights. Never retrain, overwrite, or move. |
| `backend/configs/targets/*.json` (12 files) | Target geometry definitions used for scoring zones. |
| `backend/data/**` (incl. `calibration_adjustments.json`, `pipeline_timing.csv`, `registration_metrics.csv`, `uploads_manifest.json`, `synthetic/`) | Stored detection results, timing baselines, calibration state. Never regenerate for tests. |
| `backend/uploads/**` | User/operator image data (baselines, shots). |
| `backend/debug/alignment/**` | Generated alignment/debug artifacts of detection. |
| `backend/experiments/**` | Outdoor detection benchmark harness. |
| `AprilTagProvider/**` | Vendored AprilTag detection provider. |
| `requirements.txt` (root) and `backend/requirements.txt` | Pin `opencv-python`, `numpy`, `ultralytics`, `sahi` — detection dependencies. No version changes, no additions that could shadow them. |
| `start_platform.py` | Pre-existing uncommitted user modification (PostgreSQL launcher rewrite). Stage 1 Rule 2: not to be edited, formatted, staged, reverted, or stashed. |

### 1.4 Detection/scoring test expectations

| Path | Why it is protected |
|---|---|
| `backend/tests/test_scoring.py`, `test_cv_engine.py`, `test_target_motion.py`, `test_dedup_coordinate_space.py` | Encode expected detection/scoring outputs. May be executed; never edited to make anything pass. |
| `backend/tests/test_rifle_match.py`, `test_rifle_zones.py`, `test_rectified_zones.py`, `test_full_calibration_pipeline.py` (also duplicated at `backend/`) + `backend/test_modern_pipeline.py` | Script-style CV verification executables (heavy CV at import/run). Not to be edited; not to be run without authorization. |

---

## 2. CONDITIONAL (change only with written justification + authorization; none changed in Stage 1)

| Path | Justification requirement |
|---|---|
| `backend/app/core/database.py` | Changing connection/fallback logic can move where detection results and sessions are persisted. |
| `backend/app/routers/auth.py`, `admin.py`, `mobile.py` | Account/device management. Not detection math, but auth changes affect every workflow; P2 (`manual-login`) explicitly deferred by Stage 1 instructions. |
| `backend/app/security/**` (dependencies, middleware, session, password, ratelimit, audit), `backend/app/core/roles.py` | Auth/PII surface. Never weakened; changes need a dedicated security review. |
| `backend/app/cli.py` | Developer-account bootstrap (auth-adjacent). |
| `backend/run.py` | Uvicorn entry (single-worker requirement for the WS registry). |
| `backend/scripts/migrate_sqlite_to_pg.py` | Database migration tool — can move stored detection results. Do not run. |
| `docker-compose.yml`, `pytest.ini`, `START_TARIS.bat`, `.gitignore` | Infrastructure/launcher/test config. `.gitignore` edits were needed only to allow `docs/**/*.md` (already allowed). |
| `Mobile-App/**` (incl. `PilssApi.kt`, `AuthRepository.kt`) | Android client; out of scope for this stage. Its `manual-login` defect is documented, not fixed. |
| `docs/**` (non-modernization docs) | Reference material; update only when its subject changes. |

## 3. FRONTEND SAFE

| Path | Notes |
|---|---|
| `frontend/src/app/globals.css` | Token authority. May receive **additive-only** changes (new aliases for the UI layer, keyframes, motion tokens). Existing token names/values must not change. |
| `frontend/src/app/layout.tsx` | May mount provider components (toasts, motion) without altering metadata, fonts, `ThemeInit`, or document structure behavior. |
| `frontend/src/app/page.tsx` | The 3,854-line dashboard. Stage 1 touches only the three verified `/sessions/active` call sites (frontend-only fix) and adds no behavioral change elsewhere. Full decomposition is Stage 3 under RULE 3. |
| `frontend/src/app/{login,signup,app-config}/page.tsx`, `theme-init.tsx` | Frontend surfaces; no Stage 1 redesign (Stage 2 scope). |
| `frontend/src/components/ui/**` (new) | New shared primitives: Button, Input, Label, Card, Dialog, Badge, Skeleton, Alert. |
| `frontend/src/components/dashboard/**` | Presentation components. **LiveTargetView / camera-control surfaces are treated as detection-touching**: Stage 1 does not modify their request payloads, canvas measurement, calibration-adjustment calls, or rendering of detection output. |
| `frontend/src/lib/**`, `frontend/src/store/**` | Client state/utilities. `useStore` shot statistics are presentation-only mirrors of backend results — no changes in Stage 1. |
| `frontend/src/config.ts` | Backend/WS URL derivation — no changes. |
| `frontend/**/*.test.{ts,tsx}`, `frontend/vitest.config.ts` | Tests may be added/extended for new frontend code. |
| `frontend/package.json`, `frontend/package-lock.json` | May add frontend-only presentation dependencies (validated for React 19 / Next 16 compatibility). Backend manifests are untouched. |

## 4. Explicitly out of scope for Stage 1 (documented, left untouched)

| Defect | Location | Status |
|---|---|---|
| `GET /api/v1/sessions/active` shadowed by `{session_id}` route (404) | `backend/app/main.py:738/748` | Documented in `API-INVENTORY.md` §3.1. Backend route ordering must not change in Stage 1; a frontend-only mitigation was implemented (see IMPLEMENTATION-PLAN §Stage 1 log). |
| `POST /api/v1/mobile/auth/manual-login` missing (Android) | `backend/app/routers/mobile.py`, `Mobile-App .../PilssApi.kt:68` | Stage 1 instructions: no backend auth route added/modified/removed; documented in IMPLEMENTATION-PLAN. |
| `pipeline.upload` filename sanitisation + unauthenticated pipeline router | `backend/app/routers/pipeline.py:219-225` | Stage 1 instructions: do not edit pipeline code; recorded for a separate authorized security review. |
| Entire LAN API unauthenticated (P4) | `backend/app/main.py` | Security-review backlog; not to be folded into the frontend program. |

## 5. Verification duty (every stage)

1. `git diff --stat` must show **no changes inside any PROTECTED CORE path**.
2. No dependency in `requirements.txt`/`backend/requirements.txt` may change.
3. No file under `backend/data/`, `backend/uploads/`, `backend/debug/` may be created, deleted, or modified.
4. Detection/scoring tests in `backend/tests/` may be run but never edited; their results are reported as-is.
5. `start_platform.py` blob hash must remain `6714c92624e0eedd8d40f685ecc17392389b350d` and diff hash `263a1b048d1651673e6ec3dc02374012ac52f314` (recorded at Stage 1 start).
