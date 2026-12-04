"""
Edge Detection & Hough Transform with Ellipse Fitting Module.
Provides a parallel, feature-geometry-driven candidate extraction pipeline
for bullet hole localization and cross-validation against pixel differencing.
"""

from __future__ import annotations
from typing import List, Dict, Any, Tuple, Optional
import cv2
import numpy as np


class EllipseHoughDetector:
    """
    Parallel candidate extraction engine utilizing Edge Gradient Detection,
    Hough Circle Transform, and Algebraic Ellipse Fitting.
    """

    def __init__(
        self,
        min_radius: int = 4,
        max_radius: int = 35,
        diff_threshold: float = 12.0,
        canny_low: int = 30,
        canny_high: int = 100,
        hough_param1: float = 50.0,
        hough_param2: float = 16.0,
        min_eccentricity: float = 0.30, # Axis ratio min (minor/major)
        max_eccentricity: float = 1.0,
        min_area: float = 12.0,
        max_area: float = 3500.0,
        min_contrast_score: float = 0.15,
    ) -> None:
        self.min_radius = min_radius
        self.max_radius = max_radius
        self.diff_threshold = diff_threshold
        self.canny_low = canny_low
        self.canny_high = canny_high
        self.hough_param1 = hough_param1
        self.hough_param2 = hough_param2
        self.min_eccentricity = min_eccentricity
        self.max_eccentricity = max_eccentricity
        self.min_area = min_area
        self.max_area = max_area
        self.min_contrast_score = min_contrast_score

    def detect_candidates(
        self,
        img_current: np.ndarray,
        img_baseline: Optional[np.ndarray] = None,
        tag_mask: Optional[np.ndarray] = None,
        paper_mask: Optional[np.ndarray] = None,
        dilated_edges_mask: Optional[np.ndarray] = None,
    ) -> Tuple[List[Dict[str, Any]], Dict[str, np.ndarray]]:
        """
        Executes parallel Edge + Hough + Ellipse extraction pipeline.
        
        Returns:
            candidates: List of candidate dictionaries with geometric metrics.
            debug_maps: Dictionary of intermediate diagnostic maps (edges, gradient, accumulator).
        """
        h_img, w_img = img_current.shape[:2]
        gray_curr = cv2.cvtColor(img_current, cv2.COLOR_BGR2GRAY) if img_current.ndim == 3 else img_current.copy()
        
        # 1. Compute Masked Difference Map
        if img_baseline is not None:
            gray_base = cv2.cvtColor(img_baseline, cv2.COLOR_BGR2GRAY) if img_baseline.ndim == 3 else img_baseline.copy()
            blur_b = cv2.GaussianBlur(gray_base, (3, 3), 0)
            blur_c = cv2.GaussianBlur(gray_curr, (3, 3), 0)
            diff = np.clip(blur_b.astype(np.int16) - blur_c.astype(np.int16), 0, 255).astype(np.uint8)
        else:
            blur_c = cv2.GaussianBlur(gray_curr, (3, 3), 0)
            diff = 255 - blur_c

        # Apply suppression masks
        if dilated_edges_mask is not None:
            diff = cv2.bitwise_and(diff, cv2.bitwise_not(dilated_edges_mask))
        if tag_mask is not None:
            diff = cv2.bitwise_and(diff, cv2.bitwise_not(tag_mask))
        if paper_mask is not None:
            diff = cv2.bitwise_and(diff, paper_mask)

        # 2. Binary Diff & Canny Edge Detection
        _, diff_thresh = cv2.threshold(diff, self.diff_threshold, 255, cv2.THRESH_BINARY)
        diff_norm = cv2.normalize(diff, None, 0, 255, cv2.NORM_MINMAX)
        edges = cv2.Canny(diff_thresh, self.canny_low, self.canny_high)

        # Compute Sobel gradients
        sobel_x = cv2.Sobel(gray_curr, cv2.CV_32F, 1, 0, ksize=3)
        sobel_y = cv2.Sobel(gray_curr, cv2.CV_32F, 0, 1, ksize=3)
        grad_mag = np.hypot(sobel_x, sobel_y)

        raw_candidates: List[Dict[str, Any]] = []

        # 3. Branch A: Algebraic Ellipse Fitting on Edge Contours
        edge_contours, _ = cv2.findContours(edges, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
        
        for cnt in edge_contours:
            if len(cnt) < 5:
                continue
            
            c_area = float(cv2.contourArea(cnt))
            x, y, w, h = cv2.boundingRect(cnt)
            equiv_diam = np.sqrt(4.0 * max(1.0, c_area) / np.pi)
            
            if not (self.min_radius * 0.8 <= equiv_diam / 2.0 <= self.max_radius * 2.0):
                continue
                
            try:
                ellipse = cv2.fitEllipse(cnt)
                (cx, cy), (d1, d2), angle = ellipse
                
                if np.isnan(cx) or np.isnan(cy) or np.isnan(d1) or np.isnan(d2):
                    continue
                    
                major_axis = max(d1, d2)
                minor_axis = min(d1, d2)
                
                if minor_axis <= 2.0 or major_axis > self.max_radius * 2.5:
                    continue
                    
                axis_ratio = minor_axis / major_axis
                if not (self.min_eccentricity <= axis_ratio <= self.max_eccentricity):
                    continue
                    
                el_area = np.pi * (major_axis / 2.0) * (minor_axis / 2.0)
                if not (self.min_area <= el_area <= self.max_area):
                    continue

                if tag_mask is not None and 0 <= int(cy) < h_img and 0 <= int(cx) < w_img:
                    if tag_mask[int(cy), int(cx)] > 0:
                        continue
                if paper_mask is not None and 0 <= int(cy) < h_img and 0 <= int(cx) < w_img:
                    if paper_mask[int(cy), int(cx)] == 0:
                        continue

                score = self._compute_ellipse_contrast_score(gray_curr, (cx, cy), (major_axis, minor_axis), angle)
                if score < self.min_contrast_score:
                    continue

                t_arr = np.linspace(0, 2 * np.pi, 32, endpoint=False)
                a = major_axis / 2.0
                b = minor_axis / 2.0
                rad_ang = np.radians(angle)
                cos_a, sin_a = np.cos(rad_ang), np.sin(rad_ang)
                
                px = cx + a * np.cos(t_arr) * cos_a - b * np.sin(t_arr) * sin_a
                py = cy + a * np.cos(t_arr) * sin_a + b * np.sin(t_arr) * cos_a
                el_contour = np.stack([px, py], axis=-1).reshape(-1, 1, 2).astype(np.int32)

                peri = cv2.arcLength(cnt, True)
                circ = (4.0 * np.pi * c_area) / (peri ** 2) if peri > 0 else 0.0

                raw_candidates.append({
                    "detector_type": "edge_ellipse",
                    "centroid": (float(cx), float(cy)),
                    "bbox": (int(cx - major_axis/2), int(cy - major_axis/2), int(major_axis), int(major_axis)),
                    "contour": el_contour,
                    "ellipse": ((float(cx), float(cy)), (float(major_axis), float(minor_axis)), float(angle)),
                    "radius": float(major_axis / 2.0),
                    "area": float(el_area),
                    "perimeter": float(peri),
                    "circularity": float(circ),
                    "aspect_ratio": float(axis_ratio),
                    "confidence": float(score),
                })
            except Exception:
                continue

        # 4. Branch B: Hough Circles Transform on Normalized Difference Map
        blur_diff = cv2.GaussianBlur(diff_norm, (3, 3), 0)
        hough_circles = cv2.HoughCircles(
            blur_diff,
            cv2.HOUGH_GRADIENT,
            dp=1.0,
            minDist=max(15, self.min_radius * 2),
            param1=self.hough_param1,
            param2=self.hough_param2,
            minRadius=self.min_radius,
            maxRadius=self.max_radius,
        )

        if hough_circles is not None:
            hough_circles = np.uint16(np.around(hough_circles[0]))
            for cx, cy, r in hough_circles:
                if tag_mask is not None and 0 <= cy < h_img and 0 <= cx < w_img:
                    if tag_mask[cy, cx] > 0:
                        continue
                if paper_mask is not None and 0 <= cy < h_img and 0 <= cx < w_img:
                    if paper_mask[cy, cx] == 0:
                        continue

                r = float(r)
                area = np.pi * (r ** 2)
                if not (self.min_area <= area <= self.max_area):
                    continue

                x1 = max(0, int(cx - r))
                y1 = max(0, int(cy - r))
                x2 = min(w_img, int(cx + r))
                y2 = min(h_img, int(cy + r))
                w = max(1, x2 - x1)
                h = max(1, y2 - y1)

                score = self._compute_ellipse_contrast_score(gray_curr, (cx, cy), (2 * r, 2 * r), 0.0)
                if score < self.min_contrast_score:
                    continue

                theta = np.linspace(0, 2 * np.pi, 32, endpoint=False)
                poly_x = cx + r * np.cos(theta)
                poly_y = cy + r * np.sin(theta)
                contour = np.stack([poly_x, poly_y], axis=-1).reshape(-1, 1, 2).astype(np.int32)

                raw_candidates.append({
                    "detector_type": "hough_circle",
                    "centroid": (float(cx), float(cy)),
                    "bbox": (x1, y1, w, h),
                    "contour": contour,
                    "ellipse": ((float(cx), float(cy)), (2 * r, 2 * r), 0.0),
                    "radius": r,
                    "area": float(area),
                    "perimeter": float(2 * np.pi * r),
                    "circularity": 1.0,
                    "aspect_ratio": 1.0,
                    "confidence": float(score),
                })

        # 5. Non-Maximum Suppression (NMS)
        final_candidates = self._apply_nms(raw_candidates, overlap_thresh_px=16.0)
        for idx, cand in enumerate(final_candidates):
            cand["id"] = idx + 1

        debug_maps = {
            "masked_diff": diff,
            "canny_edges": edges,
            "gradient_magnitude": (grad_mag / (grad_mag.max() + 1e-6) * 255.0).astype(np.uint8),
        }

        return final_candidates, debug_maps

    def _compute_ellipse_contrast_score(
        self,
        gray: np.ndarray,
        center: Tuple[float, float],
        axes: Tuple[float, float],
        angle: float
    ) -> float:
        """
        Computes contrast score between inner hole patch and surrounding paper ring.
        """
        h_img, w_img = gray.shape[:2]
        cx, cy = int(center[0]), int(center[1])
        if not (0 <= cy < h_img and 0 <= cx < w_img):
            return 0.0

        d1, d2 = max(2.0, axes[0]), max(2.0, axes[1])
        r_inner = max(2, int(min(d1, d2) * 0.35))
        r_outer = max(r_inner + 4, int(max(d1, d2) * 0.85))

        y1_in = max(0, cy - r_inner)
        y2_in = min(h_img, cy + r_inner + 1)
        x1_in = max(0, cx - r_inner)
        x2_in = min(w_img, cx + r_inner + 1)
        inner_patch = gray[y1_in:y2_in, x1_in:x2_in]

        y1_out = max(0, cy - r_outer)
        y2_out = min(h_img, cy + r_outer + 1)
        x1_out = max(0, cx - r_outer)
        x2_out = min(w_img, cx + r_outer + 1)
        outer_patch = gray[y1_out:y2_out, x1_out:x2_out]

        if inner_patch.size == 0 or outer_patch.size == 0:
            return 0.0

        mean_inner = float(np.mean(inner_patch))
        mean_outer = float(np.mean(outer_patch))

        contrast = (mean_outer - mean_inner) / (mean_outer + mean_inner + 1e-5)
        return float(np.clip(contrast * 2.5, 0.0, 1.0))

    def _apply_nms(self, candidates: List[Dict[str, Any]], overlap_thresh_px: float = 16.0) -> List[Dict[str, Any]]:
        """Suppresses spatially overlapping duplicate candidate detections."""
        if not candidates:
            return []

        sorted_cands = sorted(candidates, key=lambda c: c["confidence"], reverse=True)
        accepted: List[Dict[str, Any]] = []

        for cand in sorted_cands:
            cx1, cy1 = cand["centroid"]
            is_dup = False
            for acc in accepted:
                cx2, cy2 = acc["centroid"]
                dist = np.hypot(cx1 - cx2, cy1 - cy2)
                if dist < overlap_thresh_px:
                    is_dup = True
                    break
            if not is_dup:
                accepted.append(cand)

        return accepted


def compare_candidate_pipelines(
    diff_candidates: List[Dict[str, Any]],
    hough_candidates: List[Dict[str, Any]],
    distance_threshold_px: float = 20.0,
) -> Dict[str, Any]:
    """
    Compares candidates from Method A+B Differencing against Edge + Hough + Ellipse detector.
    
    Returns:
        matched_pairs: [(diff_cand, hough_cand, distance_px)]
        unique_to_differencing: [diff_cand]
        unique_to_hough: [hough_cand]
        agreement_ratio: float (Jaccard-like consensus score)
    """
    matched_pairs = []
    matched_diff_ids = set()
    matched_hough_ids = set()

    for d_cand in diff_candidates:
        d_cx, d_cy = d_cand["centroid"]
        best_match = None
        min_dist = float("inf")

        for h_cand in hough_candidates:
            h_cx, h_cy = h_cand["centroid"]
            dist = float(np.hypot(d_cx - h_cx, d_cy - h_cy))
            if dist < distance_threshold_px and dist < min_dist:
                min_dist = dist
                best_match = h_cand

        if best_match is not None:
            matched_pairs.append({
                "diff_id": d_cand["id"],
                "hough_id": best_match["id"],
                "diff_centroid": (float(d_cx), float(d_cy)),
                "hough_centroid": (float(best_match["centroid"][0]), float(best_match["centroid"][1])),
                "distance_px": min_dist,
                "diff_cand": d_cand,
                "hough_cand": best_match,
            })
            matched_diff_ids.add(d_cand["id"])
            matched_hough_ids.add(best_match["id"])

    unique_diff = [c for c in diff_candidates if c["id"] not in matched_diff_ids]
    unique_hough = [c for c in hough_candidates if c["id"] not in matched_hough_ids]

    total_union = len(matched_pairs) + len(unique_diff) + len(unique_hough)
    agreement_ratio = (len(matched_pairs) / total_union) if total_union > 0 else 1.0

    return {
        "matched_count": len(matched_pairs),
        "unique_diff_count": len(unique_diff),
        "unique_hough_count": len(unique_hough),
        "agreement_ratio": float(agreement_ratio),
        "matched_pairs": matched_pairs,
        "unique_differencing": unique_diff,
        "unique_hough": unique_hough,
    }
