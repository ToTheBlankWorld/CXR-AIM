"""
Differencing and candidate extraction engine for Phase 3 CV Engine.
Computes dual difference masks (Directed Dark Change + SSIM), suppresses target edge shifts,
applies morphological operations, fits caliber-constrained projectile circles, and extracts
candidate contours with PILSS-aligned multi-factor confidence scoring.
Includes solid color rejection, 360-degree radial ring enclosure gating, and patch border isolation.
"""

from typing import Tuple, Dict, Any, List, Optional
import cv2
import numpy as np

try:
    from modules.advanced_geometry import (
        fit_robust_caliber_ellipse,
        smooth_star_convex_contour,
        extract_inscribed_core_edt,
    )
except ImportError:
    try:
        from advanced_geometry import (
            fit_robust_caliber_ellipse,
            smooth_star_convex_contour,
            extract_inscribed_core_edt,
        )
    except ImportError:
        fit_robust_caliber_ellipse = None
        smooth_star_convex_contour = None
        extract_inscribed_core_edt = None



def compute_ssim_map(img1: np.ndarray, img2: np.ndarray, k1: float = 0.01, k2: float = 0.03, l: float = 255.0) -> np.ndarray:
    """
    Computes local SSIM index map between two single-channel images using an 11x11 Gaussian window.
    SSIM = ((2 * mu1 * mu2 + c1) * (2 * sigma12 + c2)) / ((mu1^2 + mu2^2 + c1) * (sigma1^2 + sigma2^2 + c2))
    """
    c1 = (k1 * l) ** 2
    c2 = (k2 * l) ** 2

    img1_f = img1.astype(np.float32)
    img2_f = img2.astype(np.float32)

    kernel = cv2.getGaussianKernel(11, 1.5)
    window = np.outer(kernel, kernel.transpose())

    mu1 = cv2.filter2D(img1_f, -1, window)[5:-5, 5:-5]
    mu2 = cv2.filter2D(img2_f, -1, window)[5:-5, 5:-5]

    mu1_sq = mu1 * mu1
    mu2_sq = mu2 * mu2
    mu1_mu2 = mu1 * mu2

    sigma1_sq = cv2.filter2D(img1_f * img1_f, -1, window)[5:-5, 5:-5] - mu1_sq
    sigma2_sq = cv2.filter2D(img2_f * img2_f, -1, window)[5:-5, 5:-5] - mu2_sq
    sigma12 = cv2.filter2D(img1_f * img2_f, -1, window)[5:-5, 5:-5] - mu1_mu2

    num = (2.0 * mu1_mu2 + c1) * (2.0 * sigma12 + c2)
    den = (mu1_sq + mu2_sq + c1) * (sigma1_sq + sigma2_sq + c2)
    ssim_cropped = num / (den + 1e-7)

    # Pad back to original dimensions
    ssim_map = np.pad(ssim_cropped, ((5, 5), (5, 5)), mode="edge")
    return np.clip(ssim_map, 0.0, 1.0)


def extract_baseline_dilated_edges(gray_base: np.ndarray, low_thresh: int = 80, high_thresh: int = 200, dilation_size: int = 3) -> Tuple[np.ndarray, np.ndarray]:
    """Extracts target marking boundaries on the baseline and dilates them to prevent edge jitter artifacts."""
    edges = cv2.Canny(gray_base, low_thresh, high_thresh)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (dilation_size, dilation_size))
    dilated = cv2.dilate(edges, kernel, iterations=1)
    return edges, dilated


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


def compute_dynamic_diff_thresholds(
    blur_base: np.ndarray,
    blur_curr: np.ndarray,
    paper_mask: Optional[np.ndarray] = None,
    silhouette_mask: Optional[np.ndarray] = None,
    margin_mm: float = 3.0,
    mm_per_pixel: float = 0.798,
    percentile: float = 98.5,
    min_dark_norm: float = 0.02,
    max_dark_norm: float = 0.45,
    min_bright_norm: float = 0.02,
    max_bright_norm: float = 0.45
) -> Dict[str, Any]:
    """
    Computes dynamic, illumination-normalized difference thresholds based on the top 1.5% (98.5th percentile)
    of dark changes (Base - Curr > 0) and bright changes (Curr - Base > 0) strictly within the target
    silhouette (expanded by margin_mm, default 3.0mm).
    Returns dictionary with normalized thresholds in [0.0, 1.0] and raw 8-bit scale equivalents.
    """
    norm_base = blur_base.astype(np.float32) / 255.0
    norm_curr = blur_curr.astype(np.float32) / 255.0
    signed_diff_norm = norm_base - norm_curr

    # Determine effective ROI mask: prioritize silhouette mask (+3mm margin)
    if silhouette_mask is not None and np.count_nonzero(silhouette_mask) > 100:
        effective_mask = build_expanded_silhouette_mask(silhouette_mask, margin_mm, mm_per_pixel)
        if paper_mask is not None and np.count_nonzero(paper_mask) > 100:
            effective_mask = cv2.bitwise_and(effective_mask, paper_mask)
    elif paper_mask is not None and np.count_nonzero(paper_mask) > 100:
        effective_mask = paper_mask
    else:
        effective_mask = None

    if effective_mask is not None and np.count_nonzero(effective_mask) > 100:
        sample_diff = signed_diff_norm[effective_mask > 0]
    else:
        sample_diff = signed_diff_norm.flatten()

    dark_changes = sample_diff[sample_diff > 0]
    bright_changes = -sample_diff[sample_diff < 0]

    # 98.5th percentile of dark changes (dark punctures on light paper)
    if dark_changes.size > 0:
        p_dark = float(np.percentile(dark_changes, percentile))
    else:
        p_dark = 0.05
    tau_dark_norm = float(np.clip(p_dark, min_dark_norm, max_dark_norm))

    # 98.5th percentile of bright changes (bright backing/fiber tears on dark rings)
    if bright_changes.size > 0:
        p_bright = float(np.percentile(bright_changes, percentile))
    else:
        p_bright = 0.05
    tau_bright_norm = float(np.clip(p_bright, min_bright_norm, max_bright_norm))

    tau_binary_norm = min(tau_dark_norm, tau_bright_norm)

    return {
        "percentile": percentile,
        "dark_norm": tau_dark_norm,
        "bright_norm": tau_bright_norm,
        "binary_norm": tau_binary_norm,
        "dark_255": tau_dark_norm * 255.0,
        "bright_255": tau_bright_norm * 255.0,
        "binary_255": tau_binary_norm * 255.0,
        "signed_diff_norm": signed_diff_norm,
        "dark_changes_count": int(dark_changes.size),
        "bright_changes_count": int(bright_changes.size),
        "effective_mask": effective_mask
    }


def compute_gradient_adaptive_threshold_map(
    blur_base: np.ndarray,
    base_thresh: float,
    alpha_edge: float = 0.25
) -> np.ndarray:
    """
    Computes spatially adaptive threshold map: tau(x, y) = tau_base + alpha * ||nabla I_base(x, y)||
    Naturally raises difference tolerance strictly on sharp printed lines to absorb sub-pixel jitter
    while preserving high sensitivity on smooth paper.
    """
    if alpha_edge <= 0.0:
        return np.full(blur_base.shape[:2], base_thresh, dtype=np.float32)

    gray = blur_base if blur_base.ndim == 2 else cv2.cvtColor(blur_base, cv2.COLOR_BGR2GRAY)
    gx = cv2.Sobel(gray, cv2.CV_32F, 1, 0, ksize=3)
    gy = cv2.Sobel(gray, cv2.CV_32F, 0, 1, ksize=3)
    grad_mag = np.hypot(gx, gy)
    max_grad = float(np.max(grad_mag))
    grad_norm = grad_mag / max_grad if max_grad > 1e-5 else np.zeros_like(grad_mag)
    return (base_thresh + alpha_edge * grad_norm).astype(np.float32)


def cancel_bipolar_edge_dipoles(
    dark_mask: np.ndarray,
    bright_mask: np.ndarray,
    jitter_radius: int = 3,
    overlap_thresh: float = 0.25
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Vectorized sub-millisecond cancellation of 1D bipolar edge-shift dipoles.
    When a printed line shifts, it produces adjacent paired positive (+dI) and negative (-dI) fringes.
    Real bullet punctures are monopolar. Overlapping dilated opposite fringes are cancelled.
    """
    if cv2.countNonZero(dark_mask) == 0 or cv2.countNonZero(bright_mask) == 0:
        return dark_mask, bright_mask

    k = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * jitter_radius + 1, 2 * jitter_radius + 1))
    dil_bright = cv2.dilate(bright_mask, k)
    dil_dark = cv2.dilate(dark_mask, k)

    # 1. Dark components
    num_d, labels_d, stats_d, _ = cv2.connectedComponentsWithStats(dark_mask, connectivity=8)
    if num_d > 1:
        dark_overlap = (cv2.bitwise_and(dark_mask, dil_bright) > 0).astype(np.int32)
        overlap_counts = np.bincount(labels_d.ravel(), weights=dark_overlap.ravel(), minlength=num_d)
        areas = stats_d[:, cv2.CC_STAT_AREA].astype(np.float32)
        ratios = overlap_counts / np.maximum(areas, 1.0)
        valid_labels = np.where(ratios < overlap_thresh)[0]
        valid_labels = valid_labels[valid_labels > 0]
        clean_dark = np.isin(labels_d, valid_labels).astype(np.uint8) * 255
    else:
        clean_dark = dark_mask

    # 2. Bright components
    num_b, labels_b, stats_b, _ = cv2.connectedComponentsWithStats(bright_mask, connectivity=8)
    if num_b > 1:
        bright_overlap = (cv2.bitwise_and(bright_mask, dil_dark) > 0).astype(np.int32)
        overlap_counts_b = np.bincount(labels_b.ravel(), weights=bright_overlap.ravel(), minlength=num_b)
        areas_b = stats_b[:, cv2.CC_STAT_AREA].astype(np.float32)
        ratios_b = overlap_counts_b / np.maximum(areas_b, 1.0)
        valid_labels_b = np.where(ratios_b < overlap_thresh)[0]
        valid_labels_b = valid_labels_b[valid_labels_b > 0]
        clean_bright = np.isin(labels_b, valid_labels_b).astype(np.uint8) * 255
    else:
        clean_bright = bright_mask

    return clean_dark, clean_bright


def compute_directed_diff_mask(
    blur_base: np.ndarray,
    blur_curr: np.ndarray,
    dilated_edges: Optional[np.ndarray] = None,
    binary_threshold: Optional[float] = None,
    dark_change_threshold: Optional[float] = None,
    bright_change_threshold: Optional[float] = None,
    paper_mask: Optional[np.ndarray] = None,
    silhouette_mask: Optional[np.ndarray] = None,
    margin_mm: float = 3.0,
    mm_per_pixel: float = 0.798,
    suppress_edges: bool = True,
    percentile: float = 98.5,
    edge_adaptive_alpha: float = 0.20,
    cancel_bipolar_fringes: bool = True
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Method A: Computes bidirectional directed anomaly mask with normalized & dynamic 98.5th percentile thresholding
    confined strictly to the target silhouette mask (+3mm margin).
    Includes Gradient-Adaptive Dynamic Thresholding (Solution 1) and Signed Bipolar Dipole Cancellation (Solution 2).
    Returns (signed_diff, change_mask, diff_binary_a).
    """
    norm_base = blur_base.astype(np.float32) / 255.0
    norm_curr = blur_curr.astype(np.float32) / 255.0
    signed_diff_norm = norm_base - norm_curr
    signed_diff_int16 = blur_base.astype(np.int16) - blur_curr.astype(np.int16)

    # Determine effective ROI mask
    if silhouette_mask is not None and np.count_nonzero(silhouette_mask) > 100:
        effective_mask = build_expanded_silhouette_mask(silhouette_mask, margin_mm, mm_per_pixel)
        if paper_mask is not None and np.count_nonzero(paper_mask) > 100:
            effective_mask = cv2.bitwise_and(effective_mask, paper_mask)
    elif paper_mask is not None and np.count_nonzero(paper_mask) > 100:
        effective_mask = paper_mask
    else:
        effective_mask = None

    # Determine thresholds dynamically if not specified or requested
    is_dark_dynamic = (dark_change_threshold is None) or (isinstance(dark_change_threshold, (int, float)) and dark_change_threshold <= 0.0)
    is_bright_dynamic = (bright_change_threshold is None) or (isinstance(bright_change_threshold, (int, float)) and bright_change_threshold <= 0.0)
    is_bin_dynamic = (binary_threshold is None) or (isinstance(binary_threshold, (int, float)) and binary_threshold <= 0.0)

    if is_dark_dynamic or is_bright_dynamic or is_bin_dynamic:
        dyn_stats = compute_dynamic_diff_thresholds(
            blur_base, blur_curr,
            paper_mask=paper_mask,
            silhouette_mask=silhouette_mask,
            margin_mm=margin_mm,
            mm_per_pixel=mm_per_pixel,
            percentile=percentile
        )
    else:
        dyn_stats = None

    if is_dark_dynamic:
        t_dark_norm = dyn_stats["dark_norm"]
    else:
        t_dark_norm = float(dark_change_threshold / 255.0 if dark_change_threshold > 1.0 else dark_change_threshold)

    if is_bright_dynamic:
        t_bright_norm = dyn_stats["bright_norm"]
    else:
        t_bright_norm = float(bright_change_threshold / 255.0 if bright_change_threshold > 1.0 else bright_change_threshold)

    if is_bin_dynamic:
        t_bin_norm = dyn_stats["binary_norm"] if dyn_stats else min(t_dark_norm, t_bright_norm)
    else:
        t_bin_norm = float(binary_threshold / 255.0 if binary_threshold > 1.0 else binary_threshold)

    # Solution 1: Gradient-Adaptive Threshold Maps
    if edge_adaptive_alpha > 0.0:
        t_dark_map = compute_gradient_adaptive_threshold_map(blur_base, t_dark_norm, edge_adaptive_alpha)
        t_bright_map = compute_gradient_adaptive_threshold_map(blur_base, t_bright_norm, edge_adaptive_alpha)
        t_bin_map = compute_gradient_adaptive_threshold_map(blur_base, t_bin_norm, edge_adaptive_alpha)
    else:
        t_dark_map = t_dark_norm
        t_bright_map = t_bright_norm
        t_bin_map = t_bin_norm

    # 1. Dark change (base - curr > t_dark_map): dark puncture on light paper
    dark_change_mask = np.where(signed_diff_norm > t_dark_map, 255, 0).astype(np.uint8)
    # 2. Bright change (curr - base > t_bright_map): bullet impacts on black/dark rings
    bright_change_mask = np.where(signed_diff_norm < -t_bright_map, 255, 0).astype(np.uint8)

    # Solution 2: Bipolar Fringe / Dipole Cancellation
    if cancel_bipolar_fringes:
        dark_change_mask, bright_change_mask = cancel_bipolar_edge_dipoles(
            dark_change_mask, bright_change_mask, jitter_radius=3, overlap_thresh=0.25
        )

    change_mask = cv2.bitwise_or(dark_change_mask, bright_change_mask)

    abs_diff_norm = np.abs(signed_diff_norm)
    diff_binary_raw = np.where(abs_diff_norm >= t_bin_map, 255, 0).astype(np.uint8)
    diff_binary_a = cv2.bitwise_and(diff_binary_raw, change_mask)

    # Constrain to effective silhouette ROI
    if effective_mask is not None:
        change_mask = cv2.bitwise_and(change_mask, effective_mask)
        diff_binary_a = cv2.bitwise_and(diff_binary_a, effective_mask)

    # Edge suppression if requested
    if suppress_edges and dilated_edges is not None:
        diff_binary_a = cv2.bitwise_and(diff_binary_a, cv2.bitwise_not(dilated_edges))

    return signed_diff_int16, change_mask, diff_binary_a


def compute_ssim_diff_mask(
    blur_base: np.ndarray,
    blur_curr: np.ndarray,
    signed_diff: Optional[np.ndarray] = None,
    dilated_edges: Optional[np.ndarray] = None,
    ssim_threshold: float = 0.25,
    paper_mask: Optional[np.ndarray] = None,
    silhouette_mask: Optional[np.ndarray] = None,
    margin_mm: float = 3.0,
    mm_per_pixel: float = 0.798,
    suppress_edges: bool = True
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Method B: Computes SSIM structural difference mask where SSIM drops due to material puncture or tear,
    confined strictly to the target silhouette (+3mm margin).
    Detects structural damage bidirectionally (both dark holes on light background and light tears on dark rings).
    Returns (ssim_map, diff_binary_b).
    """
    eff_thresh = ssim_threshold / 100.0 if ssim_threshold > 1.0 else ssim_threshold
    ssim_map = compute_ssim_map(blur_base, blur_curr)
    
    # Structural breakdown occurs when SSIM drops and there is an intensity perturbation (abs(signed_diff) >= 5)
    if signed_diff is not None:
        diff_cond = (np.abs(signed_diff) >= 5)
    else:
        gray_b = blur_base if blur_base.ndim == 2 else cv2.cvtColor(blur_base, cv2.COLOR_BGR2GRAY)
        gray_c = blur_curr if blur_curr.ndim == 2 else cv2.cvtColor(blur_curr, cv2.COLOR_BGR2GRAY)
        diff_cond = (np.abs(gray_c.astype(np.int16) - gray_b.astype(np.int16)) >= 5)

    ssim_diff_raw = np.where((ssim_map < eff_thresh) & diff_cond, 255, 0).astype(np.uint8)

    # Determine effective ROI mask
    if silhouette_mask is not None and np.count_nonzero(silhouette_mask) > 100:
        effective_mask = build_expanded_silhouette_mask(silhouette_mask, margin_mm, mm_per_pixel)
        if paper_mask is not None and np.count_nonzero(paper_mask) > 100:
            effective_mask = cv2.bitwise_and(effective_mask, paper_mask)
    elif paper_mask is not None and np.count_nonzero(paper_mask) > 100:
        effective_mask = paper_mask
    else:
        effective_mask = None

    if effective_mask is not None:
        ssim_diff_raw = cv2.bitwise_and(ssim_diff_raw, effective_mask)

    if suppress_edges and dilated_edges is not None:
        diff_binary_b = cv2.bitwise_and(ssim_diff_raw, cv2.bitwise_not(dilated_edges))
    else:
        diff_binary_b = ssim_diff_raw

    return ssim_map, diff_binary_b


def compute_dense_scale_map(
    H: np.ndarray,
    frame_shape: Tuple[int, int],
    ref_mm_per_pixel: float = 1.0,
    subsample_step: int = 8
) -> np.ndarray:
    """
    Computes a dense 2D perspective scale field S(x, y) = mm_per_pixel(x, y) across the entire
    camera frame using the analytic Jacobian of the inverse projective transformation H^-1.
    Accurately accounts for perspective depth gradients (e.g. top of target covering more mm/px
    than bottom of target).
    """
    h, w = frame_shape[:2]
    H_inv = np.linalg.inv(H)
    
    y_coords, x_coords = np.mgrid[0:h:subsample_step, 0:w:subsample_step]
    pts_cam = np.stack([x_coords.ravel(), y_coords.ravel(), np.ones_like(x_coords.ravel())], axis=0)
    
    h11, h12, h13 = H_inv[0]
    h21, h22, h23 = H_inv[1]
    h31, h32, h33 = H_inv[2]
    
    W = h31 * pts_cam[0] + h32 * pts_cam[1] + h33
    W2 = W * W
    
    du_dx = (h11 * W - (h11 * pts_cam[0] + h12 * pts_cam[1] + h13) * h31) / W2
    du_dy = (h12 * W - (h11 * pts_cam[0] + h12 * pts_cam[1] + h13) * h32) / W2
    dv_dx = (h21 * W - (h21 * pts_cam[0] + h22 * pts_cam[1] + h23) * h31) / W2
    dv_dy = (h22 * W - (h21 * pts_cam[0] + h22 * pts_cam[1] + h23) * h32) / W2
    
    det_J = np.abs(du_dx * dv_dy - du_dy * dv_dx)
    scale_grid = (np.sqrt(det_J) * ref_mm_per_pixel).reshape(x_coords.shape).astype(np.float32)
    return cv2.resize(scale_grid, (w, h), interpolation=cv2.INTER_LINEAR)


def compute_hessian_blob_map(
    gray_img: np.ndarray,
    sigma: Any = 2.0,
    use_gpu_if_available: bool = True
) -> np.ndarray:
    """
    Computes scale-space Determinant of Hessian (DoH) curvature map: det(H) = I_xx * I_yy - I_xy^2.
    Supports single sigma or multi-scale scale-normalized DoH (sigma^4 * det(H)).
    Mathematically evaluates to IDENTICALLY ZERO on all 1D straight printed lines and creases,
    while producing massive isolated positive spikes on 2D circular bullet punctures.
    Auto-dispatches to GPU (PyTorch Tensor Conv2D) if CUDA is available, or fast AVX2 CPU SIMD otherwise.
    """
    sigmas = list(sigma) if isinstance(sigma, (list, tuple, np.ndarray)) else [float(sigma)]
    
    import torch
    import torch.nn.functional as F

    use_cuda = use_gpu_if_available and torch.cuda.is_available()
    if use_cuda:
        try:
            device = torch.device("cuda")
            tensor = torch.from_numpy(gray_img).float().unsqueeze(0).unsqueeze(0).to(device)
            max_doh_gpu = None

            for s in sigmas:
                k_size = int(2 * round(s * 3) + 1)
                half = k_size // 2
                x = torch.arange(-half, half + 1, dtype=torch.float32, device=device)
                y = torch.arange(-half, half + 1, dtype=torch.float32, device=device)
                yy, xx = torch.meshgrid(y, x, indexing='ij')
                s2 = s ** 2
                g = torch.exp(-(xx**2 + yy**2) / (2 * s2))

                # Analytic 2nd order Gaussian derivative kernels
                g_xx = ((xx**2 - s2) / (s2**2)) * g
                g_yy = ((yy**2 - s2) / (s2**2)) * g
                g_xy = ((xx * yy) / (s2**2)) * g
                kernels = torch.stack([g_xx, g_yy, g_xy]).unsqueeze(1)

                derivs = F.conv2d(tensor, kernels, padding=half)
                Ixx = derivs[:, 0:1]
                Iyy = derivs[:, 1:2]
                Ixy = derivs[:, 2:3]

                det = (Ixx * Iyy) - (Ixy * Ixy)
                trace = Ixx + Iyy
                # Scale-normalized DoH response (gamma = 2.0 -> sigma^4 factor)
                norm_factor = (s ** 4) if len(sigmas) > 1 else 1.0
                curr_doh = torch.where((det > 0) & (trace > 0), det * norm_factor, torch.zeros_like(det))
                max_doh_gpu = curr_doh if max_doh_gpu is None else torch.maximum(max_doh_gpu, curr_doh)

            return max_doh_gpu.squeeze().cpu().numpy()
        except Exception:
            pass  # Graceful fallback to fast CPU SIMD

    # High-Performance CPU SIMD (OpenCV AVX2)
    max_doh_cpu = np.zeros(gray_img.shape, dtype=np.float32)
    for s in sigmas:
        ksize = int(2 * round(s * 3) + 1)
        blur = cv2.GaussianBlur(gray_img, (ksize, ksize), s)
        Ixx = cv2.Sobel(blur, cv2.CV_32F, 2, 0, ksize=3)
        Iyy = cv2.Sobel(blur, cv2.CV_32F, 0, 2, ksize=3)
        Ixy = cv2.Sobel(blur, cv2.CV_32F, 1, 1, ksize=3)

        det = (Ixx * Iyy) - (Ixy * Ixy)
        trace = Ixx + Iyy
        norm_factor = (s ** 4) if len(sigmas) > 1 else 1.0
        curr_doh = np.where((det > 0) & (trace > 0), det * norm_factor, 0.0).astype(np.float32)
        max_doh_cpu = np.maximum(max_doh_cpu, curr_doh)

    return max_doh_cpu


def compute_hessian_diff_mask(
    blur_base: np.ndarray,
    blur_curr: np.ndarray,
    sigma: Any = 2.0,
    thresh_norm: float = 0.05,
    paper_mask: Optional[np.ndarray] = None,
    silhouette_mask: Optional[np.ndarray] = None,
    margin_mm: float = 3.0,
    mm_per_pixel: float = 0.798,
    use_gpu_if_available: bool = True,
    cached_doh_base: Optional[np.ndarray] = None
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Method C (Determinant of Hessian Differential Curvature):
    Detects the emergence of new 2D circular puncture bowls while completely zeroing out all 1D target lines.
    Accepts precomputed cached_doh_base for instantaneous per-shot differencing.
    Returns (doh_diff_norm, doh_binary_mask).
    """
    gray_b = blur_base if blur_base.ndim == 2 else cv2.cvtColor(blur_base, cv2.COLOR_BGR2GRAY)
    gray_c = blur_curr if blur_curr.ndim == 2 else cv2.cvtColor(blur_curr, cv2.COLOR_BGR2GRAY)

    if cached_doh_base is not None and cached_doh_base.shape == gray_b.shape:
        doh_b = cached_doh_base
    else:
        doh_b = compute_hessian_blob_map(gray_b, sigma=sigma, use_gpu_if_available=use_gpu_if_available)

    doh_c = compute_hessian_blob_map(gray_c, sigma=sigma, use_gpu_if_available=use_gpu_if_available)

    # Birth of positive 2D puncture curvature
    doh_diff = np.maximum(0.0, doh_c - doh_b)
    max_val = float(np.max(doh_diff))
    doh_diff_norm = (doh_diff / max_val) if max_val > 1e-5 else np.zeros_like(doh_diff)

    doh_binary = np.where(doh_diff_norm >= thresh_norm, 255, 0).astype(np.uint8)

    # ROI masking
    if silhouette_mask is not None and np.count_nonzero(silhouette_mask) > 100:
        eff_mask = build_expanded_silhouette_mask(silhouette_mask, margin_mm, mm_per_pixel)
        if paper_mask is not None and np.count_nonzero(paper_mask) > 100:
            eff_mask = cv2.bitwise_and(eff_mask, paper_mask)
        doh_binary = cv2.bitwise_and(doh_binary, eff_mask)

    return doh_diff_norm, doh_binary


def filter_hessian_by_perspective_scale(
    doh_binary_mask: np.ndarray,
    scale_map: np.ndarray,
    bullet_caliber_mm: Any = (5.56, 7.62, 9.0),
    min_area_ratio: float = 0.10,
    max_area_ratio: float = 5.0,
    min_absolute_px: float = 4.0
) -> Tuple[np.ndarray, List[Dict[str, Any]]]:
    """
    Performs non-destructive, perspective-aware connected components filtering on the raw Hessian mask.
    Supports single caliber or multi-caliber ensembles (e.g. 5.56mm, 7.62mm, 9mm simultaneously).
    Dynamically sizes allowable component area according to the local perspective scale (mm/px)
    at each blob's centroid. Preserves small distant punctures while eliminating sub-caliber noise.
    """
    calibers = [float(c) for c in bullet_caliber_mm] if isinstance(bullet_caliber_mm, (list, tuple, np.ndarray)) else [float(bullet_caliber_mm)]
    min_cal = min(calibers)
    max_cal = max(calibers)

    h, w = doh_binary_mask.shape[:2]
    num_labels, labels, stats, centroids = cv2.connectedComponentsWithStats(doh_binary_mask, connectivity=8)
    
    cleaned_mask = np.zeros_like(doh_binary_mask)
    kept_blobs = []

    for i in range(1, num_labels):
        area = float(stats[i, cv2.CC_STAT_AREA])
        cx, cy = centroids[i]
        cx_i = int(np.clip(round(cx), 0, w - 1))
        cy_i = int(np.clip(round(cy), 0, h - 1))

        local_scale = float(scale_map[cy_i, cx_i]) if (isinstance(scale_map, np.ndarray) and scale_map.ndim == 2) else float(scale_map)
        local_scale = max(local_scale, 1e-4)

        equiv_diam_px = float(np.sqrt(4.0 * area / np.pi))
        equiv_diam_mm = equiv_diam_px * local_scale

        min_nom_r = (min_cal / 2.0) / local_scale
        min_nom_area = np.pi * (min_nom_r ** 2)
        min_a = max(min_absolute_px, min_nom_area * min_area_ratio)

        max_nom_r = (max_cal / 2.0) / local_scale
        max_nom_area = np.pi * (max_nom_r ** 2)
        max_a = max_nom_area * max_area_ratio

        if min_a <= area <= max_a:
            cleaned_mask[labels == i] = 255
            matched_c = min(calibers, key=lambda c: abs(equiv_diam_mm - c))
            matched_cal_r = (matched_c / 2.0) / local_scale
            matched_nom_area = np.pi * (matched_cal_r ** 2)

            kept_blobs.append({
                "label": i,
                "centroid": (float(cx), float(cy)),
                "area": area,
                "equiv_diameter_mm": equiv_diam_mm,
                "matched_caliber_mm": matched_c,
                "local_scale_mm_per_px": local_scale,
                "local_nominal_area_px": matched_nom_area,
                "local_caliber_radius_px": matched_cal_r,
                "bbox": (int(stats[i, cv2.CC_STAT_LEFT]), int(stats[i, cv2.CC_STAT_TOP]), int(stats[i, cv2.CC_STAT_WIDTH]), int(stats[i, cv2.CC_STAT_HEIGHT]))
            })

    return cleaned_mask, kept_blobs


def clean_and_mask_difference(
    diff_binary_a: np.ndarray,
    diff_binary_b: np.ndarray,
    exclusion_mask: np.ndarray,
    paper_mask: np.ndarray,
    silhouette_mask: Optional[np.ndarray] = None,
    dilated_edges: Optional[np.ndarray] = None,
    margin_mm: float = 3.0,
    open_kernel_size: int = 3,
    close_kernel_size: int = 3,
    bullet_caliber_mm: float = 0.0,
    mm_per_pixel: float = 0.0,
    min_area: Optional[float] = None,
    max_area: Optional[float] = None,
    suppress_edges: bool = False
) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """
    Fuses Method A and Method B, applies AprilTag + silhouette boundary masks (+3mm margin),
    optionally suppresses target edge jitter, applies morphological ops, and performs
    caliber-aware connected component filtering directly on the diffing mask.
    
    When caliber (mm) and scale (mm/px) are provided:
    - Morphological kernels adapt to caliber physical radius.
    - Sub-caliber noise blobs and oversized artifacts are purged from the diff mask.
    Returns (raw_fused, masked_fused, cleaned_binary).
    """
    raw_fused = cv2.bitwise_or(diff_binary_a, diff_binary_b)
    if suppress_edges and dilated_edges is not None and cv2.countNonZero(dilated_edges) > 0:
        raw_fused = cv2.bitwise_and(raw_fused, cv2.bitwise_not(dilated_edges))

    # Determine effective ROI mask: prioritize silhouette mask (+3mm margin)
    scale = mm_per_pixel if mm_per_pixel > 0 else 0.798
    if silhouette_mask is not None and np.count_nonzero(silhouette_mask) > 100:
        effective_mask = build_expanded_silhouette_mask(silhouette_mask, margin_mm, scale)
        if paper_mask is not None and np.count_nonzero(paper_mask) > 100:
            effective_mask = cv2.bitwise_and(effective_mask, paper_mask)
    elif paper_mask is not None and np.count_nonzero(paper_mask) > 100:
        effective_mask = paper_mask
    else:
        effective_mask = None

    # Apply exclusion masks and ROI
    masked_fused = cv2.bitwise_and(raw_fused, cv2.bitwise_not(exclusion_mask))
    if effective_mask is not None:
        masked_fused = cv2.bitwise_and(masked_fused, effective_mask)

    # Dynamic caliber-adapted kernel sizing if available
    eff_open_k = open_kernel_size
    eff_close_k = close_kernel_size
    if bullet_caliber_mm > 0.0 and scale > 0.0:
        cal_r_px = (bullet_caliber_mm / 2.0) / scale
        cal_open_k = max(3, int(round(cal_r_px * 0.5)) // 2 * 2 + 1)
        cal_close_k = max(3, int(round(cal_r_px * 0.7)) // 2 * 2 + 1)
        eff_open_k = max(eff_open_k, cal_open_k)
        eff_close_k = max(eff_close_k, cal_close_k)

    # Morphological Opening & Closing
    k_open = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (eff_open_k, eff_open_k))
    k_close = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (eff_close_k, eff_close_k))

    opened = cv2.morphologyEx(masked_fused, cv2.MORPH_OPEN, k_open, iterations=1)
    cleaned = cv2.morphologyEx(opened, cv2.MORPH_CLOSE, k_close, iterations=1)

    # Caliber-based diff mask connected-component area filtering
    eff_min_a = min_area
    eff_max_a = max_area
    if bullet_caliber_mm > 0.0 and scale > 0.0:
        cal_r_px = (bullet_caliber_mm / 2.0) / scale
        nominal_area = np.pi * (cal_r_px ** 2)
        if eff_min_a is None:
            eff_min_a = max(15.0, nominal_area * 0.25)
        if eff_max_a is None:
            eff_max_a = nominal_area * 4.50

    if eff_min_a is not None or eff_max_a is not None:
        num_labels, labels, stats, _ = cv2.connectedComponentsWithStats(cleaned, connectivity=8)
        filtered_mask = np.zeros_like(cleaned)
        min_lim = eff_min_a if eff_min_a is not None else 0.0
        max_lim = eff_max_a if eff_max_a is not None else float("inf")

        for i in range(1, num_labels):
            a = stats[i, cv2.CC_STAT_AREA]
            if min_lim <= a <= max_lim:
                filtered_mask[labels == i] = 255
        cleaned = filtered_mask

    return raw_fused, masked_fused, cleaned


def extract_target_silhouette_mask(
    gray_base: np.ndarray,
    paper_mask: np.ndarray,
    dilate_px: Optional[int] = None,
    margin_mm: float = 3.0,
    mm_per_pixel: float = 0.798
) -> Optional[np.ndarray]:
    """
    Segments the printed target body silhouette (e.g., Figure-11 body) from the baseline sheet.
    Restricts candidate detection space strictly inside the target body (+3mm converted dynamically to pixels)
    to reject watermark, boundary, and paper margin false positives. Matches PILSS _silhouette_mask.
    """
    paper_area = float(cv2.countNonZero(paper_mask))
    if paper_area <= 0:
        return None

    work = cv2.GaussianBlur(gray_base, (5, 5), 0)
    sheet_values = work[paper_mask > 0]
    if sheet_values.size < 100:
        return None

    otsu_thr, _ = cv2.threshold(sheet_values.reshape(-1, 1), 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
    dark = np.zeros_like(work, dtype=np.uint8)
    dark[(work <= otsu_thr) & (paper_mask > 0)] = 255

    close_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
    dark = cv2.morphologyEx(dark, cv2.MORPH_CLOSE, close_kernel, iterations=2)
    open_kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))
    dark = cv2.morphologyEx(dark, cv2.MORPH_OPEN, open_kernel, iterations=1)

    contours, _ = cv2.findContours(dark, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not contours:
        return None

    largest = max(contours, key=cv2.contourArea)
    area = float(cv2.contourArea(largest))
    area_ratio = area / paper_area
    if not (0.02 <= area_ratio <= 0.92):
        return None

    mask = np.zeros_like(work, dtype=np.uint8)
    cv2.drawContours(mask, [largest], -1, 255, cv2.FILLED)

    eff_dilate_px = dilate_px if dilate_px is not None else int(round(margin_mm / (mm_per_pixel if mm_per_pixel > 0 else 0.798)))
    if eff_dilate_px > 0:
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * eff_dilate_px + 1, 2 * eff_dilate_px + 1))
        mask = cv2.dilate(mask, kernel, iterations=1)
    return mask


def fit_caliber_circle(
    contour: np.ndarray,
    caliber_radius_px: float,
    initial_center: Tuple[float, float],
    max_iter: int = 30,
    alpha: float = 0.2
) -> Tuple[float, float]:
    """
    Fits a circle of known physical caliber radius to contour boundary points
    using iterative gradient descent, matching PILSS CVEngine localization.
    """
    contour_pts = contour.reshape(-1, 2).astype(np.float64)
    n_pts = len(contour_pts)
    if n_pts == 0:
        return initial_center

    cal_x, cal_y = float(initial_center[0]), float(initial_center[1])
    for _ in range(max_iter):
        delta = contour_pts - np.array([cal_x, cal_y], dtype=np.float64)
        dist = np.hypot(delta[:, 0], delta[:, 1])
        far = dist > 0.01
        factor = np.where(far, 1.0 - (caliber_radius_px / np.maximum(dist, 1e-6)), 0.0)
        grad = -(factor[:, None] * delta).sum(axis=0)
        grad -= caliber_radius_px * float(np.count_nonzero(~far))
        grad *= (2.0 / n_pts)

        cal_x -= alpha * float(grad[0])
        cal_y -= alpha * float(grad[1])

    if np.isnan(cal_x) or np.isnan(cal_y):
        return initial_center
    return float(cal_x), float(cal_y)


def compute_radial_enclosure(
    gray_img: np.ndarray,
    contour: np.ndarray,
    cx: float,
    cy: float,
    radius_px: float,
    num_sectors: int = 8
) -> float:
    """
    Computes the 360-degree radial ring enclosure score.
    Samples local brightness in 8 radial sectors around the center at 1.6 * radius.
    A true bullet hole has significant contrast against surrounding background in all sectors (>0.70).
    A step edge (solid color boundary) only has contrast on 1 or 2 sides (<0.50).
    Supports bidirectional contrast (both dark holes on bright paper and bright fraying on dark rings).
    """
    h, w = gray_img.shape[:2]
    c_mask = np.zeros((h, w), dtype=np.uint8)
    cv2.drawContours(c_mask, [contour], -1, 255, -1)
    core_vals = gray_img[c_mask > 0]
    if core_vals.size == 0:
        return 0.0
    core_mean = float(np.mean(core_vals))

    sample_r = max(4.0, radius_px * 1.6)
    valid_sectors = 0

    for i in range(num_sectors):
        angle = (2.0 * np.pi * i) / num_sectors
        sx = int(round(cx + sample_r * np.cos(angle)))
        sy = int(round(cy + sample_r * np.sin(angle)))
        if 0 <= sx < w and 0 <= sy < h:
            y0, y1 = max(0, sy - 1), min(h, sy + 2)
            x0, x1 = max(0, sx - 1), min(w, sx + 2)
            sector_val = float(np.mean(gray_img[y0:y1, x0:x1]))
            if abs(sector_val - core_mean) >= 8.0:
                valid_sectors += 1

    return float(valid_sectors / num_sectors)


def check_contour_isolation(
    contour: np.ndarray,
    frame_w: int,
    frame_h: int
) -> bool:
    """
    Verifies that the contour is an isolated blob and does not touch frame borders.
    """
    x, y, w, h = cv2.boundingRect(contour)
    touches_border = (x <= 1) or (y <= 1) or (x + w >= frame_w - 1) or (y + h >= frame_h - 1)
    covers_too_much = (w * h) > (0.45 * frame_w * frame_h)
    return (not touches_border) and (not covers_too_much)


def extract_hole_candidates(
    cleaned_mask: np.ndarray,
    min_area: float = 50.0,
    max_area: float = 500.0,
    gray_curr: Optional[np.ndarray] = None,
    bullet_caliber_mm: float = 0.0,
    mm_per_pixel: float = 0.0,
    ssim_map: Optional[np.ndarray] = None,
    signed_diff: Optional[np.ndarray] = None,
    dark_threshold: float = 12.0
) -> List[Dict[str, Any]]:
    """
    Extracts candidate contours, basic geometric metrics, and PILSS-aligned contrast & caliber features.
    Applies physical caliber gating and 360-degree radial ring enclosure checks.
    """
    contours, _ = cv2.findContours(cleaned_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    candidates = []

    for i, c in enumerate(contours):
        area = float(cv2.contourArea(c))
        if not (min_area <= area <= max_area):
            continue

        peri = float(cv2.arcLength(c, True))
        circularity = (4.0 * np.pi * area) / (peri ** 2) if peri > 0 else 0.0

        hull = cv2.convexHull(c)
        hull_area = float(cv2.contourArea(hull))
        solidity = area / hull_area if hull_area > 0 else 0.0

        x, y, w, h = cv2.boundingRect(c)
        aspect_ratio = float(w) / float(h) if h > 0 else 1.0
        equiv_diameter = float(np.sqrt(4.0 * area / np.pi))

        # Fast geometric gating
        if not (0.20 <= aspect_ratio <= 5.0) or solidity < 0.20 or circularity < 0.10:
            continue

        moments = cv2.moments(c)
        cx = float(moments["m10"] / moments["m00"]) if moments["m00"] != 0 else float(x + w / 2.0)
        cy = float(moments["m01"] / moments["m00"]) if moments["m00"] != 0 else float(y + h / 2.0)

        # Caliber scaling if physical calibration available (supports global float or 2D dense scale_map, and single or multi-caliber)
        caliber_radius_px = equiv_diameter / 2.0
        local_scale = 0.0
        if isinstance(mm_per_pixel, np.ndarray) and mm_per_pixel.ndim == 2:
            cx_i = int(np.clip(round(cx), 0, mm_per_pixel.shape[1] - 1))
            cy_i = int(np.clip(round(cy), 0, mm_per_pixel.shape[0] - 1))
            local_scale = float(mm_per_pixel[cy_i, cx_i])
        elif isinstance(mm_per_pixel, (int, float)) and mm_per_pixel > 0:
            local_scale = float(mm_per_pixel)

        matched_caliber_mm = 0.0
        expected_area = np.pi * (caliber_radius_px ** 2)
        equiv_diameter_mm = equiv_diameter * local_scale if local_scale > 0 else 0.0

        if bullet_caliber_mm is not None and local_scale > 0:
            if isinstance(bullet_caliber_mm, (list, tuple, np.ndarray)):
                calibers = [float(cb) for cb in bullet_caliber_mm if float(cb) > 0]
            elif isinstance(bullet_caliber_mm, (int, float)) and bullet_caliber_mm > 0:
                calibers = [float(bullet_caliber_mm)]
            else:
                calibers = []

            if calibers:
                min_cal = min(calibers)
                max_cal = max(calibers)

                min_cal_r_px = (min_cal / 2.0) / local_scale
                max_cal_r_px = (max_cal / 2.0) / local_scale
                min_nom_area = np.pi * (min_cal_r_px ** 2)
                max_nom_area = np.pi * (max_cal_r_px ** 2)

                dynamic_min_area = max(min_area, min_nom_area * 0.10)
                dynamic_max_area = max(max_area, max_nom_area * 5.0)

                if area < dynamic_min_area or area > dynamic_max_area:
                    continue

                if not (0.20 * min_cal <= equiv_diameter_mm <= 3.00 * max_cal):
                    continue

                matched_caliber_mm = min(calibers, key=lambda cb: abs(equiv_diameter_mm - cb))
                caliber_radius_px = (matched_caliber_mm / 2.0) / local_scale
                expected_area = np.pi * (caliber_radius_px ** 2)

        # Caliber gradient descent fit circle
        caliber_center = fit_caliber_circle(c, caliber_radius_px, (cx, cy))

        # Direct Least Squares Ellipse fit (Fitzgibbon)
        robust_ellipse = None
        if fit_robust_caliber_ellipse is not None:
            robust_ellipse = fit_robust_caliber_ellipse(c, caliber_radius_px)
        
        if robust_ellipse is not None:
            ellipse_center = robust_ellipse["center"]
        elif len(c) >= 5:
            try:
                (e_x, e_y), _, _ = cv2.fitEllipse(c)
                ellipse_center = (float(e_x), float(e_y))
            except Exception:
                ellipse_center = (cx, cy)
        else:
            ellipse_center = (cx, cy)

        # EDT Maximum Inscribed Core Center (puncture point)
        if extract_inscribed_core_edt is not None:
            edt_res = extract_inscribed_core_edt(cleaned_mask.shape[:2], c)
            edt_center = edt_res["core_center"]
            inscribed_radius = edt_res["inscribed_radius"]
        else:
            edt_center = (cx, cy)
            inscribed_radius = equiv_diameter / 2.0

        # Star-Convex regularized contour
        if smooth_star_convex_contour is not None:
            smooth_c = smooth_star_convex_contour(c, cx, cy)
        else:
            smooth_c = c

        # Intensity contrast & core darkness (PILSS CVEngine alignment)
        contrast_delta = 0.0
        core_contrast = 0.0
        weighted_center = (cx, cy)
        comp_mean = 0.0
        ring_mean = 255.0
        local_blackhat = 0.0
        mean_ssim = 1.0
        diff_strength = 1.0
        radial_enclosure = 1.0

        if gray_curr is not None and gray_curr.shape[:2] == cleaned_mask.shape[:2]:
            img_h, img_w = gray_curr.shape[:2]
            pad = max(8, int(round(max(w, h) * 1.5)))
            x0, y0 = max(0, x - pad), max(0, y - pad)
            x1, y1 = min(img_w, x + w + pad), min(img_h, y + h + pad)

            patch = gray_curr[y0:y1, x0:x1]
            if patch.size > 0:
                c_patch = c.copy()
                c_patch[:, 0, 0] -= x0
                c_patch[:, 0, 1] -= y0

                c_mask = np.zeros((y1 - y0, x1 - x0), dtype=np.uint8)
                cv2.drawContours(c_mask, [c_patch], -1, 255, -1)

                if cv2.countNonZero(c_mask) > 0:
                    k_ring = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
                    c_dil = cv2.dilate(c_mask, k_ring)
                    ring_mask = cv2.bitwise_and(c_dil, cv2.bitwise_not(c_mask))

                    comp_vals = patch[c_mask > 0].astype(np.float32)
                    ring_vals = patch[ring_mask > 0].astype(np.float32) if np.count_nonzero(ring_mask) > 0 else comp_vals

                    comp_mean = float(np.mean(comp_vals))
                    ring_mean = float(np.mean(ring_vals))
                    contrast_delta = abs(ring_mean - comp_mean)

                    is_dark_bg = ring_mean < 110.0
                    core_val = float(np.percentile(comp_vals, 90 if is_dark_bg else 10))
                    core_contrast = abs(ring_mean - core_val) / max(max(ring_mean, comp_mean), 1.0)

                    # Radial enclosure (360-degree surrounding ring check)
                    radial_enclosure = compute_radial_enclosure(
                        patch, c_patch, cx - x0, cy - y0, caliber_radius_px
                    )

                    # Morphology: Blackhat (dark spots on light bg) or Tophat (bright spots on dark bg)
                    k_bh = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
                    morph_op = cv2.MORPH_TOPHAT if is_dark_bg else cv2.MORPH_BLACKHAT
                    patch_bh = cv2.morphologyEx(patch, morph_op, k_bh)
                    local_blackhat = float(np.mean(patch_bh[c_mask > 0])) if patch_bh.size > 0 else 0.0

                    # SSIM mean
                    if ssim_map is not None and ssim_map.shape[:2] == gray_curr.shape[:2]:
                        patch_ssim = ssim_map[y0:y1, x0:x1]
                        mean_ssim = float(np.mean(patch_ssim[c_mask > 0])) if patch_ssim.size > 0 else 1.0

                    # Difference strength (magnitude)
                    if signed_diff is not None and signed_diff.shape[:2] == gray_curr.shape[:2] and dark_threshold > 0:
                        patch_sd = np.abs(signed_diff[y0:y1, x0:x1])
                        mean_sd = float(np.mean(patch_sd[c_mask > 0])) if patch_sd.size > 0 else 0.0
                        diff_strength = mean_sd / (2.0 * dark_threshold)

                    # 2D Gradient Balance (radial symmetry vs unidirectional straight lines)
                    sobel_x = cv2.Sobel(patch, cv2.CV_32F, 1, 0, ksize=3)
                    sobel_y = cv2.Sobel(patch, cv2.CV_32F, 0, 1, ksize=3)
                    gx_sum = float(np.sum(np.abs(sobel_x[c_mask > 0])))
                    gy_sum = float(np.sum(np.abs(sobel_y[c_mask > 0])))
                    grad_balance = min(gx_sum, gy_sum) / (max(gx_sum, gy_sum) + 1e-5)

                    # Angular arc octants
                    pts = c_patch.reshape(-1, 2)
                    angles = np.arctan2(pts[:, 1] - (cy - y0), pts[:, 0] - (cx - x0))
                    bins, _ = np.histogram(angles, bins=8, range=(-np.pi, np.pi))
                    covered_octants = int(np.count_nonzero(bins > 0))

                    # Intensity-weighted subpixel centroid
                    try:
                        intensity_weight = comp_vals if is_dark_bg else (255.0 - patch[y - y0:y - y0 + h, x - x0:x - x0 + w].astype(np.float32))
                        patch_mask = c_mask[y - y0:y - y0 + h, x - x0:x - x0 + w]
                        weights = np.where(patch_mask == 255, intensity_weight, 0.0)
                        tot_w = np.sum(weights)
                        if tot_w > 0:
                            grid_y, grid_x = np.indices((h, w))
                            wx = float(x + np.sum(grid_x * weights) / tot_w)
                            wy = float(y + np.sum(grid_y * weights) / tot_w)
                            weighted_center = (wx, wy)
                    except Exception:
                        weighted_center = (cx, cy)
                else:
                    grad_balance = 0.0
                    covered_octants = 0
            else:
                grad_balance = 0.0
                covered_octants = 0
        else:
            grad_balance = 1.0
            covered_octants = 8

        # Dynamic contrast gating
        is_background_dark = ring_mean < 110.0
        effective_min_contrast = 12.0
        if is_background_dark:
            ratio = max(0.0, (ring_mean - 40.0) / 70.0)
            effective_min_contrast = -5.0 + ratio * 17.0

        # Contrast-modulated shape score with radial enclosure factor
        aspect_term = max(0.0, 1.0 - min(abs(np.log(aspect_ratio + 1e-5)) / np.log(5.0), 1.0))
        fill_ratio = float(area) / float(w * h) if (w * h) > 0 else 1.0
        shape_geom = (0.70 * circularity) + (0.15 * solidity) + (0.15 * aspect_term)
        contrast_factor = float(np.clip(contrast_delta / 15.0, 0.0, 1.0)) if gray_curr is not None else 1.0
        robust_shape_score = float(np.clip(shape_geom * contrast_factor * radial_enclosure, 0.0, 1.0))

        # PILSS multi-factor score breakdown (bidirectional support)
        shape_pilss = float(np.clip((0.35 * circularity) + (0.25 * solidity) + (0.20 * aspect_term) + (0.20 * np.clip((fill_ratio - 0.08) / 0.55, 0.0, 1.0)), 0.0, 1.0))
        contrast_score = float(np.clip((contrast_delta - effective_min_contrast) / 60.0, 0.0, 1.0))
        darkness_score = float(np.clip(comp_mean / 170.0, 0.0, 1.0)) if is_background_dark else float(np.clip((255.0 - comp_mean) / 170.0, 0.0, 1.0))
        blackhat_score = float(np.clip(local_blackhat / 40.0, 0.0, 1.0))
        ssim_score = float(np.clip((1.0 - mean_ssim) / 0.55, 0.0, 1.0))
        diff_score = float(np.clip(diff_strength, 0.0, 1.0))

        hole_confidence = float(np.clip(
            (0.26 * shape_pilss) +
            (0.22 * contrast_score) +
            (0.16 * darkness_score) +
            (0.14 * blackhat_score) +
            (0.10 * ssim_score) +
            (0.12 * diff_score),
            0.0, 1.0
        ))

        candidates.append({
            "id": i + 1,
            "contour": c,
            "smooth_contour": smooth_c,
            "bbox": (x, y, w, h),
            "centroid": (cx, cy),
            "ellipse_center": ellipse_center,
            "weighted_center": weighted_center,
            "caliber_center": caliber_center,
            "edt_center": edt_center,
            "inscribed_radius": inscribed_radius,
            "robust_ellipse": robust_ellipse,
            "area": area,
            "perimeter": peri,
            "diameter_px": equiv_diameter,
            "equiv_diameter_mm": equiv_diameter_mm,
            "matched_caliber_mm": matched_caliber_mm,
            "local_scale_mm_per_px": local_scale,
            "local_nominal_radius_px": caliber_radius_px,
            "local_nominal_area_px": expected_area,
            "circularity": circularity,
            "solidity": solidity,
            "aspect_ratio": aspect_ratio,
            "grad_balance": grad_balance,
            "covered_octants": covered_octants,
            "contrast_delta": contrast_delta,
            "core_contrast": core_contrast,
            "radial_enclosure": radial_enclosure,
            "shape_score": robust_shape_score,
            "hole_confidence": hole_confidence,
            "score_breakdown": {
                "shape": shape_pilss,
                "contrast": contrast_score,
                "darkness": darkness_score,
                "blackhat": blackhat_score,
                "ssim": ssim_score,
                "diff_support": diff_score,
                "contrast_delta": contrast_delta,
                "core_contrast": core_contrast,
                "radial_enclosure": radial_enclosure
            }
        })
    return candidates


def extract_2stage_hole_candidates(
    blur_base: np.ndarray,
    blur_curr: np.ndarray,
    img_aligned: np.ndarray,
    img_baseline: np.ndarray,
    dilated_edges: np.ndarray,
    paper_mask: np.ndarray,
    silhouette_mask: np.ndarray,
    bullet_caliber_mm: float = 7.62,
    mm_per_pixel: float = 0.798,
    margin_mm: float = 3.0,
    percentile: float = 98.5,
    yolo_verifier: Optional[Any] = None,
    tag_exclusion_mask: Optional[np.ndarray] = None,
    diff_a: Optional[np.ndarray] = None,
    diff_b: Optional[np.ndarray] = None,
    ssim_map: Optional[np.ndarray] = None,
    signed_diff: Optional[np.ndarray] = None
) -> Dict[str, Any]:
    """
    2-Stage Domain-Decomposed Verification Architecture:
    - Stage 1 (Interior / Non-Edge Domain): Masks out printed edges and performs clean differencing
      on smooth target regions to extract interior holes with zero edge noise.
    - Stage 2 (Dedicated Edge Domain): Performs sub-pixel local patch alignment and Custom YOLO
      line-break analysis along the dilated edge strip to extract real edge-crossing bullet holes
      while rejecting 1D parallel line-shift jitter artifacts.
    - Fusion: Merges Stage 1 + Stage 2 candidates with spatial de-duplication.
    """
    gray_curr = blur_curr if blur_curr.ndim == 2 else cv2.cvtColor(blur_curr, cv2.COLOR_BGR2GRAY)
    ih, iw = img_aligned.shape[:2]

    # Caliber Scale Configuration
    cal_radius_px = (bullet_caliber_mm / 2.0) / mm_per_pixel if (bullet_caliber_mm > 0 and mm_per_pixel > 0) else 4.77
    nominal_area_px = np.pi * (cal_radius_px ** 2)
    min_cand_area = max(15.0, nominal_area_px * 0.25)
    max_cand_area = nominal_area_px * 4.50

    # Domain Masks
    expanded_sil = build_expanded_silhouette_mask(silhouette_mask, margin_mm, mm_per_pixel)
    if dilated_edges is None or cv2.countNonZero(dilated_edges) == 0:
        edges_raw, dilated_edges = extract_baseline_dilated_edges(blur_base, 60, 180, 3)

    edge_domain_mask = cv2.bitwise_and(expanded_sil, dilated_edges)
    interior_domain_mask = cv2.bitwise_and(expanded_sil, cv2.bitwise_not(dilated_edges))
    if tag_exclusion_mask is not None:
        interior_domain_mask = cv2.bitwise_and(interior_domain_mask, cv2.bitwise_not(tag_exclusion_mask))
        edge_domain_mask = cv2.bitwise_and(edge_domain_mask, cv2.bitwise_not(tag_exclusion_mask))

    tau_dark = 0.05
    tau_bright = 0.05
    tau_bin = 0.05

    # Dynamic Threshold Estimation inside silhouette (if not provided)
    if diff_a is None or diff_b is None or ssim_map is None:
        th_stats = compute_dynamic_diff_thresholds(
            blur_base, blur_curr,
            paper_mask=paper_mask,
            silhouette_mask=expanded_sil,
            percentile=percentile
        )
        tau_dark = th_stats["dark_norm"]
        tau_bright = th_stats["bright_norm"]
        tau_bin = th_stats["binary_norm"]

        sd_int, cm_int, diff_a_int = compute_directed_diff_mask(
            blur_base=blur_base,
            blur_curr=blur_curr,
            dilated_edges=dilated_edges,
            binary_threshold=tau_bin,
            dark_change_threshold=tau_dark,
            bright_change_threshold=tau_bright,
            paper_mask=paper_mask,
            silhouette_mask=interior_domain_mask,
            suppress_edges=True,
            percentile=percentile
        )
        ssim_map_int, diff_b_int = compute_ssim_diff_mask(
            blur_base=blur_base,
            blur_curr=blur_curr,
            signed_diff=sd_int,
            dilated_edges=dilated_edges,
            ssim_threshold=0.25,
            paper_mask=paper_mask,
            silhouette_mask=interior_domain_mask,
            suppress_edges=True
        )
        diff_a_edge = compute_directed_diff_mask(
            blur_base=blur_base,
            blur_curr=blur_curr,
            dilated_edges=None,
            binary_threshold=tau_bin,
            dark_change_threshold=tau_dark,
            bright_change_threshold=tau_bright,
            paper_mask=paper_mask,
            silhouette_mask=edge_domain_mask,
            suppress_edges=False,
            percentile=percentile
        )[2]
        diff_b_edge = compute_ssim_diff_mask(
            blur_base=blur_base,
            blur_curr=blur_curr,
            signed_diff=sd_int,
            dilated_edges=None,
            ssim_threshold=0.25,
            paper_mask=paper_mask,
            silhouette_mask=edge_domain_mask,
            suppress_edges=False
        )[1]
    else:
        # Fast path: Reuse precomputed differencing masks from Stage 5 & 6!
        diff_a_int = cv2.bitwise_and(diff_a, interior_domain_mask)
        diff_b_int = cv2.bitwise_and(diff_b, interior_domain_mask)
        ssim_map_int = ssim_map
        sd_int = signed_diff
        diff_a_edge = cv2.bitwise_and(diff_a, edge_domain_mask)
        diff_b_edge = cv2.bitwise_and(diff_b, edge_domain_mask)

    # =========================================================================
    # STAGE 1: Interior / Non-Edge Domain Verification
    # =========================================================================
    tag_mask_eff = tag_exclusion_mask if tag_exclusion_mask is not None else np.zeros_like(blur_base)
    raw_fused_int, masked_fused_int, cleaned_int = clean_and_mask_difference(
        diff_binary_a=diff_a_int,
        diff_binary_b=diff_b_int,
        exclusion_mask=tag_mask_eff,
        paper_mask=paper_mask,
        silhouette_mask=interior_domain_mask,
        dilated_edges=dilated_edges,
        suppress_edges=True,
        open_kernel_size=3,
        close_kernel_size=3,
        bullet_caliber_mm=bullet_caliber_mm,
        mm_per_pixel=mm_per_pixel,
        min_area=min_cand_area,
        max_area=max_cand_area
    )

    k_open = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    k_close = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (3, 3))
    opened_int = cv2.morphologyEx(masked_fused_int, cv2.MORPH_OPEN, k_open, iterations=1)
    cleaned_final_int = cv2.morphologyEx(opened_int, cv2.MORPH_CLOSE, k_close, iterations=1)
    num_labels_i, labels_i, stats_i, _ = cv2.connectedComponentsWithStats(cleaned_final_int, connectivity=8)
    filtered_int = np.zeros_like(cleaned_final_int)
    for i in range(1, num_labels_i):
        a = stats_i[i, cv2.CC_STAT_AREA]
        if min_cand_area <= a <= max_cand_area:
            filtered_int[labels_i == i] = 255
    cleaned_final_int = filtered_int

    cands_stage1 = extract_hole_candidates(
        cleaned_final_int,
        min_area=min_cand_area,
        max_area=max_cand_area,
        gray_curr=gray_curr,
        bullet_caliber_mm=bullet_caliber_mm,
        mm_per_pixel=mm_per_pixel,
        ssim_map=ssim_map_int,
        signed_diff=sd_int
    )
    for c in cands_stage1:
        c["stage"] = "Stage 1 (Interior)"

    # =========================================================================
    # STAGE 2: Dedicated Edge-Zone Alignment & Line-Break Analysis
    # =========================================================================
    raw_edge_fused = cv2.bitwise_and(cv2.bitwise_or(diff_a_edge, diff_b_edge), edge_domain_mask)
    if tag_exclusion_mask is not None:
        raw_edge_fused = cv2.bitwise_and(raw_edge_fused, cv2.bitwise_not(tag_exclusion_mask))

    num_labels_e, labels_e, stats_e, _ = cv2.connectedComponentsWithStats(raw_edge_fused, connectivity=8)
    cands_stage2 = []
    
    # 1. Fast pre-filter candidate blobs
    edge_blobs = []
    patches_to_infer = []
    sz = 64
    half = sz // 2

    for i in range(1, num_labels_e):
        a = float(stats_e[i, cv2.CC_STAT_AREA])
        if a < min_cand_area * 0.60 or a > max_cand_area * 1.40:
            continue
        x = stats_e[i, cv2.CC_STAT_LEFT]
        y = stats_e[i, cv2.CC_STAT_TOP]
        w = stats_e[i, cv2.CC_STAT_WIDTH]
        h = stats_e[i, cv2.CC_STAT_HEIGHT]
        asp = float(w) / float(h) if h > 0 else 1.0
        if not (0.20 <= asp <= 5.0):
            continue

        cx = x + w / 2.0
        cy = y + h / 2.0

        # Local 64x64 patch extraction
        x1, y1 = int(round(cx)) - half, int(round(cy)) - half
        x2, y2 = x1 + sz, y1 + sz
        p_top = max(0, -y1); p_left = max(0, -x1); p_bot = max(0, y2 - ih); p_right = max(0, x2 - iw)
        vx1, vy1 = max(0, x1), max(0, y1); vx2, vy2 = min(iw, x2), min(ih, y2)
        patch_curr = img_aligned[vy1:vy2, vx1:vx2]
        if p_top > 0 or p_left > 0 or p_bot > 0 or p_right > 0:
            patch_curr = cv2.copyMakeBorder(patch_curr, p_top, p_bot, p_left, p_right, cv2.BORDER_REPLICATE)
        if patch_curr.shape[0] != sz or patch_curr.shape[1] != sz:
            patch_curr = cv2.resize(patch_curr, (sz, sz))

        edge_blobs.append({
            "idx": i, "area": a, "bbox": (x, y, w, h), "centroid": (cx, cy), "asp": asp
        })
        patches_to_infer.append(patch_curr)

    # 2. Batched YOLO inference (1 single GPU/CPU forward pass!)
    yolo_results = []
    if patches_to_infer and yolo_verifier is not None and hasattr(yolo_verifier, "verify_patches_batch"):
        yolo_results = yolo_verifier.verify_patches_batch(patches_to_infer, conf_thresh=0.01, imgsz=64)
    elif patches_to_infer and yolo_verifier is not None and getattr(yolo_verifier, "model", None) is not None:
        try:
            raw_res = yolo_verifier.model(patches_to_infer, imgsz=64, conf=0.01, verbose=False)
            names = getattr(yolo_verifier.model, "names", {})
            for r in raw_res:
                bc = 0.0
                bcls = "none"
                for b in r.boxes:
                    sc = float(b.conf[0].cpu().item())
                    if sc > bc:
                        bc = sc
                        cls_id = int(b.cls[0].cpu().item())
                        bcls = names.get(cls_id, f"class_{cls_id}")
                yolo_results.append({
                    "score": bc, "class_name": bcls, "has_hole": (bc >= 0.20 and bcls in ["hole", "bullet_hole", "paper_tear"])
                })
        except Exception:
            yolo_results = [{"score": 0.0, "class_name": "none", "has_hole": False} for _ in patches_to_infer]
    else:
        yolo_results = [{"score": 0.0, "class_name": "none", "has_hole": False} for _ in patches_to_infer]

    # 3. Contour geometry validation & candidate building
    for blob, yr in zip(edge_blobs, yolo_results):
        i = blob["idx"]
        a = blob["area"]
        x, y, w, h = blob["bbox"]
        cx, cy = blob["centroid"]
        asp = blob["asp"]
        yolo_score = yr["score"]
        yolo_cls = yr["class_name"]
        is_true_hole = yr.get("has_hole", False)

        c_mask = (labels_e == i).astype(np.uint8) * 255
        cnts, _ = cv2.findContours(c_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if cnts:
            c_poly = cnts[0]
            peri = float(cv2.arcLength(c_poly, True))
            circ = (4.0 * np.pi * a) / (peri ** 2) if peri > 0 else 0.0
            hull = cv2.convexHull(c_poly)
            hull_a = float(cv2.contourArea(hull))
            solid = a / hull_a if hull_a > 0 else 0.0

            # 2D Gradient Balance and Radial Enclosure check (Solution 3)
            pad = max(6, int(round(max(w, h) * 0.5)))
            x0, y0 = max(0, x - pad), max(0, y - pad)
            x1, y1 = min(iw, x + w + pad), min(ih, y + h + pad)
            p_crop = gray_curr[y0:y1, x0:x1]
            
            c_local = c_poly.copy()
            c_local[:, 0, 0] -= x0
            c_local[:, 0, 1] -= y0
            mask_local = np.zeros((y1 - y0, x1 - x0), dtype=np.uint8)
            cv2.drawContours(mask_local, [c_local], -1, 255, -1)
            
            sobel_x = cv2.Sobel(p_crop, cv2.CV_32F, 1, 0, ksize=3)
            sobel_y = cv2.Sobel(p_crop, cv2.CV_32F, 0, 1, ksize=3)
            gx_sum = float(np.sum(np.abs(sobel_x[mask_local > 0])))
            gy_sum = float(np.sum(np.abs(sobel_y[mask_local > 0])))
            grad_balance = min(gx_sum, gy_sum) / (max(gx_sum, gy_sum) + 1e-5)
            
            radial_enc = compute_radial_enclosure(p_crop, c_local, cx - x0, cy - y0, cal_radius_px)

            # Solution 4: True edge hole acceptance: Custom YOLO confirmation OR robust 2D isotropic compact puncture
            is_shape_accepted = (circ >= 0.35 and solid >= 0.55 and 0.45 <= asp <= 2.2 and a >= min_cand_area and grad_balance >= 0.20 and radial_enc >= 0.50)
            if is_true_hole or is_shape_accepted:
                cal_center = fit_caliber_circle(c_poly, cal_radius_px, (cx, cy))
                cands_stage2.append({
                    "id": len(cands_stage1) + len(cands_stage2) + 1,
                    "centroid": (cx, cy),
                    "caliber_center": cal_center,
                    "area": a,
                    "perimeter": peri,
                    "bbox": (x, y, w, h),
                    "circularity": circ,
                    "solidity": solid,
                    "aspect_ratio": asp,
                    "contour": c_poly,
                    "grad_balance": grad_balance,
                    "radial_enclosure": radial_enc,
                    "hole_confidence": max(yolo_score, 0.70),
                    "stage": "Stage 2 (Edge-Break)",
                    "yolo_score": yolo_score,
                    "yolo_cls": yolo_cls
                })

    # =========================================================================
    # FUSION & DE-DUPLICATION
    # =========================================================================
    fused_candidates = list(cands_stage1)
    for c2 in cands_stage2:
        c2_cx, c2_cy = c2["centroid"]
        is_dup = False
        for c1 in fused_candidates:
            c1_cx, c1_cy = c1["centroid"]
            if np.hypot(c2_cx - c1_cx, c2_cy - c1_cy) < cal_radius_px * 1.2:
                is_dup = True
                break
        if not is_dup:
            fused_candidates.append(c2)

    # Re-index candidate IDs sequentially
    for idx, cand in enumerate(fused_candidates, 1):
        cand["id"] = idx

    # Composite 2-Stage binary mask for visualization
    fused_cleaned_mask = np.zeros_like(blur_base)
    for cand in fused_candidates:
        if "contour" in cand and cand["contour"] is not None:
            cv2.drawContours(fused_cleaned_mask, [cand["contour"]], -1, 255, -1)

    return {
        "candidates": fused_candidates,
        "candidates_stage1": cands_stage1,
        "candidates_stage2": cands_stage2,
        "interior_domain_mask": interior_domain_mask,
        "edge_domain_mask": edge_domain_mask,
        "raw_fused_interior": raw_fused_int,
        "cleaned_interior_mask": cleaned_final_int,
        "raw_edge_fused": raw_edge_fused,
        "fused_cleaned_mask": fused_cleaned_mask,
        "tau_dark": tau_dark,
        "tau_bright": tau_bright,
        "tau_bin": tau_bin
    }
