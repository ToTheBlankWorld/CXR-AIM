"""Regression test: stored MM-coordinates must be converted back to raw pixel space
before being passed to the CV pipeline dedup, which compares in pixel space.

See app/main.py (_process_detect_shot, fire_shot) and src/localization/cv_engine.py
(detect_holes -> proximity_threshold_px). Feeding mm directly as px used to break
deduplication, causing repeated detection of already-recorded bullet holes.
"""

import unittest
import numpy as np
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from src.transformation.coordinate_transformer import CoordinateTransformer, session_points_to_pixel_shots


class FakeSessionPoint:
    """Duck-typed stand-in for models.SessionPoint exposing only the fields used."""
    def __init__(self, x_calibrated=None, y_calibrated=None):
        self.x_calibrated = x_calibrated
        self.y_calibrated = y_calibrated


class TestDedupCoordinateSpace(unittest.TestCase):
    """Verify pixel-space dedup entries are generated from calibrated mm correctly."""

    def setUp(self):
        # A perspective-skewed (non-default) target so px and mm are not simply scaled
        self.corners_pixel = np.array(
            [[200, 150], [1200, 160], [1210, 900], [190, 890]], dtype=np.float32
        )
        self.transformer = CoordinateTransformer(
            corners_pixel=self.corners_pixel,
            target_width_mm=800.0,
            target_height_mm=600.0,
        )

    def test_mm_to_pixel_round_trip(self):
        """target_mm_to_raw_pixel inverts raw_pixel_to_target_mm within tolerance."""
        x_mm, y_mm = 400.0, 300.0
        x_px, y_px = self.transformer.target_mm_to_raw_pixel(x_mm, y_mm)
        round_x, round_y = self.transformer.raw_pixel_to_target_mm(x_px, y_px)
        self.assertAlmostEqual(round_x, x_mm, delta=1.0)
        self.assertAlmostEqual(round_y, y_mm, delta=1.0)

    def test_pathological_units_are_physically_distinct(self):
        """Sanity guard: raw pixel coords of a 400mm/300mm point are far from 400/300 px."""
        x_px, y_px = self.transformer.target_mm_to_raw_pixel(400.0, 300.0)
        self.assertTrue(abs(x_px - 400.0) > 15.0 or abs(y_px - 300.0) > 15.0)

    def test_old_bug_fails_to_dedup_same_hole(self):
        """The previous behavior (mm fed as px) does NOT dedup a re-detected hole."""
        x_mm, y_mm = 400.0, 300.0
        pixel_x, pixel_y = self.transformer.target_mm_to_raw_pixel(x_mm, y_mm)  # "new" candidate centroid
        # Old buggy existing_shots: {"x_raw": x_mm, "y_raw": y_mm}
        old_dist = np.sqrt((pixel_x - x_mm) ** 2 + (pixel_y - y_mm) ** 2)
        self.assertGreater(old_dist, 15.0)  # proximity_threshold_px

    def test_fixed_dedup_uses_pixel_space(self):
        """session_points_to_pixel_shots maps mm back to px so dedup now matches."""
        x_mm, y_mm = 400.0, 300.0
        pixel_x, pixel_y = self.transformer.target_mm_to_raw_pixel(x_mm, y_mm)
        existing_shots = session_points_to_pixel_shots(
            self.transformer, [FakeSessionPoint(x_mm, y_mm)]
        )
        entry = existing_shots[0]
        dist = np.sqrt((pixel_x - entry["x_raw"]) ** 2 + (pixel_y - entry["y_raw"]) ** 2)
        self.assertLess(dist, 1.0)  # same physical point -> within threshold
        self.assertTrue(entry["diameter_px"] > 0)

    def test_none_coordinates_are_skipped_without_error(self):
        """Points missing calibrated coords degrade gracefully to a sentinel entry."""
        existing_shots = session_points_to_pixel_shots(
            self.transformer, [FakeSessionPoint(None, None), FakeSessionPoint(1.0, 2.0)]
        )
        self.assertEqual(len(existing_shots), 2)
        self.assertEqual(existing_shots[0]["x_raw"], 0.0)
        self.assertEqual(existing_shots[1]["x_raw"], self.transformer.target_mm_to_raw_pixel(1.0, 2.0)[0])


if __name__ == "__main__":
    unittest.main()