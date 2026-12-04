"""
AprilTag A4 warp service for CXR-AIM platform.
Detects 4+ AprilTags, recovers paper corners, warps to canonical A4 (2100x2970).
"""

import os
import sys
import time
import logging
from pathlib import Path
from typing import List, Optional, Tuple

import cv2
import numpy as np
from src.calibration.calibration_persistence import load_calibration_adjustments

logger = logging.getLogger(__name__)
A4_W, A4_H = 2100, 2970
TAG_MIN_COUNT = 3

TAG_MARGIN_MM = 20.0
MM_PER_PX = 10.0
AUTO_MARGIN_MIN = 0.05
AUTO_MARGIN_MAX = 0.30

# ---------------------------------------------------------------------------
# AprilTagProvider integration
# ---------------------------------------------------------------------------

APRILTAG_PROVIDER_RELEASE_DIR = (
    Path(__file__).resolve().parents[4]
    / "AprilTagProvider"
    / "apriltag"
    / "build"
    / "Release"
)
if APRILTAG_PROVIDER_RELEASE_DIR.exists():
    provider_path = str(APRILTAG_PROVIDER_RELEASE_DIR)
    if provider_path not in sys.path:
        sys.path.insert(0, provider_path)
    if hasattr(os, "add_dll_directory"):
        try:
            os.add_dll_directory(provider_path)
        except Exception as e:
            logger.warning("Failed to add DLL directory %s: %s", provider_path, e)

try:
    from apriltag import apriltag as AprilTagDetector
except Exception as exc:
    AprilTagDetector = None
    logger.warning("AprilTagProvider module not available: %s", exc)


APRILTAG_FALLBACK_FAMILIES = [
    "tag36h11",
    "tag36h10",
    "tag25h9",
    "tag16h5",
    "tagStandard41h12",
    "tagStandard52h13",
    "tagCustom48h12",
    "tagCircle21h7",
    "tagCircle49h12",
    "tagAruco4x4_50",
    "tagAruco5x5_50",
    "tagAruco6x6_250",
    "tagAruco7x7_1000",
    "tagArucoMIP36h12",
]


def _normalize_provider_detection(det: dict) -> Optional[dict]:
    """Convert the provider's detection payload into the local geometry shape."""
    corners = det.get("lb-rb-rt-lt")
    if corners is None:
        corners = det.get("corners")
    center = det.get("center")
    if corners is None or center is None:
        return None

    corners_arr = np.asarray(corners, dtype=np.float32)
    if corners_arr.shape != (4, 2):
        return None

    center_arr = np.asarray(center, dtype=np.float32)
    return {
        "id": int(det.get("id", -1)),
        "corners": sort_corners_geometrically(corners_arr),
        "center": center_arr,
        "hamming": int(det.get("hamming", 0)),
        "decision_margin": float(det.get("margin", det.get("decision_margin", 0.0))),
        "homography": det.get("homography"),
    }


def detect_tags(gray: np.ndarray, family: str = "tag36h11", tag_size_mm: float = 15.0) -> list:
    """Detect AprilTags using the provider module across all candidate families and accumulate."""
    if AprilTagDetector is None:
        return []

    if not gray.flags["C_CONTIGUOUS"]:
        gray = np.ascontiguousarray(gray)

    h, w = gray.shape[:2]
    
    # Cache to avoid doing expensive resizes or CLAHE filters unless needed
    image_cache = {
        "gray": gray,
    }
    
    def get_cached_image(key: str) -> np.ndarray:
        if key in image_cache:
            return image_cache[key]
        
        if key == "clahe":
            clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8))
            image_cache[key] = clahe.apply(gray)
        elif key == "upscale_1_5":
            image_cache[key] = cv2.resize(gray, (0, 0), fx=1.5, fy=1.5, interpolation=cv2.INTER_CUBIC)
        elif key == "upscale_1_5_clahe":
            img_1_5 = get_cached_image("upscale_1_5")
            clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8))
            image_cache[key] = clahe.apply(img_1_5)
        elif key == "upscale_2_0":
            image_cache[key] = cv2.resize(gray, (0, 0), fx=2.0, fy=2.0, interpolation=cv2.INTER_CUBIC)
        elif key == "upscale_2_0_clahe":
            img_2_0 = get_cached_image("upscale_2_0")
            clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8))
            image_cache[key] = clahe.apply(img_2_0)
        elif key == "upscale_3_0":
            image_cache[key] = cv2.resize(gray, (0, 0), fx=3.0, fy=3.0, interpolation=cv2.INTER_CUBIC)
        elif key == "upscale_3_0_clahe":
            img_3_0 = get_cached_image("upscale_3_0")
            clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8))
            image_cache[key] = clahe.apply(img_3_0)
            
        return image_cache[key]

    decimate_val = 2.0 if w > 1200 else 1.0
    
    passes = [
        # Pass 1: standard image, fast sweep (1.0x, decimate=decimate_val)
        {"img_key": "gray", "scale": 1.0, "maxhamming": 1, "decimate": decimate_val, "blur": 0.0},
        # Pass 2: CLAHE image, fast sweep (1.0x, decimate=decimate_val)
        {"img_key": "clahe", "scale": 1.0, "maxhamming": 1, "decimate": decimate_val, "blur": 0.0},
        # Pass 3: standard image, no decimate (highly useful for small tags)
        {"img_key": "gray", "scale": 1.0, "maxhamming": 1, "decimate": 1.0, "blur": 0.0},
        # Pass 4: CLAHE image, no decimate
        {"img_key": "clahe", "scale": 1.0, "maxhamming": 1, "decimate": 1.0, "blur": 0.0},
        # Pass 5: standard image, relaxed parameters (1.0x, decimate=decimate_val, maxhamming=2)
        {"img_key": "gray", "scale": 1.0, "maxhamming": 2, "decimate": decimate_val, "blur": 0.8},
        # Pass 6: CLAHE image, relaxed parameters (1.0x, decimate=decimate_val, maxhamming=2)
        {"img_key": "clahe", "scale": 1.0, "maxhamming": 2, "decimate": decimate_val, "blur": 0.8},
        # Pass 7: 1.5x upscaled (resolves small/far tags)
        {"img_key": "upscale_1_5", "scale": 1.5, "maxhamming": 2, "decimate": 1.0, "blur": 0.8},
        # Pass 8: 1.5x upscaled + CLAHE
        {"img_key": "upscale_1_5_clahe", "scale": 1.5, "maxhamming": 2, "decimate": 1.0, "blur": 0.8},
        # Pass 9: 2.0x upscaled (even smaller/further tags)
        {"img_key": "upscale_2_0", "scale": 2.0, "maxhamming": 2, "decimate": 1.0, "blur": 0.8},
        # Pass 10: 2.0x upscaled + CLAHE
        {"img_key": "upscale_2_0_clahe", "scale": 2.0, "maxhamming": 2, "decimate": 1.0, "blur": 0.8},
        # Pass 11: 3.0x upscaled (extreme case)
        {"img_key": "upscale_3_0", "scale": 3.0, "maxhamming": 2, "decimate": 1.0, "blur": 0.8},
        # Pass 12: 3.0x upscaled + CLAHE
        {"img_key": "upscale_3_0_clahe", "scale": 3.0, "maxhamming": 2, "decimate": 1.0, "blur": 0.8},
    ]

    accumulated_tags = {}
    
    # 1. Scan primary family first
    for pass_idx, params in enumerate(passes):
        try:
            detector = AprilTagDetector(
                family, 
                threads=4, 
                maxhamming=params["maxhamming"], 
                decimate=params["decimate"], 
                blur=params["blur"], 
                refine_edges=True
            )
            detections = detector.detect(get_cached_image(params["img_key"]))
            for det in detections:
                normalized = _normalize_provider_detection(det)
                if normalized is not None:
                    # Scale coordinates back if the detection was on an upscaled image
                    if params["scale"] != 1.0:
                        normalized["corners"] = normalized["corners"] / params["scale"]
                        normalized["center"] = normalized["center"] / params["scale"]
                    
                    tag_id = normalized["id"]
                    if tag_id not in accumulated_tags or normalized["decision_margin"] > accumulated_tags[tag_id]["decision_margin"]:
                        accumulated_tags[tag_id] = normalized
        except Exception as exc:
            logger.debug("AprilTagProvider detection pass %d failed for primary family %s: %s", pass_idx, family, exc)

        # Early exit if we already found 4 tags
        if len(accumulated_tags) >= 4:
            break

    # 2. Only scan fallback families if primary family detects fewer than 3 tags
    if len(accumulated_tags) < 3:
        fallback_families = [fam for fam in APRILTAG_FALLBACK_FAMILIES if fam.lower() != family.lower()]
        for fam in fallback_families:
            fallback_passes = [
                {"img_key": "gray", "scale": 1.0, "maxhamming": 1, "decimate": decimate_val, "blur": 0.0},
                {"img_key": "clahe", "scale": 1.0, "maxhamming": 1, "decimate": decimate_val, "blur": 0.0},
                {"img_key": "gray", "scale": 1.0, "maxhamming": 1, "decimate": 1.0, "blur": 0.0},
                {"img_key": "clahe", "scale": 1.0, "maxhamming": 1, "decimate": 1.0, "blur": 0.0},
                {"img_key": "upscale_1_5", "scale": 1.5, "maxhamming": 2, "decimate": 1.0, "blur": 0.8},
                {"img_key": "upscale_1_5_clahe", "scale": 1.5, "maxhamming": 2, "decimate": 1.0, "blur": 0.8},
                {"img_key": "upscale_2_0", "scale": 2.0, "maxhamming": 2, "decimate": 1.0, "blur": 0.8},
                {"img_key": "upscale_2_0_clahe", "scale": 2.0, "maxhamming": 2, "decimate": 1.0, "blur": 0.8},
            ]
            for f_params in fallback_passes:
                try:
                    detector = AprilTagDetector(
                        fam, 
                        threads=4, 
                        maxhamming=f_params["maxhamming"], 
                        decimate=f_params["decimate"], 
                        blur=f_params["blur"], 
                        refine_edges=True
                    )
                    detections = detector.detect(get_cached_image(f_params["img_key"]))
                    for det in detections:
                        normalized = _normalize_provider_detection(det)
                        if normalized is not None:
                            scale = f_params["scale"]
                            if scale != 1.0:
                                normalized["corners"] = normalized["corners"] / scale
                                normalized["center"] = normalized["center"] / scale
                            tag_id = normalized["id"]
                            if tag_id not in accumulated_tags or normalized["decision_margin"] > accumulated_tags[tag_id]["decision_margin"]:
                                accumulated_tags[tag_id] = normalized
                except Exception as exc:
                    logger.debug("AprilTagProvider detection failed for fallback family %s: %s", fam, exc)
                    continue
            if len(accumulated_tags) >= 3:
                break

    return list(accumulated_tags.values())


# ---------------------------------------------------------------------------
# Paper recovery
# ---------------------------------------------------------------------------

def _sort_tags_by_position(tags: list) -> list:
    centers = [(t["center"][0], t["center"][1], t) for t in tags]
    centers.sort(key=lambda c: c[1])
    top = sorted(centers[:2], key=lambda c: c[0])
    bot = sorted(centers[2:], key=lambda c: c[0])
    return [top[0][2], top[1][2], bot[1][2], bot[0][2]]


_SCORE_FNS = [
    lambda c: c[0] + c[1],   # TL: minimize x+y (top-leftmost)
    lambda c: -c[0] + c[1],  # TR: minimize -x+y (top-rightmost)
    lambda c: -c[0] - c[1],  # BR: minimize -x-y (bottom-rightmost)
    lambda c: c[0] - c[1],   # BL: minimize x-y (bottom-leftmost)
]
_POSITION_NAMES = ["TL", "TR", "BR", "BL"]


def _pick_outward_corner(tag: dict, position_idx: int) -> np.ndarray:
    corners = tag["corners"]
    best = min(range(4), key=lambda j: _SCORE_FNS[position_idx](corners[j]))
    return corners[best]


def _infer_tag_positions(centers_sorted: list) -> tuple:
    """
    Given 3 tags sorted by Y, determine which paper positions they occupy
    and which corner is missing.
    Returns (tag_indices, pos_indices, missing_idx).
    """
    y_gap_12 = centers_sorted[1][1] - centers_sorted[0][1]
    y_gap_23 = centers_sorted[2][1] - centers_sorted[1][1]

    if y_gap_23 > y_gap_12:
        # 2 top (indices 0,1), 1 bottom (index 2)
        top_sorted = sorted(centers_sorted[:2], key=lambda c: c[0])
        bot = centers_sorted[2]
        mid_x = (top_sorted[0][0] + top_sorted[1][0]) / 2
        if bot[0] > mid_x:
            # bottom tag is BR, missing BL
            return [top_sorted[0][2], top_sorted[1][2], bot[2]], [0, 1, 2], 3
        else:
            # bottom tag is BL, missing BR
            return [top_sorted[0][2], top_sorted[1][2], bot[2]], [0, 1, 3], 2
    else:
        # 1 top (index 0), 2 bottom (indices 1,2)
        top = centers_sorted[0]
        bot_sorted = sorted(centers_sorted[1:], key=lambda c: c[0])
        mid_x = (bot_sorted[0][0] + bot_sorted[1][0]) / 2
        if top[0] > mid_x:
            # top tag is TR, missing TL
            return [top[2], bot_sorted[0][2], bot_sorted[1][2]], [1, 3, 2], 0
        else:
            # top tag is TL, missing TR
            return [top[2], bot_sorted[0][2], bot_sorted[1][2]], [0, 3, 2], 1


def _sort_to_tl_tr_br_bl(pts: np.ndarray) -> np.ndarray:
    s = pts[np.argsort(pts[:, 1])]
    top = s[:2][np.argsort(s[:2, 0])]
    bot = s[2:][np.argsort(s[2:, 0])]
    return np.array([top[0], top[1], bot[1], bot[0]], dtype=np.float32)


def sort_corners_geometrically(pts: np.ndarray) -> np.ndarray:
    """Sorts 4 points into TL, TR, BR, BL order geometrically."""
    rect = np.zeros((4, 2), dtype=np.float32)
    s = pts.sum(axis=1)
    rect[0] = pts[np.argmin(s)]       # TL
    rect[2] = pts[np.argmax(s)]       # BR
    diff = np.diff(pts, axis=1)
    rect[1] = pts[np.argmin(diff)]    # TR
    rect[3] = pts[np.argmax(diff)]    # BL
    return rect


def _compute_auto_margin(tags: list, paper: np.ndarray) -> float:
    tag_diags = []
    for t in tags:
        c = t["corners"]
        tag_diags.append(float(np.linalg.norm(c[0] - c[2])))
    avg_tag_diag = np.mean(tag_diags)
    center = paper.mean(axis=0)
    avg_corner_dist = float(np.mean([np.linalg.norm(pc - center) for pc in paper]))
    if avg_corner_dist < 1.0:
        return 0.2
    margin = avg_tag_diag / (avg_corner_dist * 2)
    return max(AUTO_MARGIN_MIN, min(AUTO_MARGIN_MAX, margin))


def recover_paper_corners(tags: list, image: np.ndarray,
                          margin_factor: float = 0.0,
                          auto_margin: bool = False) -> Optional[np.ndarray]:
    if len(tags) < 3:
        return None

    if len(tags) >= 4:
        sorted_tags = _sort_tags_by_position(tags)
        paper = np.zeros((4, 2), dtype=np.float32)
        for i in range(4):
            paper[i] = _pick_outward_corner(sorted_tags[i], i)
    else:
        # 3-tag: determine positions via Y-sorting, pick outward corners, compute 4th via parallelogram
        centers = [(t["center"][0], t["center"][1], i) for i, t in enumerate(tags)]
        centers.sort(key=lambda c: c[1])
        tag_indices, pos_indices, missing_idx = _infer_tag_positions(centers)

        three_corners = []
        for tag_i, pos_i in zip(tag_indices, pos_indices):
            three_corners.append(_pick_outward_corner(tags[tag_i], pos_i))
        three_corners = np.array(three_corners, dtype=np.float32)

        # Parallelogram rule for 4th corner: P_missing = opposite_pair[0] + opposite_pair[1] - adjacent
        if missing_idx == 0:      # missing TL
            # pos_indices = [1, 3, 2] -> TR, BL, BR
            # TL = TR + BL - BR
            fourth = three_corners[0] + three_corners[1] - three_corners[2]
            all_four = np.array([fourth, three_corners[0], three_corners[2], three_corners[1]])
        elif missing_idx == 1:    # missing TR
            # pos_indices = [0, 3, 2] -> TL, BL, BR
            # TR = TL + BR - BL
            fourth = three_corners[0] + three_corners[2] - three_corners[1]
            all_four = np.array([three_corners[0], fourth, three_corners[2], three_corners[1]])
        elif missing_idx == 2:    # missing BR
            # pos_indices = [0, 1, 3] -> TL, TR, BL
            # BR = TR + BL - TL
            fourth = three_corners[1] + three_corners[2] - three_corners[0]
            all_four = np.array([three_corners[0], three_corners[1], fourth, three_corners[2]])
        else:                     # missing BL
            # pos_indices = [0, 1, 2] -> TL, TR, BR
            # BL = TL + BR - TR
            fourth = three_corners[0] + three_corners[2] - three_corners[1]
            all_four = np.array([three_corners[0], three_corners[1], three_corners[2], fourth])
        paper = _sort_to_tl_tr_br_bl(all_four)

    if auto_margin and len(tags) >= 3:
        margin_factor = _compute_auto_margin(tags, paper)

    if margin_factor > 0:
        cx = paper[:, 0].mean()
        cy = paper[:, 1].mean()
        for i in range(4):
            vec = paper[i] - np.array([cx, cy])
            paper[i] = paper[i] + vec * margin_factor

    return paper


def get_template_tag_data(tag_size: float, margin: float, W: float, H: float) -> Tuple[dict, dict]:
    T = tag_size
    M = margin
    
    # Centers in mm
    centers_mm = {
        0: np.array([M + T/2.0, M + T/2.0], dtype=np.float32),        # TL
        1: np.array([W - M - T/2.0, M + T/2.0], dtype=np.float32),    # TR
        2: np.array([W - M - T/2.0, H - M - T/2.0], dtype=np.float32),# BR
        3: np.array([M + T/2.0, H - M - T/2.0], dtype=np.float32)     # BL
    }
    
    # Corners in mm
    corners_mm = {
        0: np.array([[M, M], [M + T, M], [M + T, M + T], [M, M + T]], dtype=np.float32),
        1: np.array([[W - M - T, M], [W - M, M], [W - M, M + T], [W - M - T, M + T]], dtype=np.float32),
        2: np.array([[W - M - T, H - M - T], [W - M, H - M - T], [W - M, H - M], [W - M - T, H - M]], dtype=np.float32),
        3: np.array([[M, H - M - T], [M + T, H - M - T], [M + T, H - M], [M, H - M]], dtype=np.float32)
    }
    return centers_mm, corners_mm


def is_convex_quadrilateral(pts: np.ndarray) -> bool:
    """Checks if a 4-point polygon is a convex quadrilateral."""
    if pts.shape != (4, 2):
        return False
    for i in range(4):
        p0 = pts[i]
        p1 = pts[(i + 1) % 4]
        p2 = pts[(i + 2) % 4]
        v1 = p1 - p0
        v2 = p2 - p1
        cross = v1[0] * v2[1] - v1[1] * v2[0]
        if i == 0:
            sign = np.sign(cross)
        else:
            if np.sign(cross) != sign or sign == 0:
                return False
    return True


def is_spatially_sorted(pts: np.ndarray) -> bool:
    """
    Checks if 4 points are spatially in TL, TR, BR, BL order:
    - Top two points in Y must be TL, TR.
    - TL must have smaller X than TR.
    - Bottom two points in Y must be BL, BR.
    - BL must have smaller X than BR.
    """
    if pts.shape != (4, 2):
        return False
    # Sort indices by Y coordinate
    y_sorted_indices = np.argsort(pts[:, 1])
    top_indices = y_sorted_indices[:2]
    bottom_indices = y_sorted_indices[2:]
    
    # Within top, TL must be index 0 and TR must be index 1
    if pts[top_indices[0], 0] < pts[top_indices[1], 0]:
        tl_idx, tr_idx = top_indices[0], top_indices[1]
    else:
        tl_idx, tr_idx = top_indices[1], top_indices[0]
        
    # Within bottom, BL must be index 3 and BR must be index 2
    if pts[bottom_indices[0], 0] < pts[bottom_indices[1], 0]:
        bl_idx, br_idx = bottom_indices[0], bottom_indices[1]
    else:
        bl_idx, br_idx = bottom_indices[1], bottom_indices[0]
        
    return tl_idx == 0 and tr_idx == 1 and br_idx == 2 and bl_idx == 3


# ---------------------------------------------------------------------------
# Warp to A4
# ---------------------------------------------------------------------------

def warp_to_a4(image: np.ndarray, corners: np.ndarray) -> np.ndarray:
    src_pts = np.array(corners, dtype=np.float32)
    dst_pts = np.array([
        [0, 0], [A4_W - 1, 0], [A4_W - 1, A4_H - 1], [0, A4_H - 1]
    ], dtype=np.float32)
    H = cv2.getPerspectiveTransform(src_pts, dst_pts)
    return cv2.warpPerspective(image, H, (A4_W, A4_H),
                                flags=cv2.INTER_LINEAR,
                                borderMode=cv2.BORDER_CONSTANT,
                                borderValue=255)


# ---------------------------------------------------------------------------
# Service class for CXR-AIM integration
# ---------------------------------------------------------------------------

def deduplicate_detected_tags(tags: list) -> list:
    """Deduplicates tags that are physically at the same location (within 8.0 pixels)."""
    deduped = []
    for t in tags:
        found_dup = False
        for i, existing in enumerate(deduped):
            dist = np.linalg.norm(t["center"] - existing["center"])
            if dist < 8.0:
                found_dup = True
                if t["decision_margin"] > existing["decision_margin"]:
                    deduped[i] = t
                break
        if not found_dup:
            deduped.append(t)
    return deduped


class AprilTagService:
    """
    Service wrapper around AprilTag detection + A4 warp.
    Used by CameraService to replace contour-based paper detection.
    """

    def __init__(self, tag_family: str = "tag36h11", tag_size_mm: float = 15.0,
                 margin: float = 0.2, auto_margin: bool = True, min_tags: int = 3):
        self.tag_family = tag_family
        self.tag_size_mm = tag_size_mm
        self.margin = margin
        self.auto_margin = auto_margin
        self.min_tags = min_tags

    def detect_and_warp(
        self, 
        image: np.ndarray,
        tag_size_mm: Optional[float] = None,
        tag_margin_mm: Optional[float] = None,
        target_width_mm: Optional[float] = None,
        target_height_mm: Optional[float] = None
    ) -> Tuple[Optional[np.ndarray], Optional[np.ndarray], list]:
        """
        Detect AprilTags in image, recover paper corners using exact physical specifications,
        and warp image.
        """
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        
        actual_tag_size = tag_size_mm if tag_size_mm is not None else self.tag_size_mm
        actual_margin = tag_margin_mm if tag_margin_mm is not None else TAG_MARGIN_MM
        actual_w = target_width_mm if target_width_mm is not None else 210.0
        actual_h = target_height_mm if target_height_mm is not None else 297.0
        
        tags = detect_tags(gray, self.tag_family, actual_tag_size)
        tags = [t for t in tags if t["decision_margin"] >= 0.5]
        tags = deduplicate_detected_tags(tags)
        
        if len(tags) < self.min_tags:
            return None, None, tags

        # Reconstruct paper corners using exact real-world dimensions of AprilTags and margin
        try:
            centers_mm, corners_mm = get_template_tag_data(actual_tag_size, actual_margin, actual_w, actual_h)
            
            best_error = float('inf')
            best_H_pixel_to_mm = None
            best_H_mm_to_pixel = None
            best_perm = None
            best_positions = None
            
            import itertools
            
            ACCEPTABLE_LAYOUTS = [
                [0, 1, 2, 3], # Standard layout: TL=0, TR=1, BR=2, BL=3
                [1, 3, 2, 0], # User's printed target layout: TL=1, TR=3, BR=2, BL=0
                [2, 3, 1, 0], # main.cpp Y-down: TL=2, TR=3, BR=1, BL=0
                [0, 1, 3, 2], # main.cpp Y-up: TL=0, TR=1, BR=3, BL=2
            ]
            
            # Try 4-tag permutations first if we have at least 4 tags
            if len(tags) >= 4:
                for perm in itertools.permutations(tags, 4):
                    # Ensure the permutation matches clockwise spatial layout in the image
                    src_centers = np.array([t["center"] for t in perm], dtype=np.float32)
                    if not is_spatially_sorted(src_centers):
                        continue

                    # Check if the permutation matches one of the acceptable layouts
                    perm_ids = [perm[i]["id"] for i in range(4)]
                    valid_layout = False
                    matched_layout = None
                    for layout in ACCEPTABLE_LAYOUTS:
                        match = True
                        for pos_idx in range(4):
                            tag_id = perm[pos_idx]["id"]
                            if tag_id != layout[pos_idx]:
                                match = False
                                break
                        if match:
                            valid_layout = True
                            matched_layout = layout
                            break
                            
                    if not valid_layout:
                        continue

                    src_centers = np.array([t["center"] for t in perm], dtype=np.float32)
                    dst_centers = np.array([centers_mm[0], centers_mm[1], centers_mm[2], centers_mm[3]], dtype=np.float32)
                    
                    H_pixel_to_mm, _ = cv2.findHomography(src_centers, dst_centers)
                    if H_pixel_to_mm is None:
                        continue
                    try:
                        H_mm_to_pixel = np.linalg.inv(H_pixel_to_mm)
                    except np.linalg.LinAlgError:
                        continue
                        
                    # Calculate error on tag corners
                    total_err = 0.0
                    for pos_idx in range(4):
                        tag = perm[pos_idx]
                        det_corners = tag["corners"] # raw corners from detector, already in clockwise order
                        tpl_corners = corners_mm[pos_idx]
                        proj_corners = cv2.perspectiveTransform(tpl_corners.reshape(-1, 1, 2), H_mm_to_pixel).reshape(4, 2)
                        
                        best_tag_err = float('inf')
                        for shift in range(4):
                            shifted_det = np.roll(det_corners, shift, axis=0)
                            err = np.sum(np.linalg.norm(shifted_det - proj_corners, axis=1))
                            if err < best_tag_err:
                                best_tag_err = err
                        total_err += best_tag_err
                        
                    if total_err < best_error:
                        paper_corners_mm = np.array([
                            [0.0, 0.0],
                            [actual_w, 0.0],
                            [actual_w, actual_h],
                            [0.0, actual_h]
                        ], dtype=np.float32)
                        cand_corners = cv2.perspectiveTransform(paper_corners_mm.reshape(-1, 1, 2), H_mm_to_pixel).reshape(4, 2)
                        if is_convex_quadrilateral(cand_corners):
                            best_error = total_err
                            best_H_pixel_to_mm = H_pixel_to_mm
                            best_H_mm_to_pixel = H_mm_to_pixel
                            best_perm = perm
                            best_positions = [0, 1, 2, 3]

            # Fall back to 3-tag permutations if 4-tag fails or we only have 3 tags
            if best_H_pixel_to_mm is None and len(tags) >= 3:
                active_sets = {
                    0: [1, 2, 3],
                    1: [0, 2, 3],
                    2: [0, 1, 3],
                    3: [0, 1, 2]
                }
                for missing_idx, active_pos in active_sets.items():
                    for perm in itertools.permutations(tags, 3):
                        # Check if the permutation matches one of the acceptable layouts
                        valid_layout = False
                        matched_layout = None
                        for layout in ACCEPTABLE_LAYOUTS:
                            match = True
                            for i in range(3):
                                tag_id = perm[i]["id"]
                                pos = active_pos[i]
                                if tag_id != layout[pos]:
                                    match = False
                                    break
                            if match:
                                valid_layout = True
                                matched_layout = layout
                                break
                                
                        if not valid_layout:
                            continue

                        src_tri = np.array([centers_mm[p] for p in active_pos], dtype=np.float32)
                        dst_tri = np.array([perm[i]["center"] for i in range(3)], dtype=np.float32)
                        try:
                            # 1. Compute rough affine transform for local corner alignment
                            A = cv2.getAffineTransform(src_tri, dst_tri)
                            p_missing = centers_mm[missing_idx]
                            p_missing_h = np.array([p_missing[0], p_missing[1], 1.0], dtype=np.float32)
                            c_missing_px = np.dot(A, p_missing_h)
                            
                            # Check spatial sorting of predicted 4 centers
                            centers_px_check = {}
                            for idx in range(3):
                                centers_px_check[active_pos[idx]] = perm[idx]["center"]
                            centers_px_check[missing_idx] = c_missing_px
                            
                            four_centers_arr = np.array([
                                centers_px_check[0],
                                centers_px_check[1],
                                centers_px_check[2],
                                centers_px_check[3]
                            ], dtype=np.float32)
                            
                            if not is_spatially_sorted(four_centers_arr):
                                continue
                            
                            # 2. Align corners for the 3 tags
                            src_pts = []
                            dst_pts = []
                            for i in range(3):
                                pos_idx = active_pos[i]
                                tag = perm[i]
                                det_corners = tag["corners"]
                                tpl_corners = corners_mm[pos_idx]
                                
                                # Project template corners using rough affine transform
                                tpl_corners_h = np.hstack([tpl_corners, np.ones((4, 1), dtype=np.float32)])
                                proj_corners = np.dot(A, tpl_corners_h.T).T[:, :2]
                                
                                best_shift = 0
                                best_tag_err = float('inf')
                                for shift in range(4):
                                    shifted_det = np.roll(det_corners, shift, axis=0)
                                    err = np.sum(np.linalg.norm(shifted_det - proj_corners, axis=1))
                                    if err < best_tag_err:
                                        best_tag_err = err
                                        best_shift = shift
                                        
                                aligned_det = np.roll(det_corners, best_shift, axis=0)
                                for px, mm in zip(aligned_det, tpl_corners):
                                    src_pts.append(px)
                                    dst_pts.append(mm)
                                    
                            src_pts = np.array(src_pts, dtype=np.float32)
                            dst_pts = np.array(dst_pts, dtype=np.float32)
                            
                            # 3. Fit a high-precision perspective homography directly from the 12 corners
                            H_pixel_to_mm, _ = cv2.findHomography(src_pts, dst_pts, cv2.RANSAC, 5.0)
                            if H_pixel_to_mm is None:
                                continue
                            H_mm_to_pixel = np.linalg.inv(H_pixel_to_mm)
                        except Exception:
                            continue
                            
                        total_err = 0.0
                        for i in range(3):
                            pos_idx = active_pos[i]
                            tag = perm[i]
                            det_corners = tag["corners"]
                            tpl_corners = corners_mm[pos_idx]
                            proj_corners = cv2.perspectiveTransform(tpl_corners.reshape(-1, 1, 2), H_mm_to_pixel).reshape(4, 2)
                            
                            best_tag_err = float('inf')
                            for shift in range(4):
                                shifted_det = np.roll(det_corners, shift, axis=0)
                                err = np.sum(np.linalg.norm(shifted_det - proj_corners, axis=1))
                                if err < best_tag_err:
                                    best_tag_err = err
                            total_err += best_tag_err
                            
                        if total_err < best_error:
                            paper_corners_mm = np.array([
                                [0.0, 0.0],
                                [actual_w, 0.0],
                                [actual_w, actual_h],
                                [0.0, actual_h]
                            ], dtype=np.float32)
                            cand_corners = cv2.perspectiveTransform(paper_corners_mm.reshape(-1, 1, 2), H_mm_to_pixel).reshape(4, 2)
                            if is_convex_quadrilateral(cand_corners):
                                best_error = total_err
                                best_H_pixel_to_mm = H_pixel_to_mm
                                best_H_mm_to_pixel = H_mm_to_pixel
                                best_perm = perm
                                best_positions = active_pos
                                
            if best_H_pixel_to_mm is None:
                raise ValueError("No valid tag matching permutation found.")
                
            # Reject homography if the tag corner reprojection error is too high (e.g. mismatched target size)
            num_corners_checked = 4 * len(best_perm)
            avg_corner_error = best_error / num_corners_checked
            if avg_corner_error > 30.0:
                raise ValueError(f"Tag corner reprojection error is too high: {avg_corner_error:.2f} px")
                
            # Final high-precision refinement using all corners of matched tags
            src_pts = []
            dst_pts = []
            for tag, pos in zip(best_perm, best_positions):
                det_corners = tag["corners"]
                tpl_corners = corners_mm[pos]
                proj_corners = cv2.perspectiveTransform(tpl_corners.reshape(-1, 1, 2), best_H_mm_to_pixel).reshape(4, 2)
                
                best_shift = 0
                best_tag_err = float('inf')
                for shift in range(4):
                    shifted_det = np.roll(det_corners, shift, axis=0)
                    err = np.sum(np.linalg.norm(shifted_det - proj_corners, axis=1))
                    if err < best_tag_err:
                        best_tag_err = err
                        best_shift = shift
                
                aligned_det = np.roll(det_corners, best_shift, axis=0)
                for px, mm in zip(aligned_det, tpl_corners):
                    src_pts.append(px)
                    dst_pts.append(mm)
            src_pts = np.array(src_pts, dtype=np.float32)
            dst_pts = np.array(dst_pts, dtype=np.float32)
            
            H_pixel_to_mm, _ = cv2.findHomography(src_pts, dst_pts, cv2.RANSAC, 5.0)
            H_mm_to_pixel = np.linalg.inv(H_pixel_to_mm)
            paper_corners_mm = np.array([
                [0.0, 0.0],
                [actual_w, 0.0],
                [actual_w, actual_h],
                [0.0, actual_h]
            ], dtype=np.float32)
            corners = cv2.perspectiveTransform(paper_corners_mm.reshape(-1, 1, 2), H_mm_to_pixel).reshape(4, 2)
        except Exception as e:
            logger.warning(f"Homography matching failed ({e}), falling back to older recover method.")
            corners = recover_paper_corners(tags, image, self.margin, self.auto_margin)
            
        if corners is None:
            return None, None, tags

        # Warp to canonical shape
        if target_width_mm is not None and target_height_mm is not None:
            scale_px_per_mm = 5.0
            w_px = int(actual_w * scale_px_per_mm)
            h_px = int(actual_h * scale_px_per_mm)
            dst_pts = np.array([
                [0, 0], [w_px - 1, 0], [w_px - 1, h_px - 1], [0, h_px - 1]
            ], dtype=np.float32)
            H_warp = cv2.getPerspectiveTransform(corners, dst_pts)
            warped = cv2.warpPerspective(image, H_warp, (w_px, h_px),
                                        flags=cv2.INTER_LINEAR,
                                        borderMode=cv2.BORDER_CONSTANT,
                                        borderValue=255)
        else:
            warped = warp_to_a4(image, corners)
            
        return warped, corners, list(best_perm) if best_perm is not None else tags

    def estimate_camera_distance(self, tags: list, tag_size_mm: float, zoom_factor: float = 1.0, image_width: int = 1920) -> Optional[float]:
        """
        Estimates distance from camera to target paper in mm using AprilTags.
        """
        if not tags:
            return None
        tag_size_px_list = []
        for tag in tags:
            c = tag["corners"]
            side_01 = np.linalg.norm(c[0] - c[1])
            side_12 = np.linalg.norm(c[1] - c[2])
            side_23 = np.linalg.norm(c[2] - c[3])
            side_30 = np.linalg.norm(c[3] - c[0])
            avg_side = (side_01 + side_12 + side_23 + side_30) / 4.0
            tag_size_px_list.append(avg_side)
            
        if not tag_size_px_list:
            return None
            
        avg_tag_size_px = np.mean(tag_size_px_list)
        focal_length_px = image_width * 1.25 # focal length approx. 70 deg FOV
        
        # Adjust for zoom
        raw_tag_size_px = avg_tag_size_px / zoom_factor
        if raw_tag_size_px <= 0:
            return None
            
        estimated_distance_mm = (focal_length_px * tag_size_mm) / raw_tag_size_px
        return float(estimated_distance_mm)

    def get_tag_count(self, image: np.ndarray) -> int:
        """Quick check: how many AprilTags are visible in the image."""
        gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
        tags = detect_tags(gray, self.tag_family, self.tag_size_mm)
        tags = [t for t in tags if t["decision_margin"] >= 0.5]
        tags = deduplicate_detected_tags(tags)
        return len(tags)


apriltag_service = AprilTagService()


def _order_quad_points(points: np.ndarray) -> np.ndarray:
    """Order a 4-point contour as TL, TR, BR, BL."""
    pts = np.array(points, dtype=np.float32).reshape(4, 2)
    ordered = np.zeros((4, 2), dtype=np.float32)
    s = pts.sum(axis=1)
    diff = np.diff(pts, axis=1).reshape(-1)
    ordered[0] = pts[np.argmin(s)]  # top-left
    ordered[2] = pts[np.argmax(s)]  # bottom-right
    ordered[1] = pts[np.argmin(diff)]  # top-right
    ordered[3] = pts[np.argmax(diff)]  # bottom-left
    return ordered


def _quad_center(quad: np.ndarray) -> Tuple[float, float]:
    quad = np.asarray(quad, dtype=np.float32).reshape(4, 2)
    return float(np.mean(quad[:, 0])), float(np.mean(quad[:, 1]))


def _dedupe_quad_candidates(candidates: list) -> list:
    """Suppress repeated detections of the same rectangle across threshold sweeps."""
    deduped = []
    for cand in candidates:
        found_dup = False
        for existing in deduped:
            cx_diff = abs(cand["cx"] - existing["cx"])
            cy_diff = abs(cand["cy"] - existing["cy"])
            w_diff = abs(cand["w"] - existing["w"])
            h_diff = abs(cand["h"] - existing["h"])

            max_w = max(cand["w"], existing["w"], 1.0)
            max_h = max(cand["h"], existing["h"], 1.0)

            # If centers are within 35 pixels and sizes are within 20%
            if cx_diff < 35.0 and cy_diff < 35.0 and (w_diff / max_w < 0.20) and (h_diff / max_h < 0.20):
                found_dup = True
                break
        if not found_dup:
            deduped.append(cand)
    return deduped


def _detect_scoring_zone_quads(gray: np.ndarray) -> list:
    """
    Detect candidate 4-corner scoring zones in a rectified baseline image.
    Uses threshold sweeps because the printed target zones can be light or dark
    depending on capture exposure and paper contrast.
    """
    candidates = []
    h, w = gray.shape[:2]
    min_area = 400.0
    max_area = 0.95 * float(h * w)

    # 5x5 kernel for morphological closing to bridge breaks in printed borders
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5))

    processed_images = []
    
    # 1. Binary threshold sweeps (great for single-color borders)
    for th_val in range(50, 221, 10):
        for thresh_mode in (cv2.THRESH_BINARY, cv2.THRESH_BINARY_INV):
            _, thresh = cv2.threshold(gray, th_val, 255, thresh_mode)
            closed = cv2.morphologyEx(thresh, cv2.MORPH_CLOSE, kernel)
            processed_images.append(closed)
            
    # 2. Canny Edge Detection sweeps (essential for color-switching boundaries: white <-> black)
    for low_th in (30, 50, 80, 110, 140):
        high_th = 2.5 * low_th
        edges = cv2.Canny(gray, low_th, high_th)
        dilated = cv2.dilate(edges, cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3)), iterations=1)
        closed = cv2.morphologyEx(dilated, cv2.MORPH_CLOSE, kernel)
        processed_images.append(closed)

    for binary_img in processed_images:
        contours, _ = cv2.findContours(binary_img, cv2.RETR_TREE, cv2.CHAIN_APPROX_SIMPLE)
        for contour in contours:
            area = cv2.contourArea(contour)
            if area < min_area or area > max_area:
                continue

            # Use convex hull to handle noisy/broken printed border lines
            hull = cv2.convexHull(contour)
            hull_peri = cv2.arcLength(hull, True)
            if hull_peri <= 0:
                continue

            matched_approx = None
            for eps_coeff in (0.01, 0.015, 0.02, 0.025, 0.03, 0.035, 0.04):
                approx = cv2.approxPolyDP(hull, eps_coeff * hull_peri, True)
                if len(approx) == 4:
                    matched_approx = approx
                    break
            if matched_approx is None:
                continue

            ordered = _order_quad_points(matched_approx.reshape(4, 2))
            TL, TR, BR, BL = ordered[0], ordered[1], ordered[2], ordered[3]

            left_side = np.linalg.norm(BL - TL)
            right_side = np.linalg.norm(BR - TR)
            top_side = np.linalg.norm(TR - TL)
            bottom_side = np.linalg.norm(BR - BL)

            # Opposite sides of a valid scoring zone rectangle should be roughly equal in length
            # We use a relaxed threshold (0.35) to allow for perspective foreshortening at high tilt angles
            if (
                abs(left_side - right_side) / max(left_side, right_side, 1e-3) > 0.35 or
                abs(top_side - bottom_side) / max(top_side, bottom_side, 1e-3) > 0.35
            ):
                continue

            w_actual = (top_side + bottom_side) / 2.0
            h_actual = (left_side + right_side) / 2.0
            if h_actual <= 0 or w_actual <= 0:
                continue

            cx = (TL[0] + TR[0] + BR[0] + BL[0]) / 4.0
            cy = (TL[1] + TR[1] + BR[1] + BL[1]) / 4.0
            if not (0.05 * w <= cx <= 0.95 * w and 0.05 * h <= cy <= 0.95 * h):
                continue

            aspect_ratio = w_actual / h_actual
            if not (0.3 <= aspect_ratio <= 2.2):
                continue

            candidates.append({
                "quad": ordered,
                "area": float(area),
                "cx": float(cx),
                "cy": float(cy),
                "w": float(w_actual),
                "h": float(h_actual),
                "aspect_ratio": float(aspect_ratio),
            })

    return _dedupe_quad_candidates(candidates)


def _match_quad_to_region(cand: dict, region: any, target_width_mm: float, target_height_mm: float) -> float:
    """Lower score means a better match between a detected quad and a theoretical region."""
    th_w = max(region.x_max_mm - region.x_min_mm, 1e-3)
    th_h = max(region.y_max_mm - region.y_min_mm, 1e-3)
    th_cx = (region.x_min_mm + region.x_max_mm) / 2.0
    th_cy = (region.y_min_mm + region.y_max_mm) / 2.0
    th_area = th_w * th_h

    # Convert observed pixels to mm. Scale is same for both X and Y because aspect ratio is preserved in the warped image
    scale = target_width_mm / 1000.0
    obs_w_mm = cand["w"] * scale
    obs_h_mm = cand["h"] * scale
    obs_area = obs_w_mm * obs_h_mm
    obs_cx_mm = cand["cx"] * scale
    obs_cy_mm = cand["cy"] * scale

    center_dist_mm = np.hypot(obs_cx_mm - th_cx, obs_cy_mm - th_cy)
    # Target scoring zones are printed concentric to the target center.
    # An offset > 50.0 mm represents a false alignment and is rejected.
    if center_dist_mm > 50.0:
        return 999.0

    # 1. Aspect ratio check
    th_aspect = th_w / th_h
    if abs(cand["aspect_ratio"] - th_aspect) > 0.15:
        return 999.0

    # 2. Width/Height bounds check
    if abs(obs_w_mm - th_w) / th_w > 0.25 or abs(obs_h_mm - th_h) / th_h > 0.25:
        return 999.0

    size_score = (
        abs(obs_w_mm - th_w) / th_w
        + abs(obs_h_mm - th_h) / th_h
        + abs(obs_area - th_area) / th_area
    )
    center_score = center_dist_mm / max(target_width_mm, target_height_mm, 1.0)
    aspect_score = abs(cand["aspect_ratio"] - th_aspect)
    return float((1.5 * size_score) + (1.0 * center_score) + (0.5 * aspect_score))


def _detect_scoring_zone_ellipses(gray: np.ndarray) -> list:
    """
    Detect candidate circular/elliptical scoring rings in a rectified baseline image.
    Uses threshold sweeps because the print lines can be light or dark.
    """
    candidates = []
    h, w = gray.shape[:2]
    min_area = 50.0
    max_area = 0.85 * float(h * w)

    for th_val in range(50, 221, 5):
        for thresh_mode in (cv2.THRESH_BINARY, cv2.THRESH_BINARY_INV):
            _, thresh = cv2.threshold(gray, th_val, 255, thresh_mode)
            contours, _ = cv2.findContours(thresh, cv2.RETR_TREE, cv2.CHAIN_APPROX_SIMPLE)
            for contour in contours:
                if len(contour) < 5:
                    continue
                area = cv2.contourArea(contour)
                if area < min_area or area > max_area:
                    continue

                try:
                    ellipse = cv2.fitEllipse(contour)
                    (cx, cy), (axis_minor, axis_major), angle = ellipse
                except Exception:
                    continue

                if axis_major <= 0 or axis_minor <= 0:
                    continue

                ellipse_area = np.pi * (axis_minor / 2.0) * (axis_major / 2.0)
                if abs(area - ellipse_area) / ellipse_area > 0.25:
                    continue

                aspect_ratio = axis_minor / axis_major
                if aspect_ratio < 0.55:
                    continue

                candidates.append({
                    "center": (cx, cy),
                    "axes": (axis_minor, axis_major),
                    "angle": angle,
                    "area": area,
                    "aspect_ratio": aspect_ratio
                })

    return _dedupe_ellipse_candidates(candidates)


def _dedupe_ellipse_candidates(candidates: list) -> list:
    """Suppress repeated ellipse detections of the same physical ring."""
    deduped = []
    for cand in candidates:
        found_dup = False
        cx, cy = cand["center"]
        axis_minor, axis_major = cand["axes"]
        for existing in deduped:
            ecx, ecy = existing["center"]
            e_minor, e_major = existing["axes"]
            if (
                abs(cx - ecx) < 12.0
                and abs(cy - ecy) < 12.0
                and abs(axis_minor - e_minor) < 18.0
                and abs(axis_major - e_major) < 18.0
            ):
                found_dup = True
                break
        if not found_dup:
            deduped.append(cand)
    return deduped


def get_adjusted_target_definition(target: any, baseline_path: Optional[str], corners: Optional[np.ndarray]) -> any:
    """
    Target Geometry Alignment Engine (TGAE).
    Attempts high-precision scoring zone contour/ellipse fitting.
    Falls back to robust torso silhouette tracking if line-detection fails.
    """
    if not baseline_path or not os.path.exists(baseline_path) or corners is None:
        return target

    try:
        from src.transformation.coordinate_transformer import CoordinateTransformer
        import math
        import logging
        local_logger = logging.getLogger(__name__)

        img = cv2.imread(baseline_path)
        if img is None:
            return target

        # Extract session_id from baseline_path
        session_id = None
        if baseline_path:
            filename = os.path.basename(baseline_path)
            if filename.startswith("baseline_"):
                session_id = filename[9:].split(".")[0]

        # Build initial transformer without correction
        transformer_initial = CoordinateTransformer(
            corners_pixel=np.array(corners, dtype=np.float32),
            target_width_mm=target.width_mm,
            target_height_mm=target.height_mm,
            rotation_angle_rad=0.0
        )

        w_px = int(transformer_initial.warped_width_px)
        h_px = int(transformer_initial.warped_height_px)
        warped_initial = cv2.warpPerspective(img, transformer_initial.H_pixel_to_warped, (w_px, h_px))
        gray_initial = cv2.cvtColor(warped_initial, cv2.COLOR_BGR2GRAY)

        scale_x = target.width_mm / w_px
        scale_y = target.height_mm / h_px

        template_pts = []
        observed_pts = []
        rotation_angles = []

        # STEP 1: High-Precision Rectangular Region (Quad) Line Contour Fitting
        if hasattr(target, "scoring_regions") and target.scoring_regions:
            candidates_quad = _detect_scoring_zone_quads(gray_initial)
            if candidates_quad:
                matched_quads = []
                used_region_ids = set()
                used_cand_idxs = set()

                region_pairings = []
                for region in target.scoring_regions:
                    for idx, cand in enumerate(candidates_quad):
                        score = _match_quad_to_region(cand, region, target.width_mm, target.height_mm)
                        if score <= 2.0:
                            region_pairings.append((score, region, idx, cand))

                region_pairings.sort(key=lambda x: x[0])
                for score, region, idx, cand in region_pairings:
                    if region.id in used_region_ids or idx in used_cand_idxs:
                        continue
                    used_region_ids.add(region.id)
                    used_cand_idxs.add(idx)
                    matched_quads.append((region, cand))

                for region, cand in matched_quads:
                    template_quad = np.array([
                        [region.x_min_mm, region.y_min_mm],
                        [region.x_max_mm, region.y_min_mm],
                        [region.x_max_mm, region.y_max_mm],
                        [region.x_min_mm, region.y_max_mm],
                    ], dtype=np.float32)

                    observed_quad_px = np.array(cand["quad"], dtype=np.float32)
                    observed_quad_mm = observed_quad_px * np.array([scale_x, scale_y], dtype=np.float32)

                    # Permutation corner alignment to resolve TL/TR/BR/BL order mismatch
                    best_perm = None
                    best_dist = float('inf')
                    import itertools
                    for perm in itertools.permutations(range(4)):
                        permuted_obs = observed_quad_mm[list(perm)]
                        dist = np.sum(np.linalg.norm(template_quad - permuted_obs, axis=1))
                        if dist < best_dist:
                            best_dist = dist
                            best_perm = perm

                    observed_quad_mm_aligned = observed_quad_mm[list(best_perm)]

                    template_pts.extend(template_quad.tolist())
                    observed_pts.extend(observed_quad_mm_aligned.tolist())

                    top_edge = observed_quad_mm_aligned[1] - observed_quad_mm_aligned[0]
                    bottom_edge = observed_quad_mm_aligned[2] - observed_quad_mm_aligned[3]
                    rotation_angles.append((math.atan2(float(top_edge[1]), float(top_edge[0])) + math.atan2(float(bottom_edge[1]), float(bottom_edge[0]))) / 2.0)

        # STEP 2: High-Precision Circular Bullseye Ring (Ellipse) Fitting
        if hasattr(target, "bullseyes") and target.bullseyes:
            candidates_ellipse = _detect_scoring_zone_ellipses(gray_initial)
            if candidates_ellipse:
                matched_ellipses = []
                for bullseye in target.bullseyes:
                    max_r = max([r.outer_radius_mm for r in bullseye.rings]) if bullseye.rings else 25.0
                    
                    bullseye_candidates = []
                    for cand in candidates_ellipse:
                        cx_mm = cand["center"][0] * scale_x
                        cy_mm = cand["center"][1] * scale_y
                        obs_r_px = (cand["axes"][0] + cand["axes"][1]) / 4.0
                        obs_r_mm = obs_r_px * scale_x
                        if 1.5 <= obs_r_mm <= max_r * 1.15:
                            bullseye_candidates.append((cx_mm, cy_mm, cand))

                    max_cluster_size = 0
                    cluster_cands = []
                    
                    for cx_mm, cy_mm, cand in bullseye_candidates:
                        close_cands = []
                        for ocx, ocy, ocand in bullseye_candidates:
                            if np.hypot(cx_mm - ocx, cy_mm - ocy) < 6.0:
                                close_cands.append(ocand)
                        if len(close_cands) > max_cluster_size:
                            max_cluster_size = len(close_cands)
                            cluster_cands = close_cands

                    if cluster_cands:
                        mean_cx = np.mean([c["center"][0] for c in cluster_cands]) * scale_x
                        mean_cy = np.mean([c["center"][1] for c in cluster_cands]) * scale_y
                        offset_x = mean_cx - bullseye.center_x_mm
                        offset_y = mean_cy - bullseye.center_y_mm
                    else:
                        offset_x, offset_y = 0.0, 0.0

                    corrected_cx = bullseye.center_x_mm + offset_x
                    corrected_cy = bullseye.center_y_mm + offset_y

                    used_ring_values = set()
                    used_cand_idxs = set()
                    
                    pairings = []
                    for ring in bullseye.rings:
                        th_r = ring.outer_radius_mm
                        for c_idx, cand in enumerate(candidates_ellipse):
                            obs_cx_mm = cand["center"][0] * scale_x
                            obs_cy_mm = cand["center"][1] * scale_y
                            obs_r_px = (cand["axes"][0] + cand["axes"][1]) / 4.0
                            obs_r_mm = obs_r_px * scale_x
                            
                            size_score = abs(obs_r_mm - th_r) / th_r
                            center_score = np.hypot(obs_cx_mm - corrected_cx, obs_cy_mm - corrected_cy) / max(target.width_mm, target.height_mm)
                            score = size_score + 2.0 * center_score
                            
                            if score <= 0.25:
                                pairings.append((score, ring, c_idx, cand))

                    pairings.sort(key=lambda x: x[0])
                    for score, ring, c_idx, cand in pairings:
                        if ring.value in used_ring_values or c_idx in used_cand_idxs:
                            continue
                        used_ring_values.add(ring.value)
                        used_cand_idxs.add(c_idx)
                        matched_ellipses.append((bullseye, ring, cand))

                for bullseye, ring, cand in matched_ellipses:
                    theta = np.radians(cand["angle"])
                    a_px = cand["axes"][1] / 2.0
                    b_px = cand["axes"][0] / 2.0
                    cx_px, cy_px = cand["center"]

                    for phi in np.linspace(0, 2 * np.pi, 8, endpoint=False):
                        x_tpl = bullseye.center_x_mm + ring.outer_radius_mm * np.cos(phi)
                        y_tpl = bullseye.center_y_mm + ring.outer_radius_mm * np.sin(phi)

                        t = phi - theta
                        x_obs_px = cx_px + a_px * np.cos(t) * np.cos(theta) - b_px * np.sin(t) * np.sin(theta)
                        y_obs_px = cy_px + a_px * np.cos(t) * np.sin(theta) + b_px * np.sin(t) * np.cos(theta)

                        x_obs_mm = x_obs_px * scale_x
                        y_obs_mm = y_obs_px * scale_y

                        template_pts.append([x_tpl, y_tpl])
                        observed_pts.append([x_obs_mm, y_obs_mm])

        # If high-precision feature points are found, fit Homography matrix
        if template_pts and len(template_pts) >= 4:
            template_pts_arr = np.array(template_pts, dtype=np.float32)
            observed_pts_arr = np.array(observed_pts, dtype=np.float32)
            geometry_h, _ = cv2.findHomography(template_pts_arr, observed_pts_arr, cv2.RANSAC, 4.0)
            if geometry_h is not None:
                try:
                    reproj = cv2.perspectiveTransform(template_pts_arr.reshape(-1, 1, 2), geometry_h).reshape(-1, 2)
                    reproj_error = float(np.mean(np.linalg.norm(reproj - observed_pts_arr, axis=1)))
                except Exception:
                    reproj_error = float("inf")

                if np.isfinite(reproj_error) and reproj_error <= 8.0:
                    rotation_angle_rad = float(np.median(rotation_angles)) if rotation_angles else 0.0
                    local_logger.info(f"Target '{target.name}' successfully aligned via high-precision line contour fit (reprojection error: {reproj_error:.2f} mm).")
                    return target.copy(update={
                        "rotation_angle_rad": rotation_angle_rad,
                        "geometry_homography_mm": geometry_h.tolist()
                    })
                else:
                    local_logger.warning(f"Line contour alignment rejected due to high reprojection error: {reproj_error:.2f} mm. Falling back to torso tracker.")

        # STEP 3: Fallback to CV Torso Silhouette Alignment
        local_logger.info("Running silhouette tracker fallback for zone alignment.")
        auto_offset_x = 0.0
        auto_offset_y = 0.0
        auto_scale_x = 1.0
        auto_scale_y = 1.0
        auto_rotation = 0.0
        
        template_cx = 0.0
        template_cy = 0.0

        if target.scoring_regions:
            x_min = min(r.x_min_mm for r in target.scoring_regions)
            x_max = max(r.x_max_mm for r in target.scoring_regions)
            y_min = min(r.y_min_mm for r in target.scoring_regions)
            y_max = max(r.y_max_mm for r in target.scoring_regions)
            
            template_w = (x_max - x_min) * 1.2
            template_h = (y_max - y_min) * 1.2
            template_cx = (x_min + x_max) / 2.0
            template_cy = (y_min + y_max) / 2.0

            # Wipe out outer 5% border clutter to prevent contour merging with watermarks/camera boundaries
            h_px_g, w_px_g = gray_initial.shape
            border_y = int(0.05 * h_px_g)
            border_x = int(0.05 * w_px_g)
            gray_clean = gray_initial.copy()
            gray_clean[0:border_y, :] = 255
            gray_clean[h_px_g - border_y:, :] = 255
            gray_clean[:, 0:border_x] = 255
            gray_clean[:, w_px_g - border_x:] = 255

            # Detect dark silhouette pixels using Otsu's thresholding
            _, thresh = cv2.threshold(gray_clean, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
            contours, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            
            sheet_area_px = w_px * h_px
            valid_contours = [c for c in contours if cv2.contourArea(c) > 0.03 * sheet_area_px]
            
            if valid_contours:
                largest_c = max(valid_contours, key=cv2.contourArea)
                x_px, y_px, w_px_box, h_px_box = cv2.boundingRect(largest_c)
                
                obs_w = w_px_box * scale_x
                obs_h = h_px_box * scale_y
                obs_cx = (x_px + w_px_box / 2.0) * scale_x
                obs_cy = (y_px + h_px_box / 2.0) * scale_y
                
                if 0.4 <= (obs_w / obs_h) <= 1.2:
                    # Enforce uniform scale and clamp to a realistic range to prevent vertical elongation on custom targets
                    auto_scale = obs_w / template_w
                    if 0.7 <= auto_scale <= 1.6:
                        auto_scale_x = auto_scale
                        auto_scale_y = auto_scale
                    else:
                        auto_scale_x = 1.0
                        auto_scale_y = 1.0
                    auto_offset_x = obs_cx - template_cx
                    auto_offset_y = obs_cy - template_cy
                    local_logger.info(f"Silhouette tracked successfully: offset=({auto_offset_x:.1f}, {auto_offset_y:.1f}), scale=({auto_scale_x:.2f}, {auto_scale_y:.2f}).")
                    
                    # Run Chamfer local refinement to fit broken outlines within the ROI boundaries
                    try:
                        from scipy.optimize import minimize
                        
                        # Define ROI dynamically based on the guessed torso location and scale
                        px_scale_x = w_px / target.width_mm
                        px_scale_y = h_px / target.height_mm
                        
                        scaled_w = (x_max - x_min) * auto_scale_x
                        scaled_h = (y_max - y_min) * auto_scale_y
                        
                        margin_mm = 30.0
                        roi_x_min = template_cx - (scaled_w / 2.0) + auto_offset_x
                        roi_x_max = template_cx + (scaled_w / 2.0) + auto_offset_x
                        roi_y_min = template_cy - (scaled_h / 2.0) + auto_offset_y
                        roi_y_max = template_cy + (scaled_h / 2.0) + auto_offset_y
                        
                        roi_x1 = max(0, int((roi_x_min - margin_mm) * px_scale_x))
                        roi_y1 = max(0, int((roi_y_min - margin_mm) * px_scale_y))
                        roi_x2 = min(w_px, int((roi_x_max + margin_mm) * px_scale_x))
                        roi_y2 = min(h_px, int((roi_y_max + margin_mm) * px_scale_y))
                        
                        # Create ROI-masked gray image to isolate target outlines from outer tag borders and body contours
                        masked_gray = np.full_like(gray_initial, 255)
                        masked_gray[roi_y1:roi_y2, roi_x1:roi_x2] = gray_initial[roi_y1:roi_y2, roi_x1:roi_x2]
                        
                        # Orange color filtering to mask out horizontal/vertical stripes
                        hsv = cv2.cvtColor(warped_initial, cv2.COLOR_BGR2HSV)
                        lower_orange = np.array([5, 40, 40])
                        upper_orange = np.array([28, 255, 255])
                        orange_mask = cv2.inRange(hsv, lower_orange, upper_orange)
                        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5))
                        orange_mask = cv2.dilate(orange_mask, kernel, iterations=1)
                        
                        edges = cv2.Canny(masked_gray, 50, 150)
                        edges[orange_mask > 0] = 0
                        dist_transform = cv2.distanceTransform(255 - edges, cv2.DIST_L2, 5)
                        
                        template_pts_mm = []
                        for r in target.scoring_regions:
                            for t in np.linspace(r.x_min_mm, r.x_max_mm, 40):
                                template_pts_mm.append([t, r.y_min_mm])
                                template_pts_mm.append([t, r.y_max_mm])
                            for t in np.linspace(r.y_min_mm, r.y_max_mm, 40):
                                template_pts_mm.append([r.x_min_mm, t])
                                template_pts_mm.append([r.x_max_mm, t])
                        template_pts_mm = np.array(template_pts_mm, dtype=np.float32)
                        
                        def loss_func(params):
                            dx, dy, sx, sy, theta = params
                            
                            cos_theta = np.cos(theta)
                            sin_theta = np.sin(theta)
                            
                            rx = (template_pts_mm[:, 0] - template_cx) * sx
                            ry = (template_pts_mm[:, 1] - template_cy) * sy
                            
                            tx_mm = template_cx + rx * cos_theta - ry * sin_theta + dx
                            ty_mm = template_cy + rx * sin_theta + ry * cos_theta + dy
                            
                            tx_px = tx_mm * px_scale_x
                            ty_px = ty_mm * px_scale_y
                            
                            valid = (tx_px >= 0) & (tx_px < w_px) & (ty_px >= 0) & (ty_px < h_px)
                            if not np.all(valid):
                                return 99999.0 + np.sum(~valid) * 100.0
                                
                            idx_x = tx_px.astype(np.int32)
                            idx_y = ty_px.astype(np.int32)
                            dists = dist_transform[idx_y, idx_x]
                            
                            # Soft penalties to keep scale and rotation within physical limits
                            scale_penalty = 100.0 * abs(sx - sy)
                            rot_penalty = 5000.0 * (abs(theta) ** 2)
                            translation_penalty = 10.0 * ((dx - auto_offset_x)**2 + (dy - auto_offset_y)**2)
                            
                            return float(np.mean(dists) + scale_penalty + rot_penalty + translation_penalty)
                            
                        # Run Powell's local refinement initialized at torso tracker guess
                        res = minimize(
                            loss_func, 
                            x0=[auto_offset_x, auto_offset_y, auto_scale_x, auto_scale_y, 0.0], 
                            method='Powell',
                            options={'xtol': 1e-3, 'ftol': 1e-3, 'maxiter': 500}
                        )
                        if res.success:
                            dx, dy, sx, sy, theta = res.x
                            auto_offset_x = float(dx)
                            auto_offset_y = float(dy)
                            auto_scale_x = float(sx)
                            auto_scale_y = float(sy)
                            auto_rotation = float(theta)
                            local_logger.info(f"Chamfer Powell local refinement succeeded: offset=({auto_offset_x:.2f}, {auto_offset_y:.2f}), scale=({auto_scale_x:.3f}, {auto_scale_y:.3f}), rot={np.degrees(auto_rotation):.2f}deg, err={res.fun:.2f}px.")
                    except Exception as e:
                        local_logger.warning(f"Chamfer local refinement failed: {e}. Using raw torso tracker guess.")

        # Load manual calibration adjustments
        adj = load_calibration_adjustments(session_id) if session_id else {
            "offset_x": 0.0,
            "offset_y": 0.0,
            "scale_x": 1.0,
            "scale_y": 1.0,
            "rotation": 0.0
        }

        has_manual = (
            abs(adj.get("offset_x", 0.0)) > 0.001 or
            abs(adj.get("offset_y", 0.0)) > 0.001 or
            abs(adj.get("scale_x", 1.0) - 1.0) > 0.001 or
            abs(adj.get("scale_y", 1.0) - 1.0) > 0.001
        )

        final_offset_x = adj.get("offset_x", 0.0) if has_manual else auto_offset_x
        final_offset_y = adj.get("offset_y", 0.0) if has_manual else auto_offset_y
        final_scale_x = adj.get("scale_x", 1.0) if has_manual else auto_scale_x
        final_scale_y = adj.get("scale_y", 1.0) if has_manual else auto_scale_y
        final_rotation = np.radians(adj.get("rotation", 0.0)) if has_manual else auto_rotation

        # Shift relative to template center to construct geometry_homography_mm similarity matrix
        cos_theta = np.cos(final_rotation)
        sin_theta = np.sin(final_rotation)
        
        H_shift = np.array([
            [1.0, 0.0, -template_cx],
            [0.0, 1.0, -template_cy],
            [0.0, 0.0, 1.0]
        ], dtype=np.float32)
        
        H_opt = np.array([
            [final_scale_x * cos_theta, -final_scale_x * sin_theta, final_offset_x + template_cx],
            [final_scale_y * sin_theta,  final_scale_y * cos_theta, final_offset_y + template_cy],
            [0.0,                        0.0,                       1.0]
        ], dtype=np.float32)
        
        final_H_mm = np.dot(H_opt, H_shift)

        local_logger.info(f"Target '{target.name}' aligned using offset=({final_offset_x:.1f}, {final_offset_y:.1f}), scale=({final_scale_x:.2f}, {final_scale_y:.2f}), rot={np.degrees(final_rotation):.2f}deg")
        return target.copy(update={
            "scoring_regions": target.scoring_regions,
            "geometry_homography_mm": final_H_mm.tolist(),
            "rotation_angle_rad": float(final_rotation)
        })
    except Exception as e:
        import logging
        logging.getLogger(__name__).warning(f"Failed to align target geometry: {e}")
        return target
