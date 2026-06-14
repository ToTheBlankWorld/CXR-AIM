"""
Scoring service for CXR-AIM.

Bridges the current warp-then-detect pipeline (shots detected in a 1000x1000 warped
target image) to the ported PILSS scoring engine. Detection is untouched: this layer
runs *after* a shot is registered, converting its warped-pixel coordinates to target
millimetres by linear scaling, then computing the official score.

The warp maps the physical target sheet (width_mm x height_mm) onto the full
WARPED_SIZE_PX square, so the mapping is a simple per-axis linear scale.
"""

import os
import json
import logging
from typing import Dict, Any, List, Optional

import numpy as np

from app.scoring.target_definition import TargetDefinition
from app.scoring.scoring_engine import ScoringEngine
from app.scoring.boundary_verification import BoundaryVerificationEngine

logger = logging.getLogger("app.scoring_service")

# Current pipeline warps every capture to a 1000x1000 canvas.
WARPED_SIZE_PX = 1000.0

# configs/targets lives at <backend_root>/configs/targets
_BACKEND_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TARGETS_DIR = os.path.join(_BACKEND_ROOT, "configs", "targets")
DEFAULT_TARGET = "figure_11"

_scoring_engine = ScoringEngine()
_boundary_engine = BoundaryVerificationEngine()

# Small cache so repeated scoring within one capture doesn't re-read disk.
_target_cache: Dict[str, TargetDefinition] = {}


def list_targets() -> List[Dict[str, Any]]:
    """Lists available target templates (summary form) for the dashboard selector."""
    targets = []
    if not os.path.isdir(TARGETS_DIR):
        return targets
    for fname in sorted(os.listdir(TARGETS_DIR)):
        if not fname.endswith(".json"):
            continue
        target_id = fname[:-5]
        try:
            t = TargetDefinition.load_from_json(os.path.join(TARGETS_DIR, fname))
            targets.append({
                "id": target_id,
                "name": t.name,
                "width_mm": t.width_mm,
                "height_mm": t.height_mm,
                "bullet_compatibility": t.bullet_compatibility,
                "decimal_scoring_supported": t.decimal_scoring_supported,
                "has_rings": bool(t.bullseyes),
                "has_zones": bool(t.scoring_regions),
                "preview_url": t.preview_url,
            })
        except Exception as e:
            logger.error(f"Failed to load target config {fname}: {e}")
    return targets


def get_target_raw(target_id: str) -> Optional[Dict[str, Any]]:
    """Returns the raw JSON dict of a target config, or None if missing."""
    path = os.path.join(TARGETS_DIR, f"{target_id}.json")
    if not os.path.exists(path):
        return None
    with open(path, "r") as f:
        return json.load(f)


def load_target(target_type: Optional[str]) -> TargetDefinition:
    """Loads a TargetDefinition by id, falling back to the default template."""
    target_type = target_type or DEFAULT_TARGET
    if target_type in _target_cache:
        return _target_cache[target_type]
    path = os.path.join(TARGETS_DIR, f"{target_type}.json")
    if not os.path.exists(path):
        logger.warning(f"Target '{target_type}' not found; falling back to '{DEFAULT_TARGET}'.")
        path = os.path.join(TARGETS_DIR, f"{DEFAULT_TARGET}.json")
    target = TargetDefinition.load_from_json(path)
    _target_cache[target_type] = target
    return target


def create_target(data: Dict[str, Any]) -> Dict[str, Any]:
    """Saves a new/updated target config JSON (optionally with a base64 preview image)."""
    import re
    import base64
    from app.core.config import settings

    name = data.get("name")
    if not name:
        raise ValueError("Target name is required")

    target_id = re.sub(r"[^a-z0-9_]", "", name.lower().replace(" ", "_")) or f"target_{int(__import__('time').time())}"
    os.makedirs(TARGETS_DIR, exist_ok=True)

    preview_url = None
    b64 = data.get("preview_image_base64")
    if b64:
        try:
            if "," in b64:
                b64 = b64.split(",")[1]
            img_bytes = base64.b64decode(b64)
            fname = f"target_preview_{target_id}.png"
            with open(os.path.join(settings.UPLOAD_DIR, fname), "wb") as f:
                f.write(img_bytes)
            preview_url = f"/static/uploads/{fname}"
        except Exception as e:
            logger.error(f"Failed to save target preview image: {e}")

    config = {k: v for k, v in data.items() if k != "preview_image_base64"}
    config["preview_url"] = preview_url
    with open(os.path.join(TARGETS_DIR, f"{target_id}.json"), "w") as f:
        json.dump(config, f, indent=2)

    _target_cache.pop(target_id, None)
    return {"success": True, "id": target_id, "name": name, "preview_url": preview_url}


def warped_to_mm(x_w: float, y_w: float, target: TargetDefinition) -> tuple:
    """Linear map from 1000x1000 warped pixels to target-space millimetres."""
    x_mm = (x_w / WARPED_SIZE_PX) * target.width_mm
    y_mm = (y_w / WARPED_SIZE_PX) * target.height_mm
    return x_mm, y_mm


def score_warped_shot(
    x_warped: float,
    y_warped: float,
    diameter_px_warped: float,
    target: TargetDefinition,
    bullet_caliber_mm: float = 5.56,
) -> Dict[str, Any]:
    """
    Scores a single shot given its coordinates in the 1000x1000 warped image.
    Returns a dict of scoring fields ready to persist on a Shot row. Never raises;
    on any failure returns zeros so detection/registration is never blocked.
    """
    try:
        x_mm, y_mm = warped_to_mm(x_warped, y_warped, target)

        # Average per-axis scale to convert the warped-pixel diameter to mm.
        x_scale = target.width_mm / WARPED_SIZE_PX
        y_scale = target.height_mm / WARPED_SIZE_PX
        diameter_mm = diameter_px_warped * (x_scale + y_scale) / 2.0
        bullet_radius_mm = max(bullet_caliber_mm, 0.1) / 2.0

        scores = _scoring_engine.score_shot(
            impact_x_mm=x_mm,
            impact_y_mm=y_mm,
            bullet_radius_mm=bullet_radius_mm,
            target=target,
        )

        # Localization uncertainty ~ half a warped pixel in mm (used for line-break confidence).
        localization_error_mm = max(x_scale, y_scale) * 0.5
        boundary = _boundary_engine.verify_boundary(
            distance_to_nearest_ring_mm=scores["distance_to_nearest_ring_mm"],
            localization_error_mm=localization_error_mm if localization_error_mm > 0 else 0.3,
        )

        return {
            "x_calibrated": float(x_mm),
            "y_calibrated": float(y_mm),
            "diameter_mm": float(diameter_mm),
            "score": scores["score"],
            "decimal_score": scores["decimal_score"],
            "nearest_ring_value": scores["nearest_ring_value"],
            "distance_to_nearest_ring_mm": scores["distance_to_nearest_ring_mm"],
            "bullseye_id": scores["bullseye_id"],
            "distance_to_center_mm": scores["distance_to_center_mm"],
            "boundary_status": boundary["status"],
            "localization_error_mm": float(localization_error_mm),
        }
    except Exception as e:
        logger.error(f"Scoring failed for shot at ({x_warped:.1f},{y_warped:.1f}): {e}")
        return {
            "x_calibrated": None, "y_calibrated": None, "diameter_mm": None,
            "score": None, "decimal_score": None, "nearest_ring_value": None,
            "distance_to_nearest_ring_mm": None, "bullseye_id": None,
            "distance_to_center_mm": None, "boundary_status": None,
            "localization_error_mm": 0.0,
        }


def compute_projected_zones(target: TargetDefinition) -> Dict[str, Any]:
    """
    Projects the target's scoring geometry into 1000x1000 warped-pixel coordinates so the
    dashboard can overlay it directly on the warped baseline/overlay canvas.
    """
    def mm_to_warped(x_mm: float, y_mm: float):
        return [
            (x_mm / target.width_mm) * WARPED_SIZE_PX,
            (y_mm / target.height_mm) * WARPED_SIZE_PX,
        ]

    scoring_regions = []
    for region in target.scoring_regions:
        scoring_regions.append({
            "id": region.id,
            "name": region.name,
            "value": region.value,
            "polygon": [
                mm_to_warped(region.x_min_mm, region.y_min_mm),
                mm_to_warped(region.x_max_mm, region.y_min_mm),
                mm_to_warped(region.x_max_mm, region.y_max_mm),
                mm_to_warped(region.x_min_mm, region.y_max_mm),
            ],
        })

    bullseyes = []
    for b in target.bullseyes:
        rings = []
        for ring in b.rings:
            theta = np.linspace(0, 2 * np.pi, 48)
            polygon = [
                mm_to_warped(b.center_x_mm + ring.outer_radius_mm * np.cos(t),
                             b.center_y_mm + ring.outer_radius_mm * np.sin(t))
                for t in theta
            ]
            rings.append({"value": ring.value, "outer_radius_mm": ring.outer_radius_mm, "polygon": polygon})
        bullseyes.append({
            "id": b.id,
            "center_pixel": mm_to_warped(b.center_x_mm, b.center_y_mm),
            "rings": rings,
        })

    return {
        "warped_size_px": WARPED_SIZE_PX,
        "target_name": target.name,
        "scoring_regions": scoring_regions,
        "bullseyes": bullseyes,
    }
