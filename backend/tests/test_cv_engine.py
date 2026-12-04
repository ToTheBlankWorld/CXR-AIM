import unittest
import numpy as np
import os
import sys
import cv2
import shutil

# Add backend directory to path to load app and src
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from src.localization.cv_engine import cv_engine
from src.transformation.coordinate_transformer import CoordinateTransformer

class TestCVEngineAndLocalization(unittest.TestCase):

    def setUp(self):
        os.environ["PILSS_TESTING"] = "true"
        self.backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
        self.baseline_path = os.path.join(self.backend_dir, "tests", "test_baseline.jpg")
        self.capture_path = os.path.join(self.backend_dir, "tests", "test_capture.jpg")
        
        # If test images do not exist, run generate_test_images to create them
        if not os.path.exists(self.baseline_path) or not os.path.exists(self.capture_path):
            import subprocess
            subprocess.run([sys.executable, os.path.join(self.backend_dir, "src", "evaluation", "generate_test_images.py")])

    def test_ssim_map_computation(self):
        """Verify that SSIM difference map is successfully calculated and bounded."""
        img1 = np.ones((100, 100), dtype=np.uint8) * 255
        img2 = np.ones((100, 100), dtype=np.uint8) * 255
        # Perfect match should yield all 1s
        ssim = cv_engine.compute_ssim_map(img1, img2)
        self.assertTrue(np.allclose(ssim, 1.0, atol=0.01))
        
        # Draw a black box in img2
        img2[40:60, 40:60] = 0
        ssim_diff = cv_engine.compute_ssim_map(img1, img2)
        self.assertTrue(np.any(ssim_diff < 0.8)) # Drops significantly in change region
        self.assertTrue(np.all(ssim_diff >= -1.0) and np.all(ssim_diff <= 1.0))

    def test_detect_holes_with_localization_methods(self):
        """Verify detect_holes returns all 4 sub-pixel center metrics for each candidate."""
        # Setup mock transformer
        corners_pixel = np.array([[0, 0], [999, 0], [999, 999], [0, 999]], dtype=np.float32)
        transformer = CoordinateTransformer(
            corners_pixel=corners_pixel,
            target_width_mm=80.0,
            target_height_mm=80.0
        )
        
        new_holes = cv_engine.detect_holes(
            baseline_path=self.baseline_path,
            current_path=self.capture_path,
            existing_shots=[],
            align=True,
            transformer=transformer,
            bullet_caliber_mm=1.28
        )
        
        # We expect to detect the 3 simulated holes
        self.assertTrue(len(new_holes) > 0)
        
        for hole in new_holes:
            # Check presence of raw fields
            self.assertIn("x_raw", hole)
            self.assertIn("y_raw", hole)
            self.assertIn("centroid_x_raw", hole)
            self.assertIn("centroid_y_raw", hole)
            self.assertIn("ellipse_x_raw", hole)
            self.assertIn("ellipse_y_raw", hole)
            self.assertIn("caliber_x_raw", hole)
            self.assertIn("caliber_y_raw", hole)
            self.assertIn("weighted_x_raw", hole)
            self.assertIn("weighted_y_raw", hole)
            self.assertIn("selected_method", hole)
            
            # Verify coordinates are valid float numbers
            for key in ["centroid_x_raw", "centroid_y_raw", "ellipse_x_raw", "ellipse_y_raw", 
                        "caliber_x_raw", "caliber_y_raw", "weighted_x_raw", "weighted_y_raw"]:
                self.assertIsInstance(hole[key], float)
                self.assertFalse(np.isnan(hole[key]))
                
            # Verify fallbacks or coordinates are close (sub-pixel deviations)
            self.assertLess(abs(hole["caliber_x_raw"] - hole["centroid_x_raw"]), 15.0)
            self.assertLess(abs(hole["caliber_y_raw"] - hole["centroid_y_raw"]), 15.0)

    def test_detect_holes_rejects_low_contrast_noise(self):
        """A true hole should survive while a soft shadow blob should be filtered out."""
        corners_pixel = np.array([[0, 0], [199, 0], [199, 199], [0, 199]], dtype=np.float32)
        transformer = CoordinateTransformer(
            corners_pixel=corners_pixel,
            target_width_mm=80.0,
            target_height_mm=80.0
        )

        tmpdir = os.path.join(self.backend_dir, "_cv_test_tmp")
        os.makedirs(tmpdir, exist_ok=True)
        try:
            baseline_path = os.path.join(tmpdir, "baseline.png")
            current_path = os.path.join(tmpdir, "current.png")

            baseline = np.ones((200, 200, 3), dtype=np.uint8) * 245
            current = baseline.copy()

            # Real hole: dark and compact.
            cv2.circle(current, (60, 60), 8, (12, 12, 12), -1)
            cv2.circle(current, (60, 60), 10, (70, 70, 70), 1)

            # False positive candidate: slightly darker blob with weak contrast.
            cv2.circle(current, (145, 145), 9, (214, 214, 214), -1)
            cv2.circle(current, (145, 145), 11, (205, 205, 205), 1)

            def write_png(path, img):
                ok, encoded = cv2.imencode(".png", img)
                self.assertTrue(ok)
                with open(path, "wb") as f:
                    f.write(encoded.tobytes())

            write_png(baseline_path, baseline)
            write_png(current_path, current)

            detections = cv_engine.detect_holes(
                baseline_path=baseline_path,
                current_path=current_path,
                existing_shots=[],
                align=False,
                transformer=transformer,
                bullet_caliber_mm=6.4
            )

            self.assertEqual(len(detections), 1)
            hole = detections[0]
            self.assertIn("hole_confidence", hole)
            self.assertGreaterEqual(hole["confidence"], 0.48)
            self.assertGreaterEqual(hole["hole_confidence"], 0.48)
            self.assertLess(np.hypot(hole["x_raw"] - 60.0, hole["y_raw"] - 60.0), 10.0)
        finally:
            shutil.rmtree(tmpdir, ignore_errors=True)

    def test_detect_holes_with_ai_disabled(self):
        """Verify that when AI_VERIFIER_ENABLED is set to False, classical CV detects and marks detections directly."""
        cv_engine.ai_verifier_enabled = False
        try:
            corners_pixel = np.array([[0, 0], [999, 0], [999, 999], [0, 999]], dtype=np.float32)
            transformer = CoordinateTransformer(
                corners_pixel=corners_pixel,
                target_width_mm=80.0,
                target_height_mm=80.0
            )
            
            detections = cv_engine.detect_holes(
                baseline_path=self.baseline_path,
                current_path=self.capture_path,
                existing_shots=[],
                align=True,
                transformer=transformer,
                bullet_caliber_mm=1.28
            )
            
            self.assertTrue(len(detections) > 0)
            for d in detections:
                self.assertEqual(d["verification_method"], "classical_cv")
        finally:
            cv_engine.ai_verifier_enabled = True

if __name__ == '__main__':
    unittest.main()
