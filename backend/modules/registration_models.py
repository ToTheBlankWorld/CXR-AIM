from __future__ import annotations

from dataclasses import dataclass, field
from enum import Enum
import numpy as np


class AnchorStatus(Enum):
    HEALTHY = "healthy"                # Actively tracked with high correlation (peak >= 0.60)
    DEGRADED = "degraded"              # Tracked with moderate correlation (0.35 <= peak < 0.60)
    OCCLUDED = "occluded"              # Temporarily obscured / low confidence
    OUTLIER = "outlier"                # Rejected by RANSAC / spatial consistency


class RegistrationMode(Enum):
    APRILTAG = "apriltag"
    TAG_AGNOSTIC_SIFT = "tag_agnostic_sift"
    FEATURE_HOMOGRAPHY = "feature_homography"
    PAPER_EXTENTS_FALLBACK = "paper_fallback"


CalibrationMode = RegistrationMode


class OverlayStage(Enum):
    COARSE_HOMOGRAPHY = "coarse"
    REFINED_HOMOGRAPHY = "refined"
    NON_RIGID_TPS = "non_rigid_tps"
    EDGE_SNAPPED = "edge_snapped"


@dataclass
class SessionCalibrationResult:
    """Outcome of session calibration against the initial camera view."""
    success: bool
    homography: np.ndarray
    pixels_per_mm: float = 1.0
    mm_per_pixel: float = 1.0
    mode: RegistrationMode = RegistrationMode.APRILTAG
    inlier_count: int = 0
    total_features: int = 0
    message: str = ""


@dataclass
class TrackedAnchor:
    """Live runtime tracking state of an authored visual anchor."""
    anchor_id: str
    canonical_x: float                 # Blueprint ROI-local X coordinate
    canonical_y: float                 # Blueprint ROI-local Y coordinate
    current_x: float                   # Live camera frame X coordinate
    current_y: float                   # Live camera frame Y coordinate
    patch_size: int = 31
    category: str = "rigid_outer"       # "rigid_outer", "deformable_zone", "silhouette"
    priority: int = 1
    anchor_type: str = "hybrid"         # "hybrid", "sift_only", "zncc_only"
    status: AnchorStatus = AnchorStatus.HEALTHY
    correlation_score: float = 1.0
    forward_backward_error: float = 0.0
    consecutive_failures: int = 0
    patch_grayscale: np.ndarray | None = None


@dataclass
class RuntimeWarpedZone:
    """A scoring zone projected into live camera coordinates."""
    zone_id: str
    polygon: np.ndarray                # (N, 1, 2) or (N, 2) live camera pixel coordinates
    score: float
    name: str = ""
    is_snapped: bool = False


@dataclass
class RuntimeGeometry:
    """Multi-stage transformed target geometry in live camera space."""
    coarse_silhouette: np.ndarray | None = None
    coarse_zones: list[RuntimeWarpedZone] = field(default_factory=list)
    refined_silhouette: np.ndarray | None = None
    refined_zones: list[RuntimeWarpedZone] = field(default_factory=list)
    deformed_silhouette: np.ndarray | None = None
    deformed_zones: list[RuntimeWarpedZone] = field(default_factory=list)
    snapped_silhouette: np.ndarray | None = None
    snapped_zones: list[RuntimeWarpedZone] = field(default_factory=list)


@dataclass
class RegistrationDiagnostics:
    """Detailed performance and accuracy telemetry for target alignment."""
    mode: RegistrationMode = RegistrationMode.APRILTAG
    active_stage: OverlayStage = OverlayStage.EDGE_SNAPPED
    apriltags_detected: int = 0
    features_detected: int = 0
    inlier_count: int = 0
    inlier_ratio: float = 0.0
    reprojection_error_px: float = 0.0
    tps_control_points: int = 0
    tps_bending_energy: float = 0.0
    snapped_edge_count: int = 0
    mean_edge_shift_px: float = 0.0
    max_edge_shift_px: float = 0.0
    processing_time_ms: float = 0.0
    fps: float = 0.0
    warning_flag: bool = False
    warning_message: str = ""
