"""
FastAPI Router for Unified Modern Computer Vision & Ballistics Differencing Pipeline.
Supports:
  1. Decoupled Two-Tier Execution (Tier A Calibration + Tier B Shot Evaluation <50ms)
  2. Full 12-Stage DAG Multi-Stage Recompute Mode
  3. Differencing Mode Selection (Hessian Method C, Method AB Fusion, SSIM Method B)
  4. Multi-Modal Registration (Auto, AprilTag, Tagless SIFT)
  5. Blueprint Silhouette Selection & Dynamic Margins
  6. YOLOv8s Verification & Filtering (All Approved, YOLO Only, Shape Only)
  7. Extreme Spread & Mean Radius Grouping Metrics
"""

import os
import shutil
import logging
from typing import Dict, Any, List, Optional
from fastapi import APIRouter, HTTPException, UploadFile, File, Form, Depends, status
from pydantic import BaseModel, Field

from app.core.config import settings
from app.security.dependencies import require_technician
from modules.pipeline_engine import modern_pipeline_engine

logger = logging.getLogger("app.pipeline_router")

# Stage 4-T: every pipeline route is a CV/configuration surface with no
# public consumer (no web/Android caller — checked in the 4-T route
# inventory). The technician workspace owns workstation configuration and
# developers may act in any workspace; unauthenticated callers now get 401.
router = APIRouter(
    prefix="/pipeline",
    tags=["pipeline"],
    dependencies=[Depends(require_technician)],
)


class PipelineRunRequest(BaseModel):
    pipeline_mode: Optional[str] = "full"
    baseline_image: Optional[str] = "001-20261001181635292.png"
    current_image: Optional[str] = "001-20261001181838521.png"
    differencing_mode: Optional[str] = "hessian_only"
    registration_mode: Optional[str] = "tagless_sift"
    yolo_conf_thresh: Optional[float] = 0.20
    scorecard_filter: Optional[str] = "YOLO Verified Only"
    bullet_caliber_mm: Optional[float] = 4.5
    blueprint_id: Optional[str] = "bp_target_lab"
    silhouette_margin_mm: Optional[float] = 3.0
    show_extreme_spread: Optional[bool] = True
    force_all: Optional[bool] = False
    open_kernel: Optional[int] = 3
    close_kernel: Optional[int] = 3
    suppress_edges: Optional[bool] = True
    dynamic_thresholds: Optional[bool] = True
    dynamic_threshold_percentile: Optional[float] = 98.5
    edge_adaptive_alpha: Optional[float] = 0.20
    cancel_bipolar_fringes: Optional[bool] = True


class PipelineCalibrateRequest(BaseModel):
    baseline_image: Optional[str] = "001-20261001181635292.png"
    blueprint_id: Optional[str] = "bp_target_lab"
    registration_mode: Optional[str] = "tagless_sift"
    bullet_caliber_mm: Optional[float] = 4.5
    silhouette_margin_mm: Optional[float] = 3.0
    differencing_mode: Optional[str] = "hessian_only"


class PipelineConfigUpdateRequest(BaseModel):
    pipeline_mode: Optional[str] = None
    differencing_mode: Optional[str] = None
    registration_mode: Optional[str] = None
    yolo_conf_thresh: Optional[float] = None
    scorecard_filter: Optional[str] = None
    show_extreme_spread: Optional[bool] = None
    silhouette_margin_mm: Optional[float] = None
    blueprint_id: Optional[str] = None
    use_modern_pipeline: Optional[bool] = None


@router.post("/run")
async def run_pipeline_endpoint(payload: PipelineRunRequest):
    """
    Executes the Unified Differencing Pipeline.
    Supports:
      - 'tiered': Live simulation mode with pre-calibrated baseline (Tier B per-shot in <50ms)
      - 'full': 12-stage DAG multi-stage recompute from scratch with individual stage latencies
    """
    try:
        params = payload.model_dump()
        result = modern_pipeline_engine.run_pipeline(
            params=params,
            force_all=bool(payload.force_all),
            pipeline_mode=payload.pipeline_mode
        )
        return result
    except Exception as e:
        logger.error(f"[pipeline/run] Error executing pipeline: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/calibrate")
async def calibrate_baseline_endpoint(payload: PipelineCalibrateRequest):
    """
    Executes Tier A (One-Time Baseline Target Calibration).
    Calibrates AprilTags/Tagless SIFT homography, blueprint silhouette,
    continuous perspective scale field, and baseline features once.
    """
    try:
        params = payload.model_dump()
        result = modern_pipeline_engine.calibrate_baseline(params)
        return result
    except Exception as e:
        logger.error(f"[pipeline/calibrate] Error calibrating baseline: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/session_info")
async def get_session_info():
    """Returns metadata about the active Tier A baseline calibration session."""
    info = modern_pipeline_engine.get_baseline_session_info()
    if info is None:
        return {"is_calibrated": False}
    return info


@router.get("/config")
async def get_pipeline_config():
    """Returns the currently active pipeline settings and defaults."""
    return {
        "use_modern_pipeline": getattr(settings, "USE_MODERN_PIPELINE", True),
        "pipeline_mode": getattr(settings, "PIPELINE_MODE", "full"),
        "differencing_mode": getattr(settings, "DIFFERENCING_MODE", "hessian_only"),
        "registration_mode": getattr(settings, "REGISTRATION_MODE", "tagless_sift"),
        "yolo_conf_thresh": getattr(settings, "YOLO_CONF_THRESH", 0.20),
        "scorecard_filter": getattr(settings, "SCORECARD_FILTER", "YOLO Verified Only"),
        "show_extreme_spread": getattr(settings, "SHOW_EXTREME_SPREAD", True),
        "silhouette_margin_mm": getattr(settings, "SILHOUETTE_MARGIN_MM", 3.0),
        "blueprint_id": getattr(settings, "BLUEPRINT_ID", "bp_target_lab"),
        "blueprints_dir": getattr(settings, "BLUEPRINTS_DIR", "")
    }


@router.post("/config")
async def update_pipeline_config(payload: PipelineConfigUpdateRequest):
    """Dynamically updates runtime defaults for the pipeline."""
    if payload.use_modern_pipeline is not None:
        settings.USE_MODERN_PIPELINE = payload.use_modern_pipeline
    if payload.pipeline_mode is not None:
        settings.PIPELINE_MODE = payload.pipeline_mode
    if payload.differencing_mode is not None:
        settings.DIFFERENCING_MODE = payload.differencing_mode
    if payload.registration_mode is not None:
        settings.REGISTRATION_MODE = payload.registration_mode
    if payload.yolo_conf_thresh is not None:
        settings.YOLO_CONF_THRESH = payload.yolo_conf_thresh
    if payload.scorecard_filter is not None:
        settings.SCORECARD_FILTER = payload.scorecard_filter
    if payload.show_extreme_spread is not None:
        settings.SHOW_EXTREME_SPREAD = payload.show_extreme_spread
    if payload.silhouette_margin_mm is not None:
        settings.SILHOUETTE_MARGIN_MM = payload.silhouette_margin_mm
    if payload.blueprint_id is not None:
        settings.BLUEPRINT_ID = payload.blueprint_id

    return await get_pipeline_config()


@router.post("/scorecard/clear")
async def clear_scorecard_history():
    """Clears accumulated shot history cache and resets run counter."""
    return modern_pipeline_engine.clear_shot_history()


@router.get("/blueprints")
async def list_available_blueprints():
    """Lists available vector blueprints from TBAS directory."""
    import json
    bp_dir = getattr(settings, "BLUEPRINTS_DIR", "")
    if not bp_dir or not os.path.exists(bp_dir):
        bp_dir = modern_pipeline_engine.blueprints_dir

    blueprints = []
    if os.path.exists(bp_dir):
        for item in sorted(os.listdir(bp_dir)):
            full_path = os.path.join(bp_dir, item)
            if os.path.isdir(full_path):
                desc_path = os.path.join(full_path, "blueprint.json")
                has_json = os.path.exists(desc_path)
                bp_info = {
                    "id": item,
                    "path": full_path,
                    "has_blueprint_json": has_json
                }
                if has_json:
                    try:
                        with open(desc_path, "r", encoding="utf-8") as f:
                            meta = json.load(f)
                            bp_info["name"] = meta.get("name", item)
                            bp_info["blueprint_id"] = meta.get("blueprint_id", item)
                            bp_info["target_type"] = meta.get("target_type", "")
                            bp_info["tags_count"] = len(meta.get("april_tags", []))
                            bp_info["zones_count"] = len(meta.get("zones", []))
                            bp_info["anchors_count"] = len(meta.get("visual_anchors", []))
                            if os.path.exists(os.path.join(full_path, "reference_image.jpg")):
                                bp_info["preview_url"] = f"/static/blueprints/{item}/reference_image.jpg"
                            if os.path.exists(os.path.join(full_path, "thumbnail.jpg")):
                                bp_info["thumbnail_url"] = f"/static/blueprints/{item}/thumbnail.jpg"
                            elif bp_info.get("preview_url"):
                                bp_info["thumbnail_url"] = bp_info["preview_url"]
                    except Exception:
                        pass
                blueprints.append(bp_info)
    return {"blueprints_dir": bp_dir, "blueprints": blueprints}


@router.get("/images")
async def list_available_images():
    """Lists available sample & uploaded test images."""
    search_dirs = [
        settings.UPLOAD_DIR,
        os.path.join(modern_pipeline_engine.workspace_root, "uploads"),
        os.path.join(modern_pipeline_engine.workspace_root, "sample_data"),
    ]
    sample_data_env = os.getenv("SAMPLE_DATA_DIR")
    if sample_data_env:
        search_dirs.append(sample_data_env)
    baselines = set()
    shots = set()
    all_imgs = set()

    for s_dir in search_dirs:
        if os.path.exists(s_dir):
            try:
                for fname in os.listdir(s_dir):
                    if fname.lower().endswith(('.png', '.jpg', '.jpeg')):
                        all_imgs.add(fname)
                        if "baseline" in fname.lower() or "001-20261001181635292" in fname:
                            baselines.add(fname)
                        else:
                            shots.add(fname)
            except Exception:
                pass

    return {
        "baselines": sorted(list(baselines)),
        "shots": sorted(list(shots)),
        "all_images": sorted(list(all_imgs))
    }


@router.post("/upload")
async def upload_pipeline_image(file: UploadFile = File(...)):
    """Uploads an image file to the uploads directory for pipeline testing."""
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    file_path = os.path.join(settings.UPLOAD_DIR, file.filename)
    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
    return {
        "success": True,
        "filename": file.filename,
        "file_path": file_path,
        "url": f"/static/uploads/{file.filename}"
    }
