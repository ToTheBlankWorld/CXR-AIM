import cv2
import numpy as np
import os
import sys
import itertools

backend_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
upload_dir = os.path.join(backend_dir, "uploads")

if "backend_dir" not in locals():
    backend_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if backend_dir not in sys.path:
    sys.path.append(backend_dir)
from src.calibration.apriltag_service import detect_tags, get_template_tag_data, is_convex_quadrilateral

baseline_11_path = os.path.join(upload_dir, "baseline_acaa051c-3266-4396-8f5a-69f69a1596cd.jpg")
if os.path.exists(baseline_11_path):
    img = cv2.imread(baseline_11_path)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    tags = detect_tags(gray, "tag36h11", 24.0)
    print(f"Detected tags: {[t['id'] for t in tags]}")
    
    target_width_mm = 210.0
    target_height_mm = 296.0
    tag_size_mm = 24.0
    tag_margin_mm = 20.0
    
    centers_mm, corners_mm = get_template_tag_data(tag_size_mm, tag_margin_mm, target_width_mm, target_height_mm)
    
    # Let's print the template centers
    for i in range(4):
        print(f"Template Center {i}: {centers_mm[i]}")
        
    # Let's try matching 3 tags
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
                
            paper_corners_mm = np.array([
                [0.0, 0.0],
                [target_width_mm, 0.0],
                [target_width_mm, target_height_mm],
                [0.0, target_height_mm]
            ], dtype=np.float32)
            cand_corners = cv2.perspectiveTransform(paper_corners_mm.reshape(-1, 1, 2), H_mm_to_pixel).reshape(4, 2)
            is_conv = is_convex_quadrilateral(cand_corners)
            
            # Print if total_err is small
            if total_err < 100.0:
                print(f"Perm: {[p['id'] for p in perm]}, Missing: {missing_idx}, Err: {total_err:.2f}, Convex: {is_conv}")
                print(f"  Projected corners: {cand_corners.tolist()}")
