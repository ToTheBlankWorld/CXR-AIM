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
from src.calibration.apriltag_service import detect_tags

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

def check_image(name, filename):
    path = os.path.join(upload_dir, filename)
    if not os.path.exists(path):
        print(f"{name} not found")
        return
    img = cv2.imread(path)
    gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
    tags = detect_tags(gray, "tag36h11", 15.0)
    print(f"--- {name} Raw: {len(tags)} tags ---")
    for t in tags:
        print(f"  ID: {t['id']}, Center: {t['center']}, Margin: {t['decision_margin']:.1f}")
    
    deduped_tags = deduplicate_detected_tags(tags)
    print(f"--- {name} Deduplicated: {len(deduped_tags)} tags ---")
    for t in deduped_tags:
        print(f"  ID: {t['id']}, Center: {t['center']}, Margin: {t['decision_margin']:.1f}")

check_image("Figure 11", "baseline_acaa051c-3266-4396-8f5a-69f69a1596cd.jpg")
check_image("Rifle", "baseline_72a04513-ee53-40d4-ad6b-8e700a1cfb7f.jpg")
