"""
Hessian Matrix Blob & Hough Radial Symmetry Circle Detector.
Computes scale-space Determinant of Hessian (DoH) for 2D Gaussian curvature detection,
eigenvalue ratio analysis (distinguishing 2D circular punctures from 1D edges/lines),
and Hough Radial Gradient Normal Alignment voting for robust subpixel circle localization.
"""

from typing import Tuple, Dict, Any, Optional
import numpy as np
import cv2


def detect_circle_hessian_hough(
    patch_bgr: np.ndarray,
    expected_radius_px: float = 8.0,
    min_hessian_score: float = 800.0,
    min_radial_alignment: float = 0.35,
    min_arc_octants: int = 5
) -> Dict[str, Any]:
    """
    Detects and verifies circular punctures using scale-space Hessian curvature
    and Hough radial gradient normal alignment.

    Returns:
        Dict containing is_circle (bool), center (Tuple[float, float]),
        radius (float), hessian_score (float), eccentricity (float),
        radial_alignment (float), arc_octants (int), weber_contrast (float),
        contrast_delta (float), core_10th (float), ring_mean (float).
    """
    sz = patch_bgr.shape[0]
    gray = cv2.cvtColor(patch_bgr, cv2.COLOR_BGR2GRAY) if patch_bgr.ndim == 3 else patch_bgr
    gray_f = gray.astype(np.float32)

    # 1. Multi-scale Determinant of Hessian & Eigenvalue Analysis
    sigmas = [
        max(1.0, expected_radius_px * 0.25),
        max(1.5, expected_radius_px * 0.40),
        max(2.0, expected_radius_px * 0.60)
    ]
    best_blob_score = 0.0
    best_blob_center = (sz / 2.0, sz / 2.0)
    best_ecc = 1.0

    for sigma in sigmas:
        ksize = int(2 * round(3 * sigma) + 1)
        blurred = cv2.GaussianBlur(gray_f, (ksize, ksize), sigma)

        I_xx = cv2.Sobel(blurred, cv2.CV_32F, 2, 0, ksize=3)
        I_yy = cv2.Sobel(blurred, cv2.CV_32F, 0, 2, ksize=3)
        I_xy = cv2.Sobel(blurred, cv2.CV_32F, 1, 1, ksize=3)

        s4 = sigma ** 4
        det_h = (I_xx * I_yy - (I_xy ** 2)) * s4
        trace = I_xx + I_yy

        # Eigenvalues of Hessian: lambda = (trace +- sqrt(trace^2 - 4*det)) / 2
        disc = np.maximum(0.0, trace ** 2 - 4.0 * (I_xx * I_yy - (I_xy ** 2)))
        sqrt_disc = np.sqrt(disc)
        l1 = (trace + sqrt_disc) / 2.0
        l2 = (trace - sqrt_disc) / 2.0

        denom = np.maximum(l1 + l2, 1e-5)
        ecc = np.abs(l1 - l2) / denom

        # Dark circular blob condition: det > 0, trace > 0, l2 > 0, modulated by circularity (1 - ecc)
        blob_map = np.where((det_h > 0) & (trace > 0) & (l2 > 0), det_h * (1.0 - ecc), 0.0)

        # Central gating (within central 40% of patch)
        y_grid, x_grid = np.indices((sz, sz))
        dist_c = np.hypot(x_grid - sz / 2.0, y_grid - sz / 2.0)
        blob_map[dist_c > sz * 0.40] = 0.0

        max_val = float(np.max(blob_map))
        if max_val > best_blob_score:
            best_blob_score = max_val
            min_y, min_x = np.unravel_index(np.argmax(blob_map), blob_map.shape)
            best_blob_center = (float(min_x), float(min_y))
            best_ecc = float(ecc[min_y, min_x])

    # 2. Hough Radial Normal Alignment Voting
    sobel_x = cv2.Sobel(gray_f, cv2.CV_32F, 1, 0, ksize=3)
    sobel_y = cv2.Sobel(gray_f, cv2.CV_32F, 0, 1, ksize=3)
    grad_mag = np.hypot(sobel_x, sobel_y)

    def score_circle(cx: float, cy: float, r: float, num_pts: int = 32) -> Tuple[float, int]:
        angles = np.linspace(0, 2 * np.pi, num_pts, endpoint=False)
        rad_align_sum = 0.0
        weight_sum = 0.0
        covered_bins = set()

        for ang in angles:
            px = int(round(cx + r * np.cos(ang)))
            py = int(round(cy + r * np.sin(ang)))
            if 1 <= px < sz - 1 and 1 <= py < sz - 1:
                gx = sobel_x[py, px]
                gy = sobel_y[py, px]
                g_len = grad_mag[py, px]
                nx = np.cos(ang)
                ny = np.sin(ang)
                if g_len > 6.0:
                    dot = (gx * nx + gy * ny) / g_len
                    if dot > 0.25:
                        rad_align_sum += dot
                        bin_idx = int((ang / (2 * np.pi)) * 8) % 8
                        covered_bins.add(bin_idx)
                    weight_sum += 1.0

        alignment = rad_align_sum / max(1.0, weight_sum) if weight_sum > 0 else 0.0
        return alignment, len(covered_bins)

    cand_x, cand_y = best_blob_center
    best_align = 0.0
    best_octants = 0
    best_fit_r = expected_radius_px
    best_fit_c = (cand_x, cand_y)

    # Multi-resolution search for radius and center
    r_candidates = np.linspace(expected_radius_px * 0.6, expected_radius_px * 1.5, 7)
    for dx in range(-3, 4, 1):
        for dy in range(-3, 4, 1):
            for r in r_candidates:
                tx = cand_x + dx
                ty = cand_y + dy
                align, octants = score_circle(tx, ty, r)
                norm_score = align * 0.6 + (octants / 8.0) * 0.4
                best_norm = best_align * 0.6 + (best_octants / 8.0) * 0.4
                if norm_score > best_norm:
                    best_align = align
                    best_octants = octants
                    best_fit_r = float(r)
                    best_fit_c = (float(tx), float(ty))

    # 3. Core Photometrics
    cx, cy = best_fit_c
    r = best_fit_r
    y_idx, x_idx = np.indices((sz, sz))
    d_map = np.hypot(x_idx - cx, y_idx - cy)
    core_mask = d_map <= max(2.0, r * 0.70)
    ring_mask = (d_map >= r * 1.2) & (d_map <= r * 2.2)

    core_vals = gray[core_mask].astype(np.float32) if np.count_nonzero(core_mask) > 0 else np.array([128.0])
    ring_vals = gray[ring_mask].astype(np.float32) if np.count_nonzero(ring_mask) > 0 else core_vals

    core_10th = float(np.percentile(core_vals, 10))
    core_mean = float(np.mean(core_vals))
    ring_mean = float(np.mean(ring_vals))
    contrast_delta = ring_mean - core_mean
    weber_contrast = (ring_mean - core_10th) / max(1.0, ring_mean)

    # Distance to patch center
    dist_to_center = np.hypot(cx - sz / 2.0, cy - sz / 2.0)

    # 4. Gating Verdict
    is_circle = (
        (best_blob_score >= min_hessian_score) and
        (best_ecc <= 0.65) and
        (best_align >= min_radial_alignment) and
        (best_octants >= min_arc_octants) and
        (dist_to_center <= sz * 0.38) and
        (core_10th <= 125.0) and
        (weber_contrast >= 0.12 or contrast_delta >= 8.0)
    )

    return {
        "is_circle": is_circle,
        "center": best_fit_c,
        "radius": best_fit_r,
        "hessian_score": best_blob_score,
        "eccentricity": best_ecc,
        "radial_alignment": best_align,
        "arc_octants": best_octants,
        "weber_contrast": weber_contrast,
        "contrast_delta": contrast_delta,
        "core_10th": core_10th,
        "ring_mean": ring_mean,
        "dist_to_center": dist_to_center
    }
