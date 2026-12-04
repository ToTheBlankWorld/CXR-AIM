import os
import sys
import unittest

import cv2
import numpy as np

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from src.localization.target_motion import align_target_frame, estimate_target_motion


class TestTargetMotionNormalization(unittest.TestCase):
    def _make_feature_rich_frame(self) -> np.ndarray:
        img = np.full((320, 320, 3), 245, dtype=np.uint8)
        cv2.rectangle(img, (30, 30), (290, 290), (35, 35, 35), 3)
        cv2.line(img, (30, 160), (290, 160), (70, 70, 70), 2)
        cv2.line(img, (160, 30), (160, 290), (70, 70, 70), 2)
        cv2.circle(img, (90, 90), 18, (30, 30, 30), -1)
        cv2.circle(img, (230, 90), 14, (60, 60, 60), -1)
        cv2.circle(img, (90, 230), 12, (90, 90, 90), -1)
        cv2.putText(img, "PILSS", (120, 215), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (20, 20, 20), 2)
        for pt in [(60, 60), (260, 60), (60, 260), (260, 260), (120, 120), (200, 200)]:
            cv2.circle(img, pt, 3, (0, 0, 0), -1)
        return img

    def test_estimate_target_motion_recovers_small_translation(self):
        baseline = self._make_feature_rich_frame()
        shift_x, shift_y = 11, -7
        transform = np.array([
            [1.0, 0.0, shift_x],
            [0.0, 1.0, shift_y],
        ], dtype=np.float32)
        current = cv2.warpAffine(
            baseline,
            transform,
            (baseline.shape[1], baseline.shape[0]),
            flags=cv2.INTER_LINEAR,
            borderMode=cv2.BORDER_CONSTANT,
            borderValue=(255, 255, 255),
        )

        result = estimate_target_motion(baseline, current)
        self.assertGreater(result.confidence, 0.2)
        self.assertIsNotNone(result.transform)

        aligned, aligned_result = align_target_frame(baseline, current)
        self.assertIsNotNone(aligned_result.transform)
        self.assertLess(np.mean(cv2.absdiff(baseline, aligned)), np.mean(cv2.absdiff(baseline, current)))

    def test_estimate_target_motion_handles_blank_frames(self):
        baseline = np.full((200, 200, 3), 255, dtype=np.uint8)
        current = baseline.copy()

        result = estimate_target_motion(baseline, current)
        self.assertFalse(result.accepted)
        self.assertEqual(result.transform_type, "none")


if __name__ == "__main__":
    unittest.main()
