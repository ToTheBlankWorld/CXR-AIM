"""
Blueprint Adapter for consuming Target-Blueprint-Authoring-System (TBAS) packages.
Loads blueprint.json, reference_image.jpg, and visual anchors.
Executes the 5-Stage Precision Registration & Alignment Pipeline:
  - Tier 1: Global Board-Level Homography Registration (AprilTag / Tag-Agnostic SIFT)
  - Tier 2: High-Precision Rectified ZNCC Anchor Tracking (Hybrid, SIFT-only, ZNCC-only)
  - Tier 3: Thin-Plate Spline (TPS) Mesh Warping
  - Tier 4: Scale-Aware Adaptive Normal Gradient Line & Contour Snapping
  - Tier 5: Multi-Modal SIFT Feature Alignment & 2D Silhouette Mask Correlation
Enforces strict silhouette mask filtering and inward line-break ballistics scoring.
"""

from __future__ import annotations
import os
import time
import json
from pathlib import Path
from typing import List, Dict, Any, Tuple, Optional
from dataclasses import dataclass, field
import cv2
import numpy as np

try:
    from pupil_apriltags import Detector
    _PUPIL_DETECTOR = Detector(families="tag36h11", nthreads=2, quad_decimate=1.0, quad_sigma=0.0, refine_edges=1)
except Exception:
    _PUPIL_DETECTOR = None

from modules.registration_models import (
    TrackedAnchor,
    AnchorStatus,
    RuntimeWarpedZone,
    SessionCalibrationResult,
    RegistrationMode
)
from modules.apriltag_helper import sort_corners_geometrically, detect_apriltags
from modules.tps_warper import TPSWarper
from modules.rectified_anchor_tracker import RectifiedAnchorTracker
from modules.adaptive_line_snapper import AdaptiveLineSnapper
from modules.sift_zone_aligner import SIFTZoneAligner, SIFTZoneAlignmentResult
from modules.silhouette_mask_correlator import SilhouetteMaskCorrelator, SilhouetteMaskCorrelationResult


@dataclass
class BlueprintTag:
    tag_id: int
    corners: np.ndarray  # Shape (4, 2) in reference image space
    center: Tuple[float, float]


@dataclass
class BlueprintZone:
    zone_id: str
    polygon: np.ndarray  # Shape (N, 1, 2) in ROI-local or reference space
    score: float
    name: str


@dataclass
class BlueprintVisualAnchor:
    anchor_id: str
    x: float
    y: float
    patch_size: int = 31
    category: str = "rigid_outer"
    priority: int = 1
    anchor_type: str = "hybrid"  # "hybrid", "sift_only", "zncc_only"
    shi_tomasi_score: float = 0.0
    harris_score: float = 0.0
    autocorr_peak_ratio: float = 1.0
    patch_grayscale: Optional[np.ndarray] = None


@dataclass
class TargetBlueprint:
    blueprint_id: str
    name: str
    target_type: str
    roi_bounds: Tuple[int, int, int, int]  # rx, ry, rw, rh
    pixels_per_mm: float
    mm_per_pixel: float
    tag_size_mm: float
    target_width_mm: float
    target_height_mm: float
    april_tags: List[BlueprintTag]
    silhouette: Optional[np.ndarray]  # ROI-local polygon shape (N, 1, 2)
    zones: List[BlueprintZone]
    visual_anchors: List[BlueprintVisualAnchor]
    ref_image: Optional[np.ndarray]
    ref_roi_gray: Optional[np.ndarray]


@dataclass
class TransformedGeometry:
    """Blueprint geometry warped into active camera frame coordinates."""
    homography: np.ndarray  # Matrix mapping Blueprint Reference -> Camera Frame
    silhouette_camera: np.ndarray  # (N, 1, 2) int32 contour in camera space
    zones_camera: List[Tuple[str, np.ndarray, float, str]]  # (zone_id, polygon_camera, score, name)
    silhouette_mask: np.ndarray  # uint8 binary mask of the target silhouette (exact)
    expanded_silhouette_mask: Optional[np.ndarray] = None  # uint8 mask expanded by margin_mm (default 3.0mm)
    margin_mm: float = 3.0
    margin_px: int = 0


@dataclass
class Pipeline5StageResult:
    """Complete diagnostic telemetry and geometries across all 5 alignment tiers."""
    # Tier 1: Global Homography
    H_coarse: np.ndarray
    H_live_to_canon: np.ndarray
    rect_bgr: np.ndarray
    rect_gray: np.ndarray
    calib_mode: RegistrationMode
    inlier_count: int

    # Tier 2: Rectified ZNCC Tracking
    tracked_anchors: Dict[str, TrackedAnchor]
    tps_model: TPSWarper
    track_metrics: Dict[str, Any]

    # Tier 3: Non-Rigid TPS Warping
    tps_zones: List[RuntimeWarpedZone]
    tps_silhouette: Optional[np.ndarray]

    # Tier 4: Sub-Pixel Line Snapping
    snapped_zones: List[RuntimeWarpedZone]
    snapped_silhouette: Optional[np.ndarray]

    # Tier 5: SIFT & Silhouette Correlation
    sift_result: SIFTZoneAlignmentResult
    sil_mask_result: Optional[SilhouetteMaskCorrelationResult]
    hybrid_snapped_zones: List[RuntimeWarpedZone]
    hybrid_snapped_silhouette: Optional[np.ndarray]

    # Camera Space Geometry
    transformed_geometry: TransformedGeometry

    # Timing Breakdown (ms)
    t_calib_ms: float = 0.0
    t_track_ms: float = 0.0
    t_tps_ms: float = 0.0
    t_snap_ms: float = 0.0
    t_sift_ms: float = 0.0
    t_hybrid_ms: float = 0.0
    t_total_ms: float = 0.0


class BlueprintAdapter:
    """
    Ingests TBAS blueprint packages and executes the 5-Stage Precision Registration & Alignment Pipeline.
    Supports both AprilTag-assisted registration and Tagless registration fallbacks.
    """

    @staticmethod
    def load_blueprint(package_dir: str | Path) -> TargetBlueprint:
        """Loads and validates blueprint.json, reference_image.jpg, and visual anchors from package directory."""
        p_dir = Path(package_dir)
        json_path = p_dir / "blueprint.json"
        img_path = p_dir / "reference_image.jpg"
        anchors_dir = p_dir / "anchors"

        if not json_path.exists():
            raise FileNotFoundError(f"Missing blueprint.json in {package_dir}")

        with open(json_path, "r", encoding="utf-8") as f:
            data = json.load(f)

        ref_image = None
        if img_path.exists():
            ref_image = cv2.imread(str(img_path))

        roi = data.get("roi_bounds", [0, 0, 0, 0])
        rx, ry, rw, rh = int(roi[0]), int(roi[1]), int(roi[2]), int(roi[3])

        ref_roi_gray = None
        if ref_image is not None and rw > 0 and rh > 0:
            roi_crop = ref_image[ry:ry+rh, rx:rx+rw]
            ref_roi_gray = cv2.cvtColor(roi_crop, cv2.COLOR_BGR2GRAY) if roi_crop.ndim == 3 else roi_crop.copy()

        # Parse AprilTags
        tags = []
        for t in data.get("april_tags", []):
            tags.append(BlueprintTag(
                tag_id=int(t["tag_id"]),
                corners=np.array(t["corners"], dtype=np.float32),
                center=tuple(t["center"])
            ))

        # Parse Silhouette (ROI-local)
        sil_raw = data.get("silhouette")
        sil = np.array(sil_raw, dtype=np.int32).reshape(-1, 1, 2) if sil_raw else None

        # Parse Zones (ROI-local)
        zones = []
        for z in data.get("zones", []):
            zones.append(BlueprintZone(
                zone_id=z["zone_id"],
                polygon=np.array(z["polygon"], dtype=np.int32).reshape(-1, 1, 2),
                score=float(z["score"]),
                name=z.get("name", "")
            ))

        # Parse Visual Anchors
        visual_anchors = []
        for a in data.get("visual_anchors", []):
            a_id = a["anchor_id"]
            ax = float(a["x"])
            ay = float(a["y"])
            ps = int(a.get("patch_size", 31))
            
            # Load patch from anchors folder or crop from reference ROI
            patch = None
            if anchors_dir.exists():
                p_file = anchors_dir / f"{a_id}.png"
                if p_file.exists():
                    patch = cv2.imread(str(p_file), cv2.IMREAD_GRAYSCALE)
                    
            if patch is None and ref_roi_gray is not None and ref_roi_gray.size > 0:
                patch = cv2.getRectSubPix(ref_roi_gray, (ps, ps), (ax, ay))

            visual_anchors.append(BlueprintVisualAnchor(
                anchor_id=a_id,
                x=ax,
                y=ay,
                patch_size=ps,
                category=a.get("category", "rigid_outer"),
                priority=int(a.get("priority", 1)),
                anchor_type=a.get("anchor_type", "hybrid"),
                shi_tomasi_score=float(a.get("shi_tomasi_score", 0.0)),
                harris_score=float(a.get("harris_score", 0.0)),
                autocorr_peak_ratio=float(a.get("autocorr_peak_ratio", 1.0)),
                patch_grayscale=patch
            ))

        scale = data.get("scale", {})

        return TargetBlueprint(
            blueprint_id=data.get("blueprint_id", "blueprint_0"),
            name=data.get("name", "Target Blueprint"),
            target_type=data.get("target_type", "custom"),
            roi_bounds=(rx, ry, rw, rh),
            pixels_per_mm=float(scale.get("pixels_per_mm", 1.0)),
            mm_per_pixel=float(scale.get("mm_per_pixel", 1.0)),
            tag_size_mm=float(scale.get("tag_size_mm", 50.0)),
            target_width_mm=float(scale.get("target_width_mm", 500.0)),
            target_height_mm=float(scale.get("target_height_mm", 1000.0)),
            april_tags=tags,
            silhouette=sil,
            zones=zones,
            visual_anchors=visual_anchors,
            ref_image=ref_image,
            ref_roi_gray=ref_roi_gray
        )

    @classmethod
    def compute_homography_detailed(
        cls,
        blueprint: TargetBlueprint,
        camera_frame: np.ndarray,
        observed_tags: Optional[List[Dict[str, Any]]] = None,
        force_tag_agnostic: bool = False
    ) -> Tuple[np.ndarray, RegistrationMode, int]:
        """
        Computes 3x3 Homography H mapping Blueprint Reference coordinates -> Camera Frame coordinates.
        Returns (H, mode, inlier_count).
        """
        h_cam, w_cam = camera_frame.shape[:2]

        # 1. AprilTag detection (if not forced tag-agnostic)
        if not force_tag_agnostic and blueprint.april_tags:
            if observed_tags is None:
                gray = cv2.cvtColor(camera_frame, cv2.COLOR_BGR2GRAY) if camera_frame.ndim == 3 else camera_frame
                observed_tags = detect_apriltags(gray)

            bp_tags = {t.tag_id: t for t in blueprint.april_tags}
            src_pts = []
            dst_pts = []

            for obs in observed_tags:
                tid = obs.get("id", obs.get("tag_id"))
                if tid in bp_tags:
                    ref_tag = bp_tags[tid]
                    ref_corners = sort_corners_geometrically(ref_tag.corners)
                    obs_corners = sort_corners_geometrically(obs["corners"])
                    for p_src, p_dst in zip(ref_corners, obs_corners):
                        src_pts.append(p_src)
                        dst_pts.append(p_dst)

            if len(src_pts) >= 4:
                src_arr = np.array(src_pts, dtype=np.float32)
                dst_arr = np.array(dst_pts, dtype=np.float32)
                H, inliers = cv2.findHomography(src_arr, dst_arr, cv2.RANSAC, 3.0)
                if H is not None:
                    inlier_cnt = int(np.count_nonzero(inliers)) if inliers is not None else len(src_pts)
                    return H, RegistrationMode.APRILTAG, inlier_cnt

        # 2. Tag-Agnostic Robust SIFT / Visual Anchor Homography Fallback
        if blueprint.ref_image is not None or blueprint.ref_roi_gray is not None:
            try:
                rx, ry, rw, rh = blueprint.roi_bounds
                if blueprint.ref_roi_gray is not None and rw > 0 and rh > 0:
                    ref_roi_gray = blueprint.ref_roi_gray
                elif blueprint.ref_image is not None and rw > 0 and rh > 0:
                    crop = blueprint.ref_image[ry:ry+rh, rx:rx+rw]
                    ref_roi_gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY) if crop.ndim == 3 else crop
                else:
                    ref_roi_gray = cv2.cvtColor(blueprint.ref_image, cv2.COLOR_BGR2GRAY) if blueprint.ref_image.ndim == 3 else blueprint.ref_image

                # Seed keypoints from visual anchors, zone vertices, silhouette vertices, and dense SIFT
                anchor_kps: list[cv2.KeyPoint] = []
                if blueprint.visual_anchors:
                    for a in blueprint.visual_anchors:
                        if getattr(a, "anchor_type", "hybrid") in ("hybrid", "sift_only"):
                            anchor_kps.append(cv2.KeyPoint(x=float(a.x), y=float(a.y), size=float(a.patch_size)))
                for z in blueprint.zones:
                    for pt in z.polygon.reshape(-1, 2):
                        anchor_kps.append(cv2.KeyPoint(x=float(pt[0]), y=float(pt[1]), size=31.0))
                if blueprint.silhouette is not None and len(blueprint.silhouette) > 0:
                    for pt in blueprint.silhouette.reshape(-1, 2):
                        anchor_kps.append(cv2.KeyPoint(x=float(pt[0]), y=float(pt[1]), size=31.0))

                sift = cv2.SIFT_create(nfeatures=5000, contrastThreshold=0.01, edgeThreshold=10)
                detected_kps = list(sift.detect(ref_roi_gray, None))

                combined_kps: list[cv2.KeyPoint] = []
                used_coords: set[tuple[int, int]] = set()
                for kp in anchor_kps + detected_kps:
                    coord_key = (int(round(kp.pt[0] / 2.0)), int(round(kp.pt[1] / 2.0)))
                    if coord_key not in used_coords:
                        used_coords.add(coord_key)
                        combined_kps.append(kp)

                kp_ref, desc_ref = sift.compute(ref_roi_gray, combined_kps)

                # Scale normalization for high-res camera frame
                max_dim = max(h_cam, w_cam)
                scale_factor = 1600.0 / float(max_dim) if max_dim > 1600 else 1.0
                if scale_factor < 1.0:
                    cam_scaled = cv2.resize(camera_frame, (int(w_cam * scale_factor), int(h_cam * scale_factor)))
                else:
                    cam_scaled = camera_frame

                cam_scaled_gray = cv2.cvtColor(cam_scaled, cv2.COLOR_BGR2GRAY) if cam_scaled.ndim == 3 else cam_scaled
                kp_cam_scaled, desc_cam = sift.detectAndCompute(cam_scaled_gray, None)

                if desc_ref is not None and desc_cam is not None and len(kp_ref) >= 4 and len(kp_cam_scaled) >= 4:
                    flann = cv2.FlannBasedMatcher(dict(algorithm=1, trees=5), dict(checks=50))
                    m_fwd = flann.knnMatch(desc_ref, desc_cam, k=2)
                    good_fwd = {m.queryIdx: m for m_tuple in m_fwd if len(m_tuple) == 2 for m, n in [m_tuple] if m.distance < 0.78 * n.distance}

                    m_rev = flann.knnMatch(desc_cam, desc_ref, k=2)
                    good_rev = {m.queryIdx: m for m_tuple in m_rev if len(m_tuple) == 2 for m, n in [m_tuple] if m.distance < 0.78 * n.distance}

                    mutual_matches = [m for qidx, m in good_fwd.items() if m.trainIdx in good_rev and good_rev[m.trainIdx].trainIdx == qidx]

                    if len(mutual_matches) >= 4:
                        src_pts_roi = np.float32([kp_ref[m.queryIdx].pt for m in mutual_matches])
                        dst_pts_live = np.float32([kp_cam_scaled[m.trainIdx].pt for m in mutual_matches]) / scale_factor

                        # MAD Spatial Clustering to reject outlier noise
                        if len(dst_pts_live) >= 8:
                            med_x, med_y = np.median(dst_pts_live, axis=0)
                            mad_x = np.median(np.abs(dst_pts_live[:, 0] - med_x)) + 1e-3
                            mad_y = np.median(np.abs(dst_pts_live[:, 1] - med_y)) + 1e-3
                            in_cluster = (np.abs(dst_pts_live[:, 0] - med_x) < 3.5 * mad_x) & (np.abs(dst_pts_live[:, 1] - med_y) < 3.5 * mad_y)
                            if np.sum(in_cluster) >= 4:
                                src_pts_roi = src_pts_roi[in_cluster]
                                dst_pts_live = dst_pts_live[in_cluster]

                        reproj_thresh = max(3.0, 0.0015 * float(max_dim))
                        H_roi_to_live = None
                        inliers_cnt = 0

                        # Tier 1: 8-DOF Projective Homography (USAC_MAGSAC)
                        H_proj, inlier_mask_proj = cv2.findHomography(src_pts_roi, dst_pts_live, cv2.USAC_MAGSAC, reproj_thresh, maxIters=5000, confidence=0.999)
                        inliers_proj = int(np.sum(inlier_mask_proj)) if inlier_mask_proj is not None else 0
                        if inliers_proj >= 4 and H_proj is not None:
                            H_roi_to_live = H_proj
                            inliers_cnt = inliers_proj
                        else:
                            # Tier 2: 6-DOF Affine fallback
                            M_aff, mask_aff = cv2.estimateAffine2D(src_pts_roi, dst_pts_live, method=cv2.RANSAC, ransacReprojThreshold=reproj_thresh * 1.4)
                            if M_aff is not None:
                                H_roi_to_live = np.vstack([M_aff, [0, 0, 1]], dtype=np.float32)
                                inliers_cnt = int(np.sum(mask_aff)) if mask_aff is not None else 0

                        if H_roi_to_live is not None:
                            T_ref_to_roi = np.array([[1.0, 0.0, -float(rx)], [0.0, 1.0, -float(ry)], [0.0, 0.0, 1.0]], dtype=np.float32)
                            H_ref_to_live = H_roi_to_live @ T_ref_to_roi
                            return H_ref_to_live, RegistrationMode.TAG_AGNOSTIC_SIFT, inliers_cnt
            except Exception:
                pass

        # 3. Fallback: Reference ROI Scaling Homography
        rx, ry, rw, rh = blueprint.roi_bounds
        if rw > 0 and rh > 0 and blueprint.ref_image is not None:
            ref_h, ref_w = blueprint.ref_image.shape[:2]
            sx = float(w_cam) / float(ref_w)
            sy = float(h_cam) / float(ref_h)
            H_scale = np.array([
                [sx, 0.0, 0.0],
                [0.0, sy, 0.0],
                [0.0, 0.0, 1.0]
            ], dtype=np.float32)
            return H_scale, RegistrationMode.PAPER_EXTENTS_FALLBACK, 0

        return np.eye(3, dtype=np.float32), RegistrationMode.PAPER_EXTENTS_FALLBACK, 0

    @classmethod
    def compute_homography(
        cls,
        blueprint: TargetBlueprint,
        camera_frame: np.ndarray,
        observed_tags: Optional[List[Dict[str, Any]]] = None,
        force_tag_agnostic: bool = False
    ) -> np.ndarray:
        """
        Computes 3x3 Homography H mapping Blueprint Reference coordinates -> Camera Frame coordinates.
        """
        H, _, _ = cls.compute_homography_detailed(
            blueprint=blueprint,
            camera_frame=camera_frame,
            observed_tags=observed_tags,
            force_tag_agnostic=force_tag_agnostic
        )
        return H

    @classmethod
    def calibrate_session(
        cls,
        blueprint: TargetBlueprint,
        camera_frame: np.ndarray,
        force_tag_agnostic: bool = False,
        observed_tags: Optional[List[Dict[str, Any]]] = None
    ) -> Tuple[np.ndarray, RegistrationMode, int, float, float, np.ndarray]:
        """
        Calibrates live session against blueprint.
        Returns:
            (H, mode, inlier_count, live_pixels_per_mm, live_mm_per_pixel, warped_target_corners)
        """
        H, mode, inliers = cls.compute_homography_detailed(
            blueprint=blueprint,
            camera_frame=camera_frame,
            observed_tags=observed_tags,
            force_tag_agnostic=force_tag_agnostic
        )
        rx, ry, rw, rh = blueprint.roi_bounds
        ref_corners = np.array([
            [rx, ry],
            [rx + rw, ry],
            [rx + rw, ry + rh],
            [rx, ry + rh]
        ], dtype=np.float32).reshape(-1, 1, 2)

        try:
            warped_corners = cv2.perspectiveTransform(ref_corners, H).reshape(4, 2)
        except Exception:
            h_cam, w_cam = camera_frame.shape[:2]
            warped_corners = np.array([[0, 0], [w_cam-1, 0], [w_cam-1, h_cam-1], [0, h_cam-1]], dtype=np.float32)

        target_w_mm = blueprint.target_width_mm if blueprint.target_width_mm > 0 else 450.0
        live_w_px = float(np.linalg.norm(warped_corners[1] - warped_corners[0]))
        live_px_per_mm = live_w_px / target_w_mm if (target_w_mm > 0 and live_w_px > 10.0) else blueprint.pixels_per_mm
        live_mm_per_px = 1.0 / live_px_per_mm if live_px_per_mm > 0 else blueprint.mm_per_pixel

        return H, mode, inliers, live_px_per_mm, live_mm_per_px, warped_corners

    @classmethod
    def run_5stage_pipeline(
        cls,
        blueprint: TargetBlueprint,
        camera_frame: np.ndarray,
        force_tag_agnostic: bool = False,
        sift_params: Optional[Dict[str, Any]] = None
    ) -> Pipeline5StageResult:
        """
        Executes the complete 5-Stage Precision Registration & Alignment Pipeline.
        """
        t_total_0 = time.perf_counter()
        rx, ry, rw, rh = blueprint.roi_bounds
        h_cam, w_cam = camera_frame.shape[:2]

        # ---------------------------------------------------------------------
        # Tier 1: Global Board-Level Homography Registration
        # ---------------------------------------------------------------------
        t_calib_0 = time.perf_counter()
        H_coarse, calib_mode, inlier_count = cls.compute_homography_detailed(
            blueprint, camera_frame, force_tag_agnostic=force_tag_agnostic
        )
        t_calib_ms = (time.perf_counter() - t_calib_0) * 1000.0

        T_roi = np.array([[1, 0, -rx], [0, 1, -ry], [0, 0, 1]], dtype=np.float32)
        try:
            H_live_to_canon = T_roi @ np.linalg.inv(H_coarse)
        except np.linalg.LinAlgError:
            H_live_to_canon = np.eye(3, dtype=np.float32)

        rect_bgr = cv2.warpPerspective(camera_frame, H_live_to_canon, (max(1, rw), max(1, rh)))
        rect_gray = cv2.cvtColor(rect_bgr, cv2.COLOR_BGR2GRAY) if rect_bgr.ndim == 3 else rect_bgr.copy()

        # ---------------------------------------------------------------------
        # Tier 2: High-Precision Rectified ZNCC Anchor Tracking
        # ---------------------------------------------------------------------
        t_track_0 = time.perf_counter()
        active_anchors_dict: Dict[str, TrackedAnchor] = {}
        for a in blueprint.visual_anchors:
            active_anchors_dict[a.anchor_id] = TrackedAnchor(
                anchor_id=a.anchor_id,
                canonical_x=a.x,
                canonical_y=a.y,
                current_x=a.x,
                current_y=a.y,
                status=AnchorStatus.HEALTHY,
                category=a.category,
                priority=a.priority,
                anchor_type=a.anchor_type,
                patch_grayscale=a.patch_grayscale
            )

        tracker = RectifiedAnchorTracker(search_margin_px=14)
        updated_anchors, tps_model, track_metrics = tracker.track_rectified_frame(
            rectified_gray=rect_gray,
            anchors=active_anchors_dict
        )
        t_track_ms = (time.perf_counter() - t_track_0) * 1000.0

        # ---------------------------------------------------------------------
        # Tier 3: Non-Rigid Thin-Plate Spline (TPS) Mesh Warping
        # ---------------------------------------------------------------------
        t_tps_0 = time.perf_counter()
        tps_zones: List[RuntimeWarpedZone] = []
        for z in blueprint.zones:
            canon_pts = z.polygon.reshape(-1, 2).astype(np.float32)
            if tps_model.is_fitted:
                warped_pts = tps_model.transform_canonical_to_live(canon_pts)
            else:
                warped_pts = canon_pts.copy()

            tps_zones.append(RuntimeWarpedZone(
                zone_id=z.zone_id,
                polygon=warped_pts.reshape(-1, 1, 2),
                score=z.score,
                name=z.name
            ))

        if blueprint.silhouette is not None and len(blueprint.silhouette) > 0:
            canon_sil = blueprint.silhouette.reshape(-1, 2).astype(np.float32)
            if tps_model.is_fitted:
                tps_silhouette = tps_model.transform_canonical_to_live(canon_sil).reshape(-1, 1, 2)
            else:
                tps_silhouette = canon_sil.reshape(-1, 1, 2)
        else:
            tps_silhouette = None
        t_tps_ms = (time.perf_counter() - t_tps_0) * 1000.0

        # ---------------------------------------------------------------------
        # Tier 4: Scale-Aware Adaptive Sub-Pixel Line & Contour Snapping
        # ---------------------------------------------------------------------
        t_snap_0 = time.perf_counter()
        snapper = AdaptiveLineSnapper(quad_search_margin_px=16.0, contour_search_margin_px=16.0)
        snapped_zones = snapper.snap_zones(rect_bgr, tps_zones)
        if tps_silhouette is not None:
            snapped_silhouette = snapper.snap_silhouette(rect_bgr, tps_silhouette)
        else:
            snapped_silhouette = None
        t_snap_ms = (time.perf_counter() - t_snap_0) * 1000.0

        # ---------------------------------------------------------------------
        # Tier 5: Multi-Modal SIFT Feature Alignment & 2D Silhouette Mask Correlation
        # ---------------------------------------------------------------------
        t_sift_0 = time.perf_counter()
        sift_aligner = SIFTZoneAligner()
        if sift_params:
            sift_aligner.nfeatures = sift_params.get("nfeatures", 2000)
            sift_aligner.lowe_ratio = sift_params.get("lowe_ratio", 0.75)
            sift_aligner.ransac_reproj_threshold_px = sift_params.get("ransac_threshold", 4.0)
            sift_aligner.spatial_distance_gate_px = sift_params.get("spatial_gate", 45.0)

        # Cache features from blueprint reference
        if blueprint.ref_image is not None:
            sift_aligner.cache_blueprint_features(
                blueprint_id=blueprint.blueprint_id,
                reference_image=blueprint.ref_image,
                zones=blueprint.zones,
                roi_bounds=blueprint.roi_bounds
            )

        canon_zones = [
            RuntimeWarpedZone(zone_id=z.zone_id, polygon=z.polygon.reshape(-1, 1, 2).astype(np.float32), score=z.score, name=z.name)
            for z in blueprint.zones
        ]

        sift_result = sift_aligner.align_zones(
            rectified_image=rect_bgr,
            canonical_zones=canon_zones,
            canonical_silhouette=blueprint.silhouette,
            custom_visual_anchors=blueprint.visual_anchors
        )
        t_sift_ms = (time.perf_counter() - t_sift_0) * 1000.0

        # Silhouette Mask Correlator & Fusion
        t_hybrid_0 = time.perf_counter()
        sift_zones = sift_result.aligned_zones if (sift_result and sift_result.is_aligned) else canon_zones
        hybrid_snapped_zones = snapper.snap_zones(rect_bgr, sift_zones)

        sil_correlator = SilhouetteMaskCorrelator()
        if blueprint.silhouette is not None and len(blueprint.silhouette) > 0:
            sil_mask_result = sil_correlator.correlate_masks(
                ref_silhouette=blueprint.silhouette,
                rectified_image=rect_bgr,
                sift_result=sift_result,
                tracked_anchors=updated_anchors
            )
            if sil_mask_result.fused_silhouette is not None:
                hybrid_snapped_silhouette = sil_mask_result.fused_silhouette
            elif sift_result and sift_result.aligned_silhouette is not None:
                hybrid_snapped_silhouette = snapper.snap_silhouette(rect_bgr, sift_result.aligned_silhouette)
            else:
                hybrid_snapped_silhouette = snapper.snap_silhouette(rect_bgr, blueprint.silhouette)
        else:
            sil_mask_result = None
            hybrid_snapped_silhouette = None
        t_hybrid_ms = (time.perf_counter() - t_hybrid_0) * 1000.0

        # ---------------------------------------------------------------------
        # Final Geometry in Camera Frame Space
        # ---------------------------------------------------------------------
        final_sil_canon = hybrid_snapped_silhouette if hybrid_snapped_silhouette is not None else snapped_silhouette
        final_zones_canon = hybrid_snapped_zones if hybrid_snapped_zones else snapped_zones

        ref_offset = np.array([[[rx, ry]]], dtype=np.float32)

        if final_sil_canon is not None and len(final_sil_canon) > 0:
            sil_roi = final_sil_canon.reshape(-1, 1, 2).astype(np.float32)
            sil_ref = sil_roi + ref_offset
            sil_camera = cv2.perspectiveTransform(sil_ref, H_coarse).reshape(-1, 1, 2).astype(np.int32)
        else:
            sil_camera = np.zeros((0, 1, 2), dtype=np.int32)

        camera_zones = []
        for rz in final_zones_canon:
            z_roi = rz.polygon.reshape(-1, 1, 2).astype(np.float32)
            z_ref = z_roi + ref_offset
            z_cam = cv2.perspectiveTransform(z_ref, H_coarse).reshape(-1, 1, 2).astype(np.int32)
            camera_zones.append((rz.zone_id, z_cam, rz.score, rz.name))

        sil_mask = np.zeros((h_cam, w_cam), dtype=np.uint8)
        if len(sil_camera) > 0:
            cv2.fillPoly(sil_mask, [sil_camera], 255)
        else:
            sil_mask.fill(255)

        mm_per_px = blueprint.mm_per_pixel if blueprint.mm_per_pixel > 0 else 0.798
        margin_px = int(round(3.0 / mm_per_px))
        if margin_px > 0 and len(sil_camera) > 0:
            k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * margin_px + 1, 2 * margin_px + 1))
            expanded_sil_mask = cv2.dilate(sil_mask, k, iterations=1)
        else:
            expanded_sil_mask = sil_mask.copy()

        transformed_geom = TransformedGeometry(
            homography=H_coarse,
            silhouette_camera=sil_camera,
            zones_camera=camera_zones,
            silhouette_mask=sil_mask,
            expanded_silhouette_mask=expanded_sil_mask,
            margin_mm=3.0,
            margin_px=margin_px
        )

        t_total_ms = (time.perf_counter() - t_total_0) * 1000.0

        return Pipeline5StageResult(
            H_coarse=H_coarse,
            H_live_to_canon=H_live_to_canon,
            rect_bgr=rect_bgr,
            rect_gray=rect_gray,
            calib_mode=calib_mode,
            inlier_count=inlier_count,
            tracked_anchors=updated_anchors,
            tps_model=tps_model,
            track_metrics=track_metrics,
            tps_zones=tps_zones,
            tps_silhouette=tps_silhouette,
            snapped_zones=snapped_zones,
            snapped_silhouette=snapped_silhouette,
            sift_result=sift_result,
            sil_mask_result=sil_mask_result,
            hybrid_snapped_zones=hybrid_snapped_zones,
            hybrid_snapped_silhouette=hybrid_snapped_silhouette,
            transformed_geometry=transformed_geom,
            t_calib_ms=t_calib_ms,
            t_track_ms=t_track_ms,
            t_tps_ms=t_tps_ms,
            t_snap_ms=t_snap_ms,
            t_sift_ms=t_sift_ms,
            t_hybrid_ms=t_hybrid_ms,
            t_total_ms=t_total_ms
        )

    @staticmethod
    def build_expanded_silhouette_mask(
        silhouette_mask: np.ndarray,
        margin_mm: float = 3.0,
        mm_per_pixel: float = 0.798
    ) -> np.ndarray:
        """
        Expands the silhouette mask by a physical margin (default 3.0mm) dynamically converted to pixels.
        This ensures all differencing, SSIM, and candidate extraction operations occur strictly
        within the target boundary + physical bullet tolerance margin.
        """
        if silhouette_mask is None or cv2.countNonZero(silhouette_mask) == 0:
            return silhouette_mask
        scale = mm_per_pixel if mm_per_pixel > 0 else 0.798
        margin_px = int(round(margin_mm / scale))
        if margin_px <= 0:
            return silhouette_mask.copy()
        k_size = 2 * margin_px + 1
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k_size, k_size))
        return cv2.dilate(silhouette_mask, kernel, iterations=1)

    @classmethod
    def transform_geometry_to_camera(
        cls,
        blueprint: TargetBlueprint,
        H: np.ndarray,
        frame_shape: Tuple[int, int],
        erosion_margin: int = 0,
        margin_mm: float = 3.0,
        enable_sift_zone_alignment: bool = True,
        camera_frame: Optional[np.ndarray] = None
    ) -> TransformedGeometry:
        """Warp authored silhouette and scoring zones into camera frame space."""
        if camera_frame is not None:
            res = cls.run_5stage_pipeline(blueprint, camera_frame)
            geom = res.transformed_geometry
            if erosion_margin > 0 and len(geom.silhouette_camera) > 0:
                k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * erosion_margin + 1, 2 * erosion_margin + 1))
                geom.silhouette_mask = cv2.erode(geom.silhouette_mask, k, iterations=1)
            return geom

        h_cam, w_cam = frame_shape[:2]
        rx, ry, rw, rh = blueprint.roi_bounds
        ref_offset = np.array([[[rx, ry]]], dtype=np.float32)

        if blueprint.silhouette is not None and len(blueprint.silhouette) > 0:
            sil_ref = (blueprint.silhouette.astype(np.float32) + ref_offset).reshape(-1, 1, 2)
            sil_camera = cv2.perspectiveTransform(sil_ref, H).reshape(-1, 1, 2).astype(np.int32)
        else:
            sil_camera = np.zeros((0, 1, 2), dtype=np.int32)

        warped_zones = []
        for zone in blueprint.zones:
            zone_ref = (zone.polygon.astype(np.float32) + ref_offset).reshape(-1, 1, 2)
            zone_camera = cv2.perspectiveTransform(zone_ref, H).reshape(-1, 1, 2).astype(np.int32)
            warped_zones.append((zone.zone_id, zone_camera, zone.score, zone.name))

        sil_mask = np.zeros((h_cam, w_cam), dtype=np.uint8)
        if len(sil_camera) > 0:
            cv2.fillPoly(sil_mask, [sil_camera], 255)
            if erosion_margin > 0:
                k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * erosion_margin + 1, 2 * erosion_margin + 1))
                sil_mask = cv2.erode(sil_mask, k, iterations=1)
        else:
            sil_mask.fill(255)

        mm_per_px = blueprint.mm_per_pixel if blueprint.mm_per_pixel > 0 else 0.798
        margin_px = int(round(margin_mm / mm_per_px))
        if margin_px > 0 and len(sil_camera) > 0:
            k_exp = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * margin_px + 1, 2 * margin_px + 1))
            expanded_sil_mask = cv2.dilate(sil_mask, k_exp, iterations=1)
        else:
            expanded_sil_mask = sil_mask.copy()

        return TransformedGeometry(
            homography=H,
            silhouette_camera=sil_camera,
            zones_camera=warped_zones,
            silhouette_mask=sil_mask,
            expanded_silhouette_mask=expanded_sil_mask,
            margin_mm=margin_mm,
            margin_px=margin_px
        )

    @staticmethod
    def filter_bullets_by_silhouette(
        candidates: List[Dict[str, Any]],
        geometry: TransformedGeometry
    ) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
        """
        Strictly filters candidate bullet detections against the target silhouette polygon.
        Returns (accepted_bullets, rejected_bullets).
        """
        accepted = []
        rejected = []

        sil = geometry.silhouette_camera
        has_silhouette = len(sil) > 0
        margin_tol_px = getattr(geometry, "margin_px", 0)

        for cand in candidates:
            cx, cy = cand.get("centroid_x_raw", cand.get("x_raw", cand.get("centroid", (0, 0))[0])), \
                     cand.get("centroid_y_raw", cand.get("y_raw", cand.get("centroid", (0, 0))[1]))
            
            # Point in polygon test with dynamic 3mm tolerance margin
            if has_silhouette:
                dist = cv2.pointPolygonTest(sil, (float(cx), float(cy)), True)  # positive = inside
                is_inside = (dist >= -float(margin_tol_px))
            else:
                dist = 1.0
                is_inside = True

            cand_copy = cand.copy()
            cand_copy["distance_to_silhouette_edge"] = float(dist)

            if is_inside:
                matched_zone_id = None
                matched_score = 0.0
                matched_name = "Target Silhouette"
                
                for zone_id, zone_poly, score, name in geometry.zones_camera:
                    z_dist = cv2.pointPolygonTest(zone_poly, (float(cx), float(cy)), False)
                    if z_dist >= 0:
                        if score >= matched_score:
                            matched_score = score
                            matched_zone_id = zone_id
                            matched_name = name

                cand_copy["zone_id"] = matched_zone_id
                cand_copy["score"] = matched_score
                cand_copy["zone_name"] = matched_name
                cand_copy["is_in_mask"] = True
                accepted.append(cand_copy)
            else:
                cand_copy["is_in_mask"] = False
                cand_copy["rejection_reason"] = f"outside_silhouette_mask (dist={dist:.1f}px, margin={margin_tol_px}px)"
                rejected.append(cand_copy)

        return accepted, rejected
