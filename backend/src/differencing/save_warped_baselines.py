import cv2
import numpy as np
import os
import sys

backend_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
upload_dir = os.path.join(backend_dir, "uploads")

if "backend_dir" not in locals():
    backend_dir = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if backend_dir not in sys.path:
    sys.path.append(backend_dir)
from src.calibration.apriltag_service import apriltag_service
from src.transformation.coordinate_transformer import CoordinateTransformer

# Save Figure 11 baseline
print("Warping Figure 11 baseline...")
baseline_11_path = os.path.join(upload_dir, "baseline_acaa051c-3266-4396-8f5a-69f69a1596cd.jpg")
if os.path.exists(baseline_11_path):
    img = cv2.imread(baseline_11_path)
    warped, corners, tags = apriltag_service.detect_and_warp(
        img,
        tag_size_mm=24.0,
        tag_margin_mm=20.0,
        target_width_mm=210.0,
        target_height_mm=296.0
    )
    if corners is not None:
        transformer = CoordinateTransformer(
            corners_pixel=corners,
            target_width_mm=210.0,
            target_height_mm=296.0
        )
        warped_1k = cv2.warpPerspective(img, transformer.H_pixel_to_warped, (1000, 1000))
        cv2.imwrite("warped_baseline_11.png", warped_1k)
        print("Saved warped_baseline_11.png")
    else:
        print("Could not find corners for baseline 11")
else:
    print("Baseline 11 not found")

# Save Rifle baseline
print("\nWarping Rifle baseline...")
baseline_rifle_path = os.path.join(upload_dir, "baseline_72a04513-ee53-40d4-ad6b-8e700a1cfb7f.jpg")
if os.path.exists(baseline_rifle_path):
    img = cv2.imread(baseline_rifle_path)
    warped, corners, tags = apriltag_service.detect_and_warp(
        img,
        tag_size_mm=15.0,
        tag_margin_mm=20.0,
        target_width_mm=80.0,
        target_height_mm=80.0
    )
    if corners is not None:
        transformer = CoordinateTransformer(
            corners_pixel=corners,
            target_width_mm=80.0,
            target_height_mm=80.0
        )
        warped_1k = cv2.warpPerspective(img, transformer.H_pixel_to_warped, (1000, 1000))
        cv2.imwrite("warped_baseline_rifle.png", warped_1k)
        print("Saved warped_baseline_rifle.png")
    else:
        print("Could not find corners for Rifle baseline")
else:
    print("Rifle baseline not found")
