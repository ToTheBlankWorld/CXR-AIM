import os
import cv2
import numpy as np
import logging
from typing import List, Dict, Any, Tuple, Optional

logger = logging.getLogger("app.cv_engine")

class CVEngine:
    def __init__(
        self,
        min_area: float = 15.0,      # Minimum pixel area; on the 1000x1000 warp a real hole is 100+ px², warp-border specks are 3-22 px²
        max_area: float = 5000.0,    # Maximum pixel area
        min_circularity: float = 0.30, # Roundness threshold (lowered to catch distorted holes)
        min_solidity: float = 0.50,    # Solidity threshold (lowered to catch irregular tears)
        aspect_ratio_range: Tuple[float, float] = (0.2, 5.0), # Allowable stretch ratio (widened for small pixel shapes)
        proximity_threshold_px: float = 15.0, # Max pixel distance to consider a hole as pre-existing
        border_margin_px: float = 30.0, # Candidates this close to the warp border are warp-seam artifacts, not shots
        abs_diff_threshold: int = 25,  # Min gray-level change vs baseline to count as a new mark
        sahi: Optional[bool] = None,
        sahi_min_roi_size: Optional[float] = None
    ):
        self.min_area = min_area
        self.max_area = max_area
        self.min_circularity = min_circularity
        self.min_solidity = min_solidity
        self.aspect_ratio_range = aspect_ratio_range
        self.proximity_threshold_px = proximity_threshold_px
        self.border_margin_px = border_margin_px
        self.abs_diff_threshold = abs_diff_threshold
        self._exclusion_mask_cache: Dict[Tuple[str, float], np.ndarray] = {}
        
        # Load from config settings if not supplied
        if sahi is None:
            try:
                from app.core.config import settings
                self.sahi = getattr(settings, "SAHI_ENABLED", False)
            except Exception:
                self.sahi = False
        else:
            self.sahi = sahi
            
        if sahi_min_roi_size is None:
            try:
                from app.core.config import settings
                self.sahi_min_roi_size = getattr(settings, "SAHI_MIN_ROI_SIZE", 32.0)
            except Exception:
                self.sahi_min_roi_size = 32.0
        else:
            self.sahi_min_roi_size = sahi_min_roi_size

    def _baseline_exclusion_mask(self, baseline_path: str, gray_base: np.ndarray) -> np.ndarray:
        """
        Builds a mask of baseline regions where new-hole candidates are physically impossible:
        AprilTag quads and other near-black structure. Warp jitter between the baseline and
        after-fire rectifications produces strong diff artifacts exactly at these high-contrast
        regions, so they get a generous halo. Cached per baseline file.
        """
        cache_key = None
        try:
            cache_key = (baseline_path, os.path.getmtime(baseline_path))
            cached = self._exclusion_mask_cache.get(cache_key)
            if cached is not None:
                return cached
        except OSError:
            pass

        halo_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25))

        # Near-black baseline structure: a new hole cannot appear where the baseline was already dark.
        _, strong_dark = cv2.threshold(gray_base, 70, 255, cv2.THRESH_BINARY_INV)
        mask = cv2.dilate(strong_dark, halo_kernel, iterations=1)

        # Explicit AprilTag quads, in case lighting lifts a tag above the dark threshold.
        try:
            from app.services.apriltag_service import detect_tags
            tag_mask = np.zeros_like(mask)
            tags = detect_tags(gray_base)
            for tag in tags:
                cv2.fillConvexPoly(tag_mask, tag["corners"].astype(np.int32), 255)
            tag_mask = cv2.dilate(tag_mask, halo_kernel, iterations=1)
            mask = cv2.bitwise_or(mask, tag_mask)
            logger.info(f"Baseline exclusion mask built: {len(tags)} AprilTags masked.")
        except Exception as e:
            logger.warning(f"AprilTag exclusion masking unavailable ({e}); using dark-region mask only.")

        if cache_key is not None:
            if len(self._exclusion_mask_cache) > 8:
                self._exclusion_mask_cache.clear()
            self._exclusion_mask_cache[cache_key] = mask
        return mask

    def align_images(self, baseline_img: np.ndarray, current_img: np.ndarray) -> np.ndarray:
        """
        Aligns current_img to baseline_img using ORB feature matching and Homography.
        Falls back to current_img if alignment fails.
        """
        try:
            gray_base = cv2.cvtColor(baseline_img, cv2.COLOR_BGR2GRAY)
            gray_curr = cv2.cvtColor(current_img, cv2.COLOR_BGR2GRAY)

            # Initialize ORB detector
            orb = cv2.ORB_create(nfeatures=1500)
            kp1, des1 = orb.detectAndCompute(gray_base, None)
            kp2, des2 = orb.detectAndCompute(gray_curr, None)

            if des1 is None or des2 is None or len(kp1) < 10 or len(kp2) < 10:
                logger.warning("Not enough features for image registration. Using unaligned current frame.")
                return current_img

            # Match features using Brute Force Hamming distance
            bf = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
            matches = bf.match(des1, des2)
            matches = sorted(matches, key=lambda x: x.distance)[:100]

            if len(matches) < 4:
                logger.warning("Fewer than 4 feature matches. Alignment homography calculation skipped.")
                return current_img

            # Extract location of good matches
            src_pts = np.float32([kp1[m.queryIdx].pt for m in matches]).reshape(-1, 1, 2)
            dst_pts = np.float32([kp2[m.trainIdx].pt for m in matches]).reshape(-1, 1, 2)

            # Find homography matrix using RANSAC
            H, mask = cv2.findHomography(dst_pts, src_pts, cv2.RANSAC, 5.0)

            if H is None:
                logger.warning("Homography matrix estimation failed. Using unaligned current frame.")
                return current_img

            # Warp current image to match baseline perspective
            height, width, channels = baseline_img.shape
            aligned_img = cv2.warpPerspective(current_img, H, (width, height))
            return aligned_img

        except Exception as e:
            logger.error(f"Image registration failed with error: {e}. Defaulting to unaligned frame.")
            return current_img

    def detect_holes(
        self, 
        baseline_path: str, 
        current_path: str, 
        existing_shots: List[Dict[str, Any]],
        align: bool = True,
        sahi: Optional[bool] = None,
        sahi_min_roi_size: Optional[float] = None,
        save_diff_path: Optional[str] = None
    ) -> List[Dict[str, Any]]:
        """
        Executes the hybrid detection pipeline:
        1. Loads baseline & current frame.
        2. Registers (aligns) current frame if align=True.
        3. Computes absolute difference.
        4. Thresholds & morphological cleaning.
        5. Contour-based candidate extraction.
        6. Runs YOLOv8 ROI verification or SAHI sliced verification.
        7. Deduplicates against already recorded shots in the session.
        """
        baseline_img = cv2.imread(baseline_path)
        current_img = cv2.imread(current_path)

        if baseline_img is None or current_img is None:
            raise ValueError("Failed to load baseline or current image from disk.")

        # Step 1: Align current image to baseline if requested
        if align:
            aligned_current = self.align_images(baseline_img, current_img)
        else:
            aligned_current = current_img

        # Step 2: Grayscale and Blur
        gray_base = cv2.cvtColor(baseline_img, cv2.COLOR_BGR2GRAY)
        gray_curr = cv2.cvtColor(aligned_current, cv2.COLOR_BGR2GRAY)
        
        blur_base = cv2.GaussianBlur(gray_base, (5, 5), 0)
        blur_curr = cv2.GaussianBlur(gray_curr, (5, 5), 0)

        # Normalize brightness to handle auto-exposure changes
        mean_base = np.mean(blur_base)
        mean_curr = np.mean(blur_curr)
        if mean_curr > 0:
            scale_factor = mean_base / mean_curr
            scale_factor = min(max(scale_factor, 0.7), 1.3) # Cap to avoid extreme noise scaling
            blur_curr = np.clip(blur_curr * scale_factor, 0, 255).astype(np.uint8)

        # Step 3: Binarize baseline using Otsu to get the optimal threshold for the target sheet
        thresh_val, bin_base = cv2.threshold(blur_base, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
        
        # Binarize current frame using the exact same threshold value (since current is already normalized)
        _, bin_curr = cv2.threshold(blur_curr, thresh_val, 255, cv2.THRESH_BINARY_INV)

        # Dilate the baseline markings to create a safety mask around all pre-existing target rings/lines
        dilation_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
        dilated_base = cv2.dilate(bin_base, dilation_kernel, iterations=1)

        # Step 4: Directed binary difference: find dark spots in current that were NOT in the dilated baseline.
        # The Otsu threshold is dominated by the black AprilTags, so faint gray holes only partially
        # binarize through bin_curr; OR-ing in the per-pixel absolute difference recovers their full shape.
        abs_diff = cv2.absdiff(blur_base, blur_curr)
        _, abs_diff_bin = cv2.threshold(abs_diff, self.abs_diff_threshold, 255, cv2.THRESH_BINARY)
        candidate_mask = cv2.bitwise_or(bin_curr, abs_diff_bin)
        diff_binary = cv2.bitwise_and(candidate_mask, cv2.bitwise_not(dilated_base))

        # Suppress AprilTag quads and near-black baseline structure (with halo): new holes
        # cannot appear there, but warp jitter creates strong artifacts at those edges.
        exclusion = self._baseline_exclusion_mask(baseline_path, gray_base)
        diff_binary = cv2.bitwise_and(diff_binary, cv2.bitwise_not(exclusion))

        # Step 5: Morphological Operations (Opening to remove noise, Closing to fill holes)
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        cleaned = cv2.morphologyEx(diff_binary, cv2.MORPH_OPEN, kernel, iterations=1)
        cleaned = cv2.morphologyEx(cleaned, cv2.MORPH_CLOSE, kernel, iterations=1)

        if save_diff_path:
            try:
                cv2.imwrite(save_diff_path, cleaned, [int(cv2.IMWRITE_JPEG_QUALITY), 100])
                logger.info(f"Saved binarized difference image to {save_diff_path}")
            except Exception as e:
                logger.error(f"Failed to save difference image: {e}")

        # Step 6: Find contours
        contours, _ = cv2.findContours(cleaned, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        
        new_holes = []

        # Determine SAHI settings for this run
        active_sahi = self.sahi if sahi is None else sahi
        active_sahi_min_roi_size = self.sahi_min_roi_size if sahi_min_roi_size is None else sahi_min_roi_size

        img_h, img_w = cleaned.shape[:2]

        for c in contours:
            # Area filtering
            area = cv2.contourArea(c)
            if not (self.min_area <= area <= self.max_area):
                continue

            # Perimeter for circularity
            perimeter = cv2.arcLength(c, True)
            if perimeter == 0:
                continue

            # Circularity filter
            circularity = (4.0 * np.pi * area) / (perimeter ** 2)
            if circularity < self.min_circularity:
                continue

            # Convex hull and solidity filter
            hull = cv2.convexHull(c)
            hull_area = cv2.contourArea(hull)
            solidity = area / hull_area if hull_area > 0 else 0
            if solidity < self.min_solidity:
                continue

            # Aspect ratio check
            x, y, w, h = cv2.boundingRect(c)
            aspect_ratio = float(w) / h
            if not (self.aspect_ratio_range[0] <= aspect_ratio <= self.aspect_ratio_range[1]):
                continue

            # Centroid calculations
            M = cv2.moments(c)
            if M["m00"] == 0:
                continue
            cX = M["m10"] / M["m00"]
            cY = M["m01"] / M["m00"]

            # Reject warp-seam artifacts: the two perspective warps (baseline vs current) never agree
            # exactly at the canvas border, producing thin high-contrast slivers there.
            if (cX < self.border_margin_px or cY < self.border_margin_px or
                    cX > img_w - self.border_margin_px or cY > img_h - self.border_margin_px):
                continue

            # Equivalent circle diameter calculation
            equiv_diameter = np.sqrt(4.0 * area / np.pi)

            # CV Shape Confidence (average of normalized roundness & solidity metrics)
            cv_confidence = float((circularity + solidity) / 2.0)
            cv_confidence = min(max(cv_confidence, 0.0), 1.0)

            # Step 7: Deduplicate candidate against existing shots list
            is_new = True
            for shot in existing_shots:
                dist = np.sqrt((cX - shot["x_raw"])**2 + (cY - shot["y_raw"])**2)
                if dist < self.proximity_threshold_px:
                    is_new = False
                    break

            if is_new:
                # --- AI Verification Layer ---
                from app.services.ai_verifier import ai_verifier
                
                # Check if SAHI should be applied for small candidates
                # If sahi is enabled and equiv_diameter is below sahi_min_roi_size, we run SAHI
                use_sahi_for_candidate = active_sahi and (equiv_diameter < active_sahi_min_roi_size)
                
                is_verified, ai_confidence, cls_name = ai_verifier.verify_candidate_roi(
                    aligned_current, cX, cY, equiv_diameter, 
                    use_sahi=use_sahi_for_candidate,
                    circularity=circularity,
                    solidity=solidity,
                    aspect_ratio=aspect_ratio
                )
                verification_method = "opencv+" + cls_name

                # Reject candidate if AI verification fails
                if not is_verified:
                    continue

                # Blend OpenCV shapes and YOLOv8 confidence scores (70% YOLO, 30% OpenCV)
                final_confidence = 0.7 * ai_confidence + 0.3 * cv_confidence
                final_confidence = min(max(final_confidence, 0.0), 1.0)

                # Store contour as a flat coordinate list for serialization [[x1, y1], [x2, y2], ...]
                raw_contour_pts = [pt[0].tolist() for pt in c]
                new_holes.append({
                    "x_raw": float(cX),
                    "y_raw": float(cY),
                    "diameter_px": float(equiv_diameter),
                    "confidence": final_confidence,
                    "area": float(area),
                    "circularity": float(circularity),
                    "solidity": float(solidity),
                    "aspect_ratio": float(aspect_ratio),
                    "raw_contour": raw_contour_pts,
                    "verification_method": verification_method
                })

        return new_holes

    def detect_all_holes(
        self,
        baseline_path: str,
        current_path: str,
    ) -> List[Dict[str, Any]]:
        baseline_img = cv2.imread(baseline_path)
        current_img = cv2.imread(current_path)
        if baseline_img is None or current_img is None:
            raise ValueError("Failed to load baseline or current image from disk.")
        gray_base = cv2.cvtColor(baseline_img, cv2.COLOR_BGR2GRAY)
        gray_curr = cv2.cvtColor(current_img, cv2.COLOR_BGR2GRAY)
        clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8))
        enhanced_base = clahe.apply(gray_base)
        enhanced_curr = clahe.apply(gray_curr)
        blur_base = cv2.GaussianBlur(enhanced_base, (3, 3), 0)
        blur_curr = cv2.GaussianBlur(enhanced_curr, (3, 3), 0)
        diff = cv2.absdiff(blur_base, blur_curr)
        _, thresh = cv2.threshold(diff, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        _, thresh_fixed = cv2.threshold(diff, 20, 255, cv2.THRESH_BINARY)
        combined = cv2.bitwise_or(thresh, thresh_fixed)
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
        cleaned = cv2.morphologyEx(combined, cv2.MORPH_OPEN, kernel, iterations=1)
        cleaned = cv2.morphologyEx(cleaned, cv2.MORPH_CLOSE, kernel, iterations=1)
        contours, _ = cv2.findContours(cleaned, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        results = []
        for c in contours:
            area = cv2.contourArea(c)
            if area < 3.0 or area > 8000.0:
                continue
            perimeter = cv2.arcLength(c, True)
            if perimeter == 0:
                continue
            circularity = (4.0 * np.pi * area) / (perimeter ** 2)
            hull = cv2.convexHull(c)
            hull_area = cv2.contourArea(hull)
            solidity = area / hull_area if hull_area > 0 else 0
            x, y, w_b, h_b = cv2.boundingRect(c)
            aspect_ratio = float(w_b) / h_b
            if not (0.3 <= aspect_ratio <= 3.0):
                continue
            M = cv2.moments(c)
            if M["m00"] == 0:
                continue
            cX = M["m10"] / M["m00"]
            cY = M["m01"] / M["m00"]
            equiv_diameter = np.sqrt(4.0 * area / np.pi)
            score = (circularity + solidity) / 2.0
            confidence = float(min(max(score, 0.0), 1.0))
            raw_contour_pts = [pt[0].tolist() for pt in c]
            results.append({
                "x_raw": float(cX),
                "y_raw": float(cY),
                "diameter_px": float(equiv_diameter),
                "confidence": confidence,
                "area": float(area),
                "circularity": float(circularity),
                "solidity": float(solidity),
                "aspect_ratio": float(aspect_ratio),
                "raw_contour": raw_contour_pts
            })
        return results

cv_engine = CVEngine()
