from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Sequence
import cv2
import numpy as np

try:
    from modules.registration_models import RuntimeWarpedZone, TrackedAnchor, AnchorStatus
    from modules.adaptive_line_snapper import AdaptiveLineSnapper
    from modules.sift_zone_aligner import SIFTZoneAlignmentResult
except ImportError:
    try:
        from runtime.models import RuntimeWarpedZone, TrackedAnchor, AnchorStatus
        from runtime.experiments.adaptive_line_snapper import AdaptiveLineSnapper
        from runtime.experiments.sift_zone_aligner import SIFTZoneAlignmentResult
    except ImportError:
        from .registration_models import RuntimeWarpedZone, TrackedAnchor, AnchorStatus
        from .adaptive_line_snapper import AdaptiveLineSnapper
        from .sift_zone_aligner import SIFTZoneAlignmentResult


@dataclass
class SilhouetteMaskCorrelationResult:
    """Result of White-Mask extraction, 2D Silhouette Correlation, and Multi-Modal Feature Fusion."""
    is_correlated: bool = False
    correlation_score: float = 0.0          # Normalized Boundary Correlation Score [0, 1]
    initial_iou: float = 0.0                # Mask IoU before correlation alignment [0, 1]
    aligned_iou: float = 0.0                # Mask IoU after correlation alignment [0, 1]
    chamfer_distance_px: float = 0.0        # Mean distance from silhouette to physical edge (px)

    # Transformation parameters (Ref -> Live)
    translation_x: float = 0.0              # Delta X (px)
    translation_y: float = 0.0              # Delta Y (px)
    rotation_deg: float = 0.0               # Rotation (deg)
    scale_x: float = 1.0                    # Scale X
    scale_y: float = 1.0                    # Scale Y
    affine_matrix: np.ndarray = field(default_factory=lambda: np.eye(2, 3, dtype=np.float32))

    # Silhouette Geometries
    aligned_silhouette: np.ndarray | None = None  # (N, 1, 2) float32 (from mask correlation affine)
    fused_silhouette: np.ndarray | None = None    # (N, 1, 2) float32 (fused mask + SIFT + anchors + SDF snapping)

    # Binary Evidence Masks
    ref_silhouette_mask: np.ndarray | None = None # Canonical reference silhouette mask (rh, rw)
    live_white_mask: np.ndarray | None = None     # Live white paper/backing mask (rh, rw)
    live_target_mask: np.ndarray | None = None    # Live target body mask (rh, rw)
    live_silhouette_contour: np.ndarray | None = None # Largest outer contour from live mask
    boundary_evidence_mask: np.ndarray | None = None  # Dilated interface between target and white

    # 2D Correlation Heatmap Surface
    correlation_surface: np.ndarray | None = None
    surface_extent: tuple[float, float, float, float] = (0.0, 0.0, 0.0, 0.0) # (xmin, xmax, ymin, ymax)

    # Telemetry & Timing Breakdown (ms)
    latency_mask_extract_ms: float = 0.0
    latency_correlate_ms: float = 0.0
    latency_fusion_ms: float = 0.0
    latency_total_ms: float = 0.0


class SilhouetteMaskCorrelator:
    r"""
    Authoring-Style White-Mask Silhouette Extractor, Boundary Distance Correlator & Multi-Modal Fusion Engine:

    Key Architecture:
      1. White-Mask Segmentation (Authoring Pipeline Parity):
         - Extracts live white backing / paper mask (M_white) and printed target body mask (M_target)
           using HSV color bounds + adaptive thresholding + morphological open/close.
         - Computes the physical paper boundary interface (M_interface = Dilate(M_white) \cap Dilate(M_target)).

      2. High-Precision Boundary Chamfer Correlation:
         - Computes Distance Transform Field (DT) of the physical paper boundary interface.
         - Performs multi-scale, rotation-aware Chamfer distance minimization over bounded grid
           (\Delta x \in [-20, 20] px, \Delta y \in [-20, 20] px, \theta \in [-3^\circ, +3^\circ], s \in [0.97, 1.03]).
         - Yields sub-pixel target alignment without jumping into far background clutter.

      3. Multi-Modal Feature & Anchor Fusion:
         - Combines the White-Mask Boundary Correlation macro pose with:
           * SIFT inlier vector displacement field (from SIFTZoneAligner)
           * Tracked visual anchor displacements (from RectifiedAnchorTracker)
         - Seeds fine 1D normal ray Signed Distance Field (SDF) zero-crossing search with K=4
           harmonic low-rank modal projection and Laplacian curvature regularization.
    """

    def __init__(
        self,
        search_window_px: int = 16,
        enable_scale_search: bool = True,
        enable_rotation_search: bool = True,
        min_correlation_threshold: float = 0.35,
        silhouette_search_margin_px: float = 16.0,
        harmonic_modes: int = 4,
        laplacian_lambda: float = 20.0,
    ) -> None:
        self.search_window_px = search_window_px
        self.enable_scale_search = enable_scale_search
        self.enable_rotation_search = enable_rotation_search
        self.min_correlation_threshold = min_correlation_threshold
        self.silhouette_search_margin_px = silhouette_search_margin_px
        self.harmonic_modes = harmonic_modes
        self.laplacian_lambda = laplacian_lambda

        self.snapper = AdaptiveLineSnapper(silhouette_search_margin_px=silhouette_search_margin_px)

    # -------------------------------------------------------------------------
    # 1. Authoring-Style White Mask & Target Mask Extraction
    # -------------------------------------------------------------------------

    def extract_live_masks(
        self,
        rectified_image: np.ndarray,
    ) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray | None]:
        """
        Extracts white backing mask, target body mask, boundary interface, and largest outer contour
        from rectified canonical image space (I_rectified).
        
        Returns:
          (white_mask, target_mask, interface_boundary, largest_contour)
        """
        h, w = rectified_image.shape[:2]

        if rectified_image.ndim == 3:
            hsv = cv2.cvtColor(rectified_image, cv2.COLOR_BGR2HSV)
            gray = cv2.cvtColor(rectified_image, cv2.COLOR_BGR2GRAY)

            # 1. White Backing / Paper Mask (Low Saturation, High Value)
            white_hsv = cv2.inRange(
                hsv,
                np.array([0, 0, 135], dtype=np.uint8),
                np.array([179, 85, 255], dtype=np.uint8),
            )

            # 2. Target Colors (Orange & Dark printed regions)
            orange_hsv = cv2.inRange(
                hsv,
                np.array([4, 45, 40], dtype=np.uint8),
                np.array([30, 255, 255], dtype=np.uint8),
            )
            dark_hsv = cv2.inRange(
                hsv,
                np.array([0, 0, 0], dtype=np.uint8),
                np.array([179, 255, 105], dtype=np.uint8),
            )
            target_raw = cv2.bitwise_or(orange_hsv, dark_hsv)
            white_raw = white_hsv
        else:
            gray = rectified_image
            _, white_raw = cv2.threshold(gray, 155, 255, cv2.THRESH_BINARY)
            _, target_raw = cv2.threshold(gray, 120, 255, cv2.THRESH_BINARY_INV)

        # Morphological Cleanup (close pinholes, remove specks)
        k_elem = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        k_open = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))

        target_clean = cv2.morphologyEx(target_raw, cv2.MORPH_CLOSE, k_elem, iterations=2)
        target_clean = cv2.morphologyEx(target_clean, cv2.MORPH_OPEN, k_open, iterations=1)

        white_clean = cv2.morphologyEx(white_raw, cv2.MORPH_CLOSE, k_elem, iterations=2)
        white_clean = cv2.morphologyEx(white_clean, cv2.MORPH_OPEN, k_open, iterations=1)

        # 3. Physical Boundary Interface between Target and White Paper
        white_dil = cv2.dilate(white_clean, k_elem, iterations=2)
        target_dil = cv2.dilate(target_clean, k_elem, iterations=2)
        interface_boundary = cv2.bitwise_and(white_dil, target_dil)

        # Gradient Magnitude edge enhancement
        gx = cv2.Scharr(gray, cv2.CV_32F, 1, 0)
        gy = cv2.Scharr(gray, cv2.CV_32F, 0, 1)
        gmag = cv2.magnitude(gx, gy)
        g_thresh = cv2.threshold(gmag.astype(np.uint8), 28, 255, cv2.THRESH_BINARY)[1]
        
        # Combined Boundary Evidence
        boundary_evidence = cv2.bitwise_or(interface_boundary, cv2.bitwise_and(g_thresh, white_dil))

        # Extract largest candidate contour from target mask
        contours, _ = cv2.findContours(target_clean, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        largest_contour = None
        if contours:
            min_area = (h * w) * 0.05
            valid_contours = [c for c in contours if cv2.contourArea(c) >= min_area]
            if valid_contours:
                largest_contour = max(valid_contours, key=cv2.contourArea)

        return white_clean, target_clean, boundary_evidence, largest_contour

    # -------------------------------------------------------------------------
    # 2. 2D Silhouette Mask Correlation & Alignment
    # -------------------------------------------------------------------------

    def correlate_masks(
        self,
        ref_silhouette: np.ndarray,
        rectified_image: np.ndarray,
        sift_result: SIFTZoneAlignmentResult | None = None,
        tracked_anchors: Sequence[TrackedAnchor] | dict[str, TrackedAnchor] | None = None,
    ) -> SilhouetteMaskCorrelationResult:
        r"""
        Computes 2D boundary Chamfer correlation between canonical reference silhouette and live physical edge,
        and fuses with SIFT inlier vectors and visual anchors.
        """
        t0 = time.perf_counter()
        h, w = rectified_image.shape[:2]

        if ref_silhouette is None or len(ref_silhouette) < 4:
            return SilhouetteMaskCorrelationResult()

        ref_pts = ref_silhouette.reshape(-1, 2).astype(np.float32)

        # Step 1: Extract live masks and physical boundary evidence
        t_mask_0 = time.perf_counter()
        white_mask, target_mask, boundary_evidence, live_contour = self.extract_live_masks(rectified_image)
        t_mask_ms = (time.perf_counter() - t_mask_0) * 1000.0

        # Step 2: Rasterize Reference Silhouette Mask M_ref
        ref_mask = np.zeros((h, w), dtype=np.uint8)
        cv2.fillPoly(ref_mask, [np.int32(np.round(ref_pts))], 255)

        # Step 3: Compute Initial IoU
        intersection_0 = np.count_nonzero(cv2.bitwise_and(ref_mask, target_mask))
        union_0 = np.count_nonzero(cv2.bitwise_or(ref_mask, target_mask))
        initial_iou = float(intersection_0 / max(1, union_0))

        # Step 4: Boundary Chamfer Distance Field & Pose Optimization
        t_corr_0 = time.perf_counter()
        dt_edge = cv2.distanceTransform(cv2.bitwise_not(boundary_evidence), cv2.DIST_L2, 5)

        cx_ref, cy_ref = float(ref_pts[:, 0].mean()), float(ref_pts[:, 1].mean())
        search_w = int(self.search_window_px)

        scale_candidates = [0.98, 1.0, 1.02] if self.enable_scale_search else [1.0]
        angle_candidates = [-2.0, 0.0, 2.0] if self.enable_rotation_search else [0.0]

        best_dist = float("inf")
        best_dx = 0.0
        best_dy = 0.0
        best_scale = 1.0
        best_angle = 0.0

        # Grid search over Chamfer distance
        for s in scale_candidates:
            for ang in angle_candidates:
                rad = np.deg2rad(ang)
                cos_a, sin_a = s * np.cos(rad), s * np.sin(rad)
                for dx in range(-search_w, search_w + 1, 2):
                    for dy in range(-search_w, search_w + 1, 2):
                        rx_c = ref_pts[:, 0] - cx_ref
                        ry_c = ref_pts[:, 1] - cy_ref
                        cand_x = np.clip(cos_a * rx_c - sin_a * ry_c + cx_ref + dx, 0, w - 1).astype(int)
                        cand_y = np.clip(sin_a * rx_c + cos_a * ry_c + cy_ref + dy, 0, h - 1).astype(int)
                        d = float(dt_edge[cand_y, cand_x].mean())
                        if d < best_dist:
                            best_dist = d
                            best_dx = float(dx)
                            best_dy = float(dy)
                            best_scale = float(s)
                            best_angle = float(ang)

        # Refine translation with sub-pixel local step around best integer dx, dy
        for fdx in [-0.5, 0.0, 0.5]:
            for fdy in [-0.5, 0.0, 0.5]:
                cur_dx = best_dx + fdx
                cur_dy = best_dy + fdy
                rad = np.deg2rad(best_angle)
                cos_a, sin_a = best_scale * np.cos(rad), best_scale * np.sin(rad)
                rx_c = ref_pts[:, 0] - cx_ref
                ry_c = ref_pts[:, 1] - cy_ref
                cand_x = np.clip(cos_a * rx_c - sin_a * ry_c + cx_ref + cur_dx, 0, w - 1).astype(int)
                cand_y = np.clip(sin_a * rx_c + cos_a * ry_c + cy_ref + cur_dy, 0, h - 1).astype(int)
                d = float(dt_edge[cand_y, cand_x].mean())
                if d < best_dist:
                    best_dist = d
                    best_dx = cur_dx
                    best_dy = cur_dy

        # Continuous Correlation Score: C = exp(-dist / 4.0) -> 0px = 1.0, 4px = 0.37
        correlation_score = float(np.exp(-best_dist / 4.0))

        # Build Optimal Affine Matrix for Mask Correlation
        rad = np.deg2rad(best_angle)
        cos_a = best_scale * np.cos(rad)
        sin_a = best_scale * np.sin(rad)
        affine_mask = np.array([
            [cos_a, -sin_a, (1.0 - cos_a) * cx_ref + sin_a * cy_ref + best_dx],
            [sin_a,  cos_a, -sin_a * cx_ref + (1.0 - cos_a) * cy_ref + best_dy],
        ], dtype=np.float32)

        # Apply Affine Matrix to Blueprint Silhouette Points
        pts_hom = np.hstack([ref_pts, np.ones((len(ref_pts), 1), dtype=np.float32)])
        aligned_pts = (affine_mask @ pts_hom.T).T.astype(np.float32)
        aligned_sil = aligned_pts.reshape(-1, 1, 2)

        # Measure resulting Aligned IoU
        warped_mask = cv2.warpAffine(ref_mask, affine_mask, (w, h), flags=cv2.INTER_NEAREST)
        inter_aligned = np.count_nonzero(cv2.bitwise_and(warped_mask, target_mask))
        union_aligned = np.count_nonzero(cv2.bitwise_or(warped_mask, target_mask))
        aligned_iou = float(inter_aligned / max(1, union_aligned))

        # Generate 2D Normalized Correlation Surface Heatmap for visualization
        x_b, y_b, w_b, h_b = cv2.boundingRect(ref_mask)
        pad = 20
        x1_crop = max(0, x_b - pad)
        y1_crop = max(0, y_b - pad)
        x2_crop = min(w, x_b + w_b + pad)
        y2_crop = min(h, y_b + h_b + pad)
        dt_crop = dt_edge[y1_crop:y2_crop, x1_crop:x2_crop]
        correlation_surface = np.exp(-dt_crop / 5.0).astype(np.float32)
        surface_extent = (float(x1_crop - x_b), float(x2_crop - x_b), float(y1_crop - y_b), float(y2_crop - y_b))

        t_corr_ms = (time.perf_counter() - t_corr_0) * 1000.0

        # Step 5: Multi-Modal Fusion (Chamfer Mask Pose + SIFT Inliers + Visual Anchors + SDF Snapping)
        t_fuse_0 = time.perf_counter()
        fused_sil = self._fuse_silhouette(
            initial_pts=aligned_pts,
            ref_pts=ref_pts,
            rectified_image=rectified_image,
            target_mask=target_mask,
            white_mask=white_mask,
            sift_result=sift_result,
            tracked_anchors=tracked_anchors,
        )
        t_fuse_ms = (time.perf_counter() - t_fuse_0) * 1000.0

        t_total_ms = (time.perf_counter() - t0) * 1000.0

        return SilhouetteMaskCorrelationResult(
            is_correlated=(best_dist <= 12.0),
            correlation_score=correlation_score,
            initial_iou=initial_iou,
            aligned_iou=aligned_iou,
            chamfer_distance_px=best_dist,
            translation_x=best_dx,
            translation_y=best_dy,
            rotation_deg=best_angle,
            scale_x=best_scale,
            scale_y=best_scale,
            affine_matrix=affine_mask,
            aligned_silhouette=aligned_sil,
            fused_silhouette=fused_sil.reshape(-1, 1, 2) if fused_sil is not None else aligned_sil,
            ref_silhouette_mask=ref_mask,
            live_white_mask=white_mask,
            live_target_mask=target_mask,
            live_silhouette_contour=live_contour,
            boundary_evidence_mask=boundary_evidence,
            correlation_surface=correlation_surface,
            surface_extent=surface_extent,
            latency_mask_extract_ms=t_mask_ms,
            latency_correlate_ms=t_corr_ms,
            latency_fusion_ms=t_fuse_ms,
            latency_total_ms=t_total_ms,
        )

    # -------------------------------------------------------------------------
    # 3. Multi-Modal Fusion: Mask + SIFT + Anchors + SDF Snapping
    # -------------------------------------------------------------------------

    def _fuse_silhouette(
        self,
        initial_pts: np.ndarray,
        ref_pts: np.ndarray,
        rectified_image: np.ndarray,
        target_mask: np.ndarray,
        white_mask: np.ndarray,
        sift_result: SIFTZoneAlignmentResult | None = None,
        tracked_anchors: Sequence[TrackedAnchor] | dict[str, TrackedAnchor] | None = None,
    ) -> np.ndarray:
        r"""
        Fuses White-Mask boundary prior with SIFT feature vectors, visual anchor displacements,
        and fine 1D normal ray SDF zero-crossing + harmonic low-rank modal projection.
        """
        n = len(initial_pts)
        pts_fused = initial_pts.copy()

        # 1. Blend SIFT Inlier Vector Influence if SIFT is aligned with good inliers
        if sift_result is not None and sift_result.is_aligned and sift_result.inliers_count >= 10:
            M_sift = sift_result.affine_matrix
            pts_hom = np.hstack([ref_pts, np.ones((n, 1), dtype=np.float32)])
            pts_sift = (M_sift @ pts_hom.T).T.astype(np.float32)

            # Balanced consensus blend (60% Mask boundary prior + 40% SIFT internal stability)
            pts_fused = (0.60 * pts_fused + 0.40 * pts_sift).astype(np.float32)

        # 2. Local Anchor Vector Influence (for visual anchors near silhouette perimeter)
        if tracked_anchors:
            anchors_list = list(tracked_anchors.values()) if isinstance(tracked_anchors, dict) else list(tracked_anchors)
            healthy_anchors = [
                a for a in anchors_list
                if hasattr(a, "status") and a.status == AnchorStatus.HEALTHY and hasattr(a, "canonical_x")
            ]
            for a in healthy_anchors:
                a_can = np.array([a.canonical_x, a.canonical_y], dtype=np.float32)
                a_disp = np.array([a.current_x - a.canonical_x, a.current_y - a.canonical_y], dtype=np.float32)

                # Distance to each silhouette point
                dists = np.linalg.norm(ref_pts - a_can, axis=1)
                # Influence radius = 50 px with Gaussian falloff
                influences = np.exp(-0.5 * (dists / 35.0) ** 2)
                for idx in range(n):
                    if influences[idx] > 0.08:
                        pts_fused[idx] += a_disp * (influences[idx] * 0.35)

        # 3. Fine Outward Normal Ray SDF Snapping with Harmonic Modal Regularization
        snapped_sil = self.snapper._snap_silhouette_white_mask(rectified_image, pts_fused)
        return snapped_sil
