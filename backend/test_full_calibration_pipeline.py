import cv2
import numpy as np
import os
import sys

backend_dir = os.path.dirname(os.path.abspath(__file__))
db_path = os.path.join(backend_dir, "data", "target_analysis.db")
backend_dir = os.path.dirname(os.path.abspath(__file__))
upload_dir = os.path.join(backend_dir, "uploads")

if "backend_dir" not in locals():
    backend_dir = os.path.dirname(os.path.abspath(__file__))
if backend_dir not in sys.path:
    sys.path.append(backend_dir)
from src.calibration.apriltag_service import apriltag_service, get_template_tag_data, get_adjusted_target_definition
from src.target_definition.target_definition import TargetDefinition
from src.calibration.camera_service import draw_zones_on_image, generate_rectified_debug_image

def test_calibration(session_id, target_type, tag_size_mm, tag_margin_mm, width_mm, height_mm):
    print(f"\n==================================================")
    print(f"Testing Calibration for Session: {session_id} ({target_type})")
    print(f"==================================================")
    
    baseline_filename = f"baseline_{session_id}.jpg"
    baseline_path = os.path.join(upload_dir, baseline_filename)
    
    if not os.path.exists(baseline_path):
        print(f"Baseline file {baseline_path} not found.")
        return False
        
    img = cv2.imread(baseline_path)
    print("Baseline image shape:", img.shape)
    
    # 1. Load target definition
    from app.main import load_target_definition
    target = load_target_definition(target_type)
    print(f"Loaded target target_type='{target_type}' (name='{target.name}', width={target.width_mm}mm, height={target.height_mm}mm)")
    
    # 2. Run detect_and_warp
    warped, corners, tags = apriltag_service.detect_and_warp(
        img,
        tag_size_mm=tag_size_mm,
        tag_margin_mm=tag_margin_mm,
        target_width_mm=width_mm,
        target_height_mm=height_mm
    )
    
    if warped is None or corners is None:
        print("detect_and_warp failed to detect paper corners!")
        return False
        
    print(f"detect_and_warp succeeded. Detected corners: {corners.tolist()}")
    
    # 3. Get adjusted target definition (fits the template-to-observed homography)
    adjusted_target = get_adjusted_target_definition(target, baseline_path, corners)
    
    if adjusted_target.geometry_homography_mm is not None:
        print("Scoring zone geometry homography successfully estimated and adjusted!")
        # Print homography details
        h_matrix = np.array(adjusted_target.geometry_homography_mm)
        print("Geometry Homography (ideal template mm -> physical mm):\n", h_matrix)
    else:
        print("Scoring zone geometry homography was NOT estimated.")
        
    # 4. Generate debug images
    debug_img = img.copy()
    debug_img = draw_zones_on_image(debug_img, corners, adjusted_target)
    
    debug_calib_path = os.path.join(upload_dir, f"test_debug_calibration_{session_id}.jpg")
    cv2.imwrite(debug_calib_path, debug_img)
    print(f"Saved test calibration debug image to {debug_calib_path}")
    
    success = generate_rectified_debug_image(
        session_id=f"test_{session_id}",
        image_path=baseline_path,
        target=adjusted_target,
        corners=corners,
        shots=[]
    )
    print(f"generate_rectified_debug_image status: {success}")
    return True

# Run for Figure 11
test_calibration(
    session_id="acaa051c-3266-4396-8f5a-69f69a1596cd",
    target_type="figure_11",
    tag_size_mm=24.0,
    tag_margin_mm=20.0,
    width_mm=210.0,
    height_mm=296.0
)

# Run for ISSF 10m Air Rifle
test_calibration(
    session_id="72a04513-ee53-40d4-ad6b-8e700a1cfb7f",
    target_type="issf_10m_air_rifle",
    tag_size_mm=15.0,
    tag_margin_mm=20.0,
    width_mm=80.0,
    height_mm=80.0
)
