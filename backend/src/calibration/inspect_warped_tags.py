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
from src.calibration.apriltag_service import apriltag_service, detect_tags
from src.transformation.coordinate_transformer import CoordinateTransformer

baseline_11_path = os.path.join(upload_dir, "baseline_acaa051c-3266-4396-8f5a-69f69a1596cd.jpg")
if os.path.exists(baseline_11_path):
    img = cv2.imread(baseline_11_path)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    
    # Run tag detection
    tags = detect_tags(gray, "tag36h11", 24.0)
    print(f"Detected {len(tags)} tags:")
    for t in tags:
        print(f"  ID: {t['id']}, Center raw: {t['center']}")
    
    # Run improved corner detection
    from tests.test_rectified_zones import detect_and_warp_improved
    corners = detect_and_warp_improved(img, 24.0, 20.0, 210.0, 296.0)
    if corners is not None:
        print(f"Paper corners: {corners.tolist()}")
        transformer = CoordinateTransformer(corners_pixel=corners, target_width_mm=210.0, target_height_mm=296.0)
        
        # Warp and find warped tag centers
        for t in tags:
            wx, wy = transformer.raw_pixel_to_warped_pixel(t['center'][0], t['center'][1])
            print(f"  ID {t['id']} -> Warped center: ({wx:.1f}, {wy:.1f})")
    else:
        print("Corners not found")
