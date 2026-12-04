"""
Phase 3 CV Engine Modules: Registration, Differencing, Blueprint Integration, and YOLO Verification.
Includes full 5-Stage Precision Registration & Alignment Pipeline (TBAS).
"""
from .target_motion import align_target_frame, estimate_feature_motion, MotionEstimationResult, as_gray, apply_feature_preprocess
from .apriltag_helper import get_target_paper_corners, detect_apriltags, build_exclusion_mask, build_paper_mask
from .differencing_engine import (
    compute_ssim_map,
    compute_dynamic_diff_thresholds,
    compute_gradient_adaptive_threshold_map,
    cancel_bipolar_edge_dipoles,
    build_expanded_silhouette_mask,
    extract_baseline_dilated_edges,
    compute_directed_diff_mask,
    compute_ssim_diff_mask,
    compute_hessian_blob_map,
    compute_hessian_diff_mask,
    compute_dense_scale_map,
    filter_hessian_by_perspective_scale,
    clean_and_mask_difference,
    extract_hole_candidates,
    extract_2stage_hole_candidates,
    fit_caliber_circle,
    compute_radial_enclosure
)
from .registration_models import (
    TrackedAnchor,
    AnchorStatus,
    RegistrationMode,
    RuntimeWarpedZone,
    SessionCalibrationResult,
    RuntimeGeometry
)
from .tps_warper import TPSWarper, ThinPlateSplineTransform, StructuralAnchorPartitioner
from .rectified_anchor_tracker import RectifiedAnchorTracker
from .adaptive_line_snapper import AdaptiveLineSnapper
from .sift_zone_aligner import SIFTZoneAligner, SIFTZoneAlignmentResult
from .silhouette_mask_correlator import SilhouetteMaskCorrelator, SilhouetteMaskCorrelationResult
from .blueprint_adapter import (
    BlueprintAdapter,
    TargetBlueprint,
    BlueprintTag,
    BlueprintZone,
    BlueprintVisualAnchor,
    TransformedGeometry,
    Pipeline5StageResult
)
from .yolo_verifier import YOLOVerifier
from .ellipse_hough_detector import EllipseHoughDetector, compare_candidate_pipelines

__all__ = [
    "align_target_frame",
    "estimate_feature_motion",
    "MotionEstimationResult",
    "as_gray",
    "apply_feature_preprocess",
    "get_target_paper_corners",
    "detect_apriltags",
    "build_exclusion_mask",
    "build_paper_mask",
    "compute_ssim_map",
    "compute_dynamic_diff_thresholds",
    "compute_gradient_adaptive_threshold_map",
    "cancel_bipolar_edge_dipoles",
    "build_expanded_silhouette_mask",
    "extract_baseline_dilated_edges",
    "compute_directed_diff_mask",
    "compute_ssim_diff_mask",
    "compute_hessian_blob_map",
    "compute_hessian_diff_mask",
    "compute_dense_scale_map",
    "filter_hessian_by_perspective_scale",
    "clean_and_mask_difference",
    "extract_hole_candidates",
    "extract_2stage_hole_candidates",
    "fit_caliber_circle",
    "compute_radial_enclosure",
    "TrackedAnchor",
    "AnchorStatus",
    "RegistrationMode",
    "RuntimeWarpedZone",
    "SessionCalibrationResult",
    "RuntimeGeometry",
    "TPSWarper",
    "ThinPlateSplineTransform",
    "StructuralAnchorPartitioner",
    "RectifiedAnchorTracker",
    "AdaptiveLineSnapper",
    "SIFTZoneAligner",
    "SIFTZoneAlignmentResult",
    "SilhouetteMaskCorrelator",
    "SilhouetteMaskCorrelationResult",
    "BlueprintAdapter",
    "TargetBlueprint",
    "BlueprintTag",
    "BlueprintZone",
    "BlueprintVisualAnchor",
    "TransformedGeometry",
    "Pipeline5StageResult",
    "YOLOVerifier",
    "EllipseHoughDetector",
    "compare_candidate_pipelines",
]
