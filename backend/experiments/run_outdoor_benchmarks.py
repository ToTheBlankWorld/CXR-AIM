import os
import sys
import numpy as np
import time

# Add backend directory to path
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from src.localization.cv_engine import cv_engine
from src.transformation.coordinate_transformer import CoordinateTransformer

def run_scenario(name, baseline_path, capture_path):
    print(f"\n================ Running Scenario: {name.upper()} ================")
    
    # Target dimensions (80mm x 80mm) in standard 1000x1000 coordinate space
    corners_pixel = np.array([[0, 0], [999, 0], [999, 999], [0, 999]], dtype=np.float32)
    transformer = CoordinateTransformer(
        corners_pixel=corners_pixel,
        target_width_mm=80.0,
        target_height_mm=80.0
    )
    
    t_start = time.perf_counter()
    try:
        # Disable AI verifier for synthetic circles since they don't look like real bullet holes to YOLO
        cv_engine.ai_verifier_enabled = False
        
        detections = cv_engine.detect_holes(
            baseline_path=baseline_path,
            current_path=capture_path,
            existing_shots=[],
            align=True,
            transformer=transformer,
            bullet_caliber_mm=1.28
        )
        elapsed = (time.perf_counter() - t_start) * 1000
        
        # Ground truth coordinates
        gt_holes = [(470, 480), (530, 620), (660, 400)]
        matched = []
        
        print(f"Result: Detected {len(detections)} / 3 holes in {elapsed:.1f}ms")
        if cv_engine.last_alignment_result:
            align = cv_engine.last_alignment_result
            print(f"  - Alignment: {align['transform_type']} ({align['note']}) | Conf: {align['confidence']:.2f}")
            
        for idx, det in enumerate(detections):
            x, y = det["x_raw"], det["y_raw"]
            # Find closest ground truth hole
            dists = [np.hypot(x - gx, y - gy) for gx, gy in gt_holes]
            min_dist = min(dists)
            gt_idx = dists.index(min_dist)
            
            if min_dist < 15.0:
                print(f"  [PASS] Detection {idx+1}: ({x:.1f}, {y:.1f}) matches GT Hole {gt_idx+1} (Error: {min_dist:.2f}px)")
                matched.append(gt_idx)
            else:
                print(f"  [FAIL] Detection {idx+1}: ({x:.1f}, {y:.1f}) is noise or mismatched (Min error: {min_dist:.2f}px)")
                
        missing = [i+1 for i in range(3) if i not in matched]
        if missing:
            print(f"  [MISSING] GT Holes not detected: {missing}")
            
        return len(detections), len(matched), elapsed
    except Exception as e:
        print(f"Scenario failed with error: {e}")
        return 0, 0, 0.0

def main():
    exp_dir = os.path.dirname(os.path.abspath(__file__))
    sim_dir = os.path.join(os.path.dirname(exp_dir), "data", "outdoor_simulations")
    
    scenarios = [
        ("exposure drop", "sc1_exposure"),
        ("sun gradient", "sc2_gradient"),
        ("shadow cast", "sc3_shadow"),
        ("sensor noise", "sc4_noise"),
        ("glare hotspot", "sc5_glare"),
    ]
    
    total_det = 0
    total_matched = 0
    
    for label, prefix in scenarios:
        base_path = os.path.join(sim_dir, f"{prefix}_baseline.jpg")
        capt_path = os.path.join(sim_dir, f"{prefix}_capture.jpg")
        
        if not os.path.exists(base_path) or not os.path.exists(capt_path):
            print(f"Files missing for scenario '{label}', run generate_outdoor_test_cases.py first.")
            continue
            
        det, matched, t = run_scenario(label, base_path, capt_path)
        total_det += det
        total_matched += matched
        
    print("\n==================================================")
    print(f"FINAL BENCHMARK REPORT: Matched {total_matched} / 15 simulated bullet holes.")
    print("==================================================")

if __name__ == "__main__":
    main()
