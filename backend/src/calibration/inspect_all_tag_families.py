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
from src.calibration.apriltag_service import APRILTAG_FALLBACK_FAMILIES, _normalize_provider_detection, sort_corners_geometrically
try:
    from apriltag import apriltag as AprilTagDetector
except Exception as e:
    AprilTagDetector = None

baseline_11_path = os.path.join(upload_dir, "baseline_acaa051c-3266-4396-8f5a-69f69a1596cd.jpg")
if os.path.exists(baseline_11_path) and AprilTagDetector is not None:
    img = cv2.imread(baseline_11_path)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    
    print("Scanning all families...")
    for fam in APRILTAG_FALLBACK_FAMILIES:
        try:
            detector = AprilTagDetector(fam, threads=4, maxhamming=1, decimate=1.0, blur=0.0, refine_edges=True)
            detections = detector.detect(gray)
            if detections:
                print(f"Family '{fam}': detected {len(detections)} tags:")
                for det in detections:
                    print(f"  ID: {det.get('id')}, Margin: {det.get('margin', det.get('decision_margin'))}, Center: {det.get('center')}")
        except Exception as e:
            pass
else:
    print("Baseline or detector not available")
