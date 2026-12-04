from __future__ import annotations

import numpy as np


def _tps_kernel(r: np.ndarray) -> np.ndarray:
    """Thin-Plate Spline radial basis function U(r) = r^2 * ln(r)."""
    with np.errstate(divide='ignore', invalid='ignore'):
        u = r * r * np.log(r)
        u[np.isnan(u)] = 0.0
    return u


class TPSWarper:
    """
    Solves Thin-Plate Splines (TPS) for non-rigid coordinate transformation between
    canonical blueprint space and live camera frame.
    Supports both Forward (canonical -> live) and Backward (live -> canonical) point transformations.
    """

    def __init__(self, regularization_lambda: float = 0.1) -> None:
        self.regularization_lambda = regularization_lambda
        
        # Forward coefficients (canonical -> live)
        self.src_pts_forward: np.ndarray | None = None
        self.weights_forward: np.ndarray | None = None
        self.affine_forward: np.ndarray | None = None
        
        # Backward coefficients (live -> canonical)
        self.src_pts_backward: np.ndarray | None = None
        self.weights_backward: np.ndarray | None = None
        self.affine_backward: np.ndarray | None = None
        
        self.is_fitted = False

    def fit(self, canonical_pts: np.ndarray, live_pts: np.ndarray) -> bool:
        """
        Fits bidirectional TPS transformation models between canonical and live point sets.
        
        Parameters
        ----------
        canonical_pts : np.ndarray
            (N, 2) coordinates in blueprint ROI space.
        live_pts : np.ndarray
            (N, 2) coordinates in live camera frame space.
        """
        N = len(canonical_pts)
        if N < 3 or len(live_pts) != N:
            self.is_fitted = False
            return False

        c_pts = np.asarray(canonical_pts, dtype=np.float64)
        l_pts = np.asarray(live_pts, dtype=np.float64)

        # 1. Fit Forward TPS (Canonical -> Live)
        success_fwd, w_fwd, a_fwd = self._solve_tps_coefficients(c_pts, l_pts)
        if not success_fwd:
            self.is_fitted = False
            return False

        # 2. Fit Backward TPS (Live -> Canonical)
        success_bwd, w_bwd, a_bwd = self._solve_tps_coefficients(l_pts, c_pts)
        if not success_bwd:
            self.is_fitted = False
            return False

        self.src_pts_forward = c_pts
        self.weights_forward = w_fwd
        self.affine_forward = a_fwd

        self.src_pts_backward = l_pts
        self.weights_backward = w_bwd
        self.affine_backward = a_bwd

        self.is_fitted = True
        return True

    def _solve_tps_coefficients(
        self,
        src: np.ndarray,
        dst: np.ndarray,
    ) -> tuple[bool, np.ndarray | None, np.ndarray | None]:
        M = len(src)
        diff = src[:, np.newaxis, :] - src[np.newaxis, :, :]
        dist = np.linalg.norm(diff, axis=-1)
        K = _tps_kernel(dist)
        K += self.regularization_lambda * np.eye(M, dtype=np.float64)

        P = np.hstack([np.ones((M, 1), dtype=np.float64), src])
        L = np.zeros((M + 3, M + 3), dtype=np.float64)
        L[:M, :M] = K
        L[:M, M:] = P
        L[M:, :M] = P.T

        Y = np.vstack([dst, np.zeros((3, 2), dtype=np.float64)])

        try:
            params = np.linalg.lstsq(L, Y, rcond=None)[0]
            weights = params[:M, :]   # (M, 2)
            affine = params[M:, :]     # (3, 2) -> [a0, a1, a2] for x and y
            return True, weights, affine
        except Exception:
            return False, None, None

    def transform_canonical_to_live(self, pts: np.ndarray) -> np.ndarray:
        """
        Projects canonical points into live camera frame space.
        pts: (K, 2) or (K, 1, 2)
        """
        if not self.is_fitted or self.src_pts_forward is None:
            return pts.copy()

        orig_shape = pts.shape
        p_arr = np.asarray(pts, dtype=np.float64).reshape(-1, 2)
        K_pts = len(p_arr)

        # Distance from query points to source control points: (K, M)
        diff = p_arr[:, np.newaxis, :] - self.src_pts_forward[np.newaxis, :, :]
        dist = np.linalg.norm(diff, axis=-1)
        U_eval = _tps_kernel(dist)

        # Affine term: [1, x, y] @ affine
        P_eval = np.hstack([np.ones((K_pts, 1), dtype=np.float64), p_arr])
        live_coords = P_eval @ self.affine_forward + U_eval @ self.weights_forward

        return live_coords.reshape(orig_shape).astype(np.float32)

    def transform_live_to_canonical(self, pts: np.ndarray) -> np.ndarray:
        """
        Inverse-warps live camera points back into canonical blueprint ROI space.
        pts: (K, 2) or (K, 1, 2)
        """
        if not self.is_fitted or self.src_pts_backward is None:
            return pts.copy()

        orig_shape = pts.shape
        p_arr = np.asarray(pts, dtype=np.float64).reshape(-1, 2)
        K_pts = len(p_arr)

        # Distance from query points to live source control points: (K, M)
        diff = p_arr[:, np.newaxis, :] - self.src_pts_backward[np.newaxis, :, :]
        dist = np.linalg.norm(diff, axis=-1)
        U_eval = _tps_kernel(dist)

        # Affine term
        P_eval = np.hstack([np.ones((K_pts, 1), dtype=np.float64), p_arr])
        canonical_coords = P_eval @ self.affine_backward + U_eval @ self.weights_backward

        return canonical_coords.reshape(orig_shape).astype(np.float32)


# Alias for backward compatibility
ThinPlateSplineTransform = TPSWarper
TPSMeshWarper = TPSWarper


class StructuralAnchorPartitioner:
    """
    Selects a target-shape-independent, sparse set of well-distributed structural
    control points across the target face to drive low-frequency TPS deformation.
    Supports user-defined control point lists, spatial grid partitioning (e.g. 4x3 bins),
    and geometric landmark selection.
    """

    @classmethod
    def select_structural_anchors(
        cls,
        blueprint_anchors: list,
        roi_bounds: tuple[int, int, int, int],
        user_defined_ids: list[str] | None = None,
        grid_rows: int = 4,
        grid_cols: int = 3,
        max_anchors: int = 12,
    ) -> list[str]:
        # 1. If explicit user-defined IDs are provided, respect them
        if user_defined_ids:
            valid_ids = {getattr(a, "anchor_id", "") for a in blueprint_anchors}
            matched = [a_id for a_id in user_defined_ids if a_id in valid_ids]
            if len(matched) >= 3:
                return matched

        if not blueprint_anchors:
            return []

        rx, ry, rw, rh = roi_bounds
        rw = max(1.0, float(rw))
        rh = max(1.0, float(rh))

        # 2. Spatial Grid Partitioning: divide ROI into grid_rows x grid_cols bins
        bins: dict[tuple[int, int], list] = {}
        for a in blueprint_anchors:
            cat = getattr(a, "category", "")
            a_id = getattr(a, "anchor_id", "")
            if cat == "rigid_outer" and ("tag" in a_id.lower() or "fiducial" in a_id.lower()):
                continue

            ax = float(getattr(a, "x", getattr(a, "canonical_x", 0.0)))
            ay = float(getattr(a, "y", getattr(a, "canonical_y", 0.0)))
            nx = max(0.0, min(0.999, ax / rw))
            ny = max(0.0, min(0.999, ay / rh))
            c = int(nx * grid_cols)
            r = int(ny * grid_rows)
            bins.setdefault((r, c), []).append(a)

        selected_ids: list[str] = []

        for (r, c), bin_anchors in sorted(bins.items()):
            cell_cx = (c + 0.5) * (rw / float(grid_cols))
            cell_cy = (r + 0.5) * (rh / float(grid_rows))

            best_anchor = min(
                bin_anchors,
                key=lambda a: (
                    getattr(a, "priority", 1),
                    np.hypot(
                        float(getattr(a, "x", getattr(a, "canonical_x", 0.0))) - cell_cx,
                        float(getattr(a, "y", getattr(a, "canonical_y", 0.0))) - cell_cy
                    )
                )
            )
            selected_ids.append(getattr(best_anchor, "anchor_id", ""))

        # Fallback if spatial bins produced too few anchors
        if len(selected_ids) < 4 and len(blueprint_anchors) >= 4:
            step = max(1, len(blueprint_anchors) // max_anchors)
            selected_ids = [getattr(blueprint_anchors[i], "anchor_id", "") for i in range(0, len(blueprint_anchors), step)][:max_anchors]

        return [sid for sid in selected_ids if sid][:max_anchors]
