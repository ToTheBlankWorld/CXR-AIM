import cv2
import numpy as np
import os
import sys
import math

backend_dir = os.path.dirname(os.path.abspath(__file__))
upload_dir = os.path.join(backend_dir, "uploads")

if "backend_dir" not in locals():
    backend_dir = os.path.dirname(os.path.abspath(__file__))
if backend_dir not in sys.path:
    sys.path.append(backend_dir)
from src.target_definition.target_definition import TargetDefinition
from scratch_test_zone_detection import detect_and_warp_improved

def _detect_scoring_zone_ellipses(gray: np.ndarray) -> list:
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

    # Deduplicate ellipses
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

target = TargetDefinition.load_from_json(os.path.join(backend_dir, "configs", "targets", "issf_10m_air_rifle.json"))
baseline_rifle_path = os.path.join(upload_dir, "baseline_72a04513-ee53-40d4-ad6b-8e700a1cfb7f.jpg")

if os.path.exists(baseline_rifle_path):
    img = cv2.imread(baseline_rifle_path)
    corners = detect_and_warp_improved(img, 15.0, 20.0, 80.0, 80.0)
    if corners is not None:
        from src.transformation.coordinate_transformer import CoordinateTransformer
        transformer = CoordinateTransformer(corners_pixel=corners, target_width_mm=80.0, target_height_mm=80.0)
        warped_1k = cv2.warpPerspective(img, transformer.H_pixel_to_warped, (1000, 1000))
        gray = cv2.cvtColor(warped_1k, cv2.COLOR_BGR2GRAY)
        
        candidates = _detect_scoring_zone_ellipses(gray)
        
        # Implement offset-corrected matching for each bullseye
        matched = []
        scale_x = 80.0 / 1000.0
        scale_y = 80.0 / 1000.0
        
        for bullseye in target.bullseyes:
            bullseye_candidates = []
            for cand in candidates:
                cx_mm = cand["center"][0] * scale_x
                cy_mm = cand["center"][1] * scale_y
                bullseye_candidates.append((cx_mm, cy_mm, cand))
                
            best_center = None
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
                print(f"Estimated bullseye {bullseye.id} offset: ({offset_x:.2f}, {offset_y:.2f}) mm (cluster size: {max_cluster_size})")
            else:
                offset_x, offset_y = 0.0, 0.0
                
            corrected_cx = bullseye.center_x_mm + offset_x
            corrected_cy = bullseye.center_y_mm + offset_y
            
            used_ring_values = set()
            used_cand_idxs = set()
            
            pairings = []
            for ring in bullseye.rings:
                th_r = ring.outer_radius_mm
                for c_idx, cand in enumerate(candidates):
                    obs_cx_mm = cand["center"][0] * scale_x
                    obs_cy_mm = cand["center"][1] * scale_y
                    obs_r_px = (cand["axes"][0] + cand["axes"][1]) / 4.0
                    obs_r_mm = obs_r_px * scale_x
                    
                    size_score = abs(obs_r_mm - th_r) / th_r
                    center_score = np.hypot(obs_cx_mm - corrected_cx, obs_cy_mm - corrected_cy) / 80.0
                    score = size_score + 2.0 * center_score
                    
                    # Print scores for debugging
                    if th_r in [10.25, 7.75, 5.25, 2.75]:
                        print(f"Ring value={ring.value}, th_r={th_r:.2f}mm, cand_r={obs_r_mm:.2f}mm -> size_score={size_score:.3f}, center_score={center_score:.3f}, total_score={score:.3f}")
                    
                    if score <= 0.25:
                        pairings.append((score, ring, c_idx, cand))
                        
            pairings.sort(key=lambda x: x[0])
            for score, ring, c_idx, cand in pairings:
                if ring.value in used_ring_values or c_idx in used_cand_idxs:
                    continue
                used_ring_values.add(ring.value)
                used_cand_idxs.add(c_idx)
                matched.append((bullseye, ring, cand))
