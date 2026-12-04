"""
Target motion normalization helpers.

This module estimates the motion between a baseline target frame and a
subsequent frame, then stabilizes the later frame back into the baseline pose.
The implementation prefers edge-preserving preprocessing and keeps blur light.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Any, Dict, Optional, Tuple

import cv2
import numpy as np


@dataclass
class MotionEstimationResult:
    transform_type: str
    transform: Optional[np.ndarray]
    confidence: float
    feature_count: int = 0
    match_count: int = 0
    inlier_count: int = 0
    accepted: bool = False
    note: str = ""
    # Registration quality metrics
    keypoints_base: int = 0
    keypoints_curr: int = 0
    inlier_ratio: float = 0.0
    mean_reprojection_error_px: float = 0.0
    median_reprojection_error_px: float = 0.0
    max_reprojection_error_px: float = 0.0
    homography_determinant: float = 0.0
    processing_time_ms: float = 0.0


def _as_gray(image: np.ndarray) -> np.ndarray:
    if image.ndim == 2:
        return image
    return cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)


def _apply_feature_preprocess(gray: np.ndarray) -> np.ndarray:
    """
    Light preprocessing for feature estimation.
    Uses CLAHE to stabilize contrast without blurring away edges.
    """
    if gray.dtype != np.uint8:
        gray = np.clip(gray, 0, 255).astype(np.uint8)

    clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
    return clahe.apply(gray)


def _build_focus_mask(gray: np.ndarray, transformer: Any = None) -> Optional[np.ndarray]:
    """
    Focus feature detection on the paper area when a target contour is known.
    """
    if transformer is None or not hasattr(transformer, "corners_pixel") or transformer.corners_pixel is None:
        return None

    corners = np.asarray(transformer.corners_pixel, dtype=np.float32)
    if corners.shape != (4, 2):
        return None

    is_default = (
        np.allclose(corners[0], [0, 0]) and
        (np.allclose(corners[2], [gray.shape[1] - 1, gray.shape[0] - 1]) or np.allclose(corners[2], [999, 999]))
    )
    if is_default:
        return None

    mask = np.zeros(gray.shape, dtype=np.uint8)
    pts_int = np.array(corners, dtype=np.int32).reshape((-1, 1, 2))
    cv2.fillPoly(mask, [pts_int], 255)

    # Expand a little so corners and border features remain available.
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
    return cv2.dilate(mask, kernel, iterations=1)


def _confidence_from_matches(match_count: int, inlier_count: int) -> float:
    if match_count <= 0:
        return 0.0

    inlier_ratio = inlier_count / float(match_count)
    match_score = min(match_count / 40.0, 1.0)
    return float(np.clip((0.65 * inlier_ratio) + (0.35 * match_score), 0.0, 1.0))


def _warp_matrix(image: np.ndarray, transform: np.ndarray, output_shape: Tuple[int, int]) -> np.ndarray:
    height, width = output_shape
    border_value = 255 if image.ndim == 2 else (255, 255, 255)

    if transform.shape == (2, 3):
        return cv2.warpAffine(
            image,
            transform,
            (width, height),
            flags=cv2.INTER_LINEAR,
            borderMode=cv2.BORDER_CONSTANT,
            borderValue=border_value,
        )

    if transform.shape == (3, 3):
        return cv2.warpPerspective(
            image,
            transform,
            (width, height),
            flags=cv2.INTER_LINEAR,
            borderMode=cv2.BORDER_CONSTANT,
            borderValue=border_value,
        )

    raise ValueError(f"Unsupported transform shape: {transform.shape}")


def stabilize_frame(
    current_img: np.ndarray,
    transform: np.ndarray,
    output_shape: Tuple[int, int],
) -> np.ndarray:
    """Warp a current frame back into the baseline pose."""
    return _warp_matrix(current_img, transform, output_shape)


def _compute_reprojection_errors(
    src_pts: np.ndarray, dst_pts: np.ndarray, H: np.ndarray
) -> Tuple[float, float, float]:
    """Compute mean, median, max reprojection error in pixels."""
    projected = cv2.perspectiveTransform(src_pts, H).reshape(-1, 2)
    errors = np.sqrt(np.sum((projected - dst_pts.reshape(-1, 2)) ** 2, axis=1))
    return float(np.mean(errors)), float(np.median(errors)), float(np.max(errors))


def estimate_target_motion(
    baseline_img: np.ndarray,
    current_img: np.ndarray,
    transformer: Any = None,
    min_confidence: float = 0.35,
) -> MotionEstimationResult:
    """
    Estimate the transform that maps current_img back onto baseline_img.

    The estimator tries, in order:
    - ORB + RANSAC homography
    - ORB + RANSAC partial affine
    - phase correlation translation fallback
    """
    t_start = time.perf_counter()

    gray_base = _apply_feature_preprocess(_as_gray(baseline_img))
    gray_curr = _apply_feature_preprocess(_as_gray(current_img))
    mask_base = _build_focus_mask(gray_base, transformer)

    orb = cv2.ORB_create(nfeatures=2000)
    kp1, des1 = orb.detectAndCompute(gray_base, mask_base)
    kp2, des2 = orb.detectAndCompute(gray_curr, None)

    n_kp1 = len(kp1) if kp1 is not None else 0
    n_kp2 = len(kp2) if kp2 is not None else 0
    feature_count = min(n_kp1, n_kp2)

    base_result = dict(
        keypoints_base=n_kp1, keypoints_curr=n_kp2,
        processing_time_ms=0.0,
    )

    if des1 is not None and des2 is not None and len(kp1) >= 4 and len(kp2) >= 4:
        matcher = cv2.BFMatcher(cv2.NORM_HAMMING)
        knn_matches = matcher.knnMatch(des1, des2, k=2)
        good_matches = []
        for pair in knn_matches:
            if len(pair) < 2:
                continue
            m, n = pair
            if m.distance < 0.75 * n.distance:
                good_matches.append(m)

        good_matches = sorted(good_matches, key=lambda x: x.distance)
        match_count = len(good_matches)
        base_result["match_count"] = match_count

        if match_count >= 4:
            src_pts = np.float32([kp2[m.trainIdx].pt for m in good_matches]).reshape(-1, 1, 2)
            dst_pts = np.float32([kp1[m.queryIdx].pt for m in good_matches]).reshape(-1, 1, 2)

            H, inlier_mask = cv2.findHomography(src_pts, dst_pts, cv2.RANSAC, 5.0)
            if H is not None and inlier_mask is not None:
                inlier_count = int(np.count_nonzero(inlier_mask))
                inlier_ratio = inlier_count / match_count if match_count > 0 else 0.0
                confidence = _confidence_from_matches(match_count, inlier_count)
                mean_err, median_err, max_err = _compute_reprojection_errors(src_pts, dst_pts, H)
                det_H = float(np.linalg.det(H))
                elapsed = (time.perf_counter() - t_start) * 1000.0
                if confidence >= min_confidence and inlier_count >= 4:
                    return MotionEstimationResult(
                        transform_type="homography",
                        transform=H,
                        confidence=confidence,
                        feature_count=feature_count,
                        match_count=match_count,
                        inlier_count=inlier_count,
                        accepted=True,
                        note="ORB homography",
                        keypoints_base=n_kp1, keypoints_curr=n_kp2,
                        inlier_ratio=inlier_ratio,
                        mean_reprojection_error_px=mean_err,
                        median_reprojection_error_px=median_err,
                        max_reprojection_error_px=max_err,
                        homography_determinant=det_H,
                        processing_time_ms=elapsed,
                    )

            affine, affine_mask = cv2.estimateAffinePartial2D(
                src_pts,
                dst_pts,
                method=cv2.RANSAC,
                ransacReprojThreshold=5.0,
                maxIters=2000,
                confidence=0.99,
                refineIters=10,
            )
            if affine is not None and affine_mask is not None:
                inlier_count = int(np.count_nonzero(affine_mask))
                inlier_ratio = inlier_count / match_count if match_count > 0 else 0.0
                confidence = _confidence_from_matches(match_count, inlier_count)
                affine_3x3 = np.vstack([affine, [0.0, 0.0, 1.0]]).astype(np.float32)
                mean_err, median_err, max_err = _compute_reprojection_errors(src_pts, dst_pts, affine_3x3)
                det_H = float(np.linalg.det(affine_3x3))
                elapsed = (time.perf_counter() - t_start) * 1000.0
                if confidence >= min_confidence and inlier_count >= 4:
                    return MotionEstimationResult(
                        transform_type="affine",
                        transform=affine_3x3,
                        confidence=confidence,
                        feature_count=feature_count,
                        match_count=match_count,
                        inlier_count=inlier_count,
                        accepted=True,
                        note="ORB affine",
                        keypoints_base=n_kp1, keypoints_curr=n_kp2,
                        inlier_ratio=inlier_ratio,
                        mean_reprojection_error_px=mean_err,
                        median_reprojection_error_px=median_err,
                        max_reprojection_error_px=max_err,
                        homography_determinant=det_H,
                        processing_time_ms=elapsed,
                    )

    # Fallback: translation-only stabilization using phase correlation.
    try:
        base_f32 = gray_base.astype(np.float32)
        curr_f32 = gray_curr.astype(np.float32)
        if base_f32.shape == curr_f32.shape and base_f32.size > 0:
            # Check for flat/blank images to avoid unreliable phase correlation
            if np.std(base_f32) < 1.0 or np.std(curr_f32) < 1.0:
                raise ValueError("Flat/blank images cannot be correlated.")
            window = cv2.createHanningWindow((base_f32.shape[1], base_f32.shape[0]), cv2.CV_32F)
            shift, response = cv2.phaseCorrelate(base_f32, curr_f32, window)
            dx, dy = shift
            translation_mag = float(np.sqrt(dx * dx + dy * dy))
            affine = np.array([
                [1.0, 0.0, -dx],
                [0.0, 1.0, -dy],
                [0.0, 0.0, 1.0],
            ], dtype=np.float32)
            confidence = float(np.clip(response, 0.0, 1.0))
            accepted = confidence >= 0.20
            elapsed = (time.perf_counter() - t_start) * 1000.0
            return MotionEstimationResult(
                transform_type="translation",
                transform=affine,
                confidence=confidence,
                feature_count=feature_count,
                match_count=0,
                inlier_count=0,
                accepted=accepted,
                note="phase correlation fallback",
                keypoints_base=n_kp1, keypoints_curr=n_kp2,
                inlier_ratio=0.0,
                mean_reprojection_error_px=translation_mag,
                median_reprojection_error_px=translation_mag,
                max_reprojection_error_px=translation_mag,
                homography_determinant=1.0,
                processing_time_ms=elapsed,
            )
    except Exception:
        pass

    elapsed = (time.perf_counter() - t_start) * 1000.0
    return MotionEstimationResult(
        transform_type="none",
        transform=None,
        confidence=0.0,
        feature_count=feature_count,
        match_count=0,
        inlier_count=0,
        accepted=False,
        note="motion estimation failed",
        keypoints_base=n_kp1, keypoints_curr=n_kp2,
        inlier_ratio=0.0,
        processing_time_ms=elapsed,
    )


def align_target_frame(
    baseline_img: np.ndarray,
    current_img: np.ndarray,
    transformer: Any = None,
    min_confidence: float = 0.35,
) -> Tuple[np.ndarray, MotionEstimationResult]:
    """
    Normalize current_img to baseline_img. Falls back to current_img if motion
    confidence is too low or transform estimation fails.
    """
    result = estimate_target_motion(
        baseline_img=baseline_img,
        current_img=current_img,
        transformer=transformer,
        min_confidence=min_confidence,
    )
    if result.transform is None or not result.accepted:
        return current_img, result

    try:
        aligned = stabilize_frame(current_img, result.transform, baseline_img.shape[:2])
        return aligned, result
    except Exception as exc:
        return current_img, MotionEstimationResult(
            transform_type=result.transform_type,
            transform=result.transform,
            confidence=result.confidence,
            feature_count=result.feature_count,
            match_count=result.match_count,
            inlier_count=result.inlier_count,
            accepted=False,
            note=f"warp failed: {exc}",
        )
