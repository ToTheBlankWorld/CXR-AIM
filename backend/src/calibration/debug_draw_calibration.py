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

# Draw on Figure 11
print("Drawing on Figure 11...")
baseline_11_path = os.path.join(upload_dir, "baseline_acaa051c-3266-4396-8f5a-69f69a1596cd.jpg")
if os.path.exists(baseline_11_path):
    img = cv2.imread(baseline_11_path)
    from tests.test_rectified_zones import detect_and_warp_improved
    corners = detect_and_warp_improved(img, 24.0, 20.0, 210.0, 296.0)
    if corners is not None:
        debug_img = img.copy()
        pts_draw = np.array(corners, dtype=np.int32).reshape((-1, 1, 2))
        cv2.polylines(debug_img, [pts_draw], isClosed=True, color=(0, 255, 0), thickness=3)
        # Draw tags
        tags = apriltag_service.detect_and_warp(img, 24.0, 20.0, 210.0, 296.0)[2]
        for t in tags:
            cx, cy = int(t['center'][0]), int(t['center'][1])
            cv2.circle(debug_img, (cx, cy), 5, (0, 0, 255), -1)
            cv2.putText(debug_img, f"ID:{t['id']}", (cx - 10, cy - 10), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 255), 2)
        cv2.imwrite("debug_corners_11.png", debug_img)
        print("Saved debug_corners_11.png")
    else:
        print("Corners not detected for Figure 11")

# Draw on Rifle
print("Drawing on Rifle...")
baseline_rifle_path = os.path.join(upload_dir, "baseline_72a04513-ee53-40d4-ad6b-8e700a1cfb7f.jpg")
if os.path.exists(baseline_rifle_path):
    img = cv2.imread(baseline_rifle_path)
    from test_rectified_zones import detect_and_warp_improved
    corners = detect_and_warp_improved(img, 15.0, 20.0, 80.0, 80.0)
    if corners is not None:
        debug_img = img.copy()
        pts_draw = np.array(corners, dtype=np.int32).reshape((-1, 1, 2))
        cv2.polylines(debug_img, [pts_draw], isClosed=True, color=(0, 255, 0), thickness=3)
        # Draw tags
        tags = apriltag_service.detect_and_warp(img, 15.0, 20.0, 80.0, 80.0)[2]
        for t in tags:
            cx, cy = int(t['center'][0]), int(t['center'][1])
            cv2.circle(debug_img, (cx, cy), 5, (0, 0, 255), -1)
            cv2.putText(debug_img, f"ID:{t['id']}", (cx - 10, cy - 10), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 255, 255), 2)
        cv2.imwrite("debug_corners_rifle.png", debug_img)
        print("Saved debug_corners_rifle.png")
    else:
        print("Corners not detected for Rifle")
