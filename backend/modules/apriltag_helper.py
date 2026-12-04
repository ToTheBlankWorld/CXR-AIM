"""
AprilTag detection and target sheet corner extraction helper for Phase 3 CV Engine.
"""

from typing import List, Dict, Any, Tuple, Optional
import cv2
import numpy as np

try:
    from pupil_apriltags import Detector
    _PUPIL_DETECTOR = Detector(families="tag36h11", nthreads=2, quad_decimate=1.0, quad_sigma=0.0, refine_edges=1)
except Exception:
    _PUPIL_DETECTOR = None


def sort_corners_geometrically(pts: np.ndarray) -> np.ndarray:
    """Sort 4 corner points in standard order: Top-Left, Top-Right, Bottom-Right, Bottom-Left."""
    pts = np.asarray(pts, dtype=np.float32).reshape(4, 2)
    s = pts.sum(axis=1)
    diff = np.diff(pts, axis=1)

    tl = pts[np.argmin(s)]
    br = pts[np.argmax(s)]
    tr = pts[np.argmin(diff)]
    bl = pts[np.argmax(diff)]
    return np.array([tl, tr, br, bl], dtype=np.float32)


def detect_apriltags(gray: np.ndarray) -> List[Dict[str, Any]]:
    """Detects tag36h11 AprilTags using pupil_apriltags with cv2.aruco fallback."""
    if not gray.flags["C_CONTIGUOUS"]:
        gray = np.ascontiguousarray(gray)

    results = []
    if _PUPIL_DETECTOR is not None:
        try:
            raw_detections = _PUPIL_DETECTOR.detect(gray)
            for d in raw_detections:
                corners = sort_corners_geometrically(d.corners)
                results.append({
                    "id": int(d.tag_id),
                    "center": np.array(d.center, dtype=np.float32),
                    "corners": corners,
                    "decision_margin": float(d.decision_margin),
                    "hamming": int(d.hamming),
                })
        except Exception:
            results = []

    if not results:
        # Fallback to OpenCV cv2.aruco with DICT_APRILTAG_36h11
        try:
            dict_tag = cv2.aruco.getPredefinedDictionary(cv2.aruco.DICT_APRILTAG_36h11)
            params = cv2.aruco.DetectorParameters()
            detector = cv2.aruco.ArucoDetector(dict_tag, params)
            corners_list, ids, _ = detector.detectMarkers(gray)
            if ids is not None:
                for i, tid in enumerate(ids.flatten()):
                    c = sort_corners_geometrically(corners_list[i][0])
                    results.append({
                        "id": int(tid),
                        "center": np.array(c.mean(axis=0), dtype=np.float32),
                        "corners": c,
                        "decision_margin": 100.0,
                        "hamming": 0,
                    })
        except Exception:
            pass

    return results


def ensure_target_upright(img: np.ndarray) -> np.ndarray:
    """
    Ensures target image is oriented upright (portrait, Tag 0 at Top-Left, Tag 1 at Top-Right):
    1. Checks relative positions of detected AprilTags (0->1, 2->3, or 0->2).
    2. Corrects rotation (90 CW, 180, or 90 CCW) if tags indicate sideways/inverted capture.
    3. Fallback: If landscape (width > height), rotates 90 CW to upright portrait.
    4. If already portrait and tags are upright, returns image unchanged (idempotent).
    """
    if img is None or img.size == 0:
        return img

    try:
        gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if img.ndim == 3 else img
        tags = detect_apriltags(gray)
        tag_dict = {t["id"]: t["center"] for t in tags}

        vec = None
        if 0 in tag_dict and 1 in tag_dict:
            vec = tag_dict[1] - tag_dict[0]  # Tag 1 is to the right of Tag 0
        elif 2 in tag_dict and 3 in tag_dict:
            vec = tag_dict[3] - tag_dict[2]  # Tag 3 is to the right of Tag 2
        elif 0 in tag_dict and 2 in tag_dict:
            # Tag 2 is below Tag 0 (positive dy) -> rotate vector 90 CCW to get horizontal equivalent
            v_down = tag_dict[2] - tag_dict[0]
            vec = np.array([v_down[1], -v_down[0]], dtype=np.float32)

        if vec is not None:
            dx, dy = float(vec[0]), float(vec[1])
            angle = np.degrees(np.arctan2(dy, dx))  # 0 deg = right, 90 deg = down, -90 deg = up
            if 45.0 <= angle < 135.0:
                # Tag 1 is below Tag 0 -> 90 CW needed
                return cv2.rotate(img, cv2.ROTATE_90_CLOCKWISE)
            elif 135.0 <= angle or angle < -135.0:
                # Upside down -> 180 needed
                return cv2.rotate(img, cv2.ROTATE_180)
            elif -135.0 <= angle < -45.0:
                # Tag 1 is above Tag 0 -> 90 CCW needed
                return cv2.rotate(img, cv2.ROTATE_90_COUNTERCLOCKWISE)
            else:
                # Already upright
                return img
    except Exception:
        pass

    # Fallback: if landscape (width > height), physical target sheet is portrait -> rotate 90 CW
    if img.shape[1] > img.shape[0]:
        return cv2.rotate(img, cv2.ROTATE_90_CLOCKWISE)

    return img


def find_paper_contour_corners(img: np.ndarray) -> Optional[np.ndarray]:
    """
    Fallback quad detection using multiple image processing techniques:
    1. Adaptive thresholding
    2. Canny edge detection + dilation
    3. Otsu global thresholding
    """
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if img.ndim == 3 else img
    h, w = gray.shape[:2]
    frame_area = h * w

    binaries = []
    # 1. Adaptive
    try:
        blurred = cv2.bilateralFilter(gray, 9, 75, 75)
        thresh_adapt = cv2.adaptiveThreshold(blurred, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 21, 4)
        binaries.append(thresh_adapt)
    except Exception:
        pass

    # 2. Canny + Dilation
    try:
        blurred = cv2.GaussianBlur(gray, (5, 5), 0)
        edged = cv2.Canny(blurred, 30, 150)
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3))
        dilated = cv2.dilate(edged, kernel, iterations=1)
        binaries.append(dilated)
    except Exception:
        pass

    # 3. Otsu
    try:
        blurred = cv2.GaussianBlur(gray, (5, 5), 0)
        _, thresh_otsu = cv2.threshold(blurred, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
        binaries.append(thresh_otsu)
    except Exception:
        pass

    for bin_img in binaries:
        contours, _ = cv2.findContours(bin_img, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        contours = sorted(contours, key=cv2.contourArea, reverse=True)
        for c in contours:
            area = cv2.contourArea(c)
            if area < frame_area * 0.10:
                continue
            peri = cv2.arcLength(c, True)
            approx = cv2.approxPolyDP(c, 0.02 * peri, True)
            if len(approx) == 4 and cv2.isContourConvex(approx):
                return sort_corners_geometrically(approx.reshape(4, 2))
    return None


def get_target_paper_corners(
    img: np.ndarray,
    blueprint: Optional[Any] = None,
    H: Optional[np.ndarray] = None,
    force_tag_agnostic: bool = False
) -> Tuple[np.ndarray, List[Dict[str, Any]], str]:
    """
    Resolves 4 target paper corners from an image:
    1. AprilTags if 3+ found (unless force_tag_agnostic=True)
    2. Blueprint transformed ROI corners if H and blueprint are available
    3. Contour fallback
    4. Image boundary fallback
    """
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY) if img.ndim == 3 else img
    h, w = gray.shape[:2]

    tags = [] if force_tag_agnostic else detect_apriltags(gray)
    # Check if we have standard corner tags (IDs 0, 1, 2, 3)
    corner_tags = {t["id"]: t for t in tags if t["id"] in {0, 1, 2, 3}}
    if not force_tag_agnostic and len(corner_tags) >= 3:
        # Approximate quad from tag outer extremes
        all_corners = np.vstack([t["corners"] for t in corner_tags.values()])
        quad = sort_corners_geometrically(np.array([
            [np.min(all_corners[:, 0]), np.min(all_corners[:, 1])],
            [np.max(all_corners[:, 0]), np.min(all_corners[:, 1])],
            [np.max(all_corners[:, 0]), np.max(all_corners[:, 1])],
            [np.min(all_corners[:, 0]), np.max(all_corners[:, 1])],
        ]))
        return quad, tags, "apriltag"

    # 2. Tagless SIFT / Blueprint Homography projection
    if H is not None and blueprint is not None:
        try:
            rx, ry, rw, rh = blueprint.roi_bounds
            ref_roi_corners = np.array([
                [rx, ry],
                [rx + rw, ry],
                [rx + rw, ry + rh],
                [rx, ry + rh]
            ], dtype=np.float32).reshape(-1, 1, 2)
            warped = cv2.perspectiveTransform(ref_roi_corners, H).reshape(4, 2)
            return sort_corners_geometrically(warped), tags, "tagless_sift"
        except Exception:
            pass

    # 3. Fallback to contour
    contour_corners = find_paper_contour_corners(img)
    if contour_corners is not None:
        return contour_corners, tags, "contour"

    # 4. Fallback to full frame
    default_quad = np.array([[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]], dtype=np.float32)
    return default_quad, tags, "fallback"


def build_exclusion_mask(gray: np.ndarray, tags: List[Dict[str, Any]], halo_radius: int = 25) -> np.ndarray:
    """Builds a dilated mask covering all detected AprilTags to prevent false detections on tag borders."""
    mask = np.zeros_like(gray, dtype=np.uint8)
    for tag in tags:
        cv2.fillConvexPoly(mask, tag["corners"].astype(np.int32), 255)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (halo_radius, halo_radius))
    return cv2.dilate(mask, kernel, iterations=1)


def build_paper_mask(shape: Tuple[int, int], corners: np.ndarray, erosion_margin: int = 15) -> np.ndarray:
    """Builds a target sheet mask with an interior erosion margin to ignore edge/shadow artifacts."""
    h, w = shape[:2]
    mask = np.zeros((h, w), dtype=np.uint8)
    pts_int = np.array(corners, dtype=np.int32).reshape((-1, 1, 2))
    cv2.fillPoly(mask, [pts_int], 255)

    if erosion_margin > 0:
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * erosion_margin + 1, 2 * erosion_margin + 1))
        mask = cv2.erode(mask, kernel, iterations=1)
    return mask
