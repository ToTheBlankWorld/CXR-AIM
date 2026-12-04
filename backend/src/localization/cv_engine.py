import csv
import cv2
import numpy as np
import logging
import os
import threading
from datetime import datetime
from typing import List, Dict, Any, Tuple, Optional

from src.localization.target_motion import align_target_frame

logger = logging.getLogger("app.cv_engine")

class CVEngine:
    def __init__(
        self,
        min_area: float = 3.0,        # Minimum pixel area (lowered to catch smaller holes at distance)
        max_area: float = 5000.0,     # Maximum pixel area
        min_circularity: float = 0.20,  # Roundness threshold (lowered to allow torn/irregular holes)
        min_solidity: float = 0.40,     # Solidity threshold (lowered to allow paper tears)
        aspect_ratio_range: Tuple[float, float] = (0.2, 5.0), # Allowable stretch ratio (widened)
        proximity_threshold_px: float = 15.0, # Max pixel distance to consider a hole as pre-existing
        min_hole_confidence: float = 0.48,    # Final acceptance threshold for hole-likelihood
        min_dark_contrast: float = 12.0,      # Minimum local darkness delta (surrounding minus candidate)
        binary_threshold: float = 15.0,        # Minimum gray-level difference for binary mask (up from 10.0)
        dark_change_threshold: float = 12.0,   # Minimum dark anomaly difference for mask (up from 8.0)
        ssim_threshold: float = 0.60          # SSIM threshold for structural damage (down from 0.70)
    ):
        self.min_area = min_area
        self.max_area = max_area
        self.min_circularity = min_circularity
        self.min_solidity = min_solidity
        self.aspect_ratio_range = aspect_ratio_range
        self.proximity_threshold_px = proximity_threshold_px
        self.min_hole_confidence = min_hole_confidence
        self.min_dark_contrast = min_dark_contrast
        self.binary_threshold = binary_threshold
        self.dark_change_threshold = dark_change_threshold
        self.ssim_threshold = ssim_threshold
        self._exclusion_mask_cache: Dict[Tuple[str, float], np.ndarray] = {}
        self.last_alignment_result: Optional[Dict[str, Any]] = None
        self._csv_lock = threading.Lock()
        self._registration_csv_path: Optional[str] = None
        self.alignment_visualization_enabled = True
        self.last_pipeline_result: Optional[Dict[str, Any]] = None
        
        # Load from config settings if available
        try:
            from app.core.config import settings
            self.sahi = getattr(settings, "SAHI_ENABLED", False)
            self.sahi_min_roi_size = getattr(settings, "SAHI_MIN_ROI_SIZE", 32.0)
            self.ai_verifier_enabled = getattr(settings, "AI_VERIFIER_ENABLED", True)
        except Exception:
            self.sahi = False
            self.sahi_min_roi_size = 32.0
            self.ai_verifier_enabled = True

    def _baseline_exclusion_mask(self, baseline_path: str, gray_base: np.ndarray) -> np.ndarray:
        """
        Builds a mask of the AprilTag quads only. Warp jitter between the baseline and after-fire
        rectifications produces strong diff artifacts at the high-contrast tag borders, so each tag
        gets a generous halo. Cached per baseline file.
        """
        cache_key = None
        try:
            import os
            cache_key = (baseline_path, os.path.getmtime(baseline_path))
            cached = self._exclusion_mask_cache.get(cache_key)
            if cached is not None:
                return cached
        except OSError:
            pass

        halo_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25))
        mask = np.zeros_like(gray_base)

        try:
            from src.calibration.apriltag_service import detect_tags
            tags = detect_tags(gray_base)
            for tag in tags:
                cv2.fillConvexPoly(mask, tag["corners"].astype(np.int32), 255)
            mask = cv2.dilate(mask, halo_kernel, iterations=1)
            logger.info(f"Baseline exclusion mask built: {len(tags)} AprilTags masked.")
        except Exception as e:
            logger.warning(f"AprilTag exclusion masking unavailable ({e}); no tag mask applied.")

        if cache_key is not None:
            if len(self._exclusion_mask_cache) > 8:
                self._exclusion_mask_cache.clear()
            self._exclusion_mask_cache[cache_key] = mask
        return mask


    @staticmethod
    def _clamp01(value: float) -> float:
        return float(min(max(value, 0.0), 1.0))

    @staticmethod
    def _normalize_aspect_score(aspect_ratio: float) -> float:
        """
        Scores compact objects highest and progressively penalizes elongated blobs.
        The score stays in [0, 1] and is symmetric around 1.0.
        """
        if aspect_ratio <= 0 or np.isnan(aspect_ratio):
            return 0.0
        log_ratio = abs(np.log(aspect_ratio))
        return float(max(0.0, 1.0 - min(log_ratio / np.log(5.0), 1.0)))

    def _score_hole_candidate(
        self,
        contour: np.ndarray,
        gray_curr: np.ndarray,
        diff_mask: np.ndarray,
        ssim_map: np.ndarray,
        blackhat_map: np.ndarray,
        transformer: Any = None,
        bullet_caliber_mm: float = 4.5
    ) -> Tuple[Optional[Dict[str, Any]], Optional[str], Dict[str, Any]]:
        """
        Build a hole-likelihood score from geometry, local darkness, and diff support.
        Returns (None, reason, metrics) when rejected,
        or (candidate_dict, None, metrics) on success.
        metrics dict is progressively populated so early rejects have partial metrics.
        """
        metrics = {}
        area = cv2.contourArea(contour)
        metrics["area"] = area
        if not (self.min_area <= area <= self.max_area):
            return None, f"area={area:.1f} not in [{self.min_area},{self.max_area}]", metrics

        perimeter = cv2.arcLength(contour, True)
        metrics["perimeter"] = perimeter
        if perimeter == 0:
            return None, "perimeter=0", metrics

        circularity = (4.0 * np.pi * area) / (perimeter ** 2)
        metrics["circularity"] = circularity
        if circularity < self.min_circularity:
            return None, f"circularity={circularity:.3f} < {self.min_circularity}", metrics

        hull = cv2.convexHull(contour)
        hull_area = cv2.contourArea(hull)
        solidity = area / hull_area if hull_area > 0 else 0.0
        metrics["solidity"] = solidity
        if solidity < self.min_solidity:
            return None, f"solidity={solidity:.3f} < {self.min_solidity}", metrics

        x, y, w, h = cv2.boundingRect(contour)
        metrics["bbox_w"] = w
        metrics["bbox_h"] = h
        if w <= 0 or h <= 0:
            return None, f"invalid_bbox w={w} h={h}", metrics

        aspect_ratio = float(w) / float(h)
        metrics["aspect_ratio"] = aspect_ratio
        if not (self.aspect_ratio_range[0] <= aspect_ratio <= self.aspect_ratio_range[1]):
            return None, f"aspect_ratio={aspect_ratio:.3f} not in {self.aspect_ratio_range}", metrics

        moments = cv2.moments(contour)
        if moments["m00"] == 0:
            return None, "m00=0", metrics

        centroid_x = float(moments["m10"] / moments["m00"])
        centroid_y = float(moments["m01"] / moments["m00"])
        equiv_diameter = float(np.sqrt(4.0 * area / np.pi))

        # Caliber-based minimum area limits to suppress small noise specs
        if transformer is not None and bullet_caliber_mm > 0:
            try:
                x_mm, y_mm = transformer.raw_pixel_to_target_mm(centroid_x, centroid_y)
                x_offset_mm, y_offset_mm = transformer.raw_pixel_to_target_mm(centroid_x + 1.0, centroid_y)
                mm_per_pixel = np.sqrt((x_offset_mm - x_mm) ** 2 + (y_offset_mm - y_mm) ** 2)
                if mm_per_pixel > 0:
                    caliber_radius_px = (bullet_caliber_mm / 2.0) / mm_per_pixel
                    expected_area = np.pi * (caliber_radius_px ** 2)
                    
                    # Bullet hole area must be between 35% and 250% of the caliber area
                    dynamic_min_area = max(self.min_area, expected_area * 0.35)
                    dynamic_max_area = expected_area * 2.5
                    
                    metrics["mm_per_pixel"] = mm_per_pixel
                    metrics["dynamic_min_area"] = dynamic_min_area
                    metrics["dynamic_max_area"] = dynamic_max_area
                    if area < dynamic_min_area or area > dynamic_max_area:
                        logger.info(f"Rejecting candidate at ({centroid_x:.1f}, {centroid_y:.1f}) - area {area:.1f} outside caliber range [{dynamic_min_area:.1f}, {dynamic_max_area:.1f}]")
                        return None, f"caliber_area={area:.1f} outside [{dynamic_min_area:.1f},{dynamic_max_area:.1f}]", metrics
                    
                    # Bullet hole equivalent diameter in mm must be within 55% to 160% of caliber
                    equiv_diameter_mm = equiv_diameter * mm_per_pixel
                    metrics["equiv_diameter_mm"] = equiv_diameter_mm
                    if not (0.55 * bullet_caliber_mm <= equiv_diameter_mm <= 1.60 * bullet_caliber_mm):
                        logger.info(f"Rejecting candidate at ({centroid_x:.1f}, {centroid_y:.1f}) - physical diameter {equiv_diameter_mm:.2f}mm outside caliber range [{0.55*bullet_caliber_mm:.2f}mm, {1.60*bullet_caliber_mm:.2f}mm]")
                        return None, f"caliber_diam={equiv_diameter_mm:.2f}mm outside [{0.55*bullet_caliber_mm:.2f},{1.60*bullet_caliber_mm:.2f}]mm", metrics

                    # Enforce tighter circularity and solidity for caliber-constrained candidates
                    # to filter out long/thin shifting target border artifacts
                    if circularity < 0.45:
                        logger.info(f"Rejecting candidate at ({centroid_x:.1f}, {centroid_y:.1f}) - circularity {circularity:.2f} < 0.45")
                        return None, f"caliber_circularity={circularity:.3f} < 0.45", metrics
                    if solidity < 0.60:
                        logger.info(f"Rejecting candidate at ({centroid_x:.1f}, {centroid_y:.1f}) - solidity {solidity:.2f} < 0.60")
                        return None, f"caliber_solidity={solidity:.3f} < 0.60", metrics
            except Exception as e:
                logger.warning(f"Error checking caliber constraints: {e}")

        img_h, img_w = gray_curr.shape[:2]
        pad = max(8, int(round(max(w, h) * 1.5)))
        x0 = max(0, x - pad)
        y0 = max(0, y - pad)
        x1 = min(img_w, x + w + pad)
        y1 = min(img_h, y + h + pad)
        patch = gray_curr[y0:y1, x0:x1]
        metrics["patch_rows"] = y1 - y0
        metrics["patch_cols"] = x1 - x0
        if patch.size == 0:
            return None, "patch_empty", metrics

        patch_ssim = ssim_map[y0:y1, x0:x1]
        patch_blackhat = blackhat_map[y0:y1, x0:x1]
        patch_diff = diff_mask[y0:y1, x0:x1]

        contour_patch = contour.copy()
        contour_patch[:, 0, 0] -= x0
        contour_patch[:, 0, 1] -= y0

        component_mask = np.zeros((y1 - y0, x1 - x0), dtype=np.uint8)
        cv2.drawContours(component_mask, [contour_patch], -1, 255, -1)
        if cv2.countNonZero(component_mask) == 0:
            return None, "component_mask_zero", metrics

        ring_exclusion = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
        component_dilated = cv2.dilate(component_mask, ring_exclusion, iterations=1)
        ring_mask = np.ones_like(component_mask, dtype=np.uint8) * 255
        ring_mask[component_dilated > 0] = 0

        component_values = patch[component_mask > 0].astype(np.float32)
        ring_values = patch[ring_mask > 0].astype(np.float32)
        metrics["n_component_pixels"] = component_values.size
        metrics["n_ring_pixels"] = ring_values.size
        if component_values.size == 0:
            return None, "component_values_empty", metrics

        comp_mean = float(np.mean(component_values))
        comp_std = float(np.std(component_values))
        if ring_values.size > 0:
            ring_mean = float(np.mean(ring_values))
            ring_std = float(np.std(ring_values))
        else:
            ring_mean = comp_mean
            ring_std = comp_std

        contrast_delta = ring_mean - comp_mean
        local_blackhat = float(np.mean(patch_blackhat[component_mask > 0])) if patch_blackhat.size > 0 else 0.0
        mean_ssim = float(np.mean(patch_ssim[component_mask > 0])) if patch_ssim.size > 0 else 1.0
        diff_overlap = float(np.count_nonzero(cv2.bitwise_and(patch_diff, component_mask))) / float(cv2.countNonZero(component_mask))

        fill_ratio = float(area) / float(w * h)
        aspect_score = self._normalize_aspect_score(aspect_ratio)
        shape_score = self._clamp01(
            (0.35 * circularity) +
            (0.25 * solidity) +
            (0.20 * aspect_score) +
            (0.20 * self._clamp01((fill_ratio - 0.08) / 0.55))
        )
        # Determine the dynamic contrast threshold based on background brightness
        # If the background is already dark (black bullseye), we cannot expect high contrast delta
        effective_min_dark_contrast = self.min_dark_contrast
        is_background_dark = ring_mean < 110.0
        if is_background_dark:
            # Scale down the threshold linearly from self.min_dark_contrast to -5.0 as background goes from 110 to 40
            ratio = max(0.0, (ring_mean - 40.0) / 70.0)
            effective_min_dark_contrast = -5.0 + ratio * (self.min_dark_contrast + 5.0)

        contrast_score = self._clamp01((contrast_delta - effective_min_dark_contrast) / 60.0)
        darkness_score = self._clamp01((255.0 - comp_mean) / 170.0)
        blackhat_score = self._clamp01(local_blackhat / 40.0)
        ssim_score = self._clamp01((1.0 - mean_ssim) / 0.55)
        diff_score = self._clamp01(diff_overlap)

        hole_confidence = self._clamp01(
            (0.26 * shape_score) +
            (0.22 * contrast_score) +
            (0.16 * darkness_score) +
            (0.14 * blackhat_score) +
            (0.10 * ssim_score) +
            (0.12 * diff_score)
        )

        metrics.update({
            "fill_ratio": fill_ratio, "shape_score": shape_score,
            "contrast_delta": contrast_delta, "contrast_score": contrast_score,
            "darkness_score": darkness_score, "blackhat_score": blackhat_score,
            "ssim_score": ssim_score, "diff_overlap": diff_overlap,
            "hole_confidence": hole_confidence, "comp_mean": comp_mean,
            "ring_mean": ring_mean, "comp_std": comp_std, "ring_std": ring_std,
            "local_blackhat": local_blackhat, "mean_ssim": mean_ssim,
            "effective_min_dark_contrast": effective_min_dark_contrast,
            "is_background_dark": is_background_dark,
        })
        if contrast_delta < effective_min_dark_contrast or hole_confidence < self.min_hole_confidence:
            return None, f"contrast={contrast_delta:.1f}<{effective_min_dark_contrast:.1f} or conf={hole_confidence:.3f}<{self.min_hole_confidence}", metrics

        # Require at least one strong signal that the blob is materially darker than its
        # surrounding context. This is the main anti-noise gate for soft gray artifacts.
        # We bypass/relax this requirement if the background is already dark.
        if not is_background_dark:
            if contrast_score < 0.30 and blackhat_score < 0.35:
                return None, f"contrast_score={contrast_score:.3f}<0.30 and blackhat_score={blackhat_score:.3f}<0.35", metrics

        if transformer is not None and bullet_caliber_mm > 0:
            try:
                x_mm, y_mm = transformer.raw_pixel_to_target_mm(centroid_x, centroid_y)
                x_offset_mm, y_offset_mm = transformer.raw_pixel_to_target_mm(centroid_x + 1.0, centroid_y)
                mm_per_pixel = np.sqrt((x_offset_mm - x_mm) ** 2 + (y_offset_mm - y_mm) ** 2)
                if mm_per_pixel > 0:
                    caliber_radius_px = (bullet_caliber_mm / 2.0) / mm_per_pixel
                else:
                    caliber_radius_px = equiv_diameter / 2.0
            except Exception:
                caliber_radius_px = equiv_diameter / 2.0
        else:
            caliber_radius_px = equiv_diameter / 2.0

        contour_pts = contour.reshape(-1, 2)
        caliber_x, caliber_y = centroid_x, centroid_y
        n_pts = len(contour_pts)
        if n_pts > 0:
            alpha = 0.2
            for _ in range(30):
                grad_x = 0.0
                grad_y = 0.0
                for pt in contour_pts:
                    px, py = pt[0], pt[1]
                    dx = px - caliber_x
                    dy = py - caliber_y
                    dist = np.sqrt(dx * dx + dy * dy)
                    if dist > 0.01:
                        factor = 1.0 - (caliber_radius_px / dist)
                        grad_x += factor * (-dx)
                        grad_y += factor * (-dy)
                    else:
                        grad_x += -caliber_radius_px
                        grad_y += -caliber_radius_px

                grad_x = (2.0 / n_pts) * grad_x
                grad_y = (2.0 / n_pts) * grad_y

                caliber_x -= alpha * grad_x
                caliber_y -= alpha * grad_y

        caliber_x = float(caliber_x)
        caliber_y = float(caliber_y)

        if len(contour) >= 5:
            try:
                (ellipse_x, ellipse_y), _, _ = cv2.fitEllipse(contour)
                ellipse_x = float(ellipse_x)
                ellipse_y = float(ellipse_y)
            except Exception:
                ellipse_x, ellipse_y = centroid_x, centroid_y
        else:
            ellipse_x, ellipse_y = centroid_x, centroid_y

        try:
            mask = np.zeros((h, w), dtype=np.uint8)
            shifted_c = contour - np.array([x, y])
            cv2.drawContours(mask, [shifted_c], -1, 255, -1)

            patch_for_weighting = gray_curr[y:y + h, x:x + w]
            inv_patch = 255.0 - patch_for_weighting.astype(np.float32)
            weighted_patch = np.where(mask == 255, inv_patch, 0.0)

            total_weight = np.sum(weighted_patch)
            if total_weight > 0:
                grid_y, grid_x = np.indices((h, w))
                weighted_x_rel = np.sum(grid_x * weighted_patch) / total_weight
                weighted_y_rel = np.sum(grid_y * weighted_patch) / total_weight
                weighted_x = float(x + weighted_x_rel)
                weighted_y = float(y + weighted_y_rel)
            else:
                weighted_x, weighted_y = centroid_x, centroid_y
        except Exception:
            weighted_x, weighted_y = centroid_x, centroid_y

        if np.isnan(caliber_x) or np.isnan(caliber_y):
            primary_x, primary_y = centroid_x, centroid_y
            selected_method = "centroid"
        else:
            primary_x, primary_y = caliber_x, caliber_y
            selected_method = "caliber_fit"

        raw_contour_pts = [pt[0].tolist() for pt in contour]

        return ({
            "x_raw": primary_x,
            "y_raw": primary_y,
            "diameter_px": equiv_diameter,
            "confidence": hole_confidence,
            "hole_confidence": hole_confidence,
            "area": float(area),
            "circularity": float(circularity),
            "solidity": float(solidity),
            "aspect_ratio": float(aspect_ratio),
            "raw_contour": raw_contour_pts,
            "centroid_x_raw": centroid_x,
            "centroid_y_raw": centroid_y,
            "ellipse_x_raw": ellipse_x,
            "ellipse_y_raw": ellipse_y,
            "caliber_x_raw": caliber_x,
            "caliber_y_raw": caliber_y,
            "weighted_x_raw": weighted_x,
            "weighted_y_raw": weighted_y,
            "selected_method": selected_method,
            "score_breakdown": {
                "shape": shape_score,
                "contrast": contrast_score,
                "darkness": darkness_score,
                "blackhat": blackhat_score,
                "ssim": ssim_score,
                "diff_support": diff_score,
                "fill_ratio": fill_ratio,
                "contrast_delta": contrast_delta,
                "comp_mean": comp_mean,
                "ring_mean": ring_mean,
                "comp_std": comp_std,
                "ring_std": ring_std
            }
        }, None, metrics)

    def align_images(self, baseline_img: np.ndarray, current_img: np.ndarray, transformer: Any = None) -> np.ndarray:
        """
        Aligns current_img to baseline_img using a motion-normalization helper.
        Falls back to current_img if alignment confidence is too low.
        """
        try:
            aligned_img, motion_result = align_target_frame(
                baseline_img=baseline_img,
                current_img=current_img,
                transformer=transformer,
                min_confidence=0.35,
            )
            self.last_alignment_result = {
                "transform_type": motion_result.transform_type,
                "confidence": motion_result.confidence,
                "feature_count": motion_result.feature_count,
                "match_count": motion_result.match_count,
                "inlier_count": motion_result.inlier_count,
                "accepted": motion_result.accepted,
                "note": motion_result.note,
                "keypoints_base": motion_result.keypoints_base,
                "keypoints_curr": motion_result.keypoints_curr,
                "inlier_ratio": motion_result.inlier_ratio,
                "mean_reprojection_error_px": motion_result.mean_reprojection_error_px,
                "median_reprojection_error_px": motion_result.median_reprojection_error_px,
                "max_reprojection_error_px": motion_result.max_reprojection_error_px,
                "homography_determinant": motion_result.homography_determinant,
                "processing_time_ms": motion_result.processing_time_ms,
            }
            if not motion_result.accepted:
                logger.info(
                    "Target motion normalization skipped or low-confidence "
                    "(type=%s, confidence=%.3f, inliers=%d, matches=%d).",
                    motion_result.transform_type,
                    motion_result.confidence,
                    motion_result.inlier_count,
                    motion_result.match_count,
                )
            return aligned_img

        except Exception as e:
            logger.error(f"Image registration failed with error: {e}. Defaulting to unaligned frame.")
            return current_img

    def compute_ssim_map(self, img1: np.ndarray, img2: np.ndarray) -> np.ndarray:
        """
        Computes the Structural Similarity Index (SSIM) map between two grayscale images.
        """
        x = img1.astype(np.float32)
        y = img2.astype(np.float32)

        C1 = 6.5025
        C2 = 58.5225

        ksize = (11, 11)
        sigma = 1.5

        mu_x = cv2.GaussianBlur(x, ksize, sigma)
        mu_y = cv2.GaussianBlur(y, ksize, sigma)

        mu_x_sq = mu_x ** 2
        mu_y_sq = mu_y ** 2
        mu_x_mu_y = mu_x * mu_y

        sigma_x_sq = cv2.GaussianBlur(x * x, ksize, sigma) - mu_x_sq
        sigma_y_sq = cv2.GaussianBlur(y * y, ksize, sigma) - mu_y_sq
        sigma_xy = cv2.GaussianBlur(x * y, ksize, sigma) - mu_x_mu_y

        # Avoid division by zero by adding constants C1 and C2
        num = (2 * mu_x_mu_y + C1) * (2 * sigma_xy + C2)
        den = (mu_x_sq + mu_y_sq + C1) * (sigma_x_sq + sigma_y_sq + C2)

        ssim_map = num / den
        return ssim_map

    @staticmethod
    def _registration_csv_path_resolved() -> str:
        dirpath = os.path.join(os.path.dirname(__file__), "..", "..", "data")
        return os.path.normpath(os.path.join(dirpath, "registration_metrics.csv"))

    def _write_registration_csv(self, session_id: str, baseline_path: str, current_path: str):
        metrics = self.last_alignment_result
        if metrics is None:
            return

        csv_path = self._registration_csv_path_resolved()
        os.makedirs(os.path.dirname(csv_path), exist_ok=True)

        file_exists = os.path.exists(csv_path)
        with self._csv_lock:
            with open(csv_path, "a", newline="") as f:
                writer = csv.writer(f)
                if not file_exists:
                    writer.writerow([
                        "timestamp", "session_id",
                        "baseline_path", "current_path",
                        "transform_type", "accepted", "confidence",
                        "keypoints_base", "keypoints_curr",
                        "good_matches", "ransac_inliers", "inlier_ratio",
                        "mean_reprojection_error_px", "median_reprojection_error_px",
                        "max_reprojection_error_px", "homography_determinant",
                        "processing_time_ms",
                    ])

                writer.writerow([
                    datetime.utcnow().isoformat(),
                    session_id,
                    os.path.basename(baseline_path) if baseline_path else "",
                    os.path.basename(current_path) if current_path else "",
                    metrics.get("transform_type", ""),
                    metrics.get("accepted", False),
                    f"{metrics.get('confidence', 0.0):.6f}",
                    metrics.get("keypoints_base", 0),
                    metrics.get("keypoints_curr", 0),
                    metrics.get("match_count", 0),
                    metrics.get("inlier_count", 0),
                    f"{metrics.get('inlier_ratio', 0.0):.6f}",
                    f"{metrics.get('mean_reprojection_error_px', 0.0):.6f}",
                    f"{metrics.get('median_reprojection_error_px', 0.0):.6f}",
                    f"{metrics.get('max_reprojection_error_px', 0.0):.6f}",
                    f"{metrics.get('homography_determinant', 0.0):.6f}",
                    f"{metrics.get('processing_time_ms', 0.0):.3f}",
                ])

    def _save_alignment_debug(self, session_id: str, baseline_img: np.ndarray, current_img: np.ndarray, aligned_img: np.ndarray):
        ts = datetime.utcnow().strftime('%Y%m%d_%H%M%S_%f')
        safe_id = session_id.replace("/", "_").replace("\\", "_").replace(":", "_")
        debug_dir = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "..", "debug", "alignment"))
        os.makedirs(debug_dir, exist_ok=True)
        prefix = f"{safe_id}_{ts}"

        cv2.imwrite(os.path.join(debug_dir, f"{prefix}_baseline.jpg"), baseline_img,
                    [int(cv2.IMWRITE_JPEG_QUALITY), 95])
        cv2.imwrite(os.path.join(debug_dir, f"{prefix}_current.jpg"), current_img,
                    [int(cv2.IMWRITE_JPEG_QUALITY), 95])
        cv2.imwrite(os.path.join(debug_dir, f"{prefix}_aligned.jpg"), aligned_img,
                    [int(cv2.IMWRITE_JPEG_QUALITY), 95])

        diff = cv2.absdiff(
            cv2.cvtColor(baseline_img, cv2.COLOR_BGR2GRAY),
            cv2.cvtColor(aligned_img, cv2.COLOR_BGR2GRAY)
        )
        diff_colored = cv2.applyColorMap(diff, cv2.COLORMAP_JET)
        cv2.imwrite(os.path.join(debug_dir, f"{prefix}_diff.jpg"), diff_colored,
                    [int(cv2.IMWRITE_JPEG_QUALITY), 95])

        h, w = baseline_img.shape[:2]
        tile = 32
        check = aligned_img.copy()
        for y in range(0, h, tile):
            for x in range(0, w, tile):
                if ((x // tile) + (y // tile)) % 2 == 0:
                    y_end = min(y + tile, h)
                    x_end = min(x + tile, w)
                    check[y:y_end, x:x_end] = baseline_img[y:y_end, x:x_end]
        cv2.imwrite(os.path.join(debug_dir, f"{prefix}_checkerboard.jpg"), check,
                    [int(cv2.IMWRITE_JPEG_QUALITY), 95])

        try:
            from PIL import Image
            b_rgb = cv2.cvtColor(baseline_img, cv2.COLOR_BGR2RGB)
            a_rgb = cv2.cvtColor(aligned_img, cv2.COLOR_BGR2RGB)
            gif_path = os.path.join(debug_dir, f"{prefix}_blink.gif")
            frames = [Image.fromarray(b_rgb), Image.fromarray(a_rgb)]
            frames[0].save(gif_path, save_all=True, append_images=frames[1:],
                           duration=500, loop=0)
            logger.info(f"Alignment debug saved: {prefix}")
        except ImportError:
            logger.debug("PIL not available; skipping blink GIF")

    def _instrument_apriltag(
        self,
        image: np.ndarray,
        label: str,
        session_id: str,
        tag_size_mm: float = 15.0,
        family: str = "tag36h11"
    ):
        from src.calibration.apriltag_service import detect_tags, get_template_tag_data, is_spatially_sorted, is_convex_quadrilateral

        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
        tags = detect_tags(gray, family, tag_size_mm)

        logger.info("AprilTag [%s] detected=%d tags", label, len(tags))
        ids = []
        for t in tags:
            ids.append(t["id"])
            c = t["corners"]
            cstr = "; ".join([f"({p[0]:.1f},{p[1]:.1f})" for p in c])
            logger.info(
                "  tag id=%d hamming=%d margin=%.4f corners=[%s]",
                t["id"], t["hamming"], t["decision_margin"], cstr
            )

            h = t.get("homography")
            if h is not None:
                h = np.asarray(h, dtype=np.float32)
                if h.shape == (3, 3):
                    src = np.array([[-1, -1], [1, -1], [1, 1], [-1, 1]], dtype=np.float32)
                    sh = np.hstack([src, np.ones((4, 1), dtype=np.float32)])
                    proj = (h @ sh.T).T
                    proj = proj[:, :2] / proj[:, 2:3]
                    det = t["corners"]
                    errs = np.linalg.norm(proj - det, axis=1)
                    logger.info(
                        "    homography_reprojection_err_px: mean=%.2f max=%.2f",
                        float(np.mean(errs)), float(np.max(errs))
                    )
        logger.info("AprilTag [%s] tag_ids=%s", label, ids)

        paper_err = None
        if len(tags) >= 3:
            try:
                import itertools
                centers_mm, corners_mm = get_template_tag_data(tag_size_mm, 20.0, 210.0, 297.0)
                ACCEPTABLE_LAYOUTS = [[0,1,2,3],[1,3,2,0],[2,3,1,0],[0,1,3,2]]
                best_err = float('inf')
                for n_tags in range(min(4, len(tags)), 2, -1):
                    for perm in itertools.permutations(tags, n_tags):
                        if n_tags == 4 and not is_spatially_sorted(np.array([p["center"] for p in perm], dtype=np.float32)):
                            continue
                        perm_ids = [p["id"] for p in perm]
                        matched = any(perm_ids == layout[:n_tags] for layout in ACCEPTABLE_LAYOUTS)
                        if not matched:
                            continue
                        src_pts = np.array([p["center"] for p in perm], dtype=np.float32)
                        dst_pts = np.array([centers_mm[i] for i in range(n_tags)], dtype=np.float32)
                        if n_tags == 4:
                            H_px2mm, _ = cv2.findHomography(src_pts, dst_pts)
                        else:
                            try:
                                H_mm2px = cv2.getAffineTransform(dst_pts.astype(np.float32), src_pts.astype(np.float32))
                                H_px2mm = np.linalg.inv(np.vstack([H_mm2px, [[0,0,1]]]))
                            except Exception:
                                H_px2mm = None
                        if H_px2mm is None:
                            continue
                        total_err = 0.0
                        for i, tag in enumerate(perm):
                            tpl = corners_mm[i]
                            H_mm2px = np.linalg.inv(H_px2mm)
                            proj = cv2.perspectiveTransform(tpl.reshape(-1,1,2), H_mm2px).reshape(4,2)
                            err = np.sum(np.linalg.norm(proj - tag["corners"], axis=1))
                            total_err += err
                        if total_err < best_err:
                            best_err = total_err
                            paper_err = best_err
                if paper_err is not None:
                    logger.info("AprilTag [%s] paper_corner_reprojection_err_px=%.2f", label, paper_err)
            except Exception as e:
                logger.debug("AprilTag [%s] paper_corner_reprojection_error not computed: %s", label, e)

        debug_dir = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "..", "debug", "alignment"))
        ts = datetime.utcnow().strftime('%Y%m%d_%H%M%S_%f')
        safe_id = session_id.replace("/", "_").replace("\\", "_").replace(":", "_")
        os.makedirs(debug_dir, exist_ok=True)
        overlay = image.copy()
        colors = [(0,255,0),(255,0,0),(0,0,255),(255,255,0),(255,0,255),(0,255,255)]
        for i, t in enumerate(tags):
            c = colors[i % len(colors)]
            pts = t["corners"].astype(np.int32).reshape((-1,1,2))
            cv2.polylines(overlay, [pts], True, c, 2)
            for j in range(4):
                cv2.circle(overlay, tuple(pts[j][0]), 4, c, -1)
            cx, cy = int(t["center"][0]), int(t["center"][1])
            cv2.putText(overlay, f"id={t['id']}", (cx+6, cy-6), cv2.FONT_HERSHEY_SIMPLEX, 0.5, c, 2)
            cv2.putText(overlay, f"h={t['hamming']} m={t['decision_margin']:.2f}", (cx+6, cy+14),
                       cv2.FONT_HERSHEY_SIMPLEX, 0.4, c, 1)
        ov_path = os.path.join(debug_dir, f"{safe_id}_{ts}_apriltag_{label}.jpg")
        cv2.imwrite(ov_path, overlay, [int(cv2.IMWRITE_JPEG_QUALITY), 95])

    def _detect_holes_modern(
        self,
        baseline_path: str,
        current_path: str,
        existing_shots: List[Dict[str, Any]],
        transformer: Any = None,
        bullet_caliber_mm: float = 4.5,
        session_id: str = None,
        pipeline_mode: Optional[str] = None,
        differencing_mode: Optional[str] = None,
        registration_mode: Optional[str] = None,
        scorecard_filter: Optional[str] = None,
        yolo_conf_thresh: Optional[float] = None,
        blueprint_id: Optional[str] = None,
        silhouette_margin_mm: Optional[float] = None,
        show_extreme_spread: Optional[bool] = None
    ) -> List[Dict[str, Any]]:
        import math
        from app.core.config import settings
        from modules.pipeline_engine import modern_pipeline_engine

        p_mode = pipeline_mode or getattr(settings, "PIPELINE_MODE", "full")
        d_mode = differencing_mode or getattr(settings, "DIFFERENCING_MODE", "hessian_only")
        r_mode = registration_mode or getattr(settings, "REGISTRATION_MODE", "tagless_sift")
        s_filter = scorecard_filter or getattr(settings, "SCORECARD_FILTER", "YOLO Verified Only")
        y_thresh = yolo_conf_thresh if yolo_conf_thresh is not None else getattr(settings, "YOLO_CONF_THRESH", 0.05)
        b_id = blueprint_id or getattr(settings, "BLUEPRINT_ID", "bp_target_lab")
        s_margin = silhouette_margin_mm if silhouette_margin_mm is not None else getattr(settings, "SILHOUETTE_MARGIN_MM", 3.0)
        show_es = show_extreme_spread if show_extreme_spread is not None else getattr(settings, "SHOW_EXTREME_SPREAD", True)

        params = {
            "baseline_image": baseline_path,
            "current_image": current_path,
            "bullet_caliber_mm": float(bullet_caliber_mm),
            "differencing_mode": d_mode,
            "registration_mode": r_mode,
            "scorecard_filter": s_filter,
            "yolo_conf_thresh": float(y_thresh),
            "blueprint_id": b_id,
            "silhouette_margin_mm": float(s_margin),
            "pipeline_mode": p_mode,
            "show_extreme_spread": bool(show_es)
        }

        pipe_res = modern_pipeline_engine.run_pipeline(params, pipeline_mode=p_mode)
        self.last_pipeline_result = pipe_res

        # Save debug artifacts for frontend tabs (Scorecard/Adjusted View, Alignment & Diff)
        if session_id:
            try:
                import base64
                upload_dir = getattr(settings, "UPLOAD_DIR", "uploads")
                visuals = pipe_res.get("visuals", {})
                
                # 1. Official Verdict & Precision Scorecard Dashboard (Stage 12)
                scorecard_data = (
                    visuals.get("stage12", {}).get("output_img", "")
                    or visuals.get("stage9", {}).get("output_img", "")
                    or visuals.get("stage4", {}).get("output_img", "")
                )
                if scorecard_data and "," in scorecard_data:
                    b64_str = scorecard_data.split(",", 1)[1]
                    scorecard_bytes = base64.b64decode(b64_str)
                    
                    scorecard_path = os.path.join(upload_dir, f"debug_scorecard_{session_id}.png")
                    with open(scorecard_path, "wb") as f:
                        f.write(scorecard_bytes)
                        
                    rectified_path = os.path.join(upload_dir, f"rectified_{session_id}.png")
                    with open(rectified_path, "wb") as f:
                        f.write(scorecard_bytes)

                # 2. Aligned image from Stage 3
                aligned_data = visuals.get("stage3", {}).get("output_img", "")
                if aligned_data and "," in aligned_data:
                    b64_str = aligned_data.split(",", 1)[1]
                    aligned_bytes = base64.b64decode(b64_str)
                    aligned_path = os.path.join(upload_dir, f"debug_aligned_{session_id}.png")
                    with open(aligned_path, "wb") as f:
                        f.write(aligned_bytes)

                # 3. Difference image from Stage 8 / Stage 5 / Stage 7
                diff_data = (
                    visuals.get("stage8", {}).get("output_img", "")
                    or visuals.get("stage5", {}).get("output_img", "")
                    or visuals.get("stage7", {}).get("output_img", "")
                )
                if diff_data and "," in diff_data:
                    b64_str = diff_data.split(",", 1)[1]
                    diff_bytes = base64.b64decode(b64_str)
                    diff_path = os.path.join(upload_dir, f"debug_diff_{session_id}.png")
                    with open(diff_path, "wb") as f:
                        f.write(diff_bytes)
            except Exception as debug_err:
                logger.warning(f"Failed to save modern pipeline debug images for session {session_id}: {debug_err}")

        raw_candidates = pipe_res.get("records", [])
        if s_filter in ("YOLO Verified Only", "yolo_only", "yolo"):
            raw_candidates = [c for c in raw_candidates if c.get("is_yolo") or c.get("verdict", "").endswith("(YOLO)")]
        self.last_candidates = pipe_res.get("all_records", raw_candidates)

        new_holes = []
        for cand in raw_candidates:
            cx = float(cand.get("x_raw", cand.get("centroid", [0, 0])[0]))
            cy = float(cand.get("y_raw", cand.get("centroid", [0, 0])[1]))
            is_new = True
            for shot in existing_shots:
                sx = float(shot.get("x_raw", shot.get("x_calibrated", 0.0)))
                sy = float(shot.get("y_raw", shot.get("y_calibrated", 0.0)))
                dist = math.hypot(cx - sx, cy - sy)
                if dist < self.proximity_threshold_px:
                    is_new = False
                    break
            if is_new:
                cand_copy = cand.copy()
                cand_copy["x_raw"] = cx
                cand_copy["y_raw"] = cy
                cand_copy["is_verified"] = cand.get("is_verified", True)
                cand_copy["selected_method"] = cand.get("selected_method", "caliber_fit")
                new_holes.append(cand_copy)

        logger.info(
            f"[cv_engine modern] Found {len(new_holes)} new holes out of {len(raw_candidates)} candidates "
            f"(mode={p_mode}, diff={d_mode}, reg={r_mode}, filter={s_filter}, latency={pipe_res.get('latencies', {}).get('total_pipeline_ms')}ms)"
        )
        return new_holes

    def detect_holes(
        self, 
        baseline_path: str, 
        current_path: str, 
        existing_shots: List[Dict[str, Any]],
        align: bool = True,
        transformer: Any = None,
        bullet_caliber_mm: float = 4.5,
        session_id: str = None,
        pipeline_mode: Optional[str] = None,
        differencing_mode: Optional[str] = None,
        registration_mode: Optional[str] = None,
        scorecard_filter: Optional[str] = None,
        yolo_conf_thresh: Optional[float] = None,
        blueprint_id: Optional[str] = None,
        silhouette_margin_mm: Optional[float] = None,
        show_extreme_spread: Optional[bool] = None,
        use_modern: Optional[bool] = None
    ) -> List[Dict[str, Any]]:
        """
        Executes the detection pipeline.
        Delegates to ModernPipelineEngine (Tiered Live or Full DAG) by default,
        with seamless fallback to legacy OpenCV SSIM differencing if requested or in case of error.
        """
        import os
        if use_modern is None:
            if os.environ.get("PILSS_TESTING") == "true":
                use_modern = False
            else:
                try:
                    from app.core.config import settings
                    use_modern = getattr(settings, "USE_MODERN_PIPELINE", True)
                except Exception:
                    use_modern = True

        if use_modern:
            try:
                return self._detect_holes_modern(
                    baseline_path=baseline_path,
                    current_path=current_path,
                    existing_shots=existing_shots,
                    transformer=transformer,
                    bullet_caliber_mm=bullet_caliber_mm,
                    session_id=session_id,
                    pipeline_mode=pipeline_mode,
                    differencing_mode=differencing_mode,
                    registration_mode=registration_mode,
                    scorecard_filter=scorecard_filter,
                    yolo_conf_thresh=yolo_conf_thresh,
                    blueprint_id=blueprint_id,
                    silhouette_margin_mm=silhouette_margin_mm,
                    show_extreme_spread=show_extreme_spread
                )
            except Exception as e:
                logger.error(f"[cv_engine] Modern pipeline execution error ({e}); falling back to legacy CV pipeline.", exc_info=True)

        self.last_candidates = []
        baseline_img = cv2.imread(baseline_path)
        current_img = cv2.imread(current_path)

        if baseline_img is None or current_img is None:
            raise ValueError("Failed to load baseline or current image from disk.")

        # Step 1: Align current image to baseline if requested (passing transformer for masked target alignment)
        if align:
            aligned_current = self.align_images(baseline_img, current_img, transformer=transformer)
        else:
            aligned_current = current_img

        if session_id is not None and self.alignment_visualization_enabled:
            try:
                self._instrument_apriltag(baseline_img, "baseline", session_id)
                self._instrument_apriltag(aligned_current, "aligned", session_id)
                if align:
                    self._instrument_apriltag(current_img, "current_raw", session_id)
            except Exception as e:
                logger.error(f"AprilTag instrumentation error: {e}")

        if self.alignment_visualization_enabled and session_id:
            import os
            _dd = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", "..", "debug", "alignment"))
            os.makedirs(_dd, exist_ok=True)
            _ts = datetime.utcnow().strftime('%Y%m%d_%H%M%S_%f')
            _si = session_id.replace("/", "_").replace("\\", "_").replace(":", "_")
            _pfx = f"{_si}_{_ts}"
            _pd = _dd
        else:
            _pd = None
            _pfx = None

        # Step 2: Grayscale and light denoise
        gray_base = cv2.cvtColor(baseline_img, cv2.COLOR_BGR2GRAY)
        gray_curr = cv2.cvtColor(aligned_current, cv2.COLOR_BGR2GRAY)
        
        blur_base = cv2.GaussianBlur(gray_base, (3, 3), 0)
        blur_curr = cv2.GaussianBlur(gray_curr, (3, 3), 0)
        if _pd:
            cv2.imwrite(os.path.join(_pd, f"{_pfx}_gray_baseline.jpg"), blur_base, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
            cv2.imwrite(os.path.join(_pd, f"{_pfx}_gray_aligned.jpg"), blur_curr, [int(cv2.IMWRITE_JPEG_QUALITY), 95])

        # Normalize brightness to handle auto-exposure changes
        mean_base = np.mean(blur_base)
        mean_curr = np.mean(blur_curr)
        if mean_curr > 0:
            scale_factor = mean_base / mean_curr
            scale_factor = min(max(scale_factor, 0.7), 1.3) # Cap to avoid extreme noise scaling
            blur_curr = np.clip(blur_curr * scale_factor, 0, 255).astype(np.uint8)

        # Step 3: Extract edges of baseline target markings to exclude only boundary transitions (camera shift/drift protection)
        edges_base = cv2.Canny(blur_base, 80, 200)
        edge_dilation_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
        dilated_edges = cv2.dilate(edges_base, edge_dilation_kernel, iterations=1)
 
        # Step 4: Difference masks
        # Prefer dark anomalies over bright flicker because bullet holes should appear as
        # darker localized damage on the printed target.
        signed_diff = blur_base.astype(np.int16) - blur_curr.astype(np.int16)
        diff_gray = np.abs(signed_diff).astype(np.uint8)
        dark_change_mask = np.where(signed_diff > self.dark_change_threshold, 255, 0).astype(np.uint8)
        if _pd:
            cv2.imwrite(os.path.join(_pd, f"{_pfx}_directed_diff.jpg"), dark_change_mask, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
        _, diff_binary_a = cv2.threshold(diff_gray, self.binary_threshold, 255, cv2.THRESH_BINARY)
        diff_binary_a = cv2.bitwise_and(diff_binary_a, dark_change_mask)
        diff_binary_a = cv2.bitwise_and(diff_binary_a, cv2.bitwise_not(dilated_edges))
 
        # Method B: SSIM Difference
        ssim_map = self.compute_ssim_map(blur_base, blur_curr)
        if _pd:
            cv2.imwrite(os.path.join(_pd, f"{_pfx}_ssim_map.jpg"), (ssim_map * 255).astype(np.uint8), [int(cv2.IMWRITE_JPEG_QUALITY), 95])
        ssim_diff_binary = np.where((ssim_map < self.ssim_threshold) & (signed_diff > 0), 255, 0).astype(np.uint8)
        diff_binary_b = cv2.bitwise_and(ssim_diff_binary, cv2.bitwise_not(dilated_edges))
 
        # Combine Method A and Method B using bitwise OR
        diff_binary = cv2.bitwise_or(diff_binary_a, diff_binary_b)
        if _pd:
            cv2.imwrite(os.path.join(_pd, f"{_pfx}_combined_binary.jpg"), diff_binary, [int(cv2.IMWRITE_JPEG_QUALITY), 95])

        # Mask out AprilTags to prevent false detections on high-contrast tag borders
        exclusion = self._baseline_exclusion_mask(baseline_path, gray_base)
        if _pd:
            cv2.imwrite(os.path.join(_pd, f"{_pfx}_apriltag_exclusion.jpg"), exclusion, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
        diff_binary = cv2.bitwise_and(diff_binary, cv2.bitwise_not(exclusion))

        # Mask out region outside the target paper boundary if corners are not the default full-image corners
        img_h, img_w = diff_binary.shape
        paper_mask = np.ones((img_h, img_w), dtype=np.uint8) * 255
        if transformer is not None and hasattr(transformer, "corners_pixel") and transformer.corners_pixel is not None:
            corners = transformer.corners_pixel
            # If corners are not the full image (check if TL is 0,0 and BR is close to full width,height or 999,999)
            is_default = (
                np.allclose(corners[0], [0, 0]) and 
                (np.allclose(corners[2], [img_w - 1, img_h - 1]) or np.allclose(corners[2], [999, 999]))
            )
            if not is_default:
                paper_mask = np.zeros((img_h, img_w), dtype=np.uint8)
                pts_int = np.array(corners, dtype=np.int32).reshape((-1, 1, 2))
                cv2.fillPoly(paper_mask, [pts_int], 255)
                
                # Erode the paper mask to ignore border artifacts (shifts, edge shadows, etc.)
                # 15 pixels is a safe, robust margin to prevent false detections along the paper borders
                erosion_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31))
                paper_mask = cv2.erode(paper_mask, erosion_kernel, iterations=1)
                
                logger.info("Constraining differencing region to eroded target paper quadrilateral mask (15px margin).")
                
        diff_binary = cv2.bitwise_and(diff_binary, paper_mask)
        if _pd:
            cv2.imwrite(os.path.join(_pd, f"{_pfx}_paper_mask.jpg"), paper_mask, [int(cv2.IMWRITE_JPEG_QUALITY), 95])

        # Step 5: Morphological Operations (Opening to remove noise, Closing to fill holes)
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        cleaned = cv2.morphologyEx(diff_binary, cv2.MORPH_OPEN, kernel, iterations=1)
        cleaned = cv2.morphologyEx(cleaned, cv2.MORPH_CLOSE, kernel, iterations=1)
        if _pd:
            cv2.imwrite(os.path.join(_pd, f"{_pfx}_morphology.jpg"), cleaned, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
        blackhat_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (21, 21))
        blackhat_map = cv2.morphologyEx(blur_curr, cv2.MORPH_BLACKHAT, blackhat_kernel)

        # Save pipeline debug images for verification
        if session_id is not None:
            try:
                import os
                upload_dir = os.path.dirname(current_path)
                aligned_debug_path = os.path.join(upload_dir, f"debug_aligned_{session_id}.png")
                diff_debug_path = os.path.join(upload_dir, f"debug_diff_{session_id}.png")
                cv2.imwrite(aligned_debug_path, aligned_current)
                cv2.imwrite(diff_debug_path, cleaned)
            except Exception as e:
                logger.error(f"Failed to save initial CV pipeline debug frames: {e}")

        # Step 6: Find contours
        contours, _ = cv2.findContours(cleaned, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        
        new_holes = []
        accepted_contours = []
        rejected_contours = []
        contour_metrics_rows = []
        
        for c in contours:
            candidate, rejection, metrics_row = self._score_hole_candidate(
                contour=c,
                gray_curr=gray_curr,
                diff_mask=cleaned,
                ssim_map=ssim_map,
                blackhat_map=blackhat_map,
                transformer=transformer,
                bullet_caliber_mm=bullet_caliber_mm
            )
            if candidate is None:
                metrics_row["rejected"] = True
                metrics_row["rejection_reason"] = rejection
                contour_metrics_rows.append(metrics_row)
                rejected_contours.append((c, rejection))
                continue

            centroid_x = candidate["centroid_x_raw"]
            centroid_y = candidate["centroid_y_raw"]

            # Ensure candidate centroid is strictly within the target sheet boundaries (excluding borders)
            if transformer is not None and hasattr(transformer, "corners_pixel") and transformer.corners_pixel is not None:
                corners = transformer.corners_pixel
                is_default = (
                    np.allclose(corners[0], [0, 0]) and 
                    (np.allclose(corners[2], [img_w - 1, img_h - 1]) or np.allclose(corners[2], [999, 999]))
                )
                if not is_default:
                    pts_poly = np.array(corners, dtype=np.float32)
                    dist = cv2.pointPolygonTest(pts_poly, (centroid_x, centroid_y), True)
                    if dist < 15.0:
                        logger.info("Rejecting candidate at (%.1f, %.1f) near/outside paper boundary (dist=%.1fpx).", centroid_x, centroid_y, dist)
                        metrics_row["rejected"] = True
                        metrics_row["rejection_reason"] = f"near_paper_edge dist={dist:.1f}px"
                        contour_metrics_rows.append(metrics_row)
                        rejected_contours.append((c, f"near_paper_edge dist={dist:.1f}px"))
                        continue

            # Step 7: Deduplicate candidate against existing shots list
            is_new = True
            duplicate_dist = None
            for shot in existing_shots:
                dist = np.sqrt((candidate["x_raw"] - shot["x_raw"])**2 + (candidate["y_raw"] - shot["y_raw"])**2)
                # If within threshold distance, this hole was already captured
                if dist < self.proximity_threshold_px:
                    is_new = False
                    duplicate_dist = dist
                    break

            if is_new:
                accepted_contours.append(c)
                candidate_copy = candidate.copy()
                candidate_copy["is_verified"] = False  # default for candidates list
                
                if self.ai_verifier_enabled:
                    # --- AI Verification Layer ---
                    try:
                        from src.localization.ai_verifier import ai_verifier
                        
                        equiv_diameter = candidate["diameter_px"]
                        circularity = candidate["circularity"]
                        solidity = candidate["solidity"]
                        aspect_ratio = candidate["aspect_ratio"]
                        
                        use_sahi_for_candidate = self.sahi and (equiv_diameter < self.sahi_min_roi_size)
                        
                        is_verified, ai_confidence, cls_name = ai_verifier.verify_candidate_roi(
                            aligned_current, 
                            candidate["x_raw"], 
                            candidate["y_raw"], 
                            equiv_diameter, 
                            use_sahi=use_sahi_for_candidate,
                            circularity=circularity,
                            solidity=solidity,
                            aspect_ratio=aspect_ratio
                        )
                        
                        if not is_verified:
                            logger.info("Rejecting candidate at (%.1f, %.1f) - AI verification failed.", candidate["x_raw"], candidate["y_raw"])
                            self.last_candidates.append(candidate_copy)
                            accepted_contours.pop()
                            metrics_row["rejected"] = True
                            metrics_row["rejection_reason"] = f"AI_rejected conf={ai_confidence:.3f}"
                            contour_metrics_rows.append(metrics_row)
                            rejected_contours.append((c, f"AI_rejected conf={ai_confidence:.3f}"))
                            continue
                            
                        # Blend OpenCV shape/contrast confidence with YOLO confidence
                        if "fallback" in cls_name:
                            final_confidence = candidate["confidence"]
                        else:
                            # Blend: 70% YOLO confidence + 30% PILSS shape/contrast confidence
                            final_confidence = 0.7 * ai_confidence + 0.3 * candidate["confidence"]
                            final_confidence = min(max(final_confidence, 0.0), 1.0)
                        
                        candidate["confidence"] = final_confidence
                        candidate["verification_method"] = "ai_verifier:" + cls_name
                        candidate_copy["is_verified"] = True
                        candidate_copy["confidence"] = final_confidence
                        candidate_copy["verification_method"] = "ai_verifier:" + cls_name
                        
                    except Exception as e:
                        logger.error(f"Error during AI verification layer call: {e}. Falling back to classical confidence.")
                        candidate["verification_method"] = "classical_fallback"
                        candidate_copy["is_verified"] = True
                        candidate_copy["verification_method"] = "classical_fallback"
                else:
                    candidate["verification_method"] = "classical_cv"
                    candidate_copy["is_verified"] = True
                    candidate_copy["verification_method"] = "classical_cv"

                metrics_row["rejected"] = False
                metrics_row["rejection_reason"] = ""
                contour_metrics_rows.append(metrics_row)
                self.last_candidates.append(candidate_copy)
                new_holes.append(candidate)
            else:
                metrics_row["rejected"] = True
                metrics_row["rejection_reason"] = f"duplicate dist={duplicate_dist:.1f}px"
                contour_metrics_rows.append(metrics_row)
                rejected_contours.append((c, f"duplicate dist={duplicate_dist:.1f}px"))

        # Overwrite debug images with high-visibility labeled markings of all detected holes
        if session_id is not None and len(new_holes) > 0:
            try:
                import os
                upload_dir = os.path.dirname(current_path)
                aligned_debug_path = os.path.join(upload_dir, f"debug_aligned_{session_id}.png")
                diff_debug_path = os.path.join(upload_dir, f"debug_diff_{session_id}.png")

                # Make color copies for drawing
                diff_color = cv2.cvtColor(cleaned, cv2.COLOR_GRAY2BGR)
                aligned_debug_img = aligned_current.copy()

                for idx, hole in enumerate(new_holes):
                    hx = int(hole["x_raw"])
                    hy = int(hole["y_raw"])
                    r_px = int(hole["diameter_px"] / 2.0)
                    contour_pts = np.array(hole["raw_contour"], dtype=np.int32).reshape((-1, 1, 2))

                    # Draw green contour, red outline circle, blue center point, yellow text label
                    for img_to_draw in [diff_color, aligned_debug_img]:
                        cv2.drawContours(img_to_draw, [contour_pts], -1, (0, 255, 0), 1)
                        cv2.circle(img_to_draw, (hx, hy), max(2, r_px), (0, 0, 255), 2)
                        cv2.circle(img_to_draw, (hx, hy), 1, (255, 0, 0), -1)
                        cv2.putText(
                            img_to_draw, 
                            f"H#{idx + 1}:{hole['confidence']:.2f}", 
                            (hx + r_px + 2, hy + 4),
                            cv2.FONT_HERSHEY_SIMPLEX, 
                            0.45, 
                            (0, 255, 255), 
                            1, 
                            cv2.LINE_AA
                        )

                cv2.imwrite(aligned_debug_path, aligned_debug_img)
                cv2.imwrite(diff_debug_path, diff_color)
                logger.info(f"Saved labeled CV pipeline debug frames (found {len(new_holes)} holes) for session: {session_id}")
            except Exception as e:
                logger.error(f"Failed to save labeled CV pipeline debug frames: {e}")

        if _pd:
            import csv as _csv
            csv_path = os.path.join(_pd, f"{_pfx}_contour_metrics.csv")
            csv_fields = ["contour_idx","accepted","rejection_reason",
                          "area","perimeter","circularity","solidity",
                          "aspect_ratio","bbox_w","bbox_h","fill_ratio",
                          "contrast_delta","contrast_score","darkness_score",
                          "blackhat_score","ssim_score","diff_overlap",
                          "hole_confidence","comp_mean","ring_mean",
                          "comp_std","ring_std","local_blackhat","mean_ssim",
                          "shape_score","effective_min_dark_contrast",
                          "is_background_dark","mm_per_pixel",
                          "equiv_diameter_mm","n_component_pixels","n_ring_pixels",
                          "dynamic_min_area","dynamic_max_area"]
            with open(csv_path, "w", newline="") as _f:
                w = _csv.writer(_f)
                w.writerow(csv_fields)
                for _i, _m in enumerate(contour_metrics_rows):
                    w.writerow([_i] + [_m.get(f, "") for f in csv_fields[1:]])
            cont_img = cv2.cvtColor(cleaned, cv2.COLOR_GRAY2BGR)
            cont_img = cv2.cvtColor(cont_img, cv2.COLOR_BGR2GRAY)
            cont_img = cv2.cvtColor(cont_img, cv2.COLOR_GRAY2BGR)
            bg = np.full_like(cont_img, 32)
            cont_img = cv2.addWeighted(bg, 0.5, cont_img, 0.5, 0)
            for c, reason in rejected_contours:
                cv2.drawContours(cont_img, [c], -1, (0, 0, 255), 1)
                M = cv2.moments(c)
                if M["m00"] > 0:
                    cx = int(M["m10"] / M["m00"])
                    cy = int(M["m01"] / M["m00"])
                    cv2.putText(cont_img, reason[:30], (cx, cy), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (0, 0, 255), 1, cv2.LINE_AA)
            for c in accepted_contours:
                cv2.drawContours(cont_img, [c], -1, (0, 255, 0), 2)
            cv2.imwrite(os.path.join(_pd, f"{_pfx}_contours_classified.jpg"), cont_img, [int(cv2.IMWRITE_JPEG_QUALITY), 95])

        if align and session_id is not None:
            try:
                self._write_registration_csv(session_id, baseline_path, current_path)
            except Exception as e:
                logger.error(f"Failed to write registration CSV: {e}")

            if self.alignment_visualization_enabled:
                try:
                    self._save_alignment_debug(session_id, baseline_img, current_img, aligned_current)
                except Exception as e:
                    logger.error(f"Failed to save alignment debug images: {e}")

        return new_holes

cv_engine = CVEngine()
