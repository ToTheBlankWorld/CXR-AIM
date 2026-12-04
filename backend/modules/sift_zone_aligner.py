from __future__ import annotations

import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Sequence, Any, Optional, Dict, List, Tuple
import cv2
import numpy as np

try:
    from modules.registration_models import RuntimeWarpedZone
    from modules.tps_warper import TPSWarper
except ImportError:
    try:
        from runtime.models import RuntimeWarpedZone
        from runtime.registration.tps_warper import TPSWarper
    except ImportError:
        from .registration_models import RuntimeWarpedZone
        from .tps_warper import TPSWarper

try:
    from runtime.loader import LoadedBlueprint
except ImportError:
    LoadedBlueprint = Any  # type: ignore


@dataclass
class SIFTTimingBreakdown:
    """Execution time telemetry (in milliseconds) for SIFT Zone Alignment sub-modules."""
    latency_extract_ms: float = 0.0
    latency_match_ms: float = 0.0
    latency_ransac_ms: float = 0.0
    latency_tps_ms: float = 0.0
    latency_total_ms: float = 0.0


@dataclass
class SIFTZoneAlignmentResult:
    """Result of SIFT-based scoring zone alignment."""
    is_aligned: bool = False
    scale_x: float = 1.0
    scale_y: float = 1.0
    rotation_deg: float = 0.0
    translation_x: float = 0.0
    translation_y: float = 0.0
    total_matches: int = 0
    inliers_count: int = 0
    inlier_ratio: float = 0.0
    affine_matrix: np.ndarray = field(default_factory=lambda: np.eye(2, 3, dtype=np.float32))
    aligned_zones: list[RuntimeWarpedZone] = field(default_factory=list)
    aligned_silhouette: np.ndarray | None = None
    inlier_src_pts: np.ndarray = field(default_factory=lambda: np.zeros((0, 2), dtype=np.float32))
    inlier_dst_pts: np.ndarray = field(default_factory=lambda: np.zeros((0, 2), dtype=np.float32))
    timing: SIFTTimingBreakdown = field(default_factory=SIFTTimingBreakdown)
    
    # Detailed SIFT Visual Diagnostics & Descriptor Data
    ref_keypoints: list = field(default_factory=list)
    live_keypoints: list = field(default_factory=list)
    ref_descriptors: np.ndarray | None = None
    live_descriptors: np.ndarray | None = None
    good_matches: list = field(default_factory=list)
    inlier_mask: np.ndarray | None = None
    match_ratios: list[float] = field(default_factory=list)
    keypoint_zones: list[str] = field(default_factory=list)
    keypoint_sources: list[str] = field(default_factory=list)


class SIFTZoneAligner:
    """
    High-Precision SIFT Feature-Guided Target & Scoring Zone Alignment Module.
    
    Why SIFT is ideal for scoring zones & silhouette:
      - Zones (Bullseye, Inner, Mech) contain high-contrast printed numbers ("5", "4", "3", "X"),
        line intersections, and crosshairs with scale and orientation invariance.
      - Silhouette body contains distinct camouflage patterns, contours, and landmarks.
      - Directly captures physical paper print scale differences (e.g. 0.91x-0.95x scale),
        horizontal/vertical shifts, and rotations without relying on outer backing board fiducials.
      - Extracts features across the full target geometry and warps both scoring zones and silhouette.
    """

    def __init__(
        self,
        nfeatures: int = 2500,
        contrast_threshold: float = 0.02,
        edge_threshold: float = 10.0,
        lowe_ratio: float = 0.75,
        spatial_distance_gate_px: float = 120.0,
        ransac_reproj_threshold_px: float = 4.0,
        enable_tps_refinement: bool = True,
        zone_margin_px: int = 50,
    ) -> None:
        self.nfeatures = nfeatures
        self.contrast_threshold = contrast_threshold
        self.edge_threshold = edge_threshold
        self.lowe_ratio = lowe_ratio
        self.spatial_distance_gate_px = spatial_distance_gate_px
        self.ransac_reproj_threshold_px = ransac_reproj_threshold_px
        self.enable_tps_refinement = enable_tps_refinement
        self.zone_margin_px = zone_margin_px

        self.sift = cv2.SIFT_create(
            nfeatures=self.nfeatures,
            contrastThreshold=self.contrast_threshold,
            edgeThreshold=self.edge_threshold,
        )
        self.tps_warper = TPSWarper(regularization_lambda=35.0)

        # Pre-cached reference blueprint features
        self._ref_kp: list[cv2.KeyPoint] = []
        self._ref_desc: np.ndarray | None = None
        self._ref_pts: np.ndarray = np.zeros((0, 2), dtype=np.float32)
        self._ref_sources: list[str] = []
        self._zone_bbox: tuple[int, int, int, int] = (0, 0, 0, 0)
        self._cached_blueprint_id: str = ""

    def cache_blueprint_features(
        self,
        loaded_blueprint: Any = None,
        custom_visual_anchors: Any = None,
        blueprint_id: str = "",
        reference_image: np.ndarray | None = None,
        zones: list | None = None,
        roi_bounds: tuple[int, int, int, int] | None = None,
    ) -> None:
        """
        Pre-computes and caches SIFT keypoints and descriptors on the reference blueprint target region.
        Supports LoadedBlueprint, TargetBlueprint, or direct parameters.
        """
        if loaded_blueprint is not None:
            if hasattr(loaded_blueprint, "blueprint"):
                bp = loaded_blueprint.blueprint
                ref_img = loaded_blueprint.reference_image
            else:
                bp = loaded_blueprint
                ref_img = getattr(bp, "ref_image", getattr(bp, "reference_image", None))
        else:
            class _DummyBP:
                pass
            bp = _DummyBP()
            bp.blueprint_id = blueprint_id
            bp.zones = zones or []
            bp.roi_bounds = roi_bounds or (0, 0, 0, 0)
            bp.visual_anchors = custom_visual_anchors or []
            ref_img = reference_image

        if ref_img is None:
            return

        ref_gray = cv2.cvtColor(ref_img, cv2.COLOR_BGR2GRAY) if ref_img.ndim == 3 else ref_img

        # Compute bounding box of ONLY scoring zones and visual anchors inside canonical ROI (excluding outer silhouette)
        zone_pts_list = [z.polygon.reshape(-1, 2) for z in bp.zones]
        anchors_to_use = custom_visual_anchors if custom_visual_anchors is not None else getattr(bp, "visual_anchors", [])
        if anchors_to_use:
            anchor_pts = np.array([[getattr(a, "x", getattr(a, "canonical_x", 0.0)), getattr(a, "y", getattr(a, "canonical_y", 0.0))] for a in anchors_to_use], dtype=np.float32)
            zone_pts_list.append(anchor_pts)

        rx, ry, rw, rh = bp.roi_bounds
        ref_roi_gray = ref_gray[ry : ry + rh, rx : rx + rw]

        if zone_pts_list:
            all_zone_pts = np.vstack(zone_pts_list)
            zx_min, zy_min = all_zone_pts.min(axis=0)
            zx_max, zy_max = all_zone_pts.max(axis=0)

            x1 = max(0, int(zx_min - self.zone_margin_px))
            y1 = max(0, int(zy_min - self.zone_margin_px))
            x2 = min(int(rw), int(zx_max + self.zone_margin_px))
            y2 = min(int(rh), int(zy_max + self.zone_margin_px))
        else:
            x1, y1, x2, y2 = 0, 0, int(rw), int(rh)

        self._zone_bbox = (x1, y1, x2, y2)
        ref_zone_crop = ref_roi_gray[y1:y2, x1:x2]
        crop_h, crop_w = ref_zone_crop.shape[:2]

        # 1. Anchor-Seeded SIFT KeyPoints at Visual Anchor Locations (hybrid or sift_only)
        anchor_kps: list[tuple[cv2.KeyPoint, str]] = []
        sift_anchors = [a for a in anchors_to_use if getattr(a, "anchor_type", "hybrid") in ("hybrid", "sift_only")] if anchors_to_use else []
        for a in sift_anchors:
            kx = float(a.x - x1)
            ky = float(a.y - y1)
            if 0 <= kx < crop_w and 0 <= ky < crop_h:
                anchor_kps.append((cv2.KeyPoint(x=kx, y=ky, size=float(a.patch_size)), "anchor"))

        # 2. KeyPoints at Zone Corner Vertices
        zone_kps: list[tuple[cv2.KeyPoint, str]] = []
        for z in bp.zones:
            for pt in z.polygon.reshape(-1, 2):
                kx = float(pt[0] - x1)
                ky = float(pt[1] - y1)
                if 0 <= kx < crop_w and 0 <= ky < crop_h:
                    zone_kps.append((cv2.KeyPoint(x=kx, y=ky, size=31.0), "zone_corner"))

        # 3. Create Binary Mask restricting SIFT extraction strictly inside scoring zones & visual anchors
        ref_mask = np.zeros((crop_h, crop_w), dtype=np.uint8)
        for z in bp.zones:
            poly_shifted = (z.polygon.reshape(-1, 2) - np.array([x1, y1])).astype(np.int32)
            cv2.fillPoly(ref_mask, [poly_shifted], 255)

        for a in sift_anchors:
            ax_c, ay_c = int(round(a.x - x1)), int(round(a.y - y1))
            ar = max(16, int(round(a.patch_size * 0.75)))
            cv2.circle(ref_mask, (ax_c, ay_c), ar, 255, -1)

        # Dilate mask slightly (15 px) so zone border lines and printed numbers along the perimeter are covered
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
        ref_mask = cv2.dilate(ref_mask, kernel)

        # Detect natural keypoints strictly within the zone mask
        detected_kps = [(kp, "natural") for kp in self.sift.detect(ref_zone_crop, mask=ref_mask)]

        # 4. Combine and deduplicate
        combined_kps: list[cv2.KeyPoint] = []
        sources: list[str] = []
        used_coords: set[tuple[int, int]] = set()
        for kp, src in anchor_kps + zone_kps + detected_kps:
            coord_key = (int(round(kp.pt[0] / 2.0)), int(round(kp.pt[1] / 2.0)))
            if coord_key not in used_coords:
                used_coords.add(coord_key)
                combined_kps.append(kp)
                sources.append(src)

        # 5. Compute SIFT Descriptors for all keypoints
        kp_ref, desc_ref = self.sift.compute(ref_zone_crop, combined_kps)

        if kp_ref and desc_ref is not None:
            # Map keypoints to full canonical ROI coordinates
            mapped_kps = []
            for kp in kp_ref:
                mapped_kps.append(cv2.KeyPoint(
                    x=float(kp.pt[0] + x1),
                    y=float(kp.pt[1] + y1),
                    size=float(kp.size),
                    angle=float(kp.angle),
                    response=float(kp.response),
                    octave=int(kp.octave),
                    class_id=int(kp.class_id),
                ))
            self._ref_kp = mapped_kps
            self._ref_desc = desc_ref
            self._ref_pts = np.array([kp.pt for kp in mapped_kps], dtype=np.float32)
            self._ref_sources = sources[:len(mapped_kps)]
            self._cached_blueprint_id = bp.blueprint_id

    def align_zones(
        self,
        rectified_image: np.ndarray,
        canonical_zones: Sequence[RuntimeWarpedZone],
        loaded_blueprint: LoadedBlueprint | None = None,
        canonical_silhouette: np.ndarray | None = None,
        custom_visual_anchors: Sequence[VisualAnchor] | None = None,
    ) -> SIFTZoneAlignmentResult:
        """
        Aligns scoring zones directly to the target image using SIFT feature matching.

        Parameters
        ----------
        rectified_image : np.ndarray
            The rectified canonical target image (grayscale or BGR).
        canonical_zones : Sequence[RuntimeWarpedZone]
            Canonical scoring zones from the blueprint.
        loaded_blueprint : LoadedBlueprint | None
            Optional blueprint package for initializing cached features if not cached yet.
        canonical_silhouette : np.ndarray | None
            Optional canonical silhouette contour.
        custom_visual_anchors : Sequence[VisualAnchor] | None
            Optional active visual anchors from the interactive workbench.

        Returns
        -------
        SIFTZoneAlignmentResult
            Transformation parameters, inliers, aligned zones, and detailed execution timing.
        """
        t_start = time.perf_counter()
        timing = SIFTTimingBreakdown()

        if loaded_blueprint is not None:
            bp_obj = getattr(loaded_blueprint, "blueprint", loaded_blueprint)
            bp_id = getattr(bp_obj, "blueprint_id", "")
            if custom_visual_anchors is not None or self._cached_blueprint_id != bp_id:
                self.cache_blueprint_features(loaded_blueprint, custom_visual_anchors=custom_visual_anchors)

        if self._ref_desc is None or len(self._ref_pts) < 4:
            # Fallback if no reference features are available
            timing.latency_total_ms = (time.perf_counter() - t_start) * 1000.0
            return SIFTZoneAlignmentResult(
                is_aligned=False,
                aligned_zones=list(canonical_zones),
                timing=timing,
                ref_keypoints=self._ref_kp,
                keypoint_sources=self._ref_sources,
            )

        rect_gray = cv2.cvtColor(rectified_image, cv2.COLOR_BGR2GRAY) if rectified_image.ndim == 3 else rectified_image
        x1, y1, x2, y2 = self._zone_bbox
        h_rect, w_rect = rect_gray.shape[:2]

        # Crop corresponding region on live rectified image
        cx1 = max(0, min(w_rect - 1, x1))
        cy1 = max(0, min(h_rect - 1, y1))
        cx2 = max(0, min(w_rect, x2))
        cy2 = max(0, min(h_rect, y2))

        # ---------------------------------------------------------
        # 1. Online SIFT Feature Extraction inside Scoring Zones
        # ---------------------------------------------------------
        t_ext_0 = time.perf_counter()
        live_zone_crop = rect_gray[cy1:cy2, cx1:cx2]
        crop_lh, crop_lw = live_zone_crop.shape[:2]

        # Build live search mask around scoring zones (with dilation to accommodate expected shifts)
        live_mask = np.zeros((crop_lh, crop_lw), dtype=np.uint8)
        for z in canonical_zones:
            if "silhouette" in z.zone_id.lower():
                continue
            poly_shifted = (z.polygon.reshape(-1, 2) - np.array([cx1, cy1])).astype(np.int32)
            cv2.fillPoly(live_mask, [poly_shifted], 255)

        anchors_for_live = custom_visual_anchors
        if anchors_for_live is None and loaded_blueprint is not None:
            anchors_for_live = loaded_blueprint.blueprint.visual_anchors

        if anchors_for_live:
            sift_anchors_live = [a for a in anchors_for_live if getattr(a, "anchor_type", "hybrid") in ("hybrid", "sift_only")]
            for a in sift_anchors_live:
                ax_c, ay_c = int(round(a.x - cx1)), int(round(a.y - cy1))
                ar = max(16, int(round(a.patch_size * 0.75)))
                cv2.circle(live_mask, (ax_c, ay_c), ar, 255, -1)

        live_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31))
        live_mask = cv2.dilate(live_mask, live_kernel)

        kp_live, desc_live = self.sift.detectAndCompute(live_zone_crop, mask=live_mask)
        timing.latency_extract_ms = (time.perf_counter() - t_ext_0) * 1000.0

        mapped_kp_live = []
        if kp_live:
            for kp in kp_live:
                mapped_kp_live.append(cv2.KeyPoint(
                    x=float(kp.pt[0] + cx1),
                    y=float(kp.pt[1] + cy1),
                    size=float(kp.size),
                    angle=float(kp.angle),
                    response=float(kp.response),
                    octave=int(kp.octave),
                    class_id=int(kp.class_id),
                ))

        if desc_live is None or len(kp_live) < 4:
            timing.latency_total_ms = (time.perf_counter() - t_start) * 1000.0
            return SIFTZoneAlignmentResult(
                is_aligned=False,
                aligned_zones=list(canonical_zones),
                timing=timing,
                ref_keypoints=self._ref_kp,
                live_keypoints=mapped_kp_live,
                ref_descriptors=self._ref_desc,
                live_descriptors=desc_live,
                keypoint_sources=self._ref_sources,
            )

        live_pts = np.array([kp.pt for kp in kp_live], dtype=np.float32) + np.array([cx1, cy1], dtype=np.float32)

        # ---------------------------------------------------------
        # 2. FLANN Feature Matching & Spatial Gating
        # ---------------------------------------------------------
        t_match_0 = time.perf_counter()
        FLANN_INDEX_KDTREE = 1
        flann = cv2.FlannBasedMatcher(
            dict(algorithm=FLANN_INDEX_KDTREE, trees=5),
            dict(checks=50)
        )
        raw_matches = flann.knnMatch(self._ref_desc, desc_live, k=2)

        good_matches = []
        match_ratios = []
        keypoint_zones = []
        for match_pair in raw_matches:
            if len(match_pair) == 2:
                m, n = match_pair
                ratio = float(m.distance / (n.distance + 1e-6))
                if m.distance < self.lowe_ratio * n.distance:
                    p_ref = self._ref_pts[m.queryIdx]
                    p_live = live_pts[m.trainIdx]
                    # Spatial Distance Gate: since I_rectified is already roughly aligned,
                    # cross-matches between opposing numbers (e.g. left '4' to right '4') are filtered out.
                    if np.linalg.norm(p_live - p_ref) <= self.spatial_distance_gate_px:
                        good_matches.append(m)
                        match_ratios.append(ratio)

                        assoc_zone = "Background/ROI"
                        for z in canonical_zones:
                            if "silhouette" in z.zone_id.lower():
                                continue
                            poly = z.polygon.reshape(-1, 2).astype(np.float32)
                            if cv2.pointPolygonTest(poly, (float(p_ref[0]), float(p_ref[1])), False) >= 0:
                                assoc_zone = z.name or z.zone_id
                                break
                        if assoc_zone == "Background/ROI":
                            for z in canonical_zones:
                                if "silhouette" in z.zone_id.lower():
                                    poly = z.polygon.reshape(-1, 2).astype(np.float32)
                                    if cv2.pointPolygonTest(poly, (float(p_ref[0]), float(p_ref[1])), False) >= 0:
                                        assoc_zone = "Silhouette Body"
                                        break
                            if assoc_zone == "Background/ROI" and canonical_silhouette is not None and len(canonical_silhouette) > 0:
                                sil_poly = canonical_silhouette.reshape(-1, 2).astype(np.float32)
                                if cv2.pointPolygonTest(sil_poly, (float(p_ref[0]), float(p_ref[1])), False) >= 0:
                                    assoc_zone = "Silhouette Body"
                        keypoint_zones.append(assoc_zone)

        timing.latency_match_ms = (time.perf_counter() - t_match_0) * 1000.0

        if len(good_matches) < 4:
            timing.latency_total_ms = (time.perf_counter() - t_start) * 1000.0
            return SIFTZoneAlignmentResult(
                is_aligned=False,
                total_matches=len(good_matches),
                aligned_zones=list(canonical_zones),
                timing=timing,
                ref_keypoints=self._ref_kp,
                live_keypoints=mapped_kp_live,
                ref_descriptors=self._ref_desc,
                live_descriptors=desc_live,
                good_matches=good_matches,
                match_ratios=match_ratios,
                keypoint_zones=keypoint_zones,
                keypoint_sources=self._ref_sources,
            )

        src_matched = np.float32([self._ref_pts[m.queryIdx] for m in good_matches])
        dst_matched = np.float32([live_pts[m.trainIdx] for m in good_matches])

        # ---------------------------------------------------------
        # 3. RANSAC 2D Affine Alignment
        # ---------------------------------------------------------
        t_ransac_0 = time.perf_counter()
        M_affine, inlier_mask = cv2.estimateAffine2D(
            src_matched,
            dst_matched,
            method=cv2.RANSAC,
            ransacReprojThreshold=self.ransac_reproj_threshold_px,
        )
        timing.latency_ransac_ms = (time.perf_counter() - t_ransac_0) * 1000.0

        if M_affine is None:
            timing.latency_total_ms = (time.perf_counter() - t_start) * 1000.0
            return SIFTZoneAlignmentResult(
                is_aligned=False,
                total_matches=len(good_matches),
                aligned_zones=list(canonical_zones),
                timing=timing,
                ref_keypoints=self._ref_kp,
                live_keypoints=mapped_kp_live,
                ref_descriptors=self._ref_desc,
                live_descriptors=desc_live,
                good_matches=good_matches,
                match_ratios=match_ratios,
                keypoint_zones=keypoint_zones,
                keypoint_sources=self._ref_sources,
            )

        inliers_idx = np.where(inlier_mask.ravel() == 1)[0]
        inliers_src = src_matched[inliers_idx]
        inliers_dst = dst_matched[inliers_idx]
        inlier_cnt = len(inliers_idx)
        inlier_ratio = inlier_cnt / float(len(good_matches)) if good_matches else 0.0

        # Decompose affine matrix
        sx = float(np.linalg.norm(M_affine[0, :2]))
        sy = float(np.linalg.norm(M_affine[1, :2]))
        rot_rad = float(np.arctan2(M_affine[1, 0] - M_affine[0, 1], M_affine[0, 0] + M_affine[1, 1]))
        rot_deg = float(np.rad2deg(rot_rad))
        tx = float(M_affine[0, 2])
        ty = float(M_affine[1, 2])

        # ---------------------------------------------------------
        # 4. Non-Rigid TPS Refinement (Optional)
        # ---------------------------------------------------------
        t_tps_0 = time.perf_counter()
        tps_fitted = False
        if self.enable_tps_refinement and inlier_cnt >= 6:
            try:
                self.tps_warper.fit(inliers_src.astype(np.float64), inliers_dst.astype(np.float64))
                tps_fitted = self.tps_warper.is_fitted
            except Exception:
                tps_fitted = False
        timing.latency_tps_ms = (time.perf_counter() - t_tps_0) * 1000.0

        # Transform Scoring Zones & Silhouette Geometry
        def _warp_pts(pts_arr: np.ndarray) -> np.ndarray:
            pts_2d = pts_arr.reshape(-1, 2).astype(np.float32)
            if tps_fitted:
                tps_pts = self.tps_warper.transform_canonical_to_live(pts_2d)
                pts_homog = np.hstack([pts_2d, np.ones((len(pts_2d), 1), dtype=np.float32)])
                affine_pts = (pts_homog @ M_affine.T).astype(np.float32)
                
                # Blend TPS with affine to prevent extreme outer runaway
                diff = tps_pts - affine_pts
                dist = np.linalg.norm(diff, axis=-1, keepdims=True)
                max_dev = 6.0
                scale_tps = np.where(dist > max_dev, max_dev / (dist + 1e-6), 1.0)
                return (affine_pts + diff * scale_tps).astype(np.float32)
            else:
                pts_homog = np.hstack([pts_2d, np.ones((len(pts_2d), 1), dtype=np.float32)])
                return (pts_homog @ M_affine.T).astype(np.float32)

        aligned_zones = []
        for z in canonical_zones:
            warped_pts = _warp_pts(z.polygon)
            aligned_zones.append(RuntimeWarpedZone(
                zone_id=z.zone_id,
                polygon=warped_pts.reshape(-1, 1, 2),
                score=z.score,
                name=z.name,
                is_snapped=False,
            ))

        aligned_silhouette = None
        if canonical_silhouette is not None and len(canonical_silhouette) > 0:
            aligned_silhouette = _warp_pts(canonical_silhouette).reshape(-1, 1, 2)

        mapped_kp_live = []
        if kp_live:
            for kp in kp_live:
                mapped_kp_live.append(cv2.KeyPoint(
                    x=float(kp.pt[0] + cx1),
                    y=float(kp.pt[1] + cy1),
                    size=float(kp.size),
                    angle=float(kp.angle),
                    response=float(kp.response),
                    octave=int(kp.octave),
                    class_id=int(kp.class_id),
                ))

        total_latency = (time.perf_counter() - t_start) * 1000.0
        timing.latency_total_ms = total_latency

        return SIFTZoneAlignmentResult(
            is_aligned=True,
            scale_x=sx,
            scale_y=sy,
            rotation_deg=rot_deg,
            translation_x=tx,
            translation_y=ty,
            total_matches=len(good_matches),
            inliers_count=inlier_cnt,
            inlier_ratio=inlier_ratio,
            affine_matrix=M_affine,
            aligned_zones=aligned_zones,
            aligned_silhouette=aligned_silhouette,
            inlier_src_pts=inliers_src,
            inlier_dst_pts=inliers_dst,
            timing=timing,
            ref_keypoints=self._ref_kp,
            live_keypoints=mapped_kp_live,
            ref_descriptors=self._ref_desc,
            live_descriptors=desc_live,
            good_matches=good_matches,
            inlier_mask=inlier_mask,
            match_ratios=match_ratios,
            keypoint_zones=keypoint_zones,
            keypoint_sources=self._ref_sources,
        )
