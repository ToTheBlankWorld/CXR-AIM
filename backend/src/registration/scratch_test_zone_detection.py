import cv2
import numpy as np
import os
import sys
import math
import itertools

backend_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
upload_dir = os.path.join(backend_dir, "uploads")

if "backend_dir" not in locals():
    backend_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if backend_dir not in sys.path:
    sys.path.append(backend_dir)
from src.calibration.apriltag_service import apriltag_service, detect_tags, get_template_tag_data, is_convex_quadrilateral, recover_paper_corners, warp_to_a4
from src.transformation.coordinate_transformer import CoordinateTransformer

def deduplicate_detected_tags(tags: list) -> list:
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

def detect_and_warp_improved(
    image: np.ndarray,
    tag_size_mm: float,
    tag_margin_mm: float,
    target_width_mm: float,
    target_height_mm: float
):
    warped, corners, tags = apriltag_service.detect_and_warp(
        image,
        tag_size_mm=tag_size_mm,
        tag_margin_mm=tag_margin_mm,
        target_width_mm=target_width_mm,
        target_height_mm=target_height_mm
    )
    return corners

# Test on Figure 11 baseline
print("=== TESTING FIGURE 11 ===")
baseline_11_path = os.path.join(upload_dir, "baseline_acaa051c-3266-4396-8f5a-69f69a1596cd.jpg")
if os.path.exists(baseline_11_path):
    img = cv2.imread(baseline_11_path)
    corners = detect_and_warp_improved(img, 24.0, 20.0, 210.0, 296.0)
    print("Corners:", corners.tolist() if corners is not None else None)

# Test on Rifle baseline
print("\n=== TESTING RIFLE ===")
baseline_rifle_path = os.path.join(upload_dir, "baseline_72a04513-ee53-40d4-ad6b-8e700a1cfb7f.jpg")
if os.path.exists(baseline_rifle_path):
    img = cv2.imread(baseline_rifle_path)
    corners = detect_and_warp_improved(img, 15.0, 20.0, 80.0, 80.0)
    print("Corners:", corners.tolist() if corners is not None else None)
