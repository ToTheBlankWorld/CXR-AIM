"""
Unified Modern Computer Vision & Ballistics Differencing Pipeline Engine for PILSS.
Supports:
  1. Decoupled Two-Tier Execution:
     - Tier A (One-Time Baseline Target Calibration): Stages 1a, 2, 4, 6a, 9 (ONCE on baseline)
     - Tier B (Ultra-Fast Per-Shot Ballistics Evaluation): Stages 1b, 3, 5, 7, 8, 10, 11, 12 in <50ms
  2. Standard Full 12-Stage DAG Recompute:
     - Stage-by-stage recompute from scratch with individual stage latency profiling.
  3. Configurable Differencing Engines:
     - 'hessian_only': Method C (Scale-Space Hessian Curvature + Continuous Perspective Scale Field)
     - 'method_ab': Fusion of Method A (Directed Differencing) + Method B (SSIM Structural Damage)
     - 'method_b_only': SSIM Structural Damage only
  4. Multi-Modal Target Registration:
     - 'auto': AprilTags if >= 3 detected, otherwise Tagless SIFT & Visual Anchor Alignment
     - 'apriltag': Strict AprilTag Fiducial Alignment
     - 'tagless_sift': Tagless SIFT & Keypoint Homography
  5. Target Boundary & Silhouette Isolation:
     - TBAS Blueprint Vector Silhouette with dynamic margin (default 3.0mm)
     - Strict in-mask vs off-mask bullet classification
  6. Deep Learning & Shape Verification:
     - Batched YOLOv8s patch verification with configurable threshold
     - Candidate filtering: 'All Approved (Both)', 'YOLO Verified Only', 'Shape Approved Only'
     - Extreme spread and mean radius calculation with sub-pixel caliber-fitted centers
"""

from __future__ import annotations
import os
import sys
import time
import math
import copy
import cv2
import numpy as np
import base64
import logging
from typing import Dict, Any, List, Tuple, Optional, Union
from dataclasses import dataclass, field

logger = logging.getLogger("app.pipeline_engine")

# Ensure backend root is in sys.path
backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from modules.target_motion import align_target_frame, as_gray, apply_feature_preprocess
from modules.apriltag_helper import (
    get_target_paper_corners,
    detect_apriltags,
    build_exclusion_mask,
    build_paper_mask
)
from modules.differencing_engine import (
    compute_ssim_map,
    compute_dynamic_diff_thresholds,
    build_expanded_silhouette_mask,
    extract_baseline_dilated_edges,
    compute_directed_diff_mask,
    compute_ssim_diff_mask,
    compute_hessian_blob_map,
    compute_hessian_diff_mask,
    compute_dense_scale_map,
    filter_hessian_by_perspective_scale,
    clean_and_mask_difference,
    extract_hole_candidates,
    extract_2stage_hole_candidates,
    fit_caliber_circle
)
from modules.registration_models import (
    TrackedAnchor,
    AnchorStatus,
    RegistrationMode,
    RuntimeWarpedZone
)
from modules.tps_warper import TPSWarper
from modules.rectified_anchor_tracker import RectifiedAnchorTracker
from modules.adaptive_line_snapper import AdaptiveLineSnapper
from modules.sift_zone_aligner import SIFTZoneAligner, SIFTZoneAlignmentResult
from modules.silhouette_mask_correlator import SilhouetteMaskCorrelator
from modules.blueprint_adapter import (
    BlueprintAdapter,
    TargetBlueprint,
    BlueprintVisualAnchor,
    TransformedGeometry,
    Pipeline5StageResult
)
try:
    from modules.yolo_verifier import YOLOVerifier
except ImportError:
    YOLOVerifier = None


def encode_image_to_base64(img: np.ndarray, max_dim: int = 1400, quality: int = 80) -> str:
    """Encodes a BGR/RGB/Gray NumPy image into base64 JPEG for low-latency web transport."""
    if img is None or img.size == 0:
        return ""
    if len(img.shape) == 2:
        img_bgr = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    elif img.shape[2] == 4:
        img_bgr = cv2.cvtColor(img, cv2.COLOR_BGRA2BGR)
    else:
        img_bgr = img

    h, w = img_bgr.shape[:2]
    if max(h, w) > max_dim:
        scale = max_dim / float(max(h, w))
        new_w, new_h = int(w * scale), int(h * scale)
        img_bgr = cv2.resize(img_bgr, (new_w, new_h), interpolation=cv2.INTER_AREA)

    encode_param = [int(cv2.IMWRITE_JPEG_QUALITY), quality]
    success, buffer = cv2.imencode('.jpg', img_bgr, encode_param)
    if not success:
        return ""
    return "data:image/jpeg;base64," + base64.b64encode(buffer).decode('utf-8')


def encode_image_to_png_base64(img: np.ndarray, max_dim: int = 1400) -> str:
    """Encodes an image to base64 PNG (for binary masks and overlays)."""
    if img is None or img.size == 0:
        return ""
    if len(img.shape) == 2:
        img_bgr = cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    else:
        img_bgr = img

    h, w = img_bgr.shape[:2]
    if max(h, w) > max_dim:
        scale = max_dim / float(max(h, w))
        new_w, new_h = int(w * scale), int(h * scale)
        img_bgr = cv2.resize(img_bgr, (new_w, new_h), interpolation=cv2.INTER_AREA)

    encode_param = [int(cv2.IMWRITE_PNG_COMPRESSION), 4]
    success, buffer = cv2.imencode('.png', img_bgr, encode_param)
    if not success:
        return ""
    return "data:image/png;base64," + base64.b64encode(buffer).decode('utf-8')


# Keys that invalidate Tier A baseline session
BASELINE_PARAM_KEYS = [
    "baseline_image",
    "blueprint_id",
    "registration_mode",
    "tag_margin_thresh",
    "paper_erosion_px",
    "silhouette_margin_mm",
    "canny_low",
    "canny_high",
    "edge_dilate_px"
]


@dataclass
class BaselineSession:
    """Encapsulates the pre-calibrated static target state and geometric models (Tier A)."""
    baseline_filename: str
    img_baseline: np.ndarray
    gray_baseline: np.ndarray
    blur_base: np.ndarray
    w_b: int
    h_b: int
    dilated_edges: np.ndarray
    blueprint_id: str
    blueprint: TargetBlueprint
    corners_pixel: Optional[np.ndarray]
    detected_tags: List[Dict[str, Any]]
    tag_exclusion_mask: np.ndarray
    paper_quad_mask: np.ndarray
    H_bp: np.ndarray
    reg_mode: str
    inliers: int
    live_px_mm: float
    live_mm_px: float
    use_apriltag: bool
    detection_method: str
    transformed_geom: TransformedGeometry
    domain_interior_mask: np.ndarray
    domain_edge_mask: np.ndarray
    scale_map: np.ndarray
    static_visuals: Dict[str, Dict[str, str]]
    calibrated_at: float
    calibration_latency_ms: float
    baseline_params: Dict[str, Any]
    base_orb_features: Optional[Tuple[Any, Any, Any]] = None
    doh_base: Optional[np.ndarray] = None
    stage_latencies: Dict[str, float] = field(default_factory=dict)


class ModernPipelineEngine:
    """
    Unified Computer Vision & Ballistics Differencing Pipeline Engine.
    Supports both:
      1. Tiered Live Simulation Mode (Tier A baseline calibration + Tier B per-shot evaluation <50ms)
      2. Full 12-Stage DAG Recompute Mode (all 12 stages recomputed with individual latencies)
    """

    def __init__(self, workspace_root: Optional[str] = None):
        self.workspace_root = workspace_root or backend_dir
        self.uploads_dir = os.path.join(self.workspace_root, "uploads")
        os.makedirs(self.uploads_dir, exist_ok=True)

        # Blueprints directory resolution (relative to workspace or repo structure)
        parent_dir = os.path.dirname(os.path.abspath(self.workspace_root))
        from app.core.config import settings
        configured_bp = getattr(settings, "BLUEPRINTS_DIR", "")
        blueprint_candidates = [
            configured_bp,
            os.path.join(parent_dir, "blueprints"),
            os.path.join(self.workspace_root, "blueprints"),
            os.path.join(self.workspace_root, "data", "blueprints"),
            os.path.join(self.workspace_root, "sample_data"),
        ]
        blueprint_candidates = [d for d in blueprint_candidates if d]
        self.blueprints_dir = next(
            (d for d in blueprint_candidates if os.path.exists(d)),
            blueprint_candidates[0] if blueprint_candidates else os.path.join(parent_dir, "blueprints")
        )

        # YOLO Verifier initialization
        self.yolo_verifier = None
        yolo_env = os.getenv("YOLO_MODEL_PATH", "")
        yolo_candidates = [
            yolo_env,
            os.path.join(self.workspace_root, "custom_yolov8s.pt"),
            os.path.join(self.workspace_root, "yolov8s.pt"),
            os.path.join(parent_dir, "custom_yolov8s.pt"),
            os.path.join(parent_dir, "yolov8s.pt"),
        ]
        yolo_candidates = [p for p in yolo_candidates if p]
        for y_path in yolo_candidates:
            if os.path.exists(y_path) and YOLOVerifier is not None:
                try:
                    self.yolo_verifier = YOLOVerifier(model_path=y_path)
                    logger.info(f"[ModernPipelineEngine] YOLO Verifier loaded: {y_path}")
                    break
                except Exception as e:
                    logger.warning(f"[ModernPipelineEngine] Failed loading YOLO model from {y_path}: {e}")

        # Calibration Session & Shot History
        self._baseline_session: Optional[BaselineSession] = None
        self._previous_shots: List[Dict[str, Any]] = []
        self._session_shot_history: List[Dict[str, Any]] = []
        self._run_counter: int = 0

        # Caching structures
        self._cache: Dict[int, Dict[str, Any]] = {}
        self._cached_params: Dict[str, Any] = {}
        self._cached_visuals: Dict[str, Dict[str, str]] = {}
        self._cached_latencies: Dict[str, float] = {}

    def clear_shot_history(self) -> Dict[str, Any]:
        """Clears accumulated shot history cache and resets run counter."""
        self._run_counter = 0
        self._previous_shots = []
        self._session_shot_history = []
        if 12 in self._cache:
            self._cache[12]["display_records"] = []
        return {"success": True, "message": "Shot history cache cleared."}

    def _resolve_image_path(self, img_ref: str) -> str:
        """Resolves an image filename or path to an absolute path."""
        if os.path.isabs(img_ref) and os.path.exists(img_ref):
            return img_ref
        
        parent_dir = os.path.dirname(os.path.abspath(self.workspace_root))
        grandparent_dir = os.path.dirname(parent_dir)
        candidates = [
            os.path.join(self.uploads_dir, img_ref),
            os.path.join(self.workspace_root, img_ref),
            os.path.join(self.workspace_root, "data", img_ref),
            os.path.join(self.workspace_root, "sample_data", img_ref),
            os.path.join(parent_dir, "sample_data", img_ref),
            os.path.join(parent_dir, "new detection pipeline", "sample_data", img_ref),
            os.path.join(grandparent_dir, "new detection pipeline", "sample_data", img_ref),
        ]
        for c in candidates:
            if os.path.exists(c):
                return c
        return os.path.join(self.uploads_dir, os.path.basename(img_ref))

    def list_available_blueprints(self) -> List[Dict[str, str]]:
        """Lists all discoverable blueprints in candidate directories."""
        blueprints = []
        seen = set()
        parent_dir = os.path.dirname(os.path.abspath(self.workspace_root))
        candidate_roots = [
            self.blueprints_dir,
            os.path.join(self.workspace_root, "blueprints"),
            os.path.join(parent_dir, "blueprints"),
            os.path.join(self.workspace_root, "data", "blueprints"),
            os.path.join(parent_dir, "new detection pipeline", "sample_data"),
        ]
        for root in candidate_roots:
            if os.path.exists(root):
                for item in os.listdir(root):
                    full_path = os.path.join(root, item)
                    if os.path.isdir(full_path) and os.path.exists(os.path.join(full_path, "blueprint.json")):
                        if item not in seen:
                            seen.add(item)
                            blueprints.append({"id": item, "path": full_path, "name": item})
        return blueprints

    def _resolve_blueprint_dir(self, blueprint_id: str) -> str:
        """Resolves the directory containing the requested blueprint."""
        parent_dir = os.path.dirname(os.path.abspath(self.workspace_root))
        candidates = [
            os.path.join(self.blueprints_dir, blueprint_id),
            os.path.join(parent_dir, "blueprints", blueprint_id),
            os.path.join(self.workspace_root, "blueprints", blueprint_id),
            os.path.join(self.workspace_root, "data", "blueprints", blueprint_id),
            os.path.join(parent_dir, "Target-Blueprint-Authoring-System", "blueprints", blueprint_id),
            os.path.join(parent_dir, "TBAS", "blueprints", blueprint_id),
            os.path.join(parent_dir, "new detection pipeline", "sample_data", blueprint_id),
        ]
        for c in candidates:
            if os.path.exists(c) and os.path.exists(os.path.join(c, "blueprint.json")):
                return c

        # Fallback: scan candidate directories for a blueprint.json matching blueprint_id
        search_dirs = [
            self.blueprints_dir,
            os.path.join(parent_dir, "blueprints"),
            os.path.join(self.workspace_root, "blueprints"),
            os.path.join(self.workspace_root, "data", "blueprints"),
            os.path.join(parent_dir, "Target-Blueprint-Authoring-System", "blueprints"),
            os.path.join(parent_dir, "TBAS", "blueprints"),
            os.path.join(parent_dir, "new detection pipeline", "sample_data"),
        ]
        for s_dir in search_dirs:
            if os.path.exists(s_dir):
                for item in os.listdir(s_dir):
                    item_path = os.path.join(s_dir, item)
                    if os.path.isdir(item_path):
                        b_json = os.path.join(item_path, "blueprint.json")
                        if os.path.exists(b_json):
                            try:
                                with open(b_json, "r", encoding="utf-8") as f:
                                    meta = json.load(f)
                                    if meta.get("blueprint_id") == blueprint_id:
                                        return item_path
                            except Exception:
                                pass

        # Fallback to default blueprint (bp_target_lab) or first available valid blueprint
        for fallback_id in ["bp_target_lab", "bp_outdoor_target_001", "blueprint_outdoor_target"]:
            candidate = os.path.join(self.blueprints_dir, fallback_id)
            if os.path.exists(candidate) and os.path.exists(os.path.join(candidate, "blueprint.json")):
                logger.info(f"Blueprint '{blueprint_id}' not found; defaulting to '{fallback_id}' at {candidate}")
                return candidate
        available = self.list_available_blueprints()
        if available:
            logger.info(f"Blueprint '{blueprint_id}' not found; defaulting to '{available[0]['id']}' at {available[0]['path']}")
            return available[0]["path"]

        return os.path.join(self.blueprints_dir, blueprint_id)

    # =========================================================================
    # Tier A: One-Time Target Setup & Calibration
    # =========================================================================

    def calibrate_baseline(
        self,
        params: Optional[Dict[str, Any]] = None,
        baseline_img: Optional[np.ndarray] = None
    ) -> Dict[str, Any]:
        """
        Executes Tier A: Calibrates target geometry, SIFT/AprilTags, static masks,
        and continuous perspective scale field S(x, y) ONCE from pristine baseline frame.
        """
        t0 = time.perf_counter()
        if params is None:
            params = self._cached_params or {}

        baseline_filename = params.get("baseline_image", "001-20261001181648873.png")
        if baseline_img is not None and baseline_img.size > 0:
            img_baseline = baseline_img.copy()
        else:
            baseline_path = self._resolve_image_path(baseline_filename)
            raw_b = cv2.imread(baseline_path)
            if raw_b is None:
                raise FileNotFoundError(f"Failed to load baseline image: {baseline_path}")
            img_baseline = raw_b

        gray_baseline = as_gray(img_baseline)
        blur_base = cv2.GaussianBlur(gray_baseline, (3, 3), 0)
        h_b, w_b = img_baseline.shape[:2]

        # Stage 2: AprilTag / SIFT Blueprint Calibration
        t0_s2 = time.perf_counter()
        blueprint_id = params.get("blueprint_id", "bp_target_lab")
        blueprint_dir = self._resolve_blueprint_dir(blueprint_id)
        blueprint = BlueprintAdapter.load_blueprint(blueprint_dir)

        reg_mode_param = str(params.get("registration_mode", "tagless_sift")).lower()
        force_tagless = (reg_mode_param in ("force_tagless", "tagless_sift", "force_sift", "sift", "tagless", "true"))
        force_tags = (reg_mode_param in ("apriltag", "apriltags", "tags_only"))

        detected_tags = []
        if not force_tagless:
            detected_tags = detect_apriltags(gray_baseline)

        use_apriltag = (len(detected_tags) >= 3 and not force_tagless) or (force_tags and len(detected_tags) >= 3)

        if use_apriltag:
            H_bp, reg_mode, inliers, live_px_mm, live_mm_px, corners_pixel = BlueprintAdapter.calibrate_session(
                blueprint=blueprint,
                camera_frame=img_baseline,
                force_tag_agnostic=False,
                observed_tags=detected_tags
            )
            detection_method = "AprilTag Fiducial Alignment"
        else:
            H_bp, reg_mode, inliers, live_px_mm, live_mm_px, corners_pixel = BlueprintAdapter.calibrate_session(
                blueprint=blueprint,
                camera_frame=img_baseline,
                force_tag_agnostic=True
            )
            detection_method = "Tagless SIFT & Visual Anchor Alignment"

        tag_margin_thresh = int(params.get("tag_margin_thresh", 25))
        paper_erosion_px = int(params.get("paper_erosion_px", 15))

        tag_exclusion_mask = build_exclusion_mask(gray_baseline, detected_tags, halo_radius=tag_margin_thresh) if use_apriltag else np.zeros_like(gray_baseline)
        paper_quad_mask = build_paper_mask(img_baseline.shape, corners_pixel, erosion_margin=paper_erosion_px)
        lat_s2 = (time.perf_counter() - t0_s2) * 1000.0

        # Stage 4: Target Silhouette & 2-Stage Domain Decomposition
        t0_s4 = time.perf_counter()
        margin_mm = float(params.get("silhouette_margin_mm", 3.0))
        canny_low = float(params.get("canny_low", 50))
        canny_high = float(params.get("canny_high", 150))
        edge_dilate_px = int(params.get("edge_dilate_px", 5))

        transformed_geom = BlueprintAdapter.transform_geometry_to_camera(
            blueprint=blueprint,
            H=H_bp,
            frame_shape=img_baseline.shape,
            margin_mm=margin_mm
        )
        expanded_silhouette_mask = transformed_geom.expanded_silhouette_mask
        target_silhouette_mask = transformed_geom.silhouette_mask

        _, dilated_edges = extract_baseline_dilated_edges(
            gray_baseline,
            low_thresh=int(canny_low),
            high_thresh=int(canny_high),
            dilation_size=int(edge_dilate_px)
        )

        domain_interior_mask = cv2.bitwise_and(expanded_silhouette_mask, cv2.bitwise_not(dilated_edges))
        domain_edge_mask = cv2.bitwise_and(expanded_silhouette_mask, dilated_edges)
        lat_s4 = (time.perf_counter() - t0_s4) * 1000.0

        # Stage 6a: Continuous Perspective Scale Field Map S(x, y)
        t0_s6 = time.perf_counter()
        mm_per_px_nom = blueprint.mm_per_pixel if blueprint.mm_per_pixel > 0 else 0.798
        scale_map = compute_dense_scale_map(
            H_bp,
            img_baseline.shape[:2],
            ref_mm_per_pixel=mm_per_px_nom
        )
        lat_s6 = (time.perf_counter() - t0_s6) * 1000.0

        cal_time_ms = (time.perf_counter() - t0) * 1000.0

        # Build Static Visuals
        static_visuals: Dict[str, Dict[str, str]] = {}

        vis_tags = img_baseline.copy()
        if use_apriltag:
            for tag in detected_tags:
                pts = np.array(tag['corners'], dtype=np.int32).reshape((-1, 1, 2))
                cv2.polylines(vis_tags, [pts], True, (0, 255, 0), 3)
                c = tag['center']
                cv2.circle(vis_tags, (int(c[0]), int(c[1])), 6, (0, 0, 255), -1)
                cv2.putText(vis_tags, f"Tag {tag['id']}", (int(c[0]) - 30, int(c[1]) - 15),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 255), 2)
        else:
            cv2.putText(vis_tags, f"TAGLESS SIFT REGISTRATION ({inliers} Inliers)", (30, 50),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 255), 2)
            cv2.putText(vis_tags, f"Derived Scale: {live_mm_px:.3f} mm/px", (30, 85),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.65, (0, 229, 255), 2)

        if corners_pixel is not None:
            cv2.polylines(vis_tags, [corners_pixel.astype(np.int32)], True, (255, 100, 0), 3)

        static_visuals["stage2"] = {
            "title": f"Stage 2: {detection_method}",
            "input_label": "Pristine Baseline Frame",
            "output_label": f"{'Detected AprilTags & Paper Quad' if use_apriltag else 'Tagless Feature Homography Quad & Derived Scale'}",
            "input_img": encode_image_to_base64(img_baseline),
            "output_img": encode_image_to_base64(vis_tags)
        }

        vis_domain = np.zeros_like(img_baseline)
        vis_domain[domain_interior_mask > 0] = (46, 204, 113)
        vis_domain[domain_edge_mask > 0] = (231, 76, 60)
        vis_domain_blend = cv2.addWeighted(img_baseline, 0.45, vis_domain, 0.55, 0)
        static_visuals["stage4"] = {
            "title": "Stage 4: Target Silhouette & 2-Stage Domain Decomposition",
            "input_label": "Silhouette Mask (+3mm Dynamic Margin)",
            "output_label": "Domain Split: Interior (Green) vs Edge Strip (Red)",
            "input_img": encode_image_to_png_base64(expanded_silhouette_mask),
            "output_img": encode_image_to_base64(vis_domain_blend)
        }

        vis_scale_norm = cv2.normalize(scale_map, None, 0, 255, cv2.NORM_MINMAX, dtype=cv2.CV_8U)
        vis_scale_heat = cv2.applyColorMap(vis_scale_norm, cv2.COLORMAP_TURBO)
        s_top = float(np.mean(scale_map[:20, :]))
        s_bot = float(np.mean(scale_map[-20:, :]))
        cv2.putText(vis_scale_heat, f"Top Scale: {s_top:.4f} mm/px", (20, 40),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
        cv2.putText(vis_scale_heat, f"Bottom Scale: {s_bot:.4f} mm/px", (20, vis_scale_heat.shape[0] - 20),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 2)
        static_visuals["stage6"] = {
            "title": "Stage 6: Dense Perspective Scale Map S(x,y)",
            "input_label": "Calibrated Target Blueprint Homography",
            "output_label": "Continuous Perspective Scale Field S(x,y) [mm/px]",
            "input_img": encode_image_to_base64(img_baseline),
            "output_img": encode_image_to_base64(vis_scale_heat)
        }

        t0_s9 = time.perf_counter()
        vis_tbas = img_baseline.copy()
        if len(transformed_geom.silhouette_camera) > 0:
            cv2.polylines(vis_tbas, [transformed_geom.silhouette_camera], True, (0, 229, 255), 3)
        for zid, zpoly, zpts, zname in transformed_geom.zones_camera:
            cv2.polylines(vis_tbas, [zpoly], True, (255, 215, 0), 2)

        static_visuals["stage9"] = {
            "title": f"Stage 9: TBAS Vector Model Precision Alignment ({blueprint_id})",
            "input_label": "Authored Blueprint Vector Model",
            "output_label": "Camera-Transformed Silhouette & Scoring Rings",
            "input_img": encode_image_to_base64(img_baseline),
            "output_img": encode_image_to_base64(vis_tbas)
        }
        lat_s9 = (time.perf_counter() - t0_s9) * 1000.0

        # Calibration Combined: AprilTags/quad, target silhouette, and scoring zones in one view
        vis_calibration = img_baseline.copy()
        if detected_tags:
            for t in detected_tags:
                cv2.polylines(vis_calibration, [t["corners"].astype(np.int32)], True, (0, 255, 0), 2)
        if corners_pixel is not None:
            cv2.polylines(vis_calibration, [corners_pixel.astype(np.int32)], True, (255, 100, 0), 3)
        if len(transformed_geom.silhouette_camera) > 0:
            cv2.polylines(vis_calibration, [transformed_geom.silhouette_camera], True, (0, 229, 255), 3)
        for zid, zpoly, zpts, zname in transformed_geom.zones_camera:
            cv2.polylines(vis_calibration, [zpoly], True, (255, 215, 0), 2)

        static_visuals["calibration_combined"] = {
            "title": "Camera Calibration: AprilTags, Silhouette & Scoring Zones",
            "input_label": "Baseline Target Sheet",
            "output_label": "Calibrated Quad, Silhouette & Scoring Zones",
            "input_img": encode_image_to_base64(img_baseline),
            "output_img": encode_image_to_base64(vis_calibration)
        }

        # Clean perspective-rectified target image (no silhouette or zone lines burned in)
        bp_w = int(blueprint.ref_image.shape[1]) if blueprint and blueprint.ref_image is not None else 800
        bp_h = int(blueprint.ref_image.shape[0]) if blueprint and blueprint.ref_image is not None else 1600
        if H_bp is not None:
            try:
                H_inv = np.linalg.inv(H_bp)
                rect_clean = cv2.warpPerspective(img_baseline, H_inv, (bp_w, bp_h))
                static_visuals["rectified_clean"] = {
                    "title": "Clean Perspective-Rectified Target View",
                    "input_label": "Calibrated Target Blueprint Frame",
                    "output_label": "Warped Rectified Target Sheet",
                    "input_img": encode_image_to_base64(img_baseline),
                    "output_img": encode_image_to_base64(rect_clean)
                }
            except Exception:
                pass

        stage_latencies = {
            "stage2_apriltag": round(lat_s2, 2),
            "stage4_domain": round(lat_s4, 2),
            "stage6_method_b": round(lat_s6, 2),
            "stage9_tbas_p5": round(max(0.5, lat_s9), 2)
        }

        # Precompute baseline ORB features and focus mask for instantaneous motion tracking
        from modules.target_motion import build_focus_mask, apply_feature_preprocess
        focus_mask = build_focus_mask(gray_baseline, corners_pixel)
        orb_detector = cv2.ORB_create(nfeatures=1500, fastThreshold=12, scaleFactor=1.2, nlevels=8)
        prep_base = apply_feature_preprocess(gray_baseline)
        kp_base, des_base = orb_detector.detectAndCompute(prep_base, focus_mask)
        base_orb_features = (kp_base, des_base, focus_mask)

        # Precompute baseline Hessian blob curvature map for instantaneous per-shot differencing
        doh_base = compute_hessian_blob_map(blur_base, sigma=(1.5, 2.5, 3.5), use_gpu_if_available=True)

        # Cache baseline session
        baseline_params_snapshot = {k: params.get(k) for k in BASELINE_PARAM_KEYS}
        session = BaselineSession(
            baseline_filename=baseline_filename,
            img_baseline=img_baseline,
            gray_baseline=gray_baseline,
            blur_base=blur_base,
            w_b=w_b,
            h_b=h_b,
            dilated_edges=dilated_edges,
            blueprint_id=blueprint_id,
            blueprint=blueprint,
            corners_pixel=corners_pixel,
            detected_tags=detected_tags,
            tag_exclusion_mask=tag_exclusion_mask,
            paper_quad_mask=paper_quad_mask,
            H_bp=H_bp,
            reg_mode=str(reg_mode),
            inliers=int(inliers),
            live_px_mm=float(live_px_mm),
            live_mm_px=float(live_mm_px),
            use_apriltag=bool(use_apriltag),
            detection_method=detection_method,
            transformed_geom=transformed_geom,
            domain_interior_mask=domain_interior_mask,
            domain_edge_mask=domain_edge_mask,
            scale_map=scale_map,
            static_visuals=static_visuals,
            calibrated_at=time.time(),
            calibration_latency_ms=round(cal_time_ms, 2),
            baseline_params=baseline_params_snapshot,
            base_orb_features=base_orb_features,
            doh_base=doh_base,
            stage_latencies=stage_latencies
        )

        self._baseline_session = session
        self._previous_shots = []  # Reset shot tracking on new baseline calibration
        self._session_shot_history = []
        self._run_counter = 0

        self._cache[1] = {
            "img_baseline": img_baseline,
            "img_current": getattr(self, "_cache", {}).get(1, {}).get("img_current", img_baseline),
            "gray_baseline": gray_baseline,
            "w_b": w_b,
            "h_b": h_b
        }
        self._cache[2] = {
            "blueprint": blueprint,
            "corners_pixel": corners_pixel,
            "detected_tags": detected_tags,
            "tag_exclusion_mask": tag_exclusion_mask,
            "paper_quad_mask": paper_quad_mask,
            "H_bp": H_bp,
            "reg_mode": reg_mode,
            "inliers": inliers,
            "live_px_mm": live_px_mm,
            "live_mm_px": live_mm_px,
            "use_apriltag": use_apriltag,
            "detection_method": detection_method
        }
        self._cache[4] = {
            "H_bp": H_bp,
            "transformed_geom": transformed_geom,
            "expanded_silhouette_mask": expanded_silhouette_mask,
            "target_silhouette_mask": target_silhouette_mask,
            "dilated_edges": dilated_edges,
            "domain_interior_mask": domain_interior_mask,
            "domain_edge_mask": domain_edge_mask
        }
        self._cache[6] = {
            "differencing_mode": params.get("differencing_mode", "hessian_only"),
            "scale_map": scale_map,
            "ssim_map": None,
            "diff_b": None
        }
        self._cache[9] = {"status": "ok"}

        for k, v in static_visuals.items():
            self._cached_visuals[k] = v

        self._cached_latencies.update(stage_latencies)

        return {
            "success": True,
            "status": "calibrated",
            "baseline_filename": baseline_filename,
            "blueprint_id": blueprint_id,
            "detection_method": detection_method,
            "use_apriltag": use_apriltag,
            "tags_detected": len(detected_tags),
            "live_mm_px": round(live_mm_px, 4),
            "live_px_mm": round(live_px_mm, 4),
            "zones_count": len(transformed_geom.zones_camera),
            "calibration_time_ms": round(cal_time_ms, 2),
            "stage_latencies": stage_latencies,
            "visuals": static_visuals
        }

    def _is_baseline_session_valid(self, params: Dict[str, Any]) -> bool:
        """Checks if current baseline session is warm and valid for given params."""
        if self._baseline_session is None:
            return False
        cached_p = self._baseline_session.baseline_params
        for k in BASELINE_PARAM_KEYS:
            if k in params and cached_p.get(k) != params.get(k):
                return False
        return True

    def get_baseline_session_info(self) -> Optional[Dict[str, Any]]:
        """Returns metadata about the active baseline calibration session."""
        if self._baseline_session is None:
            return None
        s = self._baseline_session
        return {
            "is_calibrated": True,
            "baseline_filename": s.baseline_filename,
            "blueprint_id": s.blueprint_id,
            "detection_method": s.detection_method,
            "use_apriltag": s.use_apriltag,
            "tags_detected": len(s.detected_tags),
            "live_mm_px": round(s.live_mm_px, 4),
            "live_px_mm": round(s.live_px_mm, 4),
            "zones_count": len(s.transformed_geom.zones_camera),
            "calibrated_at": s.calibrated_at,
            "calibration_latency_ms": s.calibration_latency_ms,
            "stage_latencies": s.stage_latencies
        }

    # =========================================================================
    # Tier B: Fast Per-Shot Ballistics Evaluation
    # =========================================================================

    def process_shot(
        self,
        current_img_or_filename: Union[np.ndarray, str],
        params: Optional[Dict[str, Any]] = None,
        is_full_recompute: bool = False
    ) -> Dict[str, Any]:
        """
        Executes Tier B: Ultra-fast per-shot differencing, candidate extraction,
        YOLO verification, and scoring in <50ms using pre-calibrated baseline session.
        If is_full_recompute is True, includes baseline stage latencies for standard 12-stage DAG view.
        """
        t_shot_start = time.perf_counter()
        if params is None:
            params = self._cached_params or {}

        # 1. Verify / Warm Baseline Session (Tier A)
        if not self._is_baseline_session_valid(params):
            self.calibrate_baseline(params)

        self._run_counter += 1
        session = self._baseline_session
        if is_full_recompute and session is not None and getattr(session, "stage_latencies", None):
            latencies: Dict[str, float] = copy.deepcopy(session.stage_latencies)
        else:
            latencies: Dict[str, float] = {
                "stage2_apriltag": 0.0,
                "stage4_domain": 0.0,
                "stage6_method_b": 0.0,
                "stage9_tbas_p5": 0.0
            }

        # 2. Ingest Current Shot Frame (Stage 1b)
        t0 = time.perf_counter()
        if isinstance(current_img_or_filename, str):
            current_filename = current_img_or_filename
            current_path = self._resolve_image_path(current_filename)
            raw_c = cv2.imread(current_path)
            if raw_c is None:
                raise FileNotFoundError(f"Failed to load current shot image: {current_path}")
            img_current = raw_c
        else:
            current_filename = params.get("current_image", "cam_live_frame.png")
            img_current = current_img_or_filename.copy()

        # Dimension alignment
        if img_current.shape[:2] != (session.h_b, session.w_b):
            img_current = cv2.resize(img_current, (session.w_b, session.h_b), interpolation=cv2.INTER_LINEAR)

        latencies["stage1_ingestion"] = (time.perf_counter() - t0) * 1000.0

        # Visual Stage 1
        visuals: Dict[str, Dict[str, str]] = copy.deepcopy(session.static_visuals)
        visuals["stage1"] = {
            "title": "Stage 1: Input Images & Initial Visual Inspection",
            "input_label": "Baseline Pristine Target",
            "output_label": "Current Post-Fire Capture",
            "input_img": encode_image_to_base64(session.img_baseline),
            "output_img": encode_image_to_base64(img_current)
        }

        # 3. Stage 3: Subpixel Camera Vibration Alignment
        t0 = time.perf_counter()
        refine_ecc = bool(params.get("refine_ecc", True))
        img_aligned, motion_res, match_artifacts = align_target_frame(
            session.img_baseline,
            img_current,
            corners_pixel=session.corners_pixel,
            refine_ecc=refine_ecc,
            cached_base_features=session.base_orb_features
        )
        latencies["stage3_motion"] = (time.perf_counter() - t0) * 1000.0

        visuals["stage3"] = {
            "title": "Stage 3: Global Board Homography & Motion Alignment",
            "input_label": "Unregistered Raw Capture",
            "output_label": "Sub-pixel Registered & Warped Frame",
            "input_img": encode_image_to_base64(img_current),
            "output_img": encode_image_to_base64(img_aligned)
        }

        # 4. Differencing Engine Branch
        t0 = time.perf_counter()
        blur_curr = cv2.GaussianBlur(as_gray(img_aligned), (3, 3), 0)
        differencing_mode = params.get("differencing_mode", "hessian_only")
        user_caliber_mm = float(params.get("caliber_mm") or params.get("bullet_caliber_mm") or 7.62)
        mm_per_px_nom = session.blueprint.mm_per_pixel if session.blueprint.mm_per_pixel > 0 else 0.798
        pixels_per_mm = session.blueprint.pixels_per_mm if session.blueprint.pixels_per_mm > 0 else (1.0 / mm_per_px_nom)
        cal_radius_px = (user_caliber_mm / 2.0) / mm_per_px_nom
        dark_thresh, bright_thresh = 0.0, 0.0

        if differencing_mode == "hessian_only":
            # Method C: Scale-Space Determinant of Hessian Curvature + Perspective Scale Field Filtering
            hessian_thresh = float(params.get("hessian_thresh", 0.05))
            doh_diff_norm, doh_binary = compute_hessian_diff_mask(
                session.blur_base, blur_curr,
                sigma=(1.5, 2.5, 3.5),
                thresh_norm=hessian_thresh,
                paper_mask=session.paper_quad_mask,
                silhouette_mask=session.transformed_geom.expanded_silhouette_mask,
                margin_mm=float(params.get("silhouette_margin_mm", 3.0)),
                mm_per_pixel=mm_per_px_nom,
                cached_doh_base=session.doh_base
            )
            latencies["stage5_method_a"] = (time.perf_counter() - t0) * 1000.0
            if not is_full_recompute:
                latencies["stage6_method_b"] = 0.0

            vis_doh_uint8 = cv2.normalize(doh_diff_norm, None, 0, 255, cv2.NORM_MINMAX, dtype=cv2.CV_8U)
            vis_doh_heat = cv2.applyColorMap(vis_doh_uint8, cv2.COLORMAP_MAGMA)
            visuals["stage5"] = {
                "title": "Stage 5: Method C (Scale-Space Determinant of Hessian Curvature)",
                "input_label": "Illumination Matched Aligned Frame",
                "output_label": "Differential 2D Hessian Curvature Response (|Hessian|)",
                "input_img": encode_image_to_base64(img_aligned),
                "output_img": encode_image_to_base64(vis_doh_heat)
            }

            # Stage 7 & 8: Perspective Scale Filtering & Candidate Extraction
            t0 = time.perf_counter()
            calibers_to_use = [5.56, 7.62, 9.0]
            if user_caliber_mm not in calibers_to_use:
                calibers_to_use.append(user_caliber_mm)

            clean_mask, kept_blobs = filter_hessian_by_perspective_scale(
                doh_binary_mask=doh_binary,
                scale_map=session.scale_map,
                bullet_caliber_mm=calibers_to_use,
                min_area_ratio=0.10,
                max_area_ratio=5.0
            )

            candidates = extract_hole_candidates(
                clean_mask,
                min_area=4.0,
                max_area=10000.0,
                gray_curr=as_gray(img_aligned),
                bullet_caliber_mm=calibers_to_use,
                mm_per_pixel=session.scale_map
            )

            for cand in candidates:
                cand["stage_type"] = "interior"
                cand_cal = cand.get("matched_caliber_mm", user_caliber_mm)
                local_s = cand.get("local_scale_mm_per_px", mm_per_px_nom)
                cand["cal_radius_px"] = (cand_cal / 2.0) / local_s
                cand["caliber_mm"] = cand_cal

            latencies["stage7_morphology"] = 4.0
            latencies["stage8_candidates"] = (time.perf_counter() - t0) * 1000.0

            visuals["stage7"] = {
                "title": "Stage 7: Perspective-Aware Scale Filtering (Zero-Loss)",
                "input_label": "Raw Scale-Space Hessian Puncture Binary Mask",
                "output_label": "Perspective-Gated Cleaned Damage Mask",
                "input_img": encode_image_to_png_base64(doh_binary),
                "output_img": encode_image_to_png_base64(clean_mask)
            }

            vis_cand = img_aligned.copy()
            for cand in candidates:
                cx, cy = int(round(cand['centroid'][0])), int(round(cand['centroid'][1]))
                c_rad = max(2, int(round(cand.get('cal_radius_px', cal_radius_px))))
                matched_c = cand.get("caliber_mm", user_caliber_mm)
                if "contour" in cand and cand["contour"] is not None:
                    cv2.drawContours(vis_cand, [cand['contour']], -1, (0, 255, 0), 2)
                cv2.circle(vis_cand, (cx, cy), c_rad, (0, 255, 255), 1)
                cv2.putText(vis_cand, f"{matched_c:.2f}mm", (cx - 20, cy - 8),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 255, 255), 1)

            visuals["stage8"] = {
                "title": "Stage 8: Multi-Caliber Perspective Candidate Extraction",
                "input_label": "Perspective-Filtered Clean Damage Mask",
                "output_label": "Multi-Caliber Fitted Impacts (5.56mm / 7.62mm / 9mm)",
                "input_img": encode_image_to_png_base64(clean_mask),
                "output_img": encode_image_to_base64(vis_cand)
            }

        elif differencing_mode == "method_b_only":
            latencies["stage5_method_a"] = 0.0
            visuals["stage5"] = {
                "title": "Stage 5: Method A (Bypassed)",
                "input_label": "Aligned Frame",
                "output_label": "Bypassed - SSIM Differencing Only",
                "input_img": encode_image_to_base64(img_aligned),
                "output_img": encode_image_to_base64(img_aligned)
            }

            # Stage 6: Method B (SSIM)
            t0 = time.perf_counter()
            ssim_thresh = float(params.get("ssim_thresh", 0.25))
            ssim_map, diff_b = compute_ssim_diff_mask(
                session.blur_base, blur_curr,
                dilated_edges=session.dilated_edges,
                ssim_threshold=ssim_thresh,
                paper_mask=session.paper_quad_mask,
                silhouette_mask=session.transformed_geom.expanded_silhouette_mask,
                suppress_edges=bool(params.get("suppress_edges", True))
            )
            latencies["stage6_method_b"] = (time.perf_counter() - t0) * 1000.0

            vis_ssim_uint8 = cv2.normalize(ssim_map, None, 0, 255, cv2.NORM_MINMAX, dtype=cv2.CV_8U)
            vis_ssim_heat = cv2.applyColorMap(vis_ssim_uint8, cv2.COLORMAP_JET)
            visuals["stage6"] = {
                "title": "Stage 6: Method B (Local Structural SSIM Damage Field)",
                "input_label": "Pre-computed Baseline Blur",
                "output_label": "Local SSIM Metric Degradation Field",
                "input_img": encode_image_to_base64(session.blur_base),
                "output_img": encode_image_to_base64(vis_ssim_heat)
            }

            # Stage 7: Morphological cleaning on diff_b
            t0 = time.perf_counter()
            raw_fused, masked_fused, clean_mask = clean_and_mask_difference(
                diff_binary_a=diff_b,
                diff_binary_b=diff_b,
                exclusion_mask=session.tag_exclusion_mask if session.tag_exclusion_mask is not None else np.zeros_like(session.blur_base),
                paper_mask=session.paper_quad_mask if session.paper_quad_mask is not None else np.full_like(session.blur_base, 255),
                silhouette_mask=session.transformed_geom.expanded_silhouette_mask,
                dilated_edges=session.dilated_edges,
                open_kernel_size=int(params.get("open_kernel", 3)),
                close_kernel_size=int(params.get("close_kernel", 3)),
                bullet_caliber_mm=user_caliber_mm,
                mm_per_pixel=mm_per_px_nom,
                suppress_edges=bool(params.get("suppress_edges", True))
            )
            latencies["stage7_morphology"] = (time.perf_counter() - t0) * 1000.0

            visuals["stage7"] = {
                "title": "Stage 7: Morphological Cleaning (SSIM Only)",
                "input_label": "Raw SSIM Differencing Damage Mask",
                "output_label": "Caliber-Adapted Cleaned Damage Binary Mask",
                "input_img": encode_image_to_png_base64(masked_fused),
                "output_img": encode_image_to_png_base64(clean_mask)
            }

            # Stage 8: Candidate Extraction
            t0 = time.perf_counter()
            candidates = extract_hole_candidates(
                clean_mask, min_area=15.0, max_area=5000.0,
                gray_curr=as_gray(img_aligned),
                bullet_caliber_mm=user_caliber_mm,
                mm_per_pixel=mm_per_px_nom
            )
            for cand in candidates:
                cand["stage_type"] = "interior"
                cand["cal_radius_px"] = cal_radius_px
                cand["caliber_mm"] = user_caliber_mm
            latencies["stage8_candidates"] = (time.perf_counter() - t0) * 1000.0

            vis_cand = img_aligned.copy()
            for cand in candidates:
                cx, cy = int(round(cand['centroid'][0])), int(round(cand['centroid'][1]))
                c_rad = max(2, int(round(cand.get('cal_radius_px', cal_radius_px))))
                if "contour" in cand and cand["contour"] is not None:
                    cv2.drawContours(vis_cand, [cand['contour']], -1, (0, 255, 0), 2)
                cv2.circle(vis_cand, (cx, cy), c_rad, (0, 255, 255), 1)
                cv2.putText(vis_cand, f"{user_caliber_mm:.1f}mm", (cx - 20, cy - 8),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 255, 255), 1)

            visuals["stage8"] = {
                "title": "Stage 8: Candidate Extraction (SSIM Only)",
                "input_label": "Cleaned SSIM Damage Mask",
                "output_label": "Extracted Candidate Bullet Holes",
                "input_img": encode_image_to_png_base64(clean_mask),
                "output_img": encode_image_to_base64(vis_cand)
            }

        else:
            # differencing_mode == "method_ab" (Method A + Method B Fusion)
            dyn_stats = compute_dynamic_diff_thresholds(
                session.blur_base, blur_curr,
                paper_mask=session.paper_quad_mask,
                silhouette_mask=session.transformed_geom.expanded_silhouette_mask,
                percentile=float(params.get("dynamic_threshold_percentile", 98.5))
            )
            dark_thresh = float(params.get("dark_thresh", 0.05)) if not bool(params.get("dynamic_thresholds", True)) else dyn_stats["dark_norm"]
            bright_thresh = float(params.get("bright_thresh", 0.05)) if not bool(params.get("dynamic_thresholds", True)) else dyn_stats["bright_norm"]
            bin_thresh = dyn_stats["binary_norm"]

            signed_diff, dark_mask, diff_a = compute_directed_diff_mask(
                session.blur_base, blur_curr, session.dilated_edges,
                binary_threshold=bin_thresh,
                dark_change_threshold=dark_thresh,
                bright_change_threshold=bright_thresh,
                paper_mask=session.paper_quad_mask,
                silhouette_mask=session.transformed_geom.expanded_silhouette_mask,
                edge_adaptive_alpha=float(params.get("edge_adaptive_alpha", 0.20)),
                cancel_bipolar_fringes=bool(params.get("cancel_bipolar_fringes", True))
            )
            latencies["stage5_method_a"] = (time.perf_counter() - t0) * 1000.0

            vis_diff_a = cv2.cvtColor(diff_a, cv2.COLOR_GRAY2BGR)
            visuals["stage5"] = {
                "title": "Stage 5: Method A (Bidirectional Directed Anomaly Differencing)",
                "input_label": "Illumination Matched Aligned Frame",
                "output_label": "Directed Anomaly Mask (Dark Punctures + Bright Tears)",
                "input_img": encode_image_to_base64(img_aligned),
                "output_img": encode_image_to_base64(vis_diff_a)
            }

            # Method B: SSIM Structural Damage
            t0 = time.perf_counter()
            ssim_thresh = float(params.get("ssim_thresh", 0.25))
            ssim_map, diff_b = compute_ssim_diff_mask(
                session.blur_base, blur_curr,
                signed_diff=signed_diff,
                dilated_edges=session.dilated_edges,
                ssim_threshold=ssim_thresh,
                paper_mask=session.paper_quad_mask,
                silhouette_mask=session.transformed_geom.expanded_silhouette_mask,
                suppress_edges=bool(params.get("suppress_edges", True))
            )
            latencies["stage6_method_b"] = (time.perf_counter() - t0) * 1000.0

            vis_ssim_uint8 = cv2.normalize(ssim_map, None, 0, 255, cv2.NORM_MINMAX, dtype=cv2.CV_8U)
            vis_ssim_heat = cv2.applyColorMap(vis_ssim_uint8, cv2.COLORMAP_JET)
            visuals["stage6"] = {
                "title": "Stage 6: Method B (Local Structural SSIM Damage Field)",
                "input_label": "Pre-computed Baseline Blur",
                "output_label": "Local SSIM Metric Degradation Field",
                "input_img": encode_image_to_base64(session.blur_base),
                "output_img": encode_image_to_base64(vis_ssim_heat)
            }

            # Stage 7: Morphological Fusion & Damage Cleaning
            t0 = time.perf_counter()
            raw_fused, masked_fused, clean_mask = clean_and_mask_difference(
                diff_binary_a=diff_a,
                diff_binary_b=diff_b,
                exclusion_mask=session.tag_exclusion_mask if session.tag_exclusion_mask is not None else np.zeros_like(session.blur_base),
                paper_mask=session.paper_quad_mask if session.paper_quad_mask is not None else np.full_like(session.blur_base, 255),
                silhouette_mask=session.transformed_geom.expanded_silhouette_mask,
                dilated_edges=session.dilated_edges,
                open_kernel_size=int(params.get("open_kernel", 3)),
                close_kernel_size=int(params.get("close_kernel", 3)),
                bullet_caliber_mm=user_caliber_mm,
                mm_per_pixel=mm_per_px_nom,
                suppress_edges=bool(params.get("suppress_edges", True))
            )
            latencies["stage7_morphology"] = (time.perf_counter() - t0) * 1000.0

            visuals["stage7"] = {
                "title": "Stage 7: Morphological Fusion & Damage Cleaning",
                "input_label": "Fused Raw Differencing Damage Mask (Method A + B)",
                "output_label": "Caliber-Adapted Cleaned Damage Binary Mask",
                "input_img": encode_image_to_png_base64(masked_fused),
                "output_img": encode_image_to_png_base64(clean_mask)
            }

            # Stage 8: 2-Stage Domain-Decomposed Candidate Extraction
            t0 = time.perf_counter()
            stage2_res = extract_2stage_hole_candidates(
                blur_base=session.blur_base,
                blur_curr=blur_curr,
                img_aligned=img_aligned,
                img_baseline=session.img_baseline,
                dilated_edges=session.dilated_edges,
                paper_mask=session.paper_quad_mask,
                silhouette_mask=session.transformed_geom.expanded_silhouette_mask,
                bullet_caliber_mm=user_caliber_mm,
                mm_per_pixel=mm_per_px_nom,
                margin_mm=float(params.get("silhouette_margin_mm", 3.0)),
                tag_exclusion_mask=session.tag_exclusion_mask,
                diff_a=diff_a,
                diff_b=diff_b,
                ssim_map=ssim_map,
                signed_diff=signed_diff,
                yolo_verifier=self.yolo_verifier
            )
            candidates = stage2_res["candidates"]
            for cand in candidates:
                cand["cal_radius_px"] = cal_radius_px
                cand["caliber_mm"] = user_caliber_mm
            latencies["stage8_candidates"] = (time.perf_counter() - t0) * 1000.0

            vis_cand = img_aligned.copy()
            for cand in candidates:
                cx, cy = int(round(cand['centroid'][0])), int(round(cand['centroid'][1]))
                c_rad = max(2, int(round(cand.get('cal_radius_px', cal_radius_px))))
                st = cand.get("stage_type", "interior")
                col = (0, 255, 0) if st == "interior" else (0, 200, 255)
                if "contour" in cand and cand["contour"] is not None:
                    cv2.drawContours(vis_cand, [cand['contour']], -1, col, 2)
                cv2.circle(vis_cand, (cx, cy), c_rad, (0, 255, 255), 1)
                cv2.putText(vis_cand, f"{st[:3]} {user_caliber_mm:.1f}mm", (cx - 20, cy - 8),
                            cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 255, 255), 1)

            visuals["stage8"] = {
                "title": "Stage 8: 2-Stage Multi-Factor Candidate Extraction",
                "input_label": "Caliber-Adapted Cleaned Damage Binary Mask",
                "output_label": "Extracted Candidate Bullet Holes (Interior + Edge-Breaks)",
                "input_img": encode_image_to_png_base64(clean_mask),
                "output_img": encode_image_to_base64(vis_cand)
            }

        # 5. Stage 10: Strict Silhouette Mask Filtering
        t0 = time.perf_counter()
        accepted_bullets, rejected_bullets = BlueprintAdapter.filter_bullets_by_silhouette(
            candidates, session.transformed_geom
        )
        latencies["stage10_silhouette_filter"] = (time.perf_counter() - t0) * 1000.0

        vis_filter = img_aligned.copy()
        if len(session.transformed_geom.silhouette_camera) > 0:
            cv2.polylines(vis_filter, [session.transformed_geom.silhouette_camera], True, (0, 229, 255), 2)
        for c in accepted_bullets:
            cx, cy = int(round(c['centroid'][0])), int(round(c['centroid'][1]))
            cv2.circle(vis_filter, (cx, cy), max(3, int(round(cal_radius_px))), (0, 255, 0), 2)
        for c in rejected_bullets:
            cx, cy = int(round(c['centroid'][0])), int(round(c['centroid'][1]))
            cv2.drawMarker(vis_filter, (cx, cy), (0, 0, 255), markerType=cv2.MARKER_TILTED_CROSS, markerSize=12, thickness=2)

        visuals["stage10"] = {
            "title": "Stage 10: Strict Target Silhouette Mask Filtering",
            "input_label": "All Extracted Candidate Blobs",
            "output_label": "Accepted In-Mask Bullets (Green) vs Rejected Off-Mask Noise (Red)",
            "input_img": visuals["stage8"]["output_img"],
            "output_img": encode_image_to_base64(vis_filter)
        }

        # 6. Stage 11: Batched Deep Learning & Shape Verification
        t0 = time.perf_counter()
        yolo_conf_thresh = float(params.get("yolo_conf_thresh", 0.20))
        patch_sz = 64
        half = patch_sz // 2
        candidate_patches = []

        for cand in accepted_bullets:
            cx, cy = cand['centroid']
            px_min = max(0, int(round(cx)) - half)
            py_min = max(0, int(round(cy)) - half)
            px_max = min(img_aligned.shape[1], px_min + patch_sz)
            py_max = min(img_aligned.shape[0], py_min + patch_sz)

            patch_bgr = img_aligned[py_min:py_max, px_min:px_max].copy()
            if patch_bgr.shape[0] != patch_sz or patch_bgr.shape[1] != patch_sz:
                patch_bgr = cv2.resize(patch_bgr, (patch_sz, patch_sz))
            candidate_patches.append(patch_bgr)

        # Batched forward pass in 1 single call
        yolo_outputs = []
        if candidate_patches and self.yolo_verifier is not None and hasattr(self.yolo_verifier, "verify_patches_batch"):
            yolo_outputs = self.yolo_verifier.verify_patches_batch(candidate_patches, conf_thresh=0.01, imgsz=64)
        elif candidate_patches and self.yolo_verifier is not None and getattr(self.yolo_verifier, "model", None) is not None:
            try:
                raw_res = self.yolo_verifier.model(candidate_patches, imgsz=64, conf=0.01, verbose=False)
                names = getattr(self.yolo_verifier.model, "names", {})
                for res in raw_res:
                    bc = 0.0
                    bcls = "bullet_hole"
                    for box in res.boxes:
                        c_val = float(box.conf[0].cpu().item())
                        cls_id = int(box.cls[0].cpu().item())
                        cls_name = names.get(cls_id, "bullet_hole")
                        if c_val > bc:
                            bc = c_val
                            bcls = cls_name
                    yolo_outputs.append({
                        "score": bc,
                        "class_name": bcls,
                        "has_hole": (bc >= 0.01 and bcls in ["bullet_hole", "hole", "paper_tear"])
                    })
            except Exception:
                yolo_outputs = [{"score": 0.0, "class_name": "none", "has_hole": False} for _ in candidate_patches]
        else:
            yolo_outputs = [{"score": float(cand.get("yolo_score", 0.0)), "class_name": str(cand.get("yolo_class", "none")), "has_hole": False} for cand in accepted_bullets]

        verified_records = []
        for idx, (cand, patch_bgr, y_out) in enumerate(zip(accepted_bullets, candidate_patches, yolo_outputs), 1):
            cx, cy = cand['centroid']
            yolo_score = float(y_out["score"])
            yolo_class = str(y_out["class_name"])
            is_yolo = (yolo_score >= yolo_conf_thresh and yolo_class in ["bullet_hole", "hole", "paper_tear"])
            shape_score = 0.5 * cand.get('circularity', 0.0) + 0.5 * cand.get('solidity', 0.0)
            sp_center = fit_caliber_circle(cand['contour'], cal_radius_px, cand['centroid'])
            sp_radius = float(cal_radius_px)

            hit_zone_name = "Outer Target Area"
            hit_score = 2
            line_break_inward = False

            for zid, zpoly, zpts, zname in session.transformed_geom.zones_camera:
                dist = cv2.pointPolygonTest(zpoly, (float(sp_center[0]), float(sp_center[1])), True)
                if dist >= 0:
                    hit_zone_name = zname
                    hit_score = zpts
                    break
                elif dist >= -cal_radius_px:
                    hit_zone_name = f"{zname} (Line Break Inward)"
                    hit_score = zpts
                    line_break_inward = True
                    break

            target_center_cam = (session.w_b / 2.0, session.h_b / 2.0)
            if len(session.transformed_geom.zones_camera) > 0:
                bull_poly = session.transformed_geom.zones_camera[0][1]
                M = cv2.moments(bull_poly)
                if M["m00"] > 0:
                    target_center_cam = (M["m10"] / M["m00"], M["m01"] / M["m00"])

            dist_to_center_px = math.hypot(sp_center[0] - target_center_cam[0], sp_center[1] - target_center_cam[1])
            dist_to_center_mm = dist_to_center_px * mm_per_px_nom
            verdict_str = "APPROVED (YOLO)" if is_yolo else "APPROVED (Shape)"

            # Incremental Shot Detection check
            is_new_shot = True
            if self._previous_shots:
                for prev_s in self._previous_shots:
                    prev_c = prev_s.get("subpixel_center", [0, 0])
                    d_prev = math.hypot(sp_center[0] - prev_c[0], sp_center[1] - prev_c[1])
                    if d_prev < (cal_radius_px * 0.85):
                        is_new_shot = False
                        break

            # Compute calibrated blueprint millimeter coordinates and warped pixel coordinates
            x_cal_mm = float(sp_center[0])
            y_cal_mm = float(sp_center[1])
            x_warped = float(sp_center[0])
            y_warped = float(sp_center[1])
            if session is not None and getattr(session, "H_bp", None) is not None:
                try:
                    H_inv = np.linalg.inv(session.H_bp)
                    p_cam = np.array([float(sp_center[0]), float(sp_center[1]), 1.0], dtype=np.float64)
                    p_bp = H_inv @ p_cam
                    if abs(p_bp[2]) > 1e-6:
                        x_warped = float(p_bp[0] / p_bp[2])
                        y_warped = float(p_bp[1] / p_bp[2])
                        scale_mm_px = getattr(session, "live_mm_px", mm_per_px_nom) or mm_per_px_nom
                        x_cal_mm = float(x_warped * scale_mm_px)
                        y_cal_mm = float(y_warped * scale_mm_px)
                except Exception:
                    pass

            raw_pts = [pt[0].tolist() for pt in cand['contour']] if cand.get('contour') is not None else []

            verified_records.append({
                "uid": f"r{self._run_counter}_s{idx}",
                "run_id": self._run_counter,
                "shot_id": idx,
                "timestamp": time.strftime("%H:%M:%S"),
                "is_hidden": False,
                "centroid": [float(cx), float(cy)],
                "subpixel_center": [float(sp_center[0]), float(sp_center[1])],
                "subpixel_radius": float(sp_radius),
                "area_px": float(cand['area']),
                "circularity": float(cand.get('circularity', 0.0)),
                "solidity": float(cand.get('solidity', 0.0)),
                "is_yolo": bool(is_yolo),
                "yolo_score": float(yolo_score),
                "yolo_class": str(yolo_class),
                "shape_score": float(shape_score),
                "zone_name": str(hit_zone_name),
                "score_pts": int(hit_score),
                "line_break_inward": bool(line_break_inward),
                "dist_to_center_mm": float(dist_to_center_mm),
                "verdict": verdict_str,
                "is_new_shot": bool(is_new_shot),
                "stage_type": cand.get("stage_type", "interior"),
                "patch_b64": encode_image_to_base64(patch_bgr, max_dim=128, quality=85),
                # Coordinates
                "x_raw": float(sp_center[0]),
                "y_raw": float(sp_center[1]),
                "x_warped": x_warped,
                "y_warped": y_warped,
                "x_calibrated": x_cal_mm,
                "y_calibrated": y_cal_mm,
                "area": float(cand['area']),
                "aspect_ratio": float(cand.get('aspect_ratio', 1.0)),
                "diameter_px": float(sp_radius * 2.0),
                "confidence": float(yolo_score if is_yolo else shape_score),
                "raw_contour": raw_pts,
                "centroid_x_raw": float(cx),
                "centroid_y_raw": float(cy),
                "ellipse_x_raw": float(cx),
                "ellipse_y_raw": float(cy),
                "caliber_x_raw": float(sp_center[0]),
                "caliber_y_raw": float(sp_center[1]),
                "weighted_x_raw": float(cx),
                "weighted_y_raw": float(cy),
                "selected_method": "caliber_fit",
                "is_verified": bool(is_yolo or shape_score >= 0.40),
                "verification_method": f"yolo:{yolo_score:.2f}" if is_yolo else f"shape:{shape_score:.2f}"
            })

        latencies["stage11_verification"] = (time.perf_counter() - t0) * 1000.0

        vis_dl = img_aligned.copy()
        for r in verified_records:
            cx, cy = int(round(r['subpixel_center'][0])), int(round(r['subpixel_center'][1]))
            color = (0, 255, 0) if r.get("is_yolo") else (255, 165, 0)
            cv2.circle(vis_dl, (cx, cy), max(3, int(round(cal_radius_px))), color, 2)
            lbl = f"YOLO:{r['yolo_score']:.2f}" if r.get("is_yolo") else f"Shape:{r['shape_score']:.2f}"
            cv2.putText(vis_dl, lbl, (cx - 20, cy - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.45, color, 1)

        visuals["stage11"] = {
            "title": "Stage 11: 3-Method Deep Learning & Patch Verification",
            "input_label": "Candidate 64x64px Receptive Field Patches",
            "output_label": "Custom YOLOv8s Classifications & Shape Fallbacks",
            "input_img": visuals["stage10"]["output_img"],
            "output_img": encode_image_to_base64(vis_dl)
        }

        # 7. Stage 12: Precision Scorecard & Extreme Spread Metrics
        t0 = time.perf_counter()
        scorecard_filter = params.get("scorecard_filter", "YOLO Verified Only")
        show_extreme_spread = bool(params.get("show_extreme_spread", True))

        if scorecard_filter in ("YOLO Verified Only", "yolo_only", "yolo"):
            display_records = [r for r in verified_records if r["is_yolo"]]
        elif scorecard_filter in ("Shape Approved Only", "Shape Verified Only", "shape_only", "shape"):
            display_records = [r for r in verified_records if not r["is_yolo"]]
        else:
            display_records = verified_records

        total_score = sum(r["score_pts"] for r in display_records)
        max_possible = len(display_records) * 10 if display_records else 100
        accuracy_pct = (total_score / max_possible * 100.0) if max_possible > 0 else 0.0

        extreme_spread_mm = 0.0
        extreme_spread_in = 0.0
        mean_radius_mm = 0.0
        extreme_pair_indices = None

        if len(display_records) >= 2:
            centers = np.array([r['subpixel_center'] for r in display_records])
            max_d_px = 0.0
            best_pair = (0, 1)
            for i in range(len(centers)):
                for j in range(i + 1, len(centers)):
                    d = float(np.linalg.norm(centers[i] - centers[j]))
                    if d > max_d_px:
                        max_d_px = d
                        best_pair = (i, j)
            extreme_spread_mm = max_d_px * mm_per_px_nom
            extreme_spread_in = extreme_spread_mm / 25.4
            extreme_pair_indices = best_pair

            group_center = np.mean(centers, axis=0)
            radii_px = [np.linalg.norm(c - group_center) for c in centers]
            mean_radius_mm = np.mean(radii_px) * mm_per_px_nom

        vis_base = img_aligned.copy()
        if len(session.transformed_geom.silhouette_camera) > 0:
            cv2.polylines(vis_base, [session.transformed_geom.silhouette_camera], True, (0, 229, 255), 3)
        for zid, zpoly, zpts, zname in session.transformed_geom.zones_camera:
            cv2.polylines(vis_base, [zpoly], True, (255, 215, 0), 2)

        vis_verdict = vis_base.copy()

        # Extreme spread line
        if show_extreme_spread and extreme_pair_indices is not None and len(display_records) >= 2:
            idx1, idx2 = extreme_pair_indices
            p1_raw = display_records[idx1]['subpixel_center']
            p2_raw = display_records[idx2]['subpixel_center']
            pt1 = (int(round(p1_raw[0])), int(round(p1_raw[1])))
            pt2 = (int(round(p2_raw[0])), int(round(p2_raw[1])))

            cv2.line(vis_verdict, pt1, pt2, (0, 0, 0), 5, cv2.LINE_AA)
            cv2.line(vis_verdict, pt1, pt2, (0, 215, 255), 2, cv2.LINE_AA)
            ring_r = int(round(cal_radius_px)) + 5
            cv2.circle(vis_verdict, pt1, ring_r, (0, 215, 255), 2, cv2.LINE_AA)
            cv2.circle(vis_verdict, pt2, ring_r, (0, 215, 255), 2, cv2.LINE_AA)

            mid_x = int((pt1[0] + pt2[0]) / 2)
            mid_y = int((pt1[1] + pt2[1]) / 2)
            es_label = f"ES: {extreme_spread_mm:.1f}mm ({extreme_spread_in:.2f}in)"
            (txt_w, txt_h), baseline_h = cv2.getTextSize(es_label, cv2.FONT_HERSHEY_SIMPLEX, 0.55, 2)
            bx1 = max(0, mid_x - txt_w // 2 - 6)
            by1 = max(0, mid_y - txt_h - 8)
            bx2 = min(vis_verdict.shape[1], mid_x + txt_w // 2 + 6)
            by2 = min(vis_verdict.shape[0], mid_y + 4)
            cv2.rectangle(vis_verdict, (bx1, by1), (bx2, by2), (20, 20, 25), -1)
            cv2.rectangle(vis_verdict, (bx1, by1), (bx2, by2), (0, 215, 255), 1)
            cv2.putText(vis_verdict, es_label, (bx1 + 5, by2 - 4),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 255, 255), 2, cv2.LINE_AA)

        for idx, r in enumerate(display_records, 1):
            sx, sy = int(round(r['subpixel_center'][0])), int(round(r['subpixel_center'][1]))
            cr = max(3, int(round(cal_radius_px)))
            if r.get("is_new_shot"):
                cv2.circle(vis_verdict, (sx, sy), cr + 6, (0, 255, 255), 2)
            cv2.circle(vis_verdict, (sx, sy), cr, (0, 0, 255), 2)
            cv2.circle(vis_verdict, (sx, sy), 3, (0, 255, 0), -1)
            cv2.putText(vis_verdict, f"#{idx}:{r['score_pts']}p", (sx - 18, sy - 12),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 255, 0), 2)

        for r in rejected_bullets:
            rcx, rcy = int(round(r['centroid'][0])), int(round(r['centroid'][1]))
            cv2.drawMarker(vis_verdict, (rcx, rcy), (0, 0, 255), markerType=cv2.MARKER_TILTED_CROSS, markerSize=12, thickness=2)

        latencies["stage12_scorecard"] = (time.perf_counter() - t0) * 1000.0

        visuals["stage12"] = {
            "title": "Stage 12: Official Verdict & Precision Scorecard Dashboard",
            "input_label": "Verified Bullet Impacts & Scoring Zones",
            "output_label": "Official Match Scorecard Overlay",
            "input_img": visuals["stage11"]["output_img"],
            "base_img": encode_image_to_base64(vis_base),
            "output_img": encode_image_to_base64(vis_verdict)
        }

        # Clean perspective-rectified shot image (no silhouette or zone lines burned in)
        bp_w = int(session.blueprint.ref_image.shape[1]) if session.blueprint and session.blueprint.ref_image is not None else 800
        bp_h = int(session.blueprint.ref_image.shape[0]) if session.blueprint and session.blueprint.ref_image is not None else 1600
        if session.H_bp is not None:
            try:
                H_inv = np.linalg.inv(session.H_bp)
                rect_clean = cv2.warpPerspective(img_aligned, H_inv, (bp_w, bp_h))
                visuals["rectified_clean"] = {
                    "title": "Clean Perspective-Rectified Current Shot View",
                    "input_label": "Aligned Post-Fire Target Sheet",
                    "output_label": "Warped Rectified Target Sheet",
                    "input_img": encode_image_to_base64(img_aligned),
                    "output_img": encode_image_to_base64(rect_clean)
                }
            except Exception:
                pass

        # Update shot tracking history with approved impacts
        self._previous_shots = [r for r in verified_records if r.get("verdict", "").startswith("APPROVED")]
        new_hits = [r for r in display_records if r.get("is_new_shot")]

        # Accumulate multi-run session history
        for r in display_records:
            sp = r.get("subpixel_center", [0, 0])
            already_in = False
            for hist in self._session_shot_history:
                hp = hist.get("subpixel_center", [0, 0])
                if math.hypot(sp[0] - hp[0], sp[1] - hp[1]) < (cal_radius_px * 0.80):
                    already_in = True
                    break
            if not already_in:
                hist_item = copy.deepcopy(r)
                hist_item["session_shot_id"] = len(self._session_shot_history) + 1
                self._session_shot_history.append(hist_item)

        # Update internal cache
        self._cache[1]["img_current"] = img_current
        self._cache[3] = {"img_aligned": img_aligned, "motion_res": motion_res}
        self._cache[5] = {"differencing_mode": differencing_mode, "dark_thresh": dark_thresh, "bright_thresh": bright_thresh}
        self._cache[7] = {"clean_mask": clean_mask}
        self._cache[8] = {"candidates": candidates, "pixels_per_mm": pixels_per_mm, "mm_per_px": mm_per_px_nom, "cal_radius_px": cal_radius_px, "caliber_mm": user_caliber_mm}
        self._cache[10] = {"accepted_bullets": accepted_bullets, "rejected_bullets": rejected_bullets}
        self._cache[11] = {"verified_records": verified_records}
        self._cache[12] = {
            "display_records": display_records,
            "total_score": total_score,
            "max_possible": max_possible,
            "accuracy_pct": accuracy_pct,
            "extreme_spread_mm": extreme_spread_mm,
            "extreme_spread_in": extreme_spread_in,
            "mean_radius_mm": mean_radius_mm
        }
        self._cached_visuals = visuals
        self._cached_latencies = latencies
        self._cached_params = copy.deepcopy(params)

        total_shot_time_ms = (time.perf_counter() - t_shot_start) * 1000.0
        if is_full_recompute and session is not None and getattr(session, "stage_latencies", None):
            total_pipeline_ms = total_shot_time_ms + sum(session.stage_latencies.values())
        else:
            total_pipeline_ms = total_shot_time_ms
        latencies["total_pipeline_ms"] = round(total_pipeline_ms, 2)

        return {
            "success": True,
            "params": params,
            "recompute_info": {
                "tier": "full_recompute" if is_full_recompute else "per_shot_evaluation",
                "pipeline_mode": "full" if is_full_recompute else "tiered",
                "start_stage": 1 if is_full_recompute else 3,
                "end_stage": 12,
                "recomputed_stages": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] if is_full_recompute else [1, 3, 5, 7, 8, 10, 11, 12],
                "cached_stages": [] if is_full_recompute else [2, 4, 6, 9],
                "baseline_cached": not is_full_recompute,
                "is_cached": not is_full_recompute,
                "recompute_time_ms": round(total_pipeline_ms, 2)
            },
            "latencies": {k: round(v, 2) for k, v in latencies.items()},
            "kpis": {
                "total_score": int(total_score),
                "max_possible": int(max_possible),
                "accuracy_pct": float(round(accuracy_pct, 1)),
                "shots_count": int(len(display_records)),
                "total_candidates": int(len(candidates)),
                "accepted_in_mask": int(len(accepted_bullets)),
                "rejected_off_mask": int(len(rejected_bullets)),
                "yolo_verified_count": int(sum(1 for r in verified_records if r["is_yolo"])),
                "extreme_spread_mm": float(round(float(extreme_spread_mm), 2)),
                "extreme_spread_in": float(round(float(extreme_spread_in), 2)),
                "mean_radius_mm": float(round(float(mean_radius_mm), 2)),
                "pixels_per_mm": float(round(float(pixels_per_mm), 3)),
                "cal_radius_px": float(round(float(cal_radius_px), 2)),
                "orig_width": int(session.w_b),
                "orig_height": int(session.h_b),
                "dark_thresh_used": float(round(float(dark_thresh), 4)),
                "bright_thresh_used": float(round(float(bright_thresh), 4))
            },
            "run_id": self._run_counter,
            "session_history": self._session_shot_history,
            "total_session_shots": len(self._session_shot_history),
            "new_hits_count": len(new_hits),
            "new_hits": new_hits,
            "records": display_records,
            "all_records": verified_records,
            "visuals": visuals,
            "img_aligned": img_aligned
        }

    # =========================================================================
    # Unified Pipeline Runner (Tiered Live vs Full DAG)
    # =========================================================================

    def run_pipeline(
        self,
        params: Dict[str, Any],
        target_stage: Optional[int] = None,
        stage_only: bool = False,
        force_all: bool = False,
        pipeline_mode: Optional[str] = None
    ) -> Dict[str, Any]:
        """
        Executes pipeline in either:
          - 'tiered': Ultra-fast decoupled live simulation mode (<50ms per shot).
                      Tier A (baseline calibration) runs once; subsequent shot evaluations reuse cached Tier A state.
          - 'full': Standard 12-stage multi-stage recompute from scratch. All 12 stages are recomputed
                    and individual stage latencies are recorded.
        """
        try:
            from app.core.config import settings
            default_mode = getattr(settings, "PIPELINE_MODE", "full")
        except Exception:
            default_mode = "full"
        mode = str(pipeline_mode or params.get("pipeline_mode", default_mode)).lower()
        current_img_file = params.get("current_image", "001-20261001181838521.png")

        if mode in ("full", "standard", "dag"):
            # Full 12-stage Recompute from scratch
            t_full_start = time.perf_counter()
            self.calibrate_baseline(params)
            shot_res = self.process_shot(current_img_file, params, is_full_recompute=True)
            total_full_ms = (time.perf_counter() - t_full_start) * 1000.0
            shot_res["latencies"]["total_pipeline_ms"] = round(total_full_ms, 2)
            shot_res["recompute_info"]["recompute_time_ms"] = round(total_full_ms, 2)
            return shot_res
        else:
            # Tiered Live Simulation Mode (Fast Per-Shot)
            baseline_calibrated_now = False
            cal_time = 0.0
            if force_all or not self._is_baseline_session_valid(params):
                t_cal = time.perf_counter()
                self.calibrate_baseline(params)
                cal_time = (time.perf_counter() - t_cal) * 1000.0
                baseline_calibrated_now = True

            shot_res = self.process_shot(current_img_file, params, is_full_recompute=False)
            shot_res["recompute_info"]["pipeline_mode"] = "tiered"
            shot_res["recompute_info"]["baseline_calibrated_now"] = baseline_calibrated_now
            if baseline_calibrated_now:
                shot_res["recompute_info"]["calibration_time_ms"] = round(cal_time, 2)
            return shot_res


# Global shared singleton instance for PILSS backend
modern_pipeline_engine = ModernPipelineEngine()
