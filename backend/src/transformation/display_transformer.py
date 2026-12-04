"""
Display Transformer for TARIS.
Handles post-pipeline display rotation and scaling.
The computer vision pipeline ALWAYS processes raw, unrotated, unscaled camera frames
(matching the reference detection pipeline).
After the pipeline completes, this module rotates and scales the image and detected
points/contours so they are properly oriented and sized for UI rendering.
"""

import cv2
import numpy as np
from typing import List, Dict, Any, Tuple, Optional


def should_rotate_for_display(
    image: np.ndarray,
    rotation_deg: int = 90,
    auto_rotate_landscape: bool = True
) -> int:
    """
    Determines the effective rotation angle for displaying the image.
    If auto_rotate_landscape is True, only landscape images (width > height)
    are rotated, ensuring portrait targets stay upright.
    """
    if rotation_deg == 0:
        return 0
    if auto_rotate_landscape:
        h, w = image.shape[:2]
        if w > h:
            return rotation_deg
        return 0
    return rotation_deg


def transform_point_for_display(
    x: float,
    y: float,
    orig_w: int,
    orig_h: int,
    rotation_deg: int = 90,
    scale: float = 1.0
) -> Tuple[float, float]:
    """
    Transforms a single coordinate (x, y) from raw unrotated image coordinates
    into the rotated and scaled display space.
    """
    if rotation_deg == 90:
        rx = float(orig_h - 1 - y)
        ry = float(x)
    elif rotation_deg == 180:
        rx = float(orig_w - 1 - x)
        ry = float(orig_h - 1 - y)
    elif rotation_deg == 270:
        rx = float(y)
        ry = float(orig_w - 1 - x)
    else:
        rx = float(x)
        ry = float(y)
    return rx * scale, ry * scale


def transform_image_and_detections_for_display(
    image: np.ndarray,
    detections: Optional[List[Dict[str, Any]]] = None,
    rotation_deg: int = 90,
    auto_rotate_landscape: bool = True,
    max_dim: Optional[int] = 1400
) -> Tuple[np.ndarray, List[Dict[str, Any]], float, int]:
    """
    Rotates and scales an image and associated detection points/contours AFTER pipeline execution.

    Args:
        image: Original raw BGR or grayscale image of shape (H, W, ...).
        detections: List of detection dictionaries (with x_raw, y_raw, raw_contour, etc.).
        rotation_deg: Base rotation in degrees (0, 90, 180, 270).
        auto_rotate_landscape: Only rotate if image is landscape (w > h).
        max_dim: Maximum dimension for display (resizes if max(h, w) > max_dim), or None.

    Returns:
        (display_image, transformed_detections, scale_factor, effective_rotation_deg)
    """
    if image is None or image.size == 0:
        return image, detections or [], 1.0, 0

    orig_h, orig_w = image.shape[:2]
    eff_rot = should_rotate_for_display(image, rotation_deg, auto_rotate_landscape)

    # 1. Apply image rotation
    if eff_rot == 90:
        rot_img = cv2.rotate(image, cv2.ROTATE_90_CLOCKWISE)
    elif eff_rot == 180:
        rot_img = cv2.rotate(image, cv2.ROTATE_180)
    elif eff_rot == 270:
        rot_img = cv2.rotate(image, cv2.ROTATE_90_COUNTERCLOCKWISE)
    else:
        rot_img = image.copy()

    h_rot, w_rot = rot_img.shape[:2]

    # 2. Apply display scaling
    scale = 1.0
    if max_dim is not None and max(h_rot, w_rot) > max_dim:
        scale = max_dim / float(max(h_rot, w_rot))
        new_w = max(1, int(round(w_rot * scale)))
        new_h = max(1, int(round(h_rot * scale)))
        disp_img = cv2.resize(rot_img, (new_w, new_h), interpolation=cv2.INTER_AREA)
    else:
        disp_img = rot_img

    if detections is None:
        return disp_img, [], scale, eff_rot

    # 3. Transform all points and contours
    transformed_detections: List[Dict[str, Any]] = []
    for det in detections:
        d_copy = dict(det)

        # Transform main point
        if "x_raw" in d_copy and "y_raw" in d_copy and d_copy["x_raw"] is not None and d_copy["y_raw"] is not None:
            tx, ty = transform_point_for_display(
                float(d_copy["x_raw"]), float(d_copy["y_raw"]),
                orig_w, orig_h, eff_rot, scale
            )
            d_copy["x_raw"] = tx
            d_copy["y_raw"] = ty

        # Transform auxiliary centroid / caliber positions
        for prefix in ("centroid", "caliber", "ellipse", "weighted"):
            xk, yk = f"{prefix}_x_raw", f"{prefix}_y_raw"
            if xk in d_copy and yk in d_copy and d_copy[xk] is not None and d_copy[yk] is not None:
                tx, ty = transform_point_for_display(
                    float(d_copy[xk]), float(d_copy[yk]),
                    orig_w, orig_h, eff_rot, scale
                )
                d_copy[xk] = tx
                d_copy[yk] = ty

        # Transform subpixel center list [x, y]
        if "subpixel_center" in d_copy and isinstance(d_copy["subpixel_center"], (list, tuple)) and len(d_copy["subpixel_center"]) == 2:
            sc_x, sc_y = d_copy["subpixel_center"]
            tx, ty = transform_point_for_display(float(sc_x), float(sc_y), orig_w, orig_h, eff_rot, scale)
            d_copy["subpixel_center"] = [tx, ty]

        # Transform centroid list [x, y]
        if "centroid" in d_copy and isinstance(d_copy["centroid"], (list, tuple)) and len(d_copy["centroid"]) == 2:
            c_x, c_y = d_copy["centroid"]
            tx, ty = transform_point_for_display(float(c_x), float(c_y), orig_w, orig_h, eff_rot, scale)
            d_copy["centroid"] = [tx, ty]

        # Transform raw_contour [[x, y], ...]
        if "raw_contour" in d_copy and d_copy["raw_contour"]:
            new_contour = []
            for pt in d_copy["raw_contour"]:
                if isinstance(pt, (list, tuple)) and len(pt) >= 2:
                    tx, ty = transform_point_for_display(float(pt[0]), float(pt[1]), orig_w, orig_h, eff_rot, scale)
                    new_contour.append([tx, ty])
            d_copy["raw_contour"] = new_contour

        # Scale pixel distances/radii
        for rad_key in ("diameter_px", "cal_radius_px", "subpixel_radius"):
            if rad_key in d_copy and d_copy[rad_key] is not None:
                d_copy[rad_key] = float(d_copy[rad_key]) * scale

        transformed_detections.append(d_copy)

    return disp_img, transformed_detections, scale, eff_rot
