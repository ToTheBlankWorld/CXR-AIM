import cv2
import numpy as np
import os
import sys
import math
import itertools

backend_dir = os.path.dirname(os.path.abspath(__file__))
db_path = os.path.join(backend_dir, "data", "target_analysis.db")
backend_dir = os.path.dirname(os.path.abspath(__file__))
upload_dir = os.path.join(backend_dir, "uploads")

if "backend_dir" not in locals():
    backend_dir = os.path.dirname(os.path.abspath(__file__))
if backend_dir not in sys.path:
    sys.path.append(backend_dir)
from src.calibration.apriltag_service import apriltag_service, detect_tags, get_template_tag_data, is_convex_quadrilateral
from src.transformation.coordinate_transformer import CoordinateTransformer
from src.target_definition.target_definition import TargetDefinition

def detect_and_warp_improved(
    image: np.ndarray,
    tag_size_mm: float,
    tag_margin_mm: float,
    target_width_mm: float,
    target_height_mm: float
):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    tags = detect_tags(gray, "tag36h11", tag_size_mm)
    if len(tags) < 3:
        return None, None, tags

    centers_mm, corners_mm = get_template_tag_data(tag_size_mm, tag_margin_mm, target_width_mm, target_height_mm)
    
    best_error = float('inf')
    best_H_pixel_to_mm = None
    best_H_mm_to_pixel = None
    best_perm = None
    best_positions = None
    
    if len(tags) >= 4:
        for perm in itertools.permutations(tags, 4):
            src_centers = np.array([t["center"] for t in perm], dtype=np.float32)
            dst_centers = np.array([centers_mm[0], centers_mm[1], centers_mm[2], centers_mm[3]], dtype=np.float32)
            
            H_pixel_to_mm, _ = cv2.findHomography(src_centers, dst_centers)
            if H_pixel_to_mm is None:
                continue
            try:
                H_mm_to_pixel = np.linalg.inv(H_pixel_to_mm)
            except np.linalg.LinAlgError:
                continue
                
            total_err = 0.0
            for pos_idx in range(4):
                tag = perm[pos_idx]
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
                    [target_width_mm, 0.0],
                    [target_width_mm, target_height_mm],
                    [0.0, target_height_mm]
                ], dtype=np.float32)
                cand_corners = cv2.perspectiveTransform(paper_corners_mm.reshape(-1, 1, 2), H_mm_to_pixel).reshape(4, 2)
                if is_convex_quadrilateral(cand_corners):
                    best_error = total_err
                    best_H_pixel_to_mm = H_pixel_to_mm
                    best_H_mm_to_pixel = H_mm_to_pixel
                    best_perm = perm
                    best_positions = [0, 1, 2, 3]
    else:
        active_sets = {
            0: [1, 2, 3],
            1: [0, 2, 3],
            2: [0, 1, 3],
            3: [0, 1, 2]
        }
        for missing_idx, active_pos in active_sets.items():
            for perm in itertools.permutations(tags, 3):
                src_tri = np.array([centers_mm[p] for p in active_pos], dtype=np.float32)
                dst_tri = np.array([perm[i]["center"] for i in range(3)], dtype=np.float32)
                try:
                    A = cv2.getAffineTransform(src_tri, dst_tri)
                    p_missing = centers_mm[missing_idx]
                    p_missing_h = np.array([p_missing[0], p_missing[1], 1.0], dtype=np.float32)
                    c_missing_px = np.dot(A, p_missing_h)
                except Exception:
                    continue
                    
                centers_px = {}
                for i in range(3):
                    centers_px[active_pos[i]] = perm[i]["center"]
                    centers_px[missing_idx] = c_missing_px
                
                src_centers = np.array([centers_px[0], centers_px[1], centers_px[2], centers_px[3]], dtype=np.float32)
                dst_centers = np.array([centers_mm[0], centers_mm[1], centers_mm[2], centers_mm[3]], dtype=np.float32)
                
                H_pixel_to_mm, _ = cv2.findHomography(src_centers, dst_centers)
                if H_pixel_to_mm is None:
                    continue
                try:
                    H_mm_to_pixel = np.linalg.inv(H_pixel_to_mm)
                except np.linalg.LinAlgError:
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
                        [target_width_mm, 0.0],
                        [target_width_mm, target_height_mm],
                        [0.0, target_height_mm]
                    ], dtype=np.float32)
                    cand_corners = cv2.perspectiveTransform(paper_corners_mm.reshape(-1, 1, 2), H_mm_to_pixel).reshape(4, 2)
                    if is_convex_quadrilateral(cand_corners):
                        best_error = total_err
                        best_H_pixel_to_mm = H_pixel_to_mm
                        best_H_mm_to_pixel = H_mm_to_pixel
                        best_perm = perm
                        best_positions = active_pos

    if best_H_pixel_to_mm is None:
        return None
        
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
        [target_width_mm, 0.0],
        [target_width_mm, target_height_mm],
        [0.0, target_height_mm]
    ], dtype=np.float32)
    corners = cv2.perspectiveTransform(paper_corners_mm.reshape(-1, 1, 2), H_mm_to_pixel).reshape(4, 2)
    return corners

def _order_quad_points(points: np.ndarray) -> np.ndarray:
    pts = np.array(points, dtype=np.float32).reshape(4, 2)
    ordered = np.zeros((4, 2), dtype=np.float32)
    s = pts.sum(axis=1)
    diff = np.diff(pts, axis=1).reshape(-1)
    ordered[0] = pts[np.argmin(s)]  # top-left
    ordered[2] = pts[np.argmax(s)]  # bottom-right
    ordered[1] = pts[np.argmin(diff)]  # top-right
    ordered[3] = pts[np.argmax(diff)]  # bottom-left
    return ordered

def _detect_scoring_zone_quads(gray: np.ndarray) -> list:
    candidates = []
    h, w = gray.shape[:2]
    min_area = 400.0
    max_area = 0.95 * float(h * w)

    for th_val in range(50, 221, 5):
        for thresh_mode in (cv2.THRESH_BINARY, cv2.THRESH_BINARY_INV):
            _, thresh = cv2.threshold(gray, th_val, 255, thresh_mode)
            contours, _ = cv2.findContours(thresh, cv2.RETR_TREE, cv2.CHAIN_APPROX_SIMPLE)
            for contour in contours:
                area = cv2.contourArea(contour)
                if area < min_area or area > max_area:
                    continue

                peri = cv2.arcLength(contour, True)
                if peri <= 0:
                    continue

                approx = cv2.approxPolyDP(contour, 0.02 * peri, True)
                if len(approx) != 4 or not cv2.isContourConvex(approx):
                    continue

                ordered = _order_quad_points(approx.reshape(4, 2))
                TL, TR, BR, BL = ordered[0], ordered[1], ordered[2], ordered[3]
                w_actual = (np.linalg.norm(TR - TL) + np.linalg.norm(BR - BL)) / 2.0
                h_actual = (np.linalg.norm(BL - TL) + np.linalg.norm(BR - TR)) / 2.0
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

    # Deduplicate quads
    deduped = []
    for cand in candidates:
        found_dup = False
        for existing in deduped:
            if (
                abs(cand["cx"] - existing["cx"]) < 12.0
                and abs(cand["cy"] - existing["cy"]) < 12.0
                and abs(cand["w"] - existing["w"]) < 18.0
                and abs(cand["h"] - existing["h"]) < 18.0
            ):
                found_dup = True
                break
        if not found_dup:
            deduped.append(cand)
    return deduped

# Let's test on Figure 11 baseline
print("=== TESTING RECTIFIED FIGURE 11 ===")
baseline_11_path = os.path.join(upload_dir, "baseline_acaa051c-3266-4396-8f5a-69f69a1596cd.jpg")
if os.path.exists(baseline_11_path):
    img = cv2.imread(baseline_11_path)
    corners = detect_and_warp_improved(img, 24.0, 20.0, 210.0, 296.0)
    if corners is not None:
        transformer = CoordinateTransformer(corners_pixel=corners, target_width_mm=210.0, target_height_mm=296.0)
        warped_1k = cv2.warpPerspective(img, transformer.H_pixel_to_warped, (1000, 1000))
        gray = cv2.cvtColor(warped_1k, cv2.COLOR_BGR2GRAY)
        
        quads = _detect_scoring_zone_quads(gray)
        print(f"Detected {len(quads)} quads in rectified image:")
        for i, q in enumerate(quads):
            print(f"  Quad {i}: center=({q['cx']:.1f}, {q['cy']:.1f}), w={q['w']:.1f}, h={q['h']:.1f}, aspect={q['aspect_ratio']:.2f}")
    else:
        print("Paper corners not detected.")
