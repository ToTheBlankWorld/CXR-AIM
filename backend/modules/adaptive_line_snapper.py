from __future__ import annotations

import cv2
import numpy as np
from typing import Sequence

try:
    from modules.registration_models import RuntimeWarpedZone
except ImportError:
    try:
        from runtime.models import RuntimeWarpedZone
    except ImportError:
        from .registration_models import RuntimeWarpedZone


class AdaptiveLineSnapper:
    """
    Scale-Aware Line & Silhouette Snapper for Rectified Canonical Space (I_rectified):
    
    Key Features:
      1. Concentric Quad Zones (Zone 1, 2, 3):
         - Scans perpendicular 1D gradient profiles across printed lines
         - Fits infinite 2D linear regression equations (Ax + By + C = 0)
         - Computes exact corner intersections (L_{i-1} ∩ L_i) to preserve straight lines and sharp corners.
         
      2. Outer Target Silhouette:
         - Uses Blueprint Authoring White-Mask Evidence (HSV segmentation of white backing/paper vs printed target)
         - Computes Signed Distance Field (SDF) of the physical target boundary
         - Casts 1D outward normal rays for each blueprint keypoint
         - Performs continuous sub-pixel zero-crossing interpolation (target -> white transition)
         - Preserves exact authored keypoint topology (no spurious keypoints or kinks)
         - Applies curvature-preserving elastic smoothing along the contour.
    """

    def __init__(
        self,
        quad_search_margin_px: float = 16.0,
        silhouette_search_margin_px: float = 24.0,
        contour_search_margin_px: float = 16.0,
        sample_spacing_px: float = 4.0,
        min_gradient_strength: float = 18.0,
        min_contrast_ratio: float = 1.15,
    ) -> None:
        self.quad_search_margin_px = quad_search_margin_px
        self.silhouette_search_margin_px = silhouette_search_margin_px
        self.contour_search_margin_px = contour_search_margin_px
        self.sample_spacing_px = sample_spacing_px
        self.min_gradient_strength = min_gradient_strength
        self.min_contrast_ratio = min_contrast_ratio

    def snap_zones(
        self,
        rectified_image: np.ndarray,
        zones: Sequence[RuntimeWarpedZone],
    ) -> list[RuntimeWarpedZone]:
        """Snaps all scoring zones against rectified image gradient fields."""
        if not zones:
            return []

        if rectified_image.ndim == 3:
            rectified_gray = cv2.cvtColor(rectified_image, cv2.COLOR_BGR2GRAY)
        else:
            rectified_gray = rectified_image

        gx = cv2.Scharr(rectified_gray, cv2.CV_32F, 1, 0)
        gy = cv2.Scharr(rectified_gray, cv2.CV_32F, 0, 1)
        gmag = cv2.magnitude(gx, gy)

        snapped_zones: list[RuntimeWarpedZone] = []

        for z in zones:
            pts = z.polygon.reshape(-1, 2).astype(np.float32)
            if len(pts) == 4:
                # Quadrilateral scoring box (e.g. Zone 1, 2, 3)
                snapped_pts = self._snap_quad_lines(gmag, pts)
                snapped_zones.append(RuntimeWarpedZone(
                    zone_id=z.zone_id,
                    polygon=snapped_pts.reshape(-1, 1, 2),
                    score=z.score,
                    name=z.name,
                    is_snapped=True,
                ))
            else:
                # Complex zone: if it's the outer silhouette zone, use white-mask snapping
                if z.zone_id.lower() in ("outer silhouette", "silhouette", "outer_silhouette", "outer"):
                    snapped_pts = self._snap_silhouette_white_mask(rectified_image, pts)
                else:
                    snapped_pts = self._snap_contour_gradient(gmag, pts)

                snapped_zones.append(RuntimeWarpedZone(
                    zone_id=z.zone_id,
                    polygon=snapped_pts.reshape(-1, 1, 2),
                    score=z.score,
                    name=z.name,
                    is_snapped=True,
                ))

        return snapped_zones

    def snap_silhouette(
        self,
        rectified_image: np.ndarray,
        silhouette: np.ndarray | None,
    ) -> np.ndarray | None:
        """
        Snaps outer silhouette contour to physical paper boundary using
        authoring-time white mask & signed distance field (SDF) evidence.
        """
        if silhouette is None or len(silhouette) < 4:
            return silhouette

        pts = silhouette.reshape(-1, 2).astype(np.float32)
        snapped = self._snap_silhouette_white_mask(rectified_image, pts)
        return snapped.reshape(-1, 1, 2)

    def _snap_silhouette_white_mask(
        self,
        rectified_image: np.ndarray,
        pts: np.ndarray,
    ) -> np.ndarray:
        """
        Snaps silhouette keypoints by finding the zero-crossing along outward normal rays
        in the authoring-style White Mask / Target Mask Signed Distance Field.
        """
        h, w = rectified_image.shape[:2]
        n = len(pts)
        if n < 4:
            return pts

        # 1. Build White Mask and Target Mask Evidence
        if rectified_image.ndim == 3:
            hsv = cv2.cvtColor(rectified_image, cv2.COLOR_BGR2HSV)
            white = cv2.inRange(hsv, np.array([0, 0, 145], dtype=np.uint8), np.array([179, 85, 255], dtype=np.uint8))
            orange = cv2.inRange(hsv, np.array([4, 55, 45], dtype=np.uint8), np.array([28, 255, 255], dtype=np.uint8))
            dark = cv2.inRange(hsv, np.array([0, 0, 0], dtype=np.uint8), np.array([179, 255, 95], dtype=np.uint8))
            target = cv2.bitwise_or(orange, dark)
        else:
            gray = rectified_image
            white = cv2.inRange(gray, 155, 255)
            target = cv2.inRange(gray, 0, 120)

        # 2. Morphological Cleanup (close pinholes, open specks)
        k_elem = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        target_clean = cv2.morphologyEx(target, cv2.MORPH_CLOSE, k_elem, iterations=2)
        white_clean = cv2.morphologyEx(white, cv2.MORPH_CLOSE, k_elem, iterations=2)

        # 3. Compute Signed Distance Field (SDF)
        # Inside Target: Positive distance to white background
        # Inside White Background: Negative distance (positive distance to target)
        dist_to_white = cv2.distanceTransform(cv2.bitwise_not(white_clean), cv2.DIST_L2, 5)
        dist_to_target = cv2.distanceTransform(cv2.bitwise_not(target_clean), cv2.DIST_L2, 5)
        sdf_raw = dist_to_white.astype(np.float32) - dist_to_target.astype(np.float32)
        sdf = cv2.GaussianBlur(sdf_raw, (7, 7), 2.0)

        centroid = pts.mean(axis=0)
        margin = int(round(self.silhouette_search_margin_px))
        offsets = np.arange(-margin, margin + 1, dtype=np.float32)

        raw_displacements = np.zeros(n, dtype=np.float32)
        normals = np.zeros((n, 2), dtype=np.float32)
        valid_mask = np.zeros(n, dtype=bool)

        for i in range(n):
            p_prev = pts[(i - 1) % n]
            p_curr = pts[i]
            p_next = pts[(i + 1) % n]

            # Compute smoothed tangent and normal vector
            v = p_next - p_prev
            norm_v = np.linalg.norm(v) + 1e-6
            tangent = v / norm_v
            normal_cand = np.array([-tangent[1], tangent[0]], dtype=np.float32)

            # Ensure outward orientation pointing away from polygon interior/centroid
            v_out = p_curr - centroid
            if np.dot(normal_cand, v_out) < 0:
                normal_cand = -normal_cand

            normals[i] = normal_cand

            # Sample 1D SDF profile along outward normal ray
            prof = []
            for off in offsets:
                pos = p_curr + normal_cand * off
                cx = max(0.0, min(float(w - 1), float(pos[0])))
                cy = max(0.0, min(float(h - 1), float(pos[1])))
                val = cv2.getRectSubPix(sdf, (1, 1), (cx, cy))[0, 0]
                prof.append(val)

            prof = np.array(prof, dtype=np.float32)

            # Find zero-crossing (boundary interface where SDF changes sign)
            zero_crossings = np.where(np.diff(np.sign(prof)))[0]
            if len(zero_crossings) > 0:
                # Select zero crossing closest to nominal position
                zc = zero_crossings[np.argmin(np.abs(offsets[zero_crossings]))]
                y1, y2 = prof[zc], prof[zc + 1]
                x1, x2 = offsets[zc], offsets[zc + 1]
                if abs(y2 - y1) > 1e-5:
                    sub_off = x1 - y1 * (x2 - x1) / (y2 - y1)
                else:
                    sub_off = x1
                raw_displacements[i] = float(np.clip(sub_off, -margin, margin))
                valid_mask[i] = True
            else:
                raw_displacements[i] = 0.0
                valid_mask[i] = False

        # 4. Interpolate missing / invalid displacements from valid neighbors
        if np.any(valid_mask):
            indices = np.arange(n)
            valid_indices = indices[valid_mask]
            valid_disps = raw_displacements[valid_mask]
            # Periodic circular interpolation
            ext_indices = np.concatenate([valid_indices - n, valid_indices, valid_indices + n])
            ext_disps = np.concatenate([valid_disps, valid_disps, valid_disps])
            interpolated_disp = np.interp(indices, ext_indices, ext_disps).astype(np.float32)
        else:
            interpolated_disp = raw_displacements

        # 5. Harmonic Low-Rank Modal Basis Projection (K=4 modes)
        # Keeps only global scale (k=0), affine shear/shift (k=1), aspect stretch (k=2), and gentle flex (k=3,4)
        # Completely eliminates high-frequency kinks, ripples, and wonkiness!
        fft_coeff = np.fft.rfft(interpolated_disp)
        filtered_fft = np.zeros_like(fft_coeff)
        k_modes = min(4, len(fft_coeff) - 1)
        filtered_fft[:k_modes + 1] = fft_coeff[:k_modes + 1]
        filtered_fft[k_modes] *= 0.5  # smooth spectral rolloff
        harmonic_disp = np.fft.irfft(filtered_fft, n=n).astype(np.float32)

        # 6. Laplacian Shape-Preserving Energy Minimization
        # Formulate: (I + lambda * L^T L) * P_star = Y_target + lambda * L^T L * P0
        # Preserves blueprint relative curvature, straight edges, and keypoint angle continuity
        Y_target = pts + normals * harmonic_disp[:, None]
        lambda_shape = 20.0

        L = np.zeros((n, n), dtype=np.float64)
        for idx in range(n):
            L[idx, idx] = 1.0
            L[idx, (idx - 1) % n] = -0.5
            L[idx, (idx + 1) % n] = -0.5

        LtL = L.T @ L
        A = np.eye(n, dtype=np.float64) + lambda_shape * LtL
        B = Y_target.astype(np.float64) + lambda_shape * (LtL @ pts.astype(np.float64))

        P_star = np.linalg.solve(A, B).astype(np.float32)
        return P_star

    def _snap_quad_lines(self, gmag: np.ndarray, pts: np.ndarray) -> np.ndarray:
        """
        Refines each of the 4 quad edges by scanning perpendicular gradient profiles,
        fits infinite 2D line equations (Ax + By + C = 0), and computes exact corner intersections.
        """
        h, w = gmag.shape[:2]
        margin = int(round(self.quad_search_margin_px))
        offsets = np.arange(-margin, margin + 1, dtype=np.float32)

        line_eqs = []

        for i in range(4):
            p1 = pts[i]
            p2 = pts[(i + 1) % 4]
            v_edge = p2 - p1
            length = float(np.linalg.norm(v_edge))

            if length < 5.0:
                A = -v_edge[1]
                B = v_edge[0]
                C = -(A * p1[0] + B * p1[1])
                line_eqs.append((A, B, C))
                continue

            tangent = v_edge / length
            normal = np.array([-tangent[1], tangent[0]], dtype=np.float32)

            num_samples = max(8, int(np.ceil(length / self.sample_spacing_px)))
            # Sample central 75% of the edge to avoid corner interference
            sample_factors = np.linspace(0.12, 0.88, num_samples)

            profile_responses = []
            for t in sample_factors:
                pt = p1 + t * v_edge
                prof = []
                for off in offsets:
                    pos = pt + normal * off
                    cx = max(0.0, min(float(w - 1), float(pos[0])))
                    cy = max(0.0, min(float(h - 1), float(pos[1])))
                    val = cv2.getRectSubPix(gmag, (1, 1), (cx, cy))[0, 0]
                    prof.append(val)
                profile_responses.append(prof)

            # Robust median gradient evidence along normal direction
            agg_response = np.median(profile_responses, axis=0)

            # Gaussian proximity prior: suppresses distant high-contrast distractors (e.g. arm / outer silhouette)
            sigma_prior = max(4.0, self.quad_search_margin_px / 2.5)
            dist_weights = np.exp(-0.5 * (offsets / sigma_prior) ** 2).astype(np.float32)
            weighted_response = agg_response * dist_weights

            peak_idx = int(np.argmax(weighted_response))
            peak_val = float(agg_response[peak_idx])
            best_offset = float(offsets[peak_idx])
            mean_val = float(np.mean(agg_response))

            confidence = peak_val / (mean_val + 1e-5)

            # 2D quadratic sub-pixel peak refinement
            sub_peak_offset = best_offset
            if 0 < peak_idx < len(agg_response) - 1:
                y_l = float(agg_response[peak_idx - 1])
                y_c = float(agg_response[peak_idx])
                y_r = float(agg_response[peak_idx + 1])
                denom = 2.0 * (y_l - 2.0 * y_c + y_r)
                if abs(denom) > 1e-5:
                    delta_sub = (y_l - y_r) / denom
                    sub_peak_offset = best_offset + np.clip(delta_sub, -0.5, 0.5)

            if confidence >= self.min_contrast_ratio and peak_val >= self.min_gradient_strength:
                p1_ref = p1 + normal * sub_peak_offset
                p2_ref = p2 + normal * sub_peak_offset
            else:
                p1_ref, p2_ref = p1, p2

            # Compute line equation: A*x + B*y + C = 0
            v_ref = p2_ref - p1_ref
            A = -v_ref[1]
            B = v_ref[0]
            C = -(A * p1_ref[0] + B * p1_ref[1])
            line_eqs.append((A, B, C))

        # Reconstruct 4 corners via adjacent line intersections: Corner_i = Line_{i-1} ∩ Line_i
        new_corners = []
        for i in range(4):
            A1, B1, C1 = line_eqs[(i - 1) % 4]
            A2, B2, C2 = line_eqs[i]

            det = A1 * B2 - A2 * B1
            if abs(det) > 1e-5:
                ix = (-C1 * B2 + C2 * B1) / det
                iy = (-A1 * C2 + A2 * C1) / det

                # Sanity guard: prevent extreme runaway
                orig = pts[i]
                d = float(np.hypot(ix - orig[0], iy - orig[1]))
                if d > self.quad_search_margin_px * 1.2:
                    scale = (self.quad_search_margin_px * 1.2) / d
                    ix = orig[0] + (ix - orig[0]) * scale
                    iy = orig[1] + (iy - orig[1]) * scale

                new_corners.append([ix, iy])
            else:
                new_corners.append(pts[i])

        return np.array(new_corners, dtype=np.float32)

    def _snap_contour_gradient(self, gmag: np.ndarray, pts: np.ndarray) -> np.ndarray:
        """
        Fallback gradient profile snapper with 1D Laplacian smoothness regularization.
        """
        h, w = gmag.shape[:2]
        n = len(pts)
        if n < 4:
            return pts

        margin = int(round(self.contour_search_margin_px))
        offsets = np.arange(-margin, margin + 1, dtype=np.float32)

        raw_displacements = np.zeros(n, dtype=np.float32)
        normals = np.zeros((n, 2), dtype=np.float32)

        for i in range(n):
            p_prev = pts[(i - 1) % n]
            p_curr = pts[i]
            p_next = pts[(i + 1) % n]

            # Compute smoothed vertex normal
            v1 = p_curr - p_prev
            v2 = p_next - p_curr
            l1 = float(np.linalg.norm(v1))
            l2 = float(np.linalg.norm(v2))

            t1 = v1 / l1 if l1 > 1e-3 else np.array([1.0, 0.0], dtype=np.float32)
            t2 = v2 / l2 if l2 > 1e-3 else np.array([1.0, 0.0], dtype=np.float32)
            tangent = (t1 + t2) / (np.linalg.norm(t1 + t2) + 1e-6)
            normal = np.array([-tangent[1], tangent[0]], dtype=np.float32)
            normals[i] = normal

            # 1D normal gradient search
            prof = []
            for off in offsets:
                pos = p_curr + normal * off
                cx = max(0.0, min(float(w - 1), float(pos[0])))
                cy = max(0.0, min(float(h - 1), float(pos[1])))
                val = cv2.getRectSubPix(gmag, (1, 1), (cx, cy))[0, 0]
                prof.append(val)

            peak_idx = int(np.argmax(prof))
            peak_val = prof[peak_idx]
            mean_val = float(np.mean(prof))

            if (peak_val / (mean_val + 1e-5)) >= self.min_contrast_ratio and peak_val >= self.min_gradient_strength:
                raw_displacements[i] = offsets[peak_idx]
            else:
                raw_displacements[i] = 0.0

        # Apply 1D Circular Gaussian Regularization
        kernel = np.array([0.15, 0.70, 0.15], dtype=np.float32)
        smoothed_disp = np.convolve(
            np.pad(raw_displacements, 1, mode="wrap"),
            kernel,
            mode="valid"
        ).astype(np.float32)

        snapped = pts + normals * smoothed_disp[:, None]
        return snapped

    def get_edge_snapping_diagnostics(
        self,
        rectified_image: np.ndarray,
        p1: np.ndarray,
        p2: np.ndarray,
    ) -> dict:
        """
        Extracts comprehensive 1D normal gradient profile diagnostics for an arbitrary line segment p1 -> p2.
        Used by the interactive Matplotlib Line Snapping Debugger.
        """
        if rectified_image.ndim == 3:
            rectified_gray = cv2.cvtColor(rectified_image, cv2.COLOR_BGR2GRAY)
        else:
            rectified_gray = rectified_image

        gx = cv2.Scharr(rectified_gray, cv2.CV_32F, 1, 0)
        gy = cv2.Scharr(rectified_gray, cv2.CV_32F, 0, 1)
        gmag = cv2.magnitude(gx, gy)

        h, w = gmag.shape[:2]
        margin = int(round(self.quad_search_margin_px))
        offsets = np.arange(-margin, margin + 1, dtype=np.float32)

        v_edge = (p2 - p1).astype(np.float32)
        length = float(np.linalg.norm(v_edge))

        if length < 5.0:
            return {
                "length": length,
                "offsets": offsets,
                "median_response": np.zeros_like(offsets),
                "profile_responses": np.zeros((1, len(offsets))),
                "peak_offset": 0.0,
                "confidence": 0.0,
                "sample_points": [p1],
                "sample_rays": [],
            }

        tangent = v_edge / length
        normal = np.array([-tangent[1], tangent[0]], dtype=np.float32)

        num_samples = max(8, int(np.ceil(length / self.sample_spacing_px)))
        sample_factors = np.linspace(0.12, 0.88, num_samples)

        sample_points = []
        sample_rays = []
        profile_responses = []

        for t in sample_factors:
            pt = p1 + t * v_edge
            sample_points.append(pt)
            sample_rays.append((pt - normal * margin, pt + normal * margin))
            prof = []
            for off in offsets:
                pos = pt + normal * off
                cx = max(0.0, min(float(w - 1), float(pos[0])))
                cy = max(0.0, min(float(h - 1), float(pos[1])))
                val = cv2.getRectSubPix(gmag, (1, 1), (cx, cy))[0, 0]
                prof.append(val)
            profile_responses.append(prof)

        profile_responses_arr = np.array(profile_responses, dtype=np.float32)
        agg_response = np.median(profile_responses_arr, axis=0)

        # Gaussian proximity prior: suppresses distant high-contrast distractors
        sigma_prior = max(4.0, self.quad_search_margin_px / 2.5)
        dist_weights = np.exp(-0.5 * (offsets / sigma_prior) ** 2).astype(np.float32)
        weighted_response = agg_response * dist_weights

        peak_idx = int(np.argmax(weighted_response))
        peak_val = float(agg_response[peak_idx])
        best_offset = float(offsets[peak_idx])
        mean_val = float(np.mean(agg_response))
        confidence = peak_val / (mean_val + 1e-5)

        # 2D quadratic sub-pixel peak interpolation on median profile
        sub_peak_offset = best_offset
        if 0 < peak_idx < len(agg_response) - 1:
            y_l = float(agg_response[peak_idx - 1])
            y_c = float(agg_response[peak_idx])
            y_r = float(agg_response[peak_idx + 1])
            denom = 2.0 * (y_l - 2.0 * y_c + y_r)
            if abs(denom) > 1e-5:
                delta_sub = (y_l - y_r) / denom
                sub_peak_offset = best_offset + np.clip(delta_sub, -0.5, 0.5)

        p1_snapped = p1 + normal * sub_peak_offset
        p2_snapped = p2 + normal * sub_peak_offset

        v_ref = p2_snapped - p1_snapped
        A = -float(v_ref[1])
        B = float(v_ref[0])
        C = -(A * float(p1_snapped[0]) + B * float(p1_snapped[1]))

        return {
            "length": length,
            "offsets": offsets,
            "median_response": agg_response,
            "profile_responses": profile_responses_arr,
            "peak_offset": sub_peak_offset,
            "confidence": confidence,
            "peak_val": peak_val,
            "mean_val": mean_val,
            "sample_points": np.array(sample_points, dtype=np.float32),
            "sample_rays": sample_rays,
            "line_eq": (A, B, C),
            "p1_snapped": p1_snapped,
            "p2_snapped": p2_snapped,
            "normal": normal,
        }

    def get_silhouette_diagnostics(
        self,
        rectified_image: np.ndarray,
        silhouette: np.ndarray,
    ) -> dict:
        """
        Extracts SDF zero-crossing, harmonic projection, and Laplacian shape regularization curves
        for the entire outer silhouette.
        """
        pts = silhouette.reshape(-1, 2).astype(np.float32)
        h, w = rectified_image.shape[:2]
        n = len(pts)

        if rectified_image.ndim == 3:
            hsv = cv2.cvtColor(rectified_image, cv2.COLOR_BGR2HSV)
            white = cv2.inRange(hsv, np.array([0, 0, 145], dtype=np.uint8), np.array([179, 85, 255], dtype=np.uint8))
            orange = cv2.inRange(hsv, np.array([4, 55, 45], dtype=np.uint8), np.array([28, 255, 255], dtype=np.uint8))
            dark = cv2.inRange(hsv, np.array([0, 0, 0], dtype=np.uint8), np.array([179, 255, 95], dtype=np.uint8))
            target = cv2.bitwise_or(orange, dark)
        else:
            gray = rectified_image
            white = cv2.inRange(gray, 155, 255)
            target = cv2.inRange(gray, 0, 120)

        k_elem = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        target_clean = cv2.morphologyEx(target, cv2.MORPH_CLOSE, k_elem, iterations=2)
        white_clean = cv2.morphologyEx(white, cv2.MORPH_CLOSE, k_elem, iterations=2)

        dist_to_white = cv2.distanceTransform(cv2.bitwise_not(white_clean), cv2.DIST_L2, 5)
        dist_to_target = cv2.distanceTransform(cv2.bitwise_not(target_clean), cv2.DIST_L2, 5)
        sdf_raw = dist_to_white.astype(np.float32) - dist_to_target.astype(np.float32)
        sdf = cv2.GaussianBlur(sdf_raw, (7, 7), 2.0)

        margin = int(round(self.silhouette_search_margin_px))
        offsets = np.arange(-margin, margin + 1, dtype=np.float32)

        raw_displacements = np.zeros(n, dtype=np.float32)
        normals = np.zeros((n, 2), dtype=np.float32)
        valid_mask = np.zeros(n, dtype=bool)

        for i in range(n):
            p_prev = pts[(i - 1) % n]
            p_curr = pts[i]
            p_next = pts[(i + 1) % n]

            v = p_next - p_prev
            norm_v = np.linalg.norm(v) + 1e-6
            tangent = v / norm_v
            normal_cand = np.array([-tangent[1], tangent[0]], dtype=np.float32)

            p_plus = p_curr + normal_cand * 8.0
            p_minus = p_curr - normal_cand * 8.0
            sdf_plus = cv2.getRectSubPix(sdf, (1, 1), (float(np.clip(p_plus[0], 0, w - 1)), float(np.clip(p_plus[1], 0, h - 1))))[0, 0]
            sdf_minus = cv2.getRectSubPix(sdf, (1, 1), (float(np.clip(p_minus[0], 0, w - 1)), float(np.clip(p_minus[1], 0, h - 1))))[0, 0]

            if sdf_plus > sdf_minus:
                normal_cand = -normal_cand

            normals[i] = normal_cand

            prof = []
            for off in offsets:
                pos = p_curr + normal_cand * off
                cx = max(0.0, min(float(w - 1), float(pos[0])))
                cy = max(0.0, min(float(h - 1), float(pos[1])))
                val = cv2.getRectSubPix(sdf, (1, 1), (cx, cy))[0, 0]
                prof.append(val)

            prof = np.array(prof, dtype=np.float32)
            zero_crossings = np.where(np.diff(np.sign(prof)))[0]
            if len(zero_crossings) > 0:
                zc = zero_crossings[np.argmin(np.abs(offsets[zero_crossings]))]
                y1, y2 = prof[zc], prof[zc + 1]
                x1, x2 = offsets[zc], offsets[zc + 1]
                sub_off = x1 - y1 * (x2 - x1) / (y2 - y1 + 1e-6) if abs(y2 - y1) > 1e-5 else x1
                raw_displacements[i] = float(np.clip(sub_off, -margin, margin))
                valid_mask[i] = True
            else:
                raw_displacements[i] = 0.0
                valid_mask[i] = False

        if np.any(valid_mask):
            indices = np.arange(n)
            v_idx = indices[valid_mask]
            v_dsp = raw_displacements[valid_mask]
            ext_idx = np.concatenate([v_idx - n, v_idx, v_idx + n])
            ext_dsp = np.concatenate([v_dsp, v_dsp, v_dsp])
            interpolated_disp = np.interp(indices, ext_idx, ext_dsp).astype(np.float32)
        else:
            interpolated_disp = raw_displacements

        fft_coeff = np.fft.rfft(interpolated_disp)
        filtered_fft = np.zeros_like(fft_coeff)
        k_modes = min(4, len(fft_coeff) - 1)
        filtered_fft[:k_modes + 1] = fft_coeff[:k_modes + 1]
        filtered_fft[k_modes] *= 0.5
        harmonic_disp = np.fft.irfft(filtered_fft, n=n).astype(np.float32)

        Y_target = pts + normals * harmonic_disp[:, None]
        lambda_shape = 20.0
        L = np.zeros((n, n), dtype=np.float64)
        for idx in range(n):
            L[idx, idx] = 1.0
            L[idx, (idx - 1) % n] = -0.5
            L[idx, (idx + 1) % n] = -0.5

        LtL = L.T @ L
        A = np.eye(n, dtype=np.float64) + lambda_shape * LtL
        B = Y_target.astype(np.float64) + lambda_shape * (LtL @ pts.astype(np.float64))
        laplacian_pts = np.linalg.solve(A, B).astype(np.float32)

        return {
            "pts": pts,
            "normals": normals,
            "raw_displacements": raw_displacements,
            "interpolated_displacements": interpolated_disp,
            "harmonic_displacements": harmonic_disp,
            "laplacian_pts": laplacian_pts,
            "valid_mask": valid_mask,
            "sdf": sdf,
        }
