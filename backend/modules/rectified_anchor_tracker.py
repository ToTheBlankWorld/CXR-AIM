from __future__ import annotations

import time
import cv2
import numpy as np
from typing import Sequence

try:
    from modules.registration_models import TrackedAnchor, AnchorStatus
    from modules.tps_warper import TPSWarper
except ImportError:
    from .registration_models import TrackedAnchor, AnchorStatus
    from .tps_warper import TPSWarper


class RectifiedAnchorTracker:
    """
    High-Precision Anchor Tracker operating in Rectified Canonical Space (I_rectified).
    
    Why Rectified Tracking is superior:
      - Perspective distortion is removed: template patches match 1:1 with flat blueprint templates.
      - Correlation peak scores (ZNCC) increase from ~0.60 to >0.90.
      - Search windows are tight (±8 to ±14 px) and fast.
      - Supports scale/affine pre-compensation.
      - Measured displacements (dx, dy) represent pure physical target deformation (sag/folds).
      - Respects anchor modality types: 'hybrid', 'sift_only', 'zncc_only'.
    """

    def __init__(
        self,
        search_margin_px: int = 14,
        min_correlation: float = 0.35,
        healthy_correlation: float = 0.60,
        max_failures_to_destroy: int = 2,
    ) -> None:
        self.search_margin_px = search_margin_px
        self.min_correlation = min_correlation
        self.healthy_correlation = healthy_correlation
        self.max_failures_to_destroy = max_failures_to_destroy
        self.tps_warper = TPSWarper(regularization_lambda=50.0)

    def track_rectified_frame(
        self,
        rectified_gray: np.ndarray,
        anchors: dict[str, TrackedAnchor],
        affine_transform: np.ndarray | None = None,
        scale_x: float = 1.0,
        scale_y: float = 1.0,
    ) -> tuple[dict[str, TrackedAnchor], TPSWarper, dict]:
        """
        Tracks anchors directly within the rectified target image I_rectified.
        """
        t0 = time.perf_counter()
        h, w = rectified_gray.shape[:2]

        updated_anchors: dict[str, TrackedAnchor] = {}
        healthy_canonical_pts = []
        healthy_live_rect_pts = []
        all_scores = []
        healthy_cnt = 0
        degraded_cnt = 0
        outlier_cnt = 0
        occluded_cnt = 0

        # Pre-scale reference patch template if significant target scaling is present
        needs_patch_rescale = (abs(scale_x - 1.0) > 0.03 or abs(scale_y - 1.0) > 0.03)

        for anchor_id, anchor in anchors.items():
            # Clone anchor object
            a = TrackedAnchor(
                anchor_id=anchor.anchor_id,
                canonical_x=anchor.canonical_x,
                canonical_y=anchor.canonical_y,
                current_x=anchor.current_x,
                current_y=anchor.current_y,
                status=anchor.status,
                category=anchor.category,
                priority=anchor.priority,
                anchor_type=getattr(anchor, "anchor_type", "hybrid"),
                correlation_score=anchor.correlation_score,
                forward_backward_error=anchor.forward_backward_error,
                consecutive_failures=anchor.consecutive_failures,
                patch_grayscale=anchor.patch_grayscale,
            )

            if a.anchor_type == "sift_only":
                updated_anchors[anchor_id] = a
                continue

            patch = anchor.patch_grayscale
            if patch is None or patch.size == 0:
                updated_anchors[anchor_id] = a
                continue

            # Compute predicted position in rectified frame
            if affine_transform is not None:
                p_homog = np.array([anchor.canonical_x, anchor.canonical_y, 1.0], dtype=np.float32)
                p_pred = affine_transform @ p_homog
                pred_x = float(p_pred[0] / max(1e-6, p_pred[2])) if len(p_pred) == 3 else float(p_pred[0])
                pred_y = float(p_pred[1] / max(1e-6, p_pred[2])) if len(p_pred) == 3 else float(p_pred[1])
            else:
                pred_x = anchor.canonical_x
                pred_y = anchor.canonical_y

            # Pre-scale template patch if needed
            cur_patch = patch
            if needs_patch_rescale:
                pw = max(5, int(round(patch.shape[1] * scale_x)))
                ph = max(5, int(round(patch.shape[0] * scale_y)))
                cur_patch = cv2.resize(patch, (pw, ph), interpolation=cv2.INTER_LINEAR)

            pw, ph = cur_patch.shape[1], cur_patch.shape[0]
            half_w, half_h = pw // 2, ph // 2

            # Define search window in rectified_gray centered at predicted pos
            margin = self.search_margin_px
            win_x0 = int(round(pred_x)) - half_w - margin
            win_y0 = int(round(pred_y)) - half_h - margin
            win_x1 = int(round(pred_x)) + half_w + margin + 1
            win_y1 = int(round(pred_y)) + half_h + margin + 1

            # Clamp search window to rectified frame extents
            win_x0_clamped = max(0, win_x0)
            win_y0_clamped = max(0, win_y0)
            win_x1_clamped = min(w, win_x1)
            win_y1_clamped = min(h, win_y1)

            if (win_x1_clamped - win_x0_clamped) < pw or (win_y1_clamped - win_y0_clamped) < ph:
                a.status = AnchorStatus.OCCLUDED
                a.consecutive_failures += 1
                occluded_cnt += 1
                updated_anchors[anchor_id] = a
                continue

            search_roi = rectified_gray[win_y0_clamped:win_y1_clamped, win_x0_clamped:win_x1_clamped]

            # Match template (ZNCC)
            try:
                res_map = cv2.matchTemplate(search_roi, cur_patch, cv2.TM_CCOEFF_NORMED)
                _, max_val, _, max_loc = cv2.minMaxLoc(res_map)
            except Exception:
                max_val = -1.0
                max_loc = (0, 0)

            score = float(np.clip(max_val, 0.0, 1.0))
            all_scores.append(score)

            if score >= self.min_correlation:
                # Sub-pixel peak estimation using quadratic surface fit
                px, py = max_loc
                sub_dx, sub_dy = 0.0, 0.0
                if 0 < px < res_map.shape[1] - 1:
                    left = res_map[py, px - 1]
                    center = res_map[py, px]
                    right = res_map[py, px + 1]
                    denom = 2.0 * (2.0 * center - left - right)
                    if abs(denom) > 1e-5:
                        sub_dx = float(np.clip((left - right) / denom, -0.5, 0.5))

                if 0 < py < res_map.shape[0] - 1:
                    top = res_map[py - 1, px]
                    center = res_map[py, px]
                    bot = res_map[py + 1, px]
                    denom = 2.0 * (2.0 * center - top - bot)
                    if abs(denom) > 1e-5:
                        sub_dy = float(np.clip((top - bot) / denom, -0.5, 0.5))

                # Compute tracked coordinate in rectified space
                tracked_x = win_x0_clamped + px + half_w + sub_dx
                tracked_y = win_y0_clamped + py + half_h + sub_dy

                a.current_x = tracked_x
                a.current_y = tracked_y
                a.correlation_score = score
                a.consecutive_failures = 0

                if score >= self.healthy_correlation:
                    a.status = AnchorStatus.HEALTHY
                    healthy_cnt += 1
                    healthy_canonical_pts.append([anchor.canonical_x, anchor.canonical_y])
                    healthy_live_rect_pts.append([tracked_x, tracked_y])
                else:
                    a.status = AnchorStatus.DEGRADED
                    degraded_cnt += 1
                    healthy_canonical_pts.append([anchor.canonical_x, anchor.canonical_y])
                    healthy_live_rect_pts.append([tracked_x, tracked_y])
            else:
                a.consecutive_failures += 1
                a.correlation_score = score
                if a.consecutive_failures >= self.max_failures_to_destroy:
                    a.status = AnchorStatus.OUTLIER
                    outlier_cnt += 1
                else:
                    a.status = AnchorStatus.OCCLUDED
                    occluded_cnt += 1

            updated_anchors[anchor_id] = a

        # Fit Thin-Plate Spline (TPS) on healthy/degraded tracked anchors
        if len(healthy_canonical_pts) >= 4:
            c_arr = np.array(healthy_canonical_pts, dtype=np.float32)
            l_arr = np.array(healthy_live_rect_pts, dtype=np.float32)
            self.tps_warper.fit(c_arr, l_arr)
        else:
            self.tps_warper.is_fitted = False

        t_track_ms = (time.perf_counter() - t0) * 1000.0

        metrics = {
            "tracking_time_ms": t_track_ms,
            "total_anchors": len(anchors),
            "healthy_anchors": healthy_cnt,
            "degraded_anchors": degraded_cnt,
            "outlier_anchors": outlier_cnt,
            "occluded_anchors": occluded_cnt,
            "mean_correlation": float(np.mean(all_scores)) if all_scores else 0.0,
            "tps_fitted": self.tps_warper.is_fitted,
        }

        return updated_anchors, self.tps_warper, metrics
