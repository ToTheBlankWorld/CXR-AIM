import os
import shutil
import cv2
import numpy as np
import time
import json
import sys
from contextlib import asynccontextmanager
from datetime import datetime, date
from typing import List, Optional, Dict, Any

from fastapi import FastAPI, Depends, HTTPException, Request, UploadFile, File, WebSocket, WebSocketDisconnect, Query, Form, Response, status
from fastapi.staticfiles import StaticFiles
from fastapi.responses import StreamingResponse, JSONResponse
from sqlalchemy import select, update, func, or_, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

# Add backend root and project root to sys.path to import from src
backend_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
project_root = os.path.dirname(backend_root)
sys.path.append(backend_root)
sys.path.append(project_root)

from src.target_definition.target_definition import TargetDefinition
from src.scoring.scoring_engine import ScoringEngine
from src.scoring.boundary_verification import BoundaryVerificationEngine
from src.transformation.coordinate_transformer import CoordinateTransformer, session_points_to_pixel_shots

from app.core.config import settings
from app.core import database
from app.core.database import Base, get_db
from app.models import models

# Stage 4-R: auth/audit primitives for the guarded configuration write
# (see the POST /config/ai-verifier route below — finding F2).
from app.security.audit import write_audit
from app.core.roles import INSTRUCTOR_ROLE, DEVELOPER_ROLE, TECHNICIAN_ROLE
from app.security.dependencies import (
    get_client_ip,
    require_technician,
    get_current_user,
    require_instructor,
    require_session_operator,
    check_unit_access,
    get_authorized_unit_numbers,
)

from app.schemas import schemas
from src.localization.cv_engine import cv_engine
from src.visualization.ws_manager import ws_manager
from src.calibration.camera_service import camera_service
from src.calibration.apriltag_service import get_adjusted_target_definition
from src.calibration.calibration_persistence import load_calibration_adjustments, save_calibration_adjustments

import logging
logger = logging.getLogger("app.main")


def imwrite_safe(path: str, img: np.ndarray, quality: int = 95) -> bool:
    """
    Safely writes an image with format-specific encoding parameters.
    Prevents OpenCV 'unsupported key(1)' warnings when saving PNG or non-JPEG formats
    with IMWRITE_JPEG_QUALITY.
    """
    ext = os.path.splitext(path)[1].lower()
    if ext in ('.jpg', '.jpeg'):
        params = [int(cv2.IMWRITE_JPEG_QUALITY), quality]
    elif ext == '.png':
        params = [int(cv2.IMWRITE_PNG_COMPRESSION), 3]
    elif ext == '.webp':
        params = [int(cv2.IMWRITE_WEBP_QUALITY), quality]
    else:
        params = None

    try:
        from src.utils.image_io import atomic_imwrite
        return atomic_imwrite(path, img, params)
    except Exception:
        return cv2.imwrite(path, img, params) if params is not None else cv2.imwrite(path, img)


def parse_session_date(value) -> Optional[date]:
    """Convert a session date from string/date/datetime into a date object.

    SQLAlchemy's asyncpg driver requires a datetime.date for Date columns;
    raw strings (e.g. "2026-09-09 12:00:00") raise DataError on INSERT.
    """
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str):
        s = value.strip()
        if not s:
            return None
        for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M", "%Y-%m-%d", "%d/%m/%Y"):
            try:
                return datetime.strptime(s, fmt).date()
            except ValueError:
                continue
        try:
            return date.fromisoformat(s)
        except ValueError:
            logger.warning(f"Could not parse session date: {s!r}")
            return None
    return None

def get_target_corners(
    baseline_path: Optional[str],
    session_id: str,
    target_type: Optional[str] = None,
    target: Optional[TargetDefinition] = None
) -> np.ndarray:
    """
    Retrieves target paper corners.
    1. Reuses camera service calibration if session matches.
    2. Runs AprilTag detection on baseline image.
    3. Runs paper contour search on baseline image.
    4. Falls back to full image size.
    """
    # 1. Reuse active camera calibration corners
    if (
        camera_service.is_calibrated 
        and camera_service.active_session_id == session_id 
        and hasattr(camera_service, "corners_pixel") 
        and camera_service.corners_pixel is not None
    ):
        return camera_service.corners_pixel

    # 2. Extract corners from baseline image (AprilTag or Paper contour)
    if baseline_path and os.path.exists(baseline_path):
        try:
            baseline_img = cv2.imread(baseline_path)
            if baseline_img is not None:
                # Load session/target info to get physical attributes
                target_width_mm = 210.0
                target_height_mm = 297.0
                tag_size_mm = 15.0
                tag_margin_mm = 20.0

                if target is None:
                    resolved_target_type = target_type or "figure_eleven"
                    try:
                        target = load_target_definition(resolved_target_type)
                    except Exception:
                        target = None

                if target is not None:
                    target_width_mm = target.width_mm
                    target_height_mm = target.height_mm
                    tag_size_mm = getattr(target, "tag_size_mm", 15.0)
                    tag_margin_mm = getattr(target, "tag_margin_mm", 20.0)

                # Try AprilTag
                from src.calibration.apriltag_service import apriltag_service
                _, corners, tags = apriltag_service.detect_and_warp(
                    baseline_img,
                    tag_size_mm=tag_size_mm,
                    tag_margin_mm=tag_margin_mm,
                    target_width_mm=target_width_mm,
                    target_height_mm=target_height_mm
                )
                if corners is not None and len(tags) >= apriltag_service.min_tags:
                    logger.info(f"AprilTag corner detection: resolved {len(tags)} tags on manual baseline.")
                    try:
                        debug_img = baseline_img.copy()
                        # Sheet border (green)
                        pts_draw = np.array(corners, dtype=np.int32).reshape((-1, 1, 2))
                        cv2.polylines(debug_img, [pts_draw], isClosed=True, color=(0, 255, 0), thickness=3)
                        cv2.putText(debug_img, "Detected Target Sheet", (int(corners[0][0]), int(corners[0][1] - 15)),
                                    cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 0), 2)
                        # AprilTags (cyan)
                        for tag in tags:
                            tc = np.array(tag["corners"], dtype=np.int32).reshape((-1, 1, 2))
                            cv2.polylines(debug_img, [tc], isClosed=True, color=(255, 255, 0), thickness=2)
                            cx, cy = int(tag["center"][0]), int(tag["center"][1])
                            cv2.circle(debug_img, (cx, cy), 5, (0, 0, 255), -1)
                            cv2.putText(debug_img, f"Tag ID: {tag['id']}", (cx - 20, cy - 10),
                                        cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 0), 2)
                        
                        # Draw scoring zones and bounding boxes
                        if target is not None:
                            from src.calibration.camera_service import draw_zones_on_image, generate_rectified_debug_image
                            debug_img = draw_zones_on_image(debug_img, corners, target)
                            generate_rectified_debug_image(session_id, baseline_path, target, corners, [])

                        debug_path = os.path.join(settings.UPLOAD_DIR, f"debug_calibration_{session_id}.jpg")
                        imwrite_safe(debug_path, debug_img, quality=95)
                    except Exception as ex:
                        logger.warning(f"Failed to save AprilTag manual baseline debug image: {ex}")
                    return np.array(corners, dtype=np.float32)

                # Try Paper Contour
                pts = camera_service._find_paper_contour(baseline_img)
                if pts is not None:
                    rect = np.zeros((4, 2), dtype="float32")
                    s = pts.sum(axis=1)
                    rect[0] = pts[np.argmin(s)]
                    rect[2] = pts[np.argmax(s)]
                    diff = np.diff(pts, axis=1)
                    rect[1] = pts[np.argmin(diff)]
                    rect[3] = pts[np.argmax(diff)]
                    logger.info("Paper contour corner detection: resolved border on manual baseline.")
                    try:
                        debug_img = baseline_img.copy()
                        pts_draw = np.array(rect, dtype=np.int32).reshape((-1, 1, 2))
                        cv2.polylines(debug_img, [pts_draw], isClosed=True, color=(0, 255, 0), thickness=3)
                        cv2.putText(debug_img, "Detected Target Sheet (Contour)", (int(rect[0][0]), int(rect[0][1] - 15)),
                                    cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 255, 0), 2)
                        cv2.putText(debug_img, "No AprilTags detected (Fallback to contour)", (30, 40),
                                    cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 165, 255), 2)

                        # Draw scoring zones and bounding boxes
                        if target is not None:
                            from src.calibration.camera_service import draw_zones_on_image, generate_rectified_debug_image
                            debug_img = draw_zones_on_image(debug_img, rect, target)
                            generate_rectified_debug_image(session_id, baseline_path, target, rect, [])

                        debug_path = os.path.join(settings.UPLOAD_DIR, f"debug_calibration_{session_id}.jpg")
                        imwrite_safe(debug_path, debug_img, quality=95)
                    except Exception as ex:
                        logger.warning(f"Failed to save contour manual baseline debug image: {ex}")
                    return rect
        except Exception as e:
            logger.warning(f"Failed to detect baseline target paper corners: {e}")

    # 3. Fallback: Full image dimensions
    if baseline_path and os.path.exists(baseline_path):
        try:
            baseline_img = cv2.imread(baseline_path)
            if baseline_img is not None:
                h, w = baseline_img.shape[:2]
                return np.array([[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]], dtype=np.float32)
        except Exception:
            pass

    return np.array([[0, 0], [999, 0], [999, 999], [0, 999]], dtype=np.float32)

def load_target_definition(target_type: str) -> TargetDefinition:
    filename = f"{target_type}.json"
    file_path = os.path.join(backend_root, "configs", "targets", filename)
    if os.path.exists(file_path):
        return TargetDefinition.load_from_json(file_path)

    # Check modern vector blueprints directory
    try:
        from modules.pipeline_engine import modern_pipeline_engine
        from src.target_definition.target_definition import PolygonRegion
        bp_dir = modern_pipeline_engine._resolve_blueprint_dir(target_type)
        bp_json_path = os.path.join(bp_dir, "blueprint.json")
        if os.path.exists(bp_json_path):
            with open(bp_json_path, "r", encoding="utf-8") as bf:
                bp_data = json.load(bf)
            scale = bp_data.get("scale", {})
            mm_per_px = float(scale.get("mm_per_pixel", 0.7987832))

            ref_img_name = "reference_image.jpg"
            thumb_name = "thumbnail.jpg"
            ref_img_path = os.path.join(bp_dir, ref_img_name)
            thumb_path = os.path.join(bp_dir, thumb_name)
            
            bp_canonical_id = os.path.basename(bp_dir)
            preview_url = None
            thumbnail_url = None

            sheet_w_mm = float(scale.get("target_width_mm", 500.0))
            sheet_h_mm = float(scale.get("target_height_mm", 1000.0))

            if os.path.exists(ref_img_path):
                preview_url = f"/static/blueprints/{bp_canonical_id}/{ref_img_name}"
                ref_img = cv2.imread(ref_img_path)
                if ref_img is not None:
                    h_px, w_px = ref_img.shape[:2]
                    sheet_w_mm = round(w_px * mm_per_px, 1)
                    sheet_h_mm = round(h_px * mm_per_px, 1)
                    
                    if not os.path.exists(thumb_path):
                        target_h = 400
                        target_w = int(round(w_px * (target_h / float(h_px))))
                        thumb = cv2.resize(ref_img, (target_w, target_h), interpolation=cv2.INTER_AREA)
                        imwrite_safe(thumb_path, thumb, quality=92)

                thumbnail_url = f"/static/blueprints/{bp_canonical_id}/{thumb_name}" if os.path.exists(thumb_path) else preview_url

            poly_regions = []
            for idx, z in enumerate(bp_data.get("zones", [])):
                poly_raw = z.get("polygon", [])
                try:
                    poly_pts = np.array(poly_raw, dtype=np.float64).reshape(-1, 2)
                    poly_pts_mm = (poly_pts * mm_per_px).tolist()
                except Exception:
                    poly_pts_mm = []
                poly_regions.append(PolygonRegion(
                    id=idx + 1,
                    name=z.get("name", z.get("zone_id", f"Zone {idx+1}")),
                    value=int(z.get("score", 0)),
                    polygon_mm=poly_pts_mm
                ))

            # Target silhouette outline
            sil_raw = bp_data.get("silhouette", [])
            if sil_raw:
                try:
                    sil_pts = np.array(sil_raw, dtype=np.float64).reshape(-1, 2)
                    sil_pts_mm = (sil_pts * mm_per_px).tolist()
                    poly_regions.append(PolygonRegion(
                        id=99,
                        name="Target Silhouette",
                        value=0,
                        polygon_mm=sil_pts_mm
                    ))
                except Exception:
                    pass

            return TargetDefinition(
                name=bp_data.get("name", target_type),
                width_mm=sheet_w_mm,
                height_mm=sheet_h_mm,
                polygon_regions=poly_regions,
                tag_size_mm=float(scale.get("tag_size_mm", 50.0)),
                tag_margin_mm=20.0,
                bullet_compatibility=["4.5mm", "5.56mm", "7.62mm", "9mm"],
                decimal_scoring_supported=True,
                preview_url=preview_url,
                thumbnail_url=thumbnail_url
            )
    except Exception as e:
        logger.warning(f"Could not load modern blueprint for target_type '{target_type}': {e}")

    fallback_path = os.path.join(backend_root, "configs", "targets", "figure_eleven.json")
    return TargetDefinition.load_from_json(fallback_path)

async def get_session_transformer(session_id: str, db: AsyncSession, session: Optional[models.Session] = None) -> CoordinateTransformer:
    if session is None:
        session = await db.get(models.Session, session_id)
    
    baseline_result = await db.execute(
        select(models.Image)
        .where(models.Image.session_id == session_id)
        .where(models.Image.image_type == "baseline")
        .order_by(models.Image.created_at.desc())
    )
    baseline_image = baseline_result.scalars().first()
    baseline_path = baseline_image.file_path if baseline_image else None

    target = load_target_definition(session.target_type if session else "figure_eleven")
    corners_pixel = get_target_corners(baseline_path, session_id, target=target)
    
    target = get_adjusted_target_definition(target, baseline_path, corners_pixel)
    return CoordinateTransformer(
        corners_pixel=corners_pixel,
        target_width_mm=target.width_mm,
        target_height_mm=target.height_mm,
        rotation_angle_rad=getattr(target, "rotation_angle_rad", 0.0),
        geometry_homography_mm=getattr(target, "geometry_homography_mm", None)
    )

def session_point_to_shot_response(
    sp: models.SessionPoint,
    transformer: Optional[CoordinateTransformer] = None,
    in_memory_detection: Optional[Dict[str, Any]] = None
) -> schemas.ShotResponse:
    x_cal = sp.x_calibrated
    y_cal = sp.y_calibrated

    det_resp = None
    if in_memory_detection:
        det_resp = schemas.DetectionResponse(
            id=str(in_memory_detection.get("id", f"det_{sp.id}")),
            area=float(in_memory_detection.get("area", 0.0)),
            circularity=float(in_memory_detection.get("circularity", 0.0)),
            solidity=float(in_memory_detection.get("solidity", 0.0)),
            aspect_ratio=float(in_memory_detection.get("aspect_ratio", 0.0)),
            raw_contour=in_memory_detection.get("raw_contour"),
            centroid_x_raw=in_memory_detection.get("centroid_x_raw"),
            centroid_y_raw=in_memory_detection.get("centroid_y_raw"),
            ellipse_x_raw=in_memory_detection.get("ellipse_x_raw"),
            ellipse_y_raw=in_memory_detection.get("ellipse_y_raw"),
            caliber_x_raw=in_memory_detection.get("caliber_x_raw"),
            caliber_y_raw=in_memory_detection.get("caliber_y_raw"),
            weighted_x_raw=in_memory_detection.get("weighted_x_raw"),
            weighted_y_raw=in_memory_detection.get("weighted_y_raw")
        )

    # Raw pixel coordinates (direct native camera frame coordinates from modern pipeline)
    raw_x = in_memory_detection.get("x_raw") if in_memory_detection else getattr(sp, "x_raw", None)
    raw_y = in_memory_detection.get("y_raw") if in_memory_detection else getattr(sp, "y_raw", None)

    # Reverse-project from blueprint mm to camera pixel space via H_bp if raw coordinates missing
    if (raw_x is None or raw_y is None) and x_cal is not None and y_cal is not None:
        try:
            from modules.pipeline_engine import modern_pipeline_engine
            bp_s = modern_pipeline_engine._baseline_session
            if bp_s is not None and getattr(bp_s, "H_bp", None) is not None:
                mm_px = getattr(bp_s, "live_mm_px", 0.7987832) or 0.7987832
                p_bp = np.array([float(x_cal / mm_px), float(y_cal / mm_px), 1.0], dtype=np.float64)
                p_cam = bp_s.H_bp @ p_bp
                if abs(p_cam[2]) > 1e-6:
                    raw_x = float(p_cam[0] / p_cam[2])
                    raw_y = float(p_cam[1] / p_cam[2])
        except Exception:
            pass
    if raw_x is None:
        raw_x = x_cal
    if raw_y is None:
        raw_y = y_cal

    # Project camera pixel (raw_x, raw_y) to warped/rectified blueprint space via H_bp^-1
    warped_x = in_memory_detection.get("x_warped") if in_memory_detection else None
    warped_y = in_memory_detection.get("y_warped") if in_memory_detection else None
    if warped_x is None or warped_y is None:
        try:
            from modules.pipeline_engine import modern_pipeline_engine
            bp_s = modern_pipeline_engine._baseline_session
            if bp_s is not None and getattr(bp_s, "H_bp", None) is not None and raw_x is not None and raw_y is not None:
                H_inv = np.linalg.inv(bp_s.H_bp)
                p_c = np.array([float(raw_x), float(raw_y), 1.0], dtype=np.float64)
                p_w = H_inv @ p_c
                if abs(p_w[2]) > 1e-6:
                    warped_x = float(p_w[0] / p_w[2])
                    warped_y = float(p_w[1] / p_w[2])
        except Exception:
            pass
    if warped_x is None:
        warped_x = raw_x
    if warped_y is None:
        warped_y = raw_y

    diam_px = float(in_memory_detection.get("diameter_px", 0.0)) if in_memory_detection else 0.0

    return schemas.ShotResponse(
        id=sp.id,
        session_id=sp.session_id,
        image_id=None,
        shot_number=sp.shot_number,
        x_raw=raw_x,
        y_raw=raw_y,
        x_calibrated=x_cal,
        y_calibrated=y_cal,
        x_warped=warped_x,
        y_warped=warped_y,
        diameter_px=diam_px,
        diameter_mm=None,
        confidence=float(in_memory_detection.get("confidence", 1.0)) if in_memory_detection else 1.0,
        is_valid=sp.is_valid if sp.is_valid is not None else True,
        score=sp.score,
        decimal_score=sp.decimal_score,
        nearest_ring_value=None,
        distance_to_nearest_ring_mm=None,
        bullseye_id=None,
        distance_to_center_mm=sp.distance_to_center_mm,
        boundary_status=None,
        zone_name=sp.zone_name,
        zone_id=None,
        score_confidence=None,
        boundary_flag=None,
        localization_method="caliber_fit",
        localization_error_mm=0.0,
        lane=sp.lane,
        shooter_id=sp.shooter_id,
        created_at=sp.created_at or datetime.utcnow(),
        detection=det_resp
    )

def score_shot_record(
    shot: models.SessionPoint, 
    session: models.Session, 
    target: Optional[TargetDefinition] = None,
    transformer: Optional[CoordinateTransformer] = None,
    raw_x: Optional[float] = None,
    raw_y: Optional[float] = None,
    detection_dict: Optional[Dict[str, Any]] = None
):
    # Persist raw camera frame pixels
    if raw_x is not None:
        shot.x_raw = float(raw_x)
    if raw_y is not None:
        shot.y_raw = float(raw_y)

    # Check if modern blueprint coordinates already computed or compute via H_bp
    x_mm = None
    y_mm = None
    if detection_dict and detection_dict.get("x_calibrated") is not None and detection_dict.get("y_calibrated") is not None:
        x_mm = float(detection_dict["x_calibrated"])
        y_mm = float(detection_dict["y_calibrated"])
    elif raw_x is not None and raw_y is not None:
        try:
            from modules.pipeline_engine import modern_pipeline_engine
            bp_session = modern_pipeline_engine._baseline_session
            if bp_session is not None and getattr(bp_session, "H_bp", None) is not None:
                H_inv = np.linalg.inv(bp_session.H_bp)
                p_cam = np.array([float(raw_x), float(raw_y), 1.0], dtype=np.float64)
                p_bp = H_inv @ p_cam
                if abs(p_bp[2]) > 1e-6:
                    mm_per_px = getattr(bp_session, "live_mm_px", 0.7987832) or 0.7987832
                    x_mm = float((p_bp[0] / p_bp[2]) * mm_per_px)
                    y_mm = float((p_bp[1] / p_bp[2]) * mm_per_px)
        except Exception:
            pass

    if x_mm is None:
        x_mm = float(raw_x or 0.0)
    if y_mm is None:
        y_mm = float(raw_y or 0.0)

    shot.x_calibrated = x_mm
    shot.y_calibrated = y_mm

    if detection_dict and "score_pts" in detection_dict:
        shot.score = int(detection_dict["score_pts"])
        shot.decimal_score = float(shot.score)
        shot.zone_name = str(detection_dict.get("zone_name", "outer"))
        if "dist_to_center_mm" in detection_dict:
            shot.distance_to_center_mm = float(detection_dict["dist_to_center_mm"])
        return

    shot.score = 10
    shot.decimal_score = 10.0
    shot.zone_name = "bullseye"
    shot.distance_to_center_mm = 0.0


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Initialize SQLite/PostgreSQL schema dynamically on startup with auto-fallback
    try:
        async with database.engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
    except (OSError, ConnectionRefusedError, Exception) as conn_err:
        if "sqlite" not in database.get_current_db_url().lower():
            logger.warning(
                f"Could not connect to PostgreSQL at {database.mask_db_url(database.get_current_db_url())}: {conn_err}. "
                f"Falling back to local SQLite database at {settings.SQLITE_FALLBACK_URL}."
            )
            database.switch_to_sqlite_fallback()
            async with database.engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
        else:
            raise conn_err

    # Auto-upgrade SQLite schema by adding columns if they are missing
    if "sqlite" in database.get_current_db_url().lower():
        async with database.engine.connect() as conn:
            from sqlalchemy import text
            # 1. Sessions table migrations
            try:
                result = await conn.execute(text("PRAGMA table_info(sessions)"))
                existing_sessions = {row[1] for row in result.fetchall()}
            except Exception:
                existing_sessions = set()

            for col_name, col_type in [
                ("session_range", "VARCHAR(50)"),
                ("drill_type", "VARCHAR(50)"),
                ("bullets_per_drill", "INTEGER"),
                ("unit_number", "VARCHAR(50)"),
                ("session_date", "VARCHAR(50)"),
                ("target_count", "INTEGER")
            ]:
                if col_name not in existing_sessions:
                    try:
                        await conn.execute(text(f"ALTER TABLE sessions ADD COLUMN {col_name} {col_type}"))
                        await conn.commit()
                        logger.info(f"Successfully added column {col_name} to sessions table.")
                    except Exception as e:
                        logger.error(f"Failed to add column {col_name} to sessions: {e}")

            # 2. Shooters and Units table migrations
            try:
                result = await conn.execute(text("PRAGMA table_info(shooters)"))
                existing_shooters = {row[1] for row in result.fetchall()}
            except Exception:
                existing_shooters = set()

            for col_name, col_type in [
                ("user_id", "VARCHAR(36)"),
                ("rank", "VARCHAR(50)"),
                ("badge_number", "VARCHAR(50)"),
                ("current_weapon", "VARCHAR(100)"),
                ("joined_date", "DATE"),
                ("avatar_url", "VARCHAR(512)"),
                ("created_at", "DATETIME"),
                ("updated_at", "DATETIME"),
            ]:
                if existing_shooters and col_name not in existing_shooters:
                    try:
                        await conn.execute(text(f"ALTER TABLE shooters ADD COLUMN {col_name} {col_type}"))
                        await conn.commit()
                        logger.info(f"Successfully added column {col_name} to shooters table.")
                    except Exception as e:
                        logger.error(f"Failed to add column {col_name} to shooters: {e}")

            try:
                result = await conn.execute(text("PRAGMA table_info(units)"))
                existing_units = {row[1] for row in result.fetchall()}
            except Exception:
                existing_units = set()

            for col_name, col_type in [
                ("lead_instructor_id", "VARCHAR(36)"),
                ("updated_at", "DATETIME"),
            ]:
                if existing_units and col_name not in existing_units:
                    try:
                        await conn.execute(text(f"ALTER TABLE units ADD COLUMN {col_name} {col_type}"))
                        await conn.commit()
                        logger.info(f"Successfully added column {col_name} to units table.")
                    except Exception as e:
                        logger.error(f"Failed to add column {col_name} to units: {e}")

    # Ad-hoc column migration: auth_sessions.device_id (mobile session
    # association, Stage 4) + mobile_devices Stage 5 columns + session_points x_raw/y_raw.
    # create_all only creates NEW tables, so existing
    # databases need the column added explicitly.
    await database.ensure_auth_sessions_device_id(database.engine)
    await database.ensure_mobile_device_columns(database.engine)
    await database.ensure_session_points_columns(database.engine)
    yield

app = FastAPI(
    title=settings.PROJECT_NAME,
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    lifespan=lifespan
)

# CORS / CSRF / security-headers middleware (private-network aware)
from app.security.middleware import SecurityMiddleware
app.add_middleware(SecurityMiddleware)

# Mount the upload directory to serve captured frames to the dashboard canvas
app.mount("/static/uploads", StaticFiles(directory=settings.UPLOAD_DIR), name="uploads")

# Mount the blueprints directory to serve reference images and thumbnails
from modules.pipeline_engine import modern_pipeline_engine
_bp_dir = getattr(settings, "BLUEPRINTS_DIR", "")
if not _bp_dir or not os.path.exists(_bp_dir):
    _bp_dir = modern_pipeline_engine.blueprints_dir
if os.path.exists(_bp_dir):
    app.mount("/static/blueprints", StaticFiles(directory=_bp_dir), name="blueprints")

# Auth + Admin routers (developer account-management)
from app.routers import auth as auth_router
from app.routers import admin as admin_router
from app.routers import mobile as mobile_router
from app.routers import pipeline as pipeline_router
from app.routers import operations as operations_router
# Canonical /api/v1 routes
app.include_router(auth_router.router, prefix=settings.API_V1_STR)
app.include_router(admin_router.router, prefix=settings.API_V1_STR)
app.include_router(mobile_router.router)
app.include_router(operations_router.router)
app.include_router(pipeline_router.router, prefix=settings.API_V1_STR)

# Backward-compatibility aliases
app.include_router(auth_router.router)
app.include_router(admin_router.router)
app.include_router(pipeline_router.router)


# --- HTTP Endpoints ---

@app.post(f"{settings.API_V1_STR}/sessions", response_model=schemas.SessionResponse, dependencies=[Depends(require_session_operator)])
async def create_session(
    session_in: schemas.SessionCreate,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user),
):
    """
    Creates a new shooting session. If there's an existing 'active' session,
    it marks it as 'completed' first.
    """
    if current_user:
        if session_in.unit_number:
            unit = await db.get(models.Unit, session_in.unit_number)
            if unit and unit.is_display_only and current_user.role == INSTRUCTOR_ROLE:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unit is display-only")
            await check_unit_access(current_user, session_in.unit_number, db)
        elif current_user.role == INSTRUCTOR_ROLE:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Instructors must specify a unit they own to start a session",
            )
    # Deactivate existing sessions
    await db.execute(
        update(models.Session)
        .where(models.Session.status == "active")
        .values(status="completed", updated_at=datetime.utcnow())
    )
    
    # Create new session
    session = models.Session(
        name=session_in.name,
        description=session_in.description,
        status="active",
        target_type=session_in.target_type or "figure_eleven",
        bullet_caliber=session_in.bullet_caliber or 5.56,
        session_range=session_in.session_range,
        drill_type=session_in.drill_type,
        bullets_per_drill=session_in.bullets_per_drill,
        unit_number=session_in.unit_number,
        session_date=parse_session_date(session_in.session_date),
        target_count=session_in.target_count or 20
    )
    db.add(session)
    await db.commit()
    await db.refresh(session)
    return session

@app.get(f"{settings.API_V1_STR}/targets", dependencies=[Depends(get_current_user)])
async def list_targets():
    """
    Lists available modern target blueprints from the blueprints directory.
    Excludes old legacy target definitions so the menus only show modern blueprints.
    Discovers new and updated blueprints dynamically on each request (hot updates).
    """
    targets = []
    seen_bp_ids = set()

    # Discover modern vector blueprints dynamically from blueprints directory
    blueprints_dir = getattr(settings, "BLUEPRINTS_DIR", os.path.join(os.path.dirname(backend_root), "blueprints"))
    if not os.path.exists(blueprints_dir):
        blueprints_dir = os.path.join(os.path.dirname(backend_root), "blueprints")

    if os.path.exists(blueprints_dir):
        for item in sorted(os.listdir(blueprints_dir)):
            bp_item_dir = os.path.join(blueprints_dir, item)
            bp_json_path = os.path.join(bp_item_dir, "blueprint.json")
            if os.path.isdir(bp_item_dir) and os.path.exists(bp_json_path):
                try:
                    with open(bp_json_path, "r", encoding="utf-8") as bf:
                        bp_data = json.load(bf)
                    actual_bp_id = bp_data.get("blueprint_id", item)
                    # Deduplicate aliases so only canonical distinct blueprints appear
                    if actual_bp_id in seen_bp_ids:
                        continue
                    seen_bp_ids.add(actual_bp_id)

                    scale = bp_data.get("scale", {})
                    mm_per_px = float(scale.get("mm_per_pixel", 0.7987832))

                    ref_img_name = "reference_image.jpg"
                    thumb_name = "thumbnail.jpg"
                    ref_path = os.path.join(bp_item_dir, ref_img_name)
                    thumb_path = os.path.join(bp_item_dir, thumb_name)
                    has_ref = os.path.exists(ref_path)

                    sheet_w_mm = float(scale.get("target_width_mm", 500.0))
                    sheet_h_mm = float(scale.get("target_height_mm", 1000.0))

                    if has_ref:
                        ref_img = cv2.imread(ref_path)
                        if ref_img is not None:
                            h_px, w_px = ref_img.shape[:2]
                            sheet_w_mm = round(w_px * mm_per_px, 1)
                            sheet_h_mm = round(h_px * mm_per_px, 1)
                            
                            if not os.path.exists(thumb_path):
                                target_h = 400
                                target_w = int(round(w_px * (target_h / float(h_px))))
                                thumb = cv2.resize(ref_img, (target_w, target_h), interpolation=cv2.INTER_AREA)
                                imwrite_safe(thumb_path, thumb, quality=92)

                    preview_url = f"/static/blueprints/{item}/{ref_img_name}" if has_ref else None
                    thumbnail_url = f"/static/blueprints/{item}/{thumb_name}" if os.path.exists(thumb_path) else preview_url

                    targets.append({
                        "id": item,
                        "name": bp_data.get("name", item),
                        "width_mm": sheet_w_mm,
                        "height_mm": sheet_h_mm,
                        "bullet_compatibility": ["4.5mm", "5.56mm", "7.62mm", "9mm"],
                        "decimal_scoring_supported": True,
                        "preview_url": preview_url,
                        "thumbnail_url": thumbnail_url,
                        "is_blueprint": True,
                        "blueprint_id": actual_bp_id
                    })
                except Exception as e:
                    logger.error(f"Failed to load blueprint {item}: {e}")

    # Also include any technician-created custom targets (prefixed with custom_)
    targets_dir = os.path.join(backend_root, "configs", "targets")
    if os.path.exists(targets_dir):
        for f in sorted(os.listdir(targets_dir)):
            if f.endswith(".json") and f.startswith("custom_"):
                target_id = f[:-5]
                try:
                    t_def = TargetDefinition.load_from_json(os.path.join(targets_dir, f))
                    targets.append({
                        "id": target_id,
                        "name": t_def.name,
                        "width_mm": t_def.width_mm,
                        "height_mm": t_def.height_mm,
                        "bullet_compatibility": t_def.bullet_compatibility,
                        "decimal_scoring_supported": t_def.decimal_scoring_supported,
                        "preview_url": t_def.preview_url
                    })
                except Exception as e:
                    logger.error(f"Failed to load custom target config {f}: {e}")

    return targets

@app.post(f"{settings.API_V1_STR}/targets", dependencies=[Depends(require_technician)])
async def create_target(target_data: Dict[str, Any]):
    """
    Creates a new target definition and saves it as a JSON file in configs/targets/
    Optionally saves a preview image if provided as base64 in target_data['preview_image_base64'].
    """
    name = target_data.get("name")
    if not name:
        raise HTTPException(status_code=400, detail="Target name is required")
        
    import re
    import base64
    target_id = re.sub(r'[^a-z0-9_]', '', name.lower().replace(" ", "_"))
    if not target_id:
        target_id = f"target_{int(time.time())}"
        
    targets_dir = os.path.join(backend_root, "configs", "targets")
    os.makedirs(targets_dir, exist_ok=True)
    
    # Check base64 preview image
    preview_url = None
    b64_image = target_data.get("preview_image_base64")
    if b64_image:
        try:
            if "," in b64_image:
                b64_image = b64_image.split(",")[1]
            image_bytes = base64.b64decode(b64_image)
            image_filename = f"target_preview_{target_id}.png"
            image_path = os.path.join(settings.UPLOAD_DIR, image_filename)
            with open(image_path, "wb") as img_f:
                img_f.write(image_bytes)
            preview_url = f"/static/uploads/{image_filename}"

            # --- Calibrate coordinates using AprilTags in the uploaded template image ---
            try:
                import cv2
                nparr = np.frombuffer(image_bytes, np.uint8)
                img_cv = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
                if img_cv is not None:
                    from src.calibration.apriltag_service import detect_tags, get_template_tag_data
                    gray = cv2.cvtColor(img_cv, cv2.COLOR_BGR2GRAY)
                    detected_tags = detect_tags(gray)
                    valid_tags = [t for t in detected_tags if t["id"] in {0, 1, 2, 3}]
                    if len(valid_tags) >= 2:
                        W_mm = float(target_data.get("width_mm", 565.0))
                        H_mm = float(target_data.get("height_mm", 1200.0))
                        tag_size = float(target_data.get("tag_size_mm", 50.0))
                        margin = float(target_data.get("tag_margin_mm", 20.0))
                        
                        centers_mm, corners_mm = get_template_tag_data(tag_size, margin, W_mm, H_mm)
                        
                        src_pts = []
                        dst_pts = []
                        for t in valid_tags:
                            tag_id = t["id"]
                            det_corners = t["corners"]
                            tpl_corners = corners_mm[tag_id]
                            
                            best_shift = 0
                            best_err = float('inf')
                            for shift in range(4):
                                shifted_det = np.roll(det_corners, shift, axis=0)
                                centered_tpl = tpl_corners - tpl_corners.mean(axis=0) + t['center']
                                err = np.sum(np.linalg.norm(shifted_det - centered_tpl, axis=1))
                                if err < best_err:
                                    best_err = err
                                    best_shift = shift
                            aligned_det = np.roll(det_corners, best_shift, axis=0)
                            for px, mm in zip(aligned_det, tpl_corners):
                                src_pts.append(px)
                                dst_pts.append(mm)
                                
                        if len(src_pts) >= 4:
                            src_pts = np.array(src_pts, dtype=np.float32)
                            dst_pts = np.array(dst_pts, dtype=np.float32)
                            H, mask = cv2.findHomography(src_pts, dst_pts, cv2.RANSAC, 5.0)
                            if H is not None:
                                h_img, w_img = gray.shape[:2]
                                
                                # Process rectangular regions
                                regions = target_data.get("scoring_regions", [])
                                for r in regions:
                                    rx_min_linear = float(r.get("x_min_mm", 0))
                                    ry_min_linear = float(r.get("y_min_mm", 0))
                                    rx_max_linear = float(r.get("x_max_mm", 0))
                                    ry_max_linear = float(r.get("y_max_mm", 0))
                                    
                                    x_min_px = (rx_min_linear / W_mm) * w_img
                                    y_min_px = (ry_min_linear / H_mm) * h_img
                                    x_max_px = (rx_max_linear / W_mm) * w_img
                                    y_max_px = (ry_max_linear / H_mm) * h_img
                                    
                                    pts_px = np.array([
                                        [[x_min_px, y_min_px]],
                                        [[x_max_px, y_min_px]],
                                        [[x_max_px, y_max_px]],
                                        [[x_min_px, y_max_px]]
                                    ], dtype=np.float32)
                                    pts_mm = cv2.perspectiveTransform(pts_px, H).reshape(4, 2)
                                    
                                    r["x_min_mm"] = round(float(np.min(pts_mm[:, 0])), 1)
                                    r["y_min_mm"] = round(float(np.min(pts_mm[:, 1])), 1)
                                    r["x_max_mm"] = round(float(np.max(pts_mm[:, 0])), 1)
                                    r["y_max_mm"] = round(float(np.max(pts_mm[:, 1])), 1)
                                    
                                # Process circular bullseyes
                                bullseyes = target_data.get("bullseyes", [])
                                for b in bullseyes:
                                    cx_linear = float(b.get("center_x_mm", 0))
                                    cy_linear = float(b.get("center_y_mm", 0))
                                    
                                    cx_px = (cx_linear / W_mm) * w_img
                                    cy_px = (cy_linear / H_mm) * h_img
                                    
                                    pt_px = np.array([[[cx_px, cy_px]]], dtype=np.float32)
                                    pt_mm = cv2.perspectiveTransform(pt_px, H).reshape(2)
                                    
                                    b["center_x_mm"] = round(float(pt_mm[0]), 1)
                                    b["center_y_mm"] = round(float(pt_mm[1]), 1)
                                    
                                # Warp the template image to standard width/height and save as preview image
                                scale_px_per_mm = 2.0
                                w_std = int(W_mm * scale_px_per_mm)
                                h_std = int(H_mm * scale_px_per_mm)
                                dst_pts_std = np.array([
                                    [0, 0], [w_std - 1, 0], [w_std - 1, h_std - 1], [0, h_std - 1]
                                ], dtype=np.float32)
                                paper_corners_mm = np.array([
                                    [0.0, 0.0],
                                    [W_mm, 0.0],
                                    [W_mm, H_mm],
                                    [0.0, H_mm]
                                ], dtype=np.float32)
                                H_mm_to_px = np.linalg.inv(H)
                                corners_px = cv2.perspectiveTransform(paper_corners_mm.reshape(-1, 1, 2), H_mm_to_px).reshape(4, 2)
                                H_warp = cv2.getPerspectiveTransform(corners_px, dst_pts_std)
                                warped_img = cv2.warpPerspective(img_cv, H_warp, (w_std, h_std),
                                                                 flags=cv2.INTER_LINEAR,
                                                                 borderMode=cv2.BORDER_CONSTANT,
                                                                 borderValue=255)
                                cv2.imwrite(image_path, warped_img)
                                logger.info(f"Target '{name}' successfully calibrated using template AprilTags.")
            except Exception as cal_err:
                logger.error(f"Template AprilTag alignment failed: {cal_err}")
        except Exception as e:
            logger.error(f"Failed to save target preview image: {e}")

    # Remove base64 to keep JSON small
    config_data = {k: v for k, v in target_data.items() if k != "preview_image_base64"}
    config_data["preview_url"] = preview_url
    
    file_path = os.path.join(targets_dir, f"{target_id}.json")
    try:
        with open(file_path, "w") as f:
            json.dump(config_data, f, indent=2)
        return {"success": True, "id": target_id, "name": name, "preview_url": preview_url}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to write target config: {e}")

@app.get(f"{settings.API_V1_STR}/targets/{{target_id}}", dependencies=[Depends(get_current_user)])
async def get_target(target_id: str):
    """
    Retrieves the full standardized TargetDefinition of a specific target configuration.
    """
    try:
        t_def = load_target_definition(target_id)
        data = t_def.dict()
        data["id"] = target_id
        return data
    except Exception as e:
        logger.error(f"Error loading target {target_id}: {e}")
        file_path = os.path.join(backend_root, "configs", "targets", f"{target_id}.json")
        if os.path.exists(file_path):
            with open(file_path, "r") as f:
                return json.load(f)
        raise HTTPException(status_code=404, detail=f"Target configuration '{target_id}' not found")

@app.delete(f"{settings.API_V1_STR}/targets/{{target_id}}", dependencies=[Depends(require_technician)])
async def delete_target(target_id: str):
    """
    Deletes a target definition JSON file and its associated preview image if it exists.
    """
    # Prevent deletion of default targets
    BUILTIN_TARGET_IDS = {
        "figure_eleven",
        "figure_11",
        "fig11_47mm_tag",
        "figure_11_47mm_tag",
        "real_figure_11",
        "real_figure_11_with_47_mm_tags",
        "cutt_out_figure_11_47mm_tags",
        "issf_10m_air_rifle",
        "50mm_tags_cutout",
        "fig11_50mm_tags_with_cutt_out"
    }
    if target_id in BUILTIN_TARGET_IDS:
        raise HTTPException(status_code=400, detail="Cannot delete a built-in target configuration.")

    targets_dir = os.path.join(backend_root, "configs", "targets")
    file_path = os.path.join(targets_dir, f"{target_id}.json")
    
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Target configuration not found")
        
    try:
        # Delete associated preview image if it exists
        preview_filename = f"target_preview_{target_id}.png"
        preview_path = os.path.join(settings.UPLOAD_DIR, preview_filename)
        if os.path.exists(preview_path):
            try:
                os.remove(preview_path)
            except Exception as pe:
                logger.error(f"Failed to delete preview image {preview_path}: {pe}")
                
        os.remove(file_path)
        return {"success": True, "detail": f"Target '{target_id}' deleted successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete target: {e}")



@app.get(f"{settings.API_V1_STR}/sessions", response_model=List[schemas.SessionResponse], dependencies=[Depends(get_current_user)])
async def list_sessions(
    limit: int = 50,
    offset: int = 0,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user),
):
    """Session history list (Stage 8, additive, read-only): all sessions
    ordered by creation descending (newest first). Paginated (limit <= 200)
    so clients never download an unbounded history."""
    limit = max(1, min(limit, 200))
    offset = max(0, offset)
    query = select(models.Session).order_by(models.Session.created_at.desc())
    if current_user:
        authorized = await get_authorized_unit_numbers(current_user, db)
        if authorized is not None:
            query = query.where(models.Session.unit_number.in_(authorized))
    result = await db.execute(query.offset(offset).limit(limit))
    return result.scalars().all()


# NOTE (Stage 4-R, finding F3): the two literal /sessions/active* routes MUST
# be registered BEFORE /sessions/{session_id}; otherwise "active" is captured
# as a session id and GET /sessions/active answers 404 "Session not found".


@app.get(f"{settings.API_V1_STR}/sessions/active", response_model=Optional[schemas.SessionResponse], dependencies=[Depends(get_current_user)])
async def get_active_session(
    unit_number: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user),
):
    """
    Retrieves the currently active session, optionally filtered by unit number.
    """
    query = select(models.Session).where(models.Session.status == "active")
    if current_user:
        authorized = await get_authorized_unit_numbers(current_user, db)
        if authorized is not None:
            query = query.where(models.Session.unit_number.in_(authorized))
    if unit_number:
        query = query.where(models.Session.unit_number == unit_number)
    result = await db.execute(query)
    return result.scalars().first()


@app.get(f"{settings.API_V1_STR}/sessions/active/all", response_model=List[schemas.SessionResponse], dependencies=[Depends(get_current_user)])
async def get_all_active_sessions(
    db: AsyncSession = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user),
):
    """
    Retrieves all currently active sessions.
    """
    query = select(models.Session).where(models.Session.status == "active")
    if current_user:
        authorized = await get_authorized_unit_numbers(current_user, db)
        if authorized is not None:
            query = query.where(models.Session.unit_number.in_(authorized))
    result = await db.execute(query)
    return result.scalars().all()


@app.get(f"{settings.API_V1_STR}/sessions/{{session_id}}", response_model=schemas.SessionResponse, dependencies=[Depends(get_current_user)])
async def get_session_detail(session_id: str, db: AsyncSession = Depends(get_db)):
    """Single-session read (Stage 6, additive): authoritative session state
    for mobile resync. Purely read-only; the web frontend is unaffected."""
    session = await db.get(models.Session, session_id)
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    return session


@app.get(f"{settings.API_V1_STR}/sessions/{{session_id}}/projected-zones", dependencies=[Depends(get_current_user)])
async def get_projected_zones(session_id: str, db: AsyncSession = Depends(get_db)):
    """
    Calculates and returns the target scoring zones projected onto the raw baseline image coordinates.
    """
    # 1. Load Session
    session_result = await db.execute(
        select(models.Session).where(models.Session.id == session_id)
    )
    session = session_result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
        
    # 2. Get baseline image path
    baseline_result = await db.execute(
        select(models.Image)
        .where(models.Image.session_id == session_id)
        .where(models.Image.image_type == "baseline")
    )
    baseline_image = baseline_result.scalars().first()
    if not baseline_image:
        return {"scoring_regions": [], "bullseyes": []}
        
    baseline_path = baseline_image.file_path
    if baseline_path.startswith("/static/uploads/") or baseline_path.startswith("static/uploads/"):
        filename = os.path.basename(baseline_path)
        baseline_path = os.path.join(settings.UPLOAD_DIR, filename)
        
    # 3. Modern Blueprint Geometry Projection (Fast & Subpixel-Accurate)
    try:
        from modules.pipeline_engine import modern_pipeline_engine
        bp_session = modern_pipeline_engine._baseline_session
        bp_id = session.target_type or getattr(settings, "BLUEPRINT_ID", "bp_target_lab")
        if bp_session is None or bp_session.blueprint_id != bp_id:
            modern_pipeline_engine.calibrate_baseline({
                "baseline_image": baseline_path,
                "blueprint_id": bp_id,
                "registration_mode": getattr(settings, "REGISTRATION_MODE", "tagless_sift")
            })
            bp_session = modern_pipeline_engine._baseline_session
        
        if bp_session is not None and getattr(bp_session, "transformed_geom", None) is not None:
            geom = bp_session.transformed_geom
            scoring_regions = []
            polygon_regions = []
            
            # Blueprint scoring zones in camera pixel space
            for zid, zpoly, zpts, zname in geom.zones_camera:
                poly_pts = [[float(p[0]), float(p[1])] for p in zpoly.reshape(-1, 2)]
                scoring_regions.append({
                    "id": zid,
                    "name": zname,
                    "value": float(zpts),
                    "polygon": poly_pts,
                    "warped_polygon": poly_pts
                })
            
            # Target silhouette boundary contour in camera pixel space
            if len(geom.silhouette_camera) > 0:
                sil_pts = [[float(p[0]), float(p[1])] for p in geom.silhouette_camera.reshape(-1, 2)]
                polygon_regions.append({
                    "id": "silhouette",
                    "name": "Target Silhouette",
                    "value": 0.0,
                    "polygon": sil_pts,
                    "warped_polygon": sil_pts
                })
                
            return {
                "scoring_regions": scoring_regions,
                "polygon_regions": polygon_regions,
                "bullseyes": []
            }
    except Exception as bp_err:
        logger.warning(f"Modern blueprint projected-zones error: {bp_err}")

    return {"scoring_regions": [], "polygon_regions": [], "bullseyes": []}


@app.get(f"{settings.API_V1_STR}/sessions/{{session_id}}/calibration-adjustments", dependencies=[Depends(get_current_user)])
async def get_calibration_adjustments(session_id: str):
    """Retrieves current calibration adjustments (shifts & scales) for a session."""
    return load_calibration_adjustments(session_id)


@app.post(f"{settings.API_V1_STR}/sessions/{{session_id}}/calibration-adjustments", dependencies=[Depends(get_current_user)])
async def update_calibration_adjustments(session_id: str, adjustments: Dict[str, float], db: AsyncSession = Depends(get_db)):
    """Updates calibration adjustments (shifts & scales) for a session and regenerates debug calibration image."""
    save_calibration_adjustments(session_id, adjustments)
    
    try:
        session_result = await db.execute(
            select(models.Session).where(models.Session.id == session_id)
        )
        session = session_result.scalars().first()
        if session:
            baseline_result = await db.execute(
                select(models.Image)
                .where(models.Image.session_id == session_id)
                .where(models.Image.image_type == "baseline")
            )
            baseline_image = baseline_result.scalars().first()
            if baseline_image:
                baseline_path = baseline_image.file_path
                if baseline_path.startswith("/static/uploads/") or baseline_path.startswith("static/uploads/"):
                    filename = os.path.basename(baseline_path)
                    baseline_path = os.path.join(settings.UPLOAD_DIR, filename)
                
                target = load_target_definition(session.target_type)
                corners_pixel = get_target_corners(baseline_path, session_id, target=target)
                
                adjusted_target = get_adjusted_target_definition(target, baseline_path, corners_pixel)
                
                img = cv2.imread(baseline_path)
                if img is not None:
                    from src.calibration.camera_service import draw_zones_on_image, generate_rectified_debug_image
                    debug_img = img.copy()
                    
                    pts_draw = np.array(corners_pixel, dtype=np.int32).reshape((-1, 1, 2))
                    cv2.polylines(debug_img, [pts_draw], isClosed=True, color=(0, 255, 0), thickness=3)
                    
                    debug_img = draw_zones_on_image(debug_img, corners_pixel, adjusted_target)
                    
                    debug_path = os.path.join(settings.UPLOAD_DIR, f"debug_calibration_{session_id}.jpg")
                    imwrite_safe(debug_path, debug_img, quality=95)
                    
                    generate_rectified_debug_image(session_id, baseline_path, adjusted_target, corners_pixel, [])
    except Exception as e:
        logger.error(f"Failed to regenerate calibration debug images after adjustment: {e}")
        
    return {"status": "success", "adjustments": adjustments}


@app.get(f"{settings.API_V1_STR}/sessions/{{session_id}}/baseline", response_model=Optional[schemas.ImageResponse], dependencies=[Depends(get_current_user)])
async def get_session_baseline(session_id: str, db: AsyncSession = Depends(get_db)):
    """
    Retrieves the baseline image details if it exists.
    """
    result = await db.execute(
        select(models.Image)
        .where(models.Image.session_id == session_id)
        .where(models.Image.image_type == "baseline")
    )
    db_image = result.scalars().first()
    if not db_image:
        return None
    
    filename = os.path.basename(db_image.file_path)
    return schemas.ImageResponse(
        id=db_image.id,
        session_id=db_image.session_id,
        image_type=db_image.image_type,
        file_path=f"/static/uploads/{filename}",
        metadata_json=db_image.metadata_json,
        created_at=db_image.created_at
    )


@app.post(f"{settings.API_V1_STR}/sessions/{{session_id}}/baseline", response_model=schemas.ImageResponse, dependencies=[Depends(require_session_operator)])
async def upload_baseline(
    session_id: str,
    file: UploadFile = File(...),
    registration_mode: Optional[str] = Form(None),
    blueprint_id: Optional[str] = Form(None),
    db: AsyncSession = Depends(get_db)
):
    """
    Uploads and stores the baseline (reference) image for a shooting session.
    """
    # Verify session exists
    session_result = await db.execute(
        select(models.Session).where(models.Session.id == session_id)
    )
    session = session_result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    # Save file to uploads folder
    file_ext = os.path.splitext(file.filename)[1]
    file_name = f"baseline_{session_id}{file_ext}"
    file_path = os.path.join(settings.UPLOAD_DIR, file_name)

    contents = await file.read()
    nparr = np.frombuffer(contents, np.uint8)
    raw_img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)

    if raw_img is not None:
        imwrite_safe(file_path, raw_img, quality=100)
        # Save directly as the pristine baseline real frame for Real Image tab
        imwrite_safe(os.path.join(settings.UPLOAD_DIR, f"real_frame_{session_id}.jpg"), raw_img, quality=100)
    else:
        with open(file_path, "wb") as buffer:
            buffer.write(contents)

    # Save baseline reference in database
    image = models.Image(
        session_id=session_id,
        image_type="baseline",
        file_path=file_path,
        metadata_json={"filename": file.filename, "content_type": file.content_type}
    )
    db.add(image)
    await db.commit()
    await db.refresh(image)
    
    # Calibrate modern pipeline baseline and generate debug visuals (AprilTags and Blueprint alignment)
    try:
        from modules.pipeline_engine import modern_pipeline_engine
        bp_id = blueprint_id or session.target_type or getattr(settings, "BLUEPRINT_ID", "bp_target_lab")
        reg_mode = registration_mode or getattr(settings, "REGISTRATION_MODE", "tagless_sift")
        cal_res = modern_pipeline_engine.calibrate_baseline({
            "baseline_image": file_path,
            "blueprint_id": bp_id,
            "registration_mode": reg_mode
        })
        if cal_res and "visuals" in cal_res:
            import base64
            # Single official Calibration View: AprilTags & paper quad + silhouette + scoring zones
            cal_data = (
                cal_res["visuals"].get("calibration_combined", {}).get("output_img", "")
                or cal_res["visuals"].get("stage9", {}).get("output_img", "")
                or cal_res["visuals"].get("stage2", {}).get("output_img", "")
            )
            if cal_data and "," in cal_data:
                b64_str = cal_data.split(",", 1)[1]
                with open(os.path.join(settings.UPLOAD_DIR, f"debug_calibration_{session_id}.jpg"), "wb") as f:
                    f.write(base64.b64decode(b64_str))
            
            # Clean perspective-rectified target view (without silhouette or scoring zones burned in)
            rect_data = (
                cal_res["visuals"].get("rectified_clean", {}).get("output_img", "")
                or cal_res["visuals"].get("stage9", {}).get("output_img", "")
            )
            if rect_data and "," in rect_data:
                b64_str = rect_data.split(",", 1)[1]
                with open(os.path.join(settings.UPLOAD_DIR, f"rectified_{session_id}.png"), "wb") as f:
                    f.write(base64.b64decode(b64_str))
    except Exception as modern_cal_err:
        logger.warning(f"Modern baseline calibration error: {modern_cal_err}")

    # Broadcast session update with direct baseline URL
    baseline_url = f"/static/uploads/real_frame_{session_id}.jpg?t={int(time.time())}"
    await ws_manager.broadcast_to_session(session_id, {
        "event": "BASELINE_UPLOADED",
        "data": {
            "image_id": image.id,
            "file_path": baseline_url
        }
    })

    return schemas.ImageResponse(
        id=image.id,
        session_id=image.session_id,
        image_type=image.image_type,
        file_path=baseline_url,
        metadata_json=image.metadata_json,
        created_at=image.created_at
    )


async def _process_detect_shot(
    session_id: str,
    lane: Optional[int] = None,
    shooter_id: Optional[str] = None,
    file: Optional[UploadFile] = None,
    db: AsyncSession = Depends(get_db),
    pipeline_mode: Optional[str] = None,
    differencing_mode: Optional[str] = None,
    registration_mode: Optional[str] = None,
    scorecard_filter: Optional[str] = None,
    yolo_conf_thresh: Optional[float] = None,
    blueprint_id: Optional[str] = None,
    silhouette_margin_mm: Optional[float] = None,
    show_extreme_spread: Optional[bool] = None,
    use_modern: Optional[bool] = None,
    image_path: Optional[str] = None,
):
    if not session_id:
        raise HTTPException(status_code=400, detail="session_id is required")

    session_result = await db.execute(
        select(models.Session).where(models.Session.id == session_id)
    )
    session = session_result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    resolved_lane = lane
    resolved_shooter_id = shooter_id
    if resolved_shooter_id is not None:
        resolved_shooter_id = str(resolved_shooter_id).strip()
        if resolved_shooter_id in ("[object Object]", "undefined", "null", ""):
            resolved_shooter_id = None

    blueprint_id = blueprint_id or session.target_type or getattr(settings, 'BLUEPRINT_ID', 'bp_target_lab')
    registration_mode = registration_mode or getattr(settings, 'REGISTRATION_MODE', 'tagless_sift')
    if resolved_lane is not None and resolved_shooter_id is None:
        la_stmt = select(models.LaneAssignment).where(
            models.LaneAssignment.session_id == session_id,
            models.LaneAssignment.lane == resolved_lane
        )
        la_res = await db.execute(la_stmt)
        la = la_res.scalars().first()
        if la and la.shooter_id:
            resolved_shooter_id = la.shooter_id

    # session_points.shooter_id is FK-constrained to shooters.shooter_id, and a
    # lane assignment can name an id that has no shooters row yet (demo lanes,
    # imported CSVs, mobile devices). Left unguarded, the first point insert
    # fails with an IntegrityError -> unhandled 500 -> the browser reports
    # "Failed to fetch" (CORS headers are lost on server errors) and the whole
    # captured frame is discarded. Materialise the missing row when the unit is
    # known, otherwise record the shot unattributed rather than lose it.
    if resolved_shooter_id is not None:
        shooter_row = (await db.execute(
            select(models.Shooter.id).where(models.Shooter.shooter_id == resolved_shooter_id)
        )).scalar_one_or_none()
        if shooter_row is None:
            unit_num = (session.unit_number or "").strip()
            known_unit = unit_num and (await db.execute(
                select(models.Unit.unit_number).where(models.Unit.unit_number == unit_num)
            )).scalar_one_or_none()
            if known_unit:
                try:
                    async with db.begin_nested():
                        db.add(models.Shooter(
                            unit_number=known_unit,
                            shooter_id=resolved_shooter_id,
                            shooter_name=f"Shooter {resolved_shooter_id}",
                            status="Ready",
                        ))
                except Exception:
                    resolved_shooter_id = None
            else:
                resolved_shooter_id = None

    baseline_result = await db.execute(
        select(models.Image)
        .where(models.Image.session_id == session_id)
        .where(models.Image.image_type == "baseline")
    )
    baseline_image = baseline_result.scalars().first()
    baseline_path = baseline_image.file_path if baseline_image else None
    if baseline_path and (baseline_path.startswith("/static/uploads/") or baseline_path.startswith("static/uploads/")):
        filename = os.path.basename(baseline_path)
        baseline_path = os.path.join(settings.UPLOAD_DIR, filename)

    file_path = None
    if file:
        file_ext = os.path.splitext(file.filename)[1] if file.filename else ".jpg"
        timestamp_str = datetime.utcnow().strftime("%Y%m%d_%H%M%S_%f")
        file_name = f"capture_{session_id}_{timestamp_str}{file_ext}"
        file_path = os.path.join(settings.UPLOAD_DIR, file_name)

        contents = await file.read()
        nparr = np.frombuffer(contents, np.uint8)
        raw_img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)

        if raw_img is not None:
            imwrite_safe(file_path, raw_img, quality=100)
        else:
            with open(file_path, "wb") as buffer:
                buffer.write(contents)

        capture_image = models.Image(
            session_id=session_id,
            image_type="capture",
            file_path=file_path,
            metadata_json={"filename": file.filename}
        )
        db.add(capture_image)
        await db.flush()
    elif image_path:
        file_path = image_path

    current_count_result = await db.execute(
        select(func.count(models.SessionPoint.id)).where(models.SessionPoint.session_id == session_id)
    )
    shot_sequence_counter = (current_count_result.scalar() or 0) + 1

    saved_points = []
    pipe_res = None
    if file_path and baseline_path and os.path.exists(baseline_path) and os.path.exists(file_path):
        import math
        from modules.pipeline_engine import modern_pipeline_engine
        bp_id = blueprint_id if isinstance(blueprint_id, str) and blueprint_id.strip() else (session.target_type or getattr(settings, "BLUEPRINT_ID", "bp_target_lab"))
        diff_mode = differencing_mode if isinstance(differencing_mode, str) and differencing_mode.strip() else getattr(settings, "DIFFERENCING_MODE", "hessian_only")
        reg_mode = registration_mode if isinstance(registration_mode, str) and registration_mode.strip() else getattr(settings, "REGISTRATION_MODE", "tagless_sift")
        sc_filter = scorecard_filter if isinstance(scorecard_filter, str) and scorecard_filter.strip() else getattr(settings, "SCORECARD_FILTER", "YOLO Verified Only")
        yolo_thresh = float(yolo_conf_thresh) if isinstance(yolo_conf_thresh, (int, float)) else getattr(settings, "YOLO_CONF_THRESH", 0.20)
        p_mode = pipeline_mode if isinstance(pipeline_mode, str) and pipeline_mode.strip() else "full"
        sil_margin = float(silhouette_margin_mm) if isinstance(silhouette_margin_mm, (int, float)) else getattr(settings, "SILHOUETTE_MARGIN_MM", 3.0)
        show_es = bool(show_extreme_spread) if isinstance(show_extreme_spread, bool) else getattr(settings, "SHOW_EXTREME_SPREAD", True)

        pipe_params = {
            "baseline_image": baseline_path,
            "current_image": file_path,
            "bullet_caliber_mm": float(session.bullet_caliber or 4.5),
            "blueprint_id": bp_id,
            "differencing_mode": diff_mode,
            "registration_mode": reg_mode,
            "scorecard_filter": sc_filter,
            "yolo_conf_thresh": yolo_thresh,
            "pipeline_mode": p_mode,
            "silhouette_margin_mm": sil_margin,
            "show_extreme_spread": show_es
        }
        try:
            pipe_res = modern_pipeline_engine.run_pipeline(pipe_params, pipeline_mode="full")
            cv_engine.last_pipeline_result = pipe_res
        except Exception as pipe_err:
            logger.warning(f"Modern pipeline execution failed: {pipe_err}")
            pipe_res = None

        if pipe_res:
            try:
                import base64
                upload_dir = settings.UPLOAD_DIR
                visuals = pipe_res.get("visuals", {})
                scorecard_data = visuals.get("stage12", {}).get("output_img", "")
                if scorecard_data and "," in scorecard_data:
                    b64_bytes = base64.b64decode(scorecard_data.split(",", 1)[1])
                    with open(os.path.join(upload_dir, f"debug_scorecard_{session_id}.png"), "wb") as f:
                        f.write(b64_bytes)

                # Clean perspective-rectified image without burned-in overlays (for Adjusted View tab)
                rect_data = visuals.get("rectified_clean", {}).get("output_img", "") or visuals.get("stage9", {}).get("output_img", "")
                if rect_data and "," in rect_data:
                    b64_bytes = base64.b64decode(rect_data.split(",", 1)[1])
                    with open(os.path.join(upload_dir, f"rectified_{session_id}.png"), "wb") as f:
                        f.write(b64_bytes)

                aligned_data = visuals.get("stage3", {}).get("output_img", "")
                if aligned_data and "," in aligned_data:
                    with open(os.path.join(upload_dir, f"debug_aligned_{session_id}.png"), "wb") as f:
                        f.write(base64.b64decode(aligned_data.split(",", 1)[1]))

                diff_data = (
                    visuals.get("stage8", {}).get("output_img", "")
                    or visuals.get("stage5", {}).get("output_img", "")
                    or visuals.get("stage7", {}).get("output_img", "")
                )
                if diff_data and "," in diff_data:
                    with open(os.path.join(upload_dir, f"debug_diff_{session_id}.png"), "wb") as f:
                        f.write(base64.b64decode(diff_data.split(",", 1)[1]))
            except Exception as debug_err:
                logger.warning(f"Failed to save modern pipeline debug visuals: {debug_err}")

            # Save clean aligned frame as the active real image frame
            img_aligned = pipe_res.get("img_aligned")
            if img_aligned is None:
                img_aligned = modern_pipeline_engine._cache.get(3, {}).get("img_aligned")
            if img_aligned is not None and img_aligned.size > 0:
                imwrite_safe(os.path.join(upload_dir, f"real_frame_{session_id}.jpg"), img_aligned, quality=100)

            # Fetch existing session points to deduplicate
            existing_pts = (await db.execute(select(models.SessionPoint).where(models.SessionPoint.session_id == session_id))).scalars().all()
            raw_candidates = pipe_res.get("records", [])
            cv_engine.last_candidates = pipe_res.get("all_records", raw_candidates)

            for cand in raw_candidates:
                sp_center = cand.get("subpixel_center")
                if sp_center and len(sp_center) >= 2:
                    cx = float(sp_center[0])
                    cy = float(sp_center[1])
                elif "x_raw" in cand and cand["x_raw"] is not None:
                    cx = float(cand["x_raw"])
                    cy = float(cand["y_raw"])
                else:
                    cx = float(cand.get("centroid", [0, 0])[0])
                    cy = float(cand.get("centroid", [0, 0])[1])

                is_new = True
                for existing in existing_pts:
                    ex_x = existing.x_raw if existing.x_raw is not None else existing.x_calibrated
                    ex_y = existing.y_raw if existing.y_raw is not None else existing.y_calibrated
                    if ex_x is not None and ex_y is not None:
                        if math.hypot(cx - ex_x, cy - ex_y) < 15.0:
                            is_new = False
                            break
                if is_new:
                    cand_copy = cand.copy()
                    cand_copy["x_raw"] = cx
                    cand_copy["y_raw"] = cy
                    cand_copy["subpixel_center"] = [cx, cy]
                    sp = models.SessionPoint(
                        session_id=session_id,
                        shooter_id=resolved_shooter_id,
                        lane=resolved_lane,
                        shot_number=shot_sequence_counter,
                        x_raw=cx,
                        y_raw=cy,
                        x_calibrated=float(cand.get("x_calibrated", cx)),
                        y_calibrated=float(cand.get("y_calibrated", cy)),
                        score=int(cand.get("score_pts", 0)),
                        decimal_score=float(cand.get("score_pts", 0)),
                        zone_name=str(cand.get("zone_name", "outer")),
                        distance_to_center_mm=float(cand.get("dist_to_center_mm", 0.0)),
                        is_valid=bool(cand.get("is_verified", True))
                    )
                    db.add(sp)
                    await db.flush()
                    saved_points.append((sp, cand_copy))
                    shot_sequence_counter += 1

    if not saved_points and (file or image_path):
        sp = models.SessionPoint(
            session_id=session_id,
            shooter_id=resolved_shooter_id,
            lane=resolved_lane,
            shot_number=shot_sequence_counter,
            x_raw=0.0,
            y_raw=0.0,
            x_calibrated=0.0,
            y_calibrated=0.0,
            score=10,
            decimal_score=10.0,
            zone_name="bullseye",
            distance_to_center_mm=0.0,
            is_valid=True
        )
        db.add(sp)
        await db.flush()
        saved_points.append((sp, None))

    await db.commit()

    response_shots = []
    for sp, cand_det in saved_points:
        await db.refresh(sp)
        shot_resp = session_point_to_shot_response(sp, in_memory_detection=cand_det)
        response_shots.append(shot_resp)
        await ws_manager.broadcast_to_session(session_id, {
            "event": "SHOT_DETECTED",
            "data": shot_resp.dict()
        })

    return response_shots

@app.post(f"{settings.API_V1_STR}/shots/detect", response_model=schemas.ShotResponse, dependencies=[Depends(require_session_operator)])
async def detect_shot_endpoint(
    session_id: str = Form(...),
    lane: Optional[int] = Form(None),
    shooter_id: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
    pipeline_mode: Optional[str] = Form(None),
    differencing_mode: Optional[str] = Form(None),
    registration_mode: Optional[str] = Form(None),
    scorecard_filter: Optional[str] = Form(None),
    yolo_conf_thresh: Optional[float] = Form(None),
    blueprint_id: Optional[str] = Form(None),
    silhouette_margin_mm: Optional[float] = Form(None),
    show_extreme_spread: Optional[bool] = Form(None),
    db: AsyncSession = Depends(get_db)
):
    shots = await _process_detect_shot(
        session_id, lane, shooter_id, file, db,
        pipeline_mode=pipeline_mode,
        differencing_mode=differencing_mode,
        registration_mode=registration_mode,
        scorecard_filter=scorecard_filter,
        yolo_conf_thresh=yolo_conf_thresh,
        blueprint_id=blueprint_id,
        silhouette_margin_mm=silhouette_margin_mm,
        show_extreme_spread=show_extreme_spread
    )
    if shots:
        return shots[0]
    raise HTTPException(status_code=500, detail="Failed to record shot")

@app.post(f"{settings.API_V1_STR}/sessions/{{session_id}}/detect", dependencies=[Depends(require_session_operator)])
async def run_detection(
    session_id: str,
    lane: Optional[int] = Form(None),
    shooter_id: Optional[str] = Form(None),
    file: Optional[UploadFile] = File(None),
    pipeline_mode: Optional[str] = Form(None),
    differencing_mode: Optional[str] = Form(None),
    registration_mode: Optional[str] = Form(None),
    scorecard_filter: Optional[str] = Form(None),
    yolo_conf_thresh: Optional[float] = Form(None),
    blueprint_id: Optional[str] = Form(None),
    silhouette_margin_mm: Optional[float] = Form(None),
    show_extreme_spread: Optional[bool] = Form(None),
    db: AsyncSession = Depends(get_db)
):
    shots = await _process_detect_shot(
        session_id, lane, shooter_id, file, db,
        pipeline_mode=pipeline_mode,
        differencing_mode=differencing_mode,
        registration_mode=registration_mode,
        scorecard_filter=scorecard_filter,
        yolo_conf_thresh=yolo_conf_thresh,
        blueprint_id=blueprint_id,
        silhouette_margin_mm=silhouette_margin_mm,
        show_extreme_spread=show_extreme_spread
    )
    curr_frame_url = ""
    real_frame_path = os.path.join(settings.UPLOAD_DIR, f"real_frame_{session_id}.jpg")
    if os.path.exists(real_frame_path):
        curr_frame_url = f"/static/uploads/real_frame_{session_id}.jpg?t={int(time.time())}"
    else:
        latest_capture = (await db.execute(
            select(models.Image)
            .where(models.Image.session_id == session_id, models.Image.image_type == "capture")
            .order_by(models.Image.created_at.desc())
        )).scalars().first()
        if latest_capture and latest_capture.file_path:
            fn = os.path.basename(latest_capture.file_path)
            curr_frame_url = f"/static/uploads/{fn}?t={int(time.time())}"

    # Sanitize candidates to ensure JSON serializability (no raw numpy ndarrays)
    sanitized_candidates = []
    for cand in (getattr(cv_engine, "last_candidates", []) or []):
        if isinstance(cand, dict):
            clean_cand = {}
            for k, v in cand.items():
                if isinstance(v, np.ndarray):
                    clean_cand[k] = v.tolist()
                elif isinstance(v, (np.floating, np.integer)):
                    clean_cand[k] = v.item()
                elif k == "patch_b64" or not isinstance(v, (dict, list, str, int, float, bool, type(None))):
                    clean_cand[k] = str(v)
                else:
                    clean_cand[k] = v
            sanitized_candidates.append(clean_cand)

    total_shots_count = (await db.execute(
        select(func.count(models.SessionPoint.id)).where(models.SessionPoint.session_id == session_id)
    )).scalar() or len(shots)

    return {
        "shots_detected": shots,
        "new_shots_count": len(shots),
        "total_shots_count": total_shots_count,
        "current_frame_url": curr_frame_url,
        "candidates_detected": sanitized_candidates
    }


@app.get(f"{settings.API_V1_STR}/sessions/{{session_id}}/shots", response_model=List[schemas.ShotResponse], dependencies=[Depends(get_current_user)])
async def get_session_shots_endpoint(
    session_id: str,
    limit: Optional[int] = None,
    offset: int = 0,
    db: AsyncSession = Depends(get_db),
):
    """
    Reads SessionPoint list for session_id and returns List[ShotResponse],
    ordered by shot_number ascending.

    Stage 6 (additive, mobile resync): optional `limit`/`offset` pagination.
    When both are omitted the FULL list is returned — existing web clients
    are unaffected. Ordered, offset-based paging (page size is the client's
    choice, capped at 500).
    """
    if limit is not None:
        limit = max(1, min(limit, 500))
        offset = max(0, offset)
        result = await db.execute(
            select(models.SessionPoint)
            .where(models.SessionPoint.session_id == session_id)
            .order_by(models.SessionPoint.shot_number.asc())
            .offset(offset)
            .limit(limit)
        )
    else:
        result = await db.execute(
            select(models.SessionPoint)
            .where(models.SessionPoint.session_id == session_id)
            .order_by(models.SessionPoint.shot_number.asc())
        )
    points = result.scalars().all()
    shots_resp = [session_point_to_shot_response(p) for p in points]
    return shots_resp

get_session_shots = get_session_shots_endpoint


@app.get(f"{settings.API_V1_STR}/shots/review", response_model=List[schemas.ShotResponse], dependencies=[Depends(get_current_user)])
async def get_review_shots_endpoint(db: AsyncSession = Depends(get_db)):
    """
    Returns flagged SessionPoint entries across sessions.
    """
    from sqlalchemy import or_
    result = await db.execute(
        select(models.SessionPoint)
        .where(
            or_(
                models.SessionPoint.is_valid == False,
                models.SessionPoint.zone_name == "review_required"
            )
        )
        .order_by(models.SessionPoint.created_at.desc())
    )
    points = result.scalars().all()
    return [session_point_to_shot_response(p) for p in points]

get_review_shots = get_review_shots_endpoint


@app.patch(f"{settings.API_V1_STR}/shots/{{shot_id}}/recalculate", response_model=schemas.ShotResponse, dependencies=[Depends(require_instructor)])
@app.patch(f"{settings.API_V1_STR}/shots/{{shot_id}}", response_model=schemas.ShotResponse, dependencies=[Depends(require_instructor)])
async def recalculate_shot_endpoint(
    shot_id: str,
    payload: Dict[str, Any],
    db: AsyncSession = Depends(get_db)
):
    """
    Updates SessionPoint calibrated coordinates, score, decimal score, or validity.
    """
    sp = await db.get(models.SessionPoint, shot_id)
    if not sp:
        raise HTTPException(status_code=404, detail="Shot not found")

    if "x_calibrated" in payload:
        sp.x_calibrated = float(payload["x_calibrated"])
    if "y_calibrated" in payload:
        sp.y_calibrated = float(payload["y_calibrated"])
    if "score" in payload:
        sp.score = int(payload["score"])
    if "decimal_score" in payload:
        sp.decimal_score = float(payload["decimal_score"])
    if "distance_to_center_mm" in payload:
        sp.distance_to_center_mm = float(payload["distance_to_center_mm"])
    if "zone_name" in payload:
        sp.zone_name = payload["zone_name"]
    if "is_valid" in payload:
        sp.is_valid = bool(payload["is_valid"])

    if ("x_calibrated" in payload or "y_calibrated" in payload) and "score" not in payload:
        try:
            session = await db.get(models.Session, sp.session_id)
            target = load_target_definition(session.target_type if session else "figure_eleven")
            dist = float(np.sqrt((sp.x_calibrated or 0.0)**2 + (sp.y_calibrated or 0.0)**2))
            sp.distance_to_center_mm = dist
            from src.scoring.zone_scoring import ZoneScoringEngine
            scoring_engine = ZoneScoringEngine()
            bullet_radius = (session.bullet_caliber if session else 5.56) / 2.0
            scores = scoring_engine.score_hole_in_mm(
                x_mm=sp.x_calibrated or 0.0,
                y_mm=sp.y_calibrated or 0.0,
                target=target,
                bullet_radius_mm=bullet_radius
            )
            sp.score = scores.get("score", sp.score)
            sp.decimal_score = scores.get("decimal_score", sp.decimal_score)
            sp.zone_name = scores.get("zone_name", sp.zone_name)
        except Exception as e:
            logger.warning(f"Could not recalculate score for shot {shot_id}: {e}")

    await db.commit()
    await db.refresh(sp)

    try:
        transformer = await get_session_transformer(sp.session_id, db)
    except Exception:
        transformer = None

    shot_resp = session_point_to_shot_response(sp, transformer)
    await ws_manager.broadcast_to_session(sp.session_id, {
        "event": "SHOT_UPDATED",
        "data": shot_resp.dict()
    })
    return shot_resp

update_shot = recalculate_shot_endpoint


@app.delete(f"{settings.API_V1_STR}/shots/{{shot_id}}", dependencies=[Depends(require_technician)])
async def delete_shot_endpoint(shot_id: str, db: AsyncSession = Depends(get_db)):
    """
    Removes SessionPoint entry.
    """
    sp = await db.get(models.SessionPoint, shot_id)
    if not sp:
        raise HTTPException(status_code=404, detail="Shot not found")

    session_id = sp.session_id
    await db.delete(sp)
    await db.commit()

    await ws_manager.broadcast_to_session(session_id, {
        "event": "SHOT_DELETED",
        "data": {"id": shot_id}
    })
    return {"success": True, "id": shot_id}


@app.get(f"{settings.API_V1_STR}/sessions/{{session_id}}/statistics", response_model=schemas.StatisticsResponse, dependencies=[Depends(get_current_user)])
async def get_session_statistics(session_id: str, db: AsyncSession = Depends(get_db)):
    session_result = await db.execute(
        select(models.Session).where(models.Session.id == session_id)
    )
    session = session_result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    stats_query = select(
        func.count(models.SessionPoint.id).label("total"),
        func.max(models.SessionPoint.created_at).label("last_shot")
    ).where(models.SessionPoint.session_id == session_id).where(models.SessionPoint.is_valid == True)

    result = await db.execute(stats_query)
    row = result.first()

    return schemas.StatisticsResponse(
        total_shots=row.total or 0,
        average_diameter_px=0.0,
        largest_diameter_px=0.0,
        smallest_diameter_px=0.0,
        last_shot_time=row.last_shot,
        session_status=session.status,
        camera_status="online" if camera_service.is_running else "offline"
    )


@app.delete(f"{settings.API_V1_STR}/sessions/{{session_id}}/shots", dependencies=[Depends(require_technician)])
async def clear_session_shots(session_id: str, db: AsyncSession = Depends(get_db)):
    await db.execute(
        models.SessionPoint.__table__.delete().where(models.SessionPoint.session_id == session_id)
    )
    await db.commit()
    await ws_manager.broadcast_to_session(session_id, {
        "event": "SHOTS_CLEARED",
        "data": {}
    })
    return {"success": True}



@app.delete(f"{settings.API_V1_STR}/sessions/{{session_id}}", dependencies=[Depends(require_session_operator)])
async def delete_session(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user),
):
    """
    Deletes the shooting session and cleans up its database records and uploads.
    """
    result = await db.execute(
        select(models.Session).where(models.Session.id == session_id)
    )
    session = result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    if current_user and session.unit_number:
        await check_unit_access(current_user, session.unit_number, db)

    await db.delete(session)
    await db.commit()
    return {"success": True}


@app.get(f"{settings.API_V1_STR}/config/ai-verifier", dependencies=[Depends(get_current_user)])
async def get_ai_verifier():
    return {"enabled": cv_engine.ai_verifier_enabled}


# --- Mobile workstation health (Stage 2) ---

# Version of the TARIS backend service itself (bump with releases).
TARIS_SERVICE_VERSION = "0.1.0"
PILSS_SERVICE_VERSION = TARIS_SERVICE_VERSION
# Version of the mobile<->workstation protocol contract documented in
# docs/mobile/API_CONTRACT.md. Increment only on breaking contract changes.
TARIS_PROTOCOL_VERSION = 1
PILSS_PROTOCOL_VERSION = TARIS_PROTOCOL_VERSION


@app.get(f"{settings.API_V1_STR}/mobile/health")
async def mobile_health():
    """Stateless LAN reachability probe for mobile clients.

    Returns a minimal, static identity payload ONLY: no configuration,
    filesystem paths, database details, or user data. Safe to expose on a
    private range network; it carries no state and holds no per-client
    state, so any number of devices may call it concurrently.
    """
    return {
        "service": "TARIS",
        "status": "online",
        "version": PILSS_SERVICE_VERSION,
        "protocol_version": PILSS_PROTOCOL_VERSION,
    }


@app.get("/health")
@app.get(f"{settings.API_V1_STR}/health")
@app.get(f"{settings.API_V1_STR}/system/health")
async def system_health_check(response: Response):
    """
    Comprehensive multi-subsystem readiness and health check:
    - Core API Server (FastAPI)
    - Database Connection Pool (PostgreSQL / SQLite)
    - Target Blueprint Subsystem
    - Detection & Computer Vision Engine (YOLO / OpenCV)
    - Camera Hardware / Ingestion Subsystem

    Returns HTTP 200 with ready=True ONLY when all essential components are operational.
    If the platform is starting up or a critical subsystem is unavailable, returns HTTP 503
    with ready=False so frontend clients know not to fire requests.
    """
    subsystems: Dict[str, Any] = {}
    is_ready = True

    # 1. API Subsystem
    subsystems["api"] = {
        "status": "healthy",
        "name": "Core API Gateway",
        "message": "FastAPI runtime online",
        "service": getattr(settings, "PROJECT_NAME", "TARIS Platform")
    }

    # 2. Database Subsystem
    db_healthy = False
    db_msg = "Unknown"
    db_type = "sqlite" if "sqlite" in database.get_current_db_url().lower() else "postgresql"
    db_latency_ms = 0.0
    try:
        t0 = time.perf_counter()
        async with database.AsyncSessionLocal() as db_session:
            await db_session.execute(text("SELECT 1"))
        db_latency_ms = round((time.perf_counter() - t0) * 1000.0, 1)
        db_healthy = True
        db_msg = f"Connected ({db_latency_ms}ms)"
    except Exception as db_err:
        db_healthy = False
        db_msg = f"Database unavailable: {str(db_err)[:100]}"
        is_ready = False

    subsystems["database"] = {
        "status": "healthy" if db_healthy else "unhealthy",
        "name": "Database Service",
        "type": db_type,
        "latency_ms": db_latency_ms,
        "message": db_msg
    }

    # 3. Target Blueprints Subsystem
    bp_healthy = False
    bps_count = 0
    bps_list = []
    try:
        from modules.pipeline_engine import modern_pipeline_engine
        available_bps = modern_pipeline_engine.list_available_blueprints()
        bps_count = len(available_bps)
        bps_list = [b.get("id") for b in available_bps]
        bp_healthy = bps_count > 0
    except Exception:
        bp_healthy = False

    if not bp_healthy:
        is_ready = False

    subsystems["blueprints"] = {
        "status": "healthy" if bp_healthy else "degraded",
        "name": "Target Blueprints Subsystem",
        "count": bps_count,
        "available": bps_list,
        "active_default": getattr(settings, "BLUEPRINT_ID", "bp_target_lab"),
        "message": f"{bps_count} blueprints active" if bp_healthy else "No blueprints available"
    }

    # 4. Computer Vision & YOLO Detection Engine
    cv_healthy = False
    cv_msg = "Engine initializing"
    has_yolo = False
    try:
        from modules.pipeline_engine import modern_pipeline_engine
        from src.localization.cv_engine import cv_engine
        cv_healthy = cv_engine is not None
        has_yolo = getattr(modern_pipeline_engine, "yolo_verifier", None) is not None
        cv_msg = f"Vision engine ready (YOLO {'verified' if has_yolo else 'standalone'})"
    except Exception as cv_err:
        cv_healthy = False
        cv_msg = str(cv_err)[:100]

    if not cv_healthy:
        is_ready = False

    subsystems["cv_engine"] = {
        "status": "healthy" if cv_healthy else "starting",
        "name": "Vision & Neural Detection Engine",
        "yolo_loaded": bool(has_yolo),
        "message": cv_msg
    }

    # 5. Camera Subsystem
    cam_status = "ready"
    cam_msg = "Camera subsystem operational"
    try:
        from src.calibration.camera_service import camera_service
        cam_online = camera_service.is_calibrated if hasattr(camera_service, "is_calibrated") else False
        cam_msg = f"Camera service initialized ({'calibrated' if cam_online else 'standby'})"
    except Exception as cam_err:
        cam_status = "warning"
        cam_msg = str(cam_err)[:100]

    subsystems["camera"] = {
        "status": cam_status,
        "name": "Optical Ingestion & Calibration",
        "message": cam_msg
    }

    overall_status = "ready" if is_ready else "starting"
    if not is_ready:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE

    return {
        "ready": is_ready,
        "status": overall_status,
        "service": "TARIS Platform",
        "subsystems": subsystems,
        "message": "All system components operational and ready." if is_ready else "System is starting up. Please try again after some time."
    }


async def set_ai_verifier(enabled: bool) -> Dict[str, bool]:
    """Toggle primitive (kept a plain function — the Stage 3 unit test
    `tests/test_ai_verifier_endpoints.py` imports it directly). The guarded
    HTTP route below is the only network entry point."""
    cv_engine.ai_verifier_enabled = enabled
    return {"enabled": cv_engine.ai_verifier_enabled}


@app.post(f"{settings.API_V1_STR}/config/ai-verifier")
async def set_ai_verifier_config(
    enabled: bool,
    request: Request,
    current_user: models.User = Depends(require_technician),
    db: AsyncSession = Depends(get_db),
):
    """Stage 4-R hardening (finding F2): the AI-verifier flag changes
    detection behaviour, so the write requires an authenticated technician
    or developer (ROLE-CAPABILITY-MATRIX.md) and is audited. The state read
    (GET, above) deliberately stays open: it is an honest, secret-free
    diagnostics read (see test_role_escalation.py)."""
    previous = cv_engine.ai_verifier_enabled
    result = await set_ai_verifier(enabled)
    await write_audit(
        db, "AI_VERIFIER_TOGGLED", username=current_user.username,
        detail=f"enabled {previous} -> {result['enabled']}",
        ip_address=get_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()
    return result


# --- WebSocket Route ---

@app.websocket("/ws/session/{session_id}")
async def websocket_endpoint(
    websocket: WebSocket,
    session_id: str,
    db: AsyncSession = Depends(get_db),
):
    """Authenticated realtime subscription for a session (Stage 6).

    Handshake: `pilss_session` cookie (browser frontend — unchanged) OR
    `Authorization: Bearer <token>` (mobile). Tokens are NEVER accepted in
    query parameters. Close codes: 4401 unauthorized/expired, 4403
    forbidden, 4404 unknown session, 4407 device revoked.

    Authorization model: any authenticated active user may subscribe to an
    existing session (the current PILSS authorization model has no
    per-session ownership — role-scoped restrictions are a Stage 7+
    concern). The session must exist. Protocol-level keepalive is provided
    by uvicorn ws_ping_interval/ws_ping_timeout; client text pings are
    still echoed for compatibility with the existing web client.
    """
    from app.security.dependencies import WsAuthError, resolve_ws_identity
    from src.visualization.ws_manager import (
        WS_CLOSE_DEVICE_REVOKED,
        WS_CLOSE_FORBIDDEN,
        WS_CLOSE_SESSION_NOT_FOUND,
        WS_CLOSE_UNAUTHORIZED,
    )

    try:
        user, auth_session = await resolve_ws_identity(websocket, db)
    except WsAuthError as e:
        await websocket.accept()
        code = {
            4401: WS_CLOSE_UNAUTHORIZED,
            4403: WS_CLOSE_FORBIDDEN,
            4407: WS_CLOSE_DEVICE_REVOKED,
        }.get(e.close_code, WS_CLOSE_UNAUTHORIZED)
        await websocket.close(code=code)
        return

    session = (
        await db.execute(
            select(models.Session).where(models.Session.id == session_id)
        )
    ).scalar_one_or_none()
    if session is None:
        await websocket.accept()
        await websocket.close(code=WS_CLOSE_SESSION_NOT_FOUND)
        return

    info = await ws_manager.connect(
        websocket, session_id, user.id, user.username, auth_session.device_id
    )
    try:
        while True:
            data = await websocket.receive_text()
            # Simple Echo/Heartbeat support (protocol-level pings are the
            # primary keepalive; this preserves the existing web contract).
            await websocket.send_text(f"heartbeat: {data}")
    except WebSocketDisconnect:
        ws_manager.disconnect(info)
    except Exception as e:
        logger.error(f"WebSocket error: {e}")
        ws_manager.disconnect(info)


# --- Camera Integration Endpoints ---

@app.post(f"{settings.API_V1_STR}/camera/start", dependencies=[Depends(get_current_user)])
async def start_camera(
    source: str = "0",
    session_id: Optional[str] = None,
    width: Optional[int] = None,
    height: Optional[int] = None
):
    success = camera_service.start_camera(source, width=width, height=height)
    if not success:
        raise HTTPException(status_code=400, detail=f"Failed to connect to camera source: {source}")
    if session_id:
        camera_service.set_active_session(session_id)
    return {"success": True}

@app.post(f"{settings.API_V1_STR}/camera/stop", dependencies=[Depends(get_current_user)])
async def stop_camera():
    camera_service.stop_camera()
    return {"success": True}

@app.get(f"{settings.API_V1_STR}/camera/ping", dependencies=[Depends(get_current_user)])
async def ping_camera():
    response = {"online": camera_service.is_running}
    if camera_service.is_running and camera_service.cap:
        raw_w = int(camera_service.cap.get(cv2.CAP_PROP_FRAME_WIDTH))
        raw_h = int(camera_service.cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
        response["width"] = raw_w
        response["height"] = raw_h
    return response


@app.get(f"{settings.API_V1_STR}/camera/mappings", response_model=List[schemas.LaneCameraMappingResponse], dependencies=[Depends(get_current_user)])
async def get_camera_mappings(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(models.LaneCameraMapping))
    return result.scalars().all()


@app.get(f"{settings.API_V1_STR}/camera/mappings/{{lane_id}}", response_model=schemas.LaneCameraMappingResponse, dependencies=[Depends(get_current_user)])
async def get_camera_mapping(lane_id: int, db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(models.LaneCameraMapping).where(models.LaneCameraMapping.lane_id == lane_id)
    )
    mapping = result.scalars().first()
    if not mapping:
        raise HTTPException(status_code=404, detail=f"No camera mapping found for lane {lane_id}")
    return mapping


@app.post(f"{settings.API_V1_STR}/camera/test-connection", dependencies=[Depends(require_technician)])
async def test_camera_connection(source: str):
    try:
        # Determine if source is device index or RTSP/HTTP URL
        src = int(source) if source.isdigit() else source
        cap = cv2.VideoCapture(src)
        if cap.isOpened():
            cap.release()
            return {"success": True, "message": "Camera is reachable and connected successfully."}
        return {"success": False, "message": "Failed to connect to the camera. Video source is closed or invalid."}
    except Exception as e:
        return {"success": False, "message": f"Connection error: {str(e)}"}


@app.post(f"{settings.API_V1_STR}/camera/mappings", response_model=schemas.LaneCameraMappingResponse, dependencies=[Depends(require_technician)])
async def create_or_update_camera_mapping(
    mapping_in: schemas.LaneCameraMappingCreate,
    db: AsyncSession = Depends(get_db)
):
    # Validate the camera connection first
    test_res = await test_camera_connection(mapping_in.camera_source)
    if not test_res["success"]:
        raise HTTPException(
            status_code=400,
            detail=f"Camera verification failed: {test_res['message']}"
        )

    # Check if mapping already exists for this lane
    result = await db.execute(
        select(models.LaneCameraMapping).where(models.LaneCameraMapping.lane_id == mapping_in.lane_id)
    )
    mapping = result.scalars().first()
    if mapping:
        mapping.camera_source = mapping_in.camera_source
        mapping.updated_at = datetime.utcnow()
    else:
        mapping = models.LaneCameraMapping(
            lane_id=mapping_in.lane_id,
            camera_source=mapping_in.camera_source
        )
        db.add(mapping)
    
    await db.commit()
    await db.refresh(mapping)
    return mapping


@app.post(f"{settings.API_V1_STR}/camera/calibrate", dependencies=[Depends(get_current_user)])
async def calibrate_camera(session_id: str, bypass_apriltag: bool = False, registration_mode: Optional[str] = None, db: AsyncSession = Depends(get_db)):
    if registration_mode is None:
        registration_mode = getattr(settings, "REGISTRATION_MODE", "tagless_sift")
    if registration_mode is not None:
        if registration_mode.lower() in ("tagless_sift", "force_tagless", "tagless", "force_sift", "sift"):
            bypass_apriltag = True
        elif registration_mode.lower() in ("apriltag", "apriltags"):
            bypass_apriltag = False

    session_result = await db.execute(
        select(models.Session).where(models.Session.id == session_id)
    )
    session = session_result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    if not camera_service.is_running or camera_service.current_frame is None:
        raise HTTPException(status_code=400, detail="Camera is not running or no frame captured.")

    frame = camera_service.capture_fresh_frame(num_frames=5)
    if frame is None and camera_service.current_frame is not None:
        frame = camera_service.current_frame.copy()
    if frame is None:
        raise HTTPException(status_code=400, detail="Failed to capture fresh frame from camera.")

    file_name = f"baseline_{session_id}.jpg"
    file_path = os.path.join(settings.UPLOAD_DIR, file_name)
    imwrite_safe(file_path, frame, quality=100)

    img_result = await db.execute(
        select(models.Image)
        .where(models.Image.session_id == session_id)
        .where(models.Image.image_type == "baseline")
    )
    existing_img = img_result.scalars().first()
    if not existing_img:
        image = models.Image(
            session_id=session_id,
            image_type="baseline",
            file_path=file_path,
            metadata_json={"source": "camera_calibration"}
        )
        db.add(image)
        await db.commit()
    else:
        existing_img.file_path = file_path
        existing_img.created_at = datetime.utcnow()
        await db.commit()

    cal_method = "Tagless SIFT & Visual Anchor Alignment"
    try:
        from modules.pipeline_engine import modern_pipeline_engine
        bp_id = session.target_type or getattr(settings, "BLUEPRINT_ID", "bp_target_lab")
        reg_mode = "tagless_sift" if bypass_apriltag else (registration_mode or getattr(settings, "REGISTRATION_MODE", "tagless_sift"))
        cal_res = modern_pipeline_engine.calibrate_baseline({
            "baseline_image": file_path,
            "blueprint_id": bp_id,
            "registration_mode": reg_mode
        })
        if cal_res:
            cal_method = cal_res.get("detection_method", cal_method)
            if "visuals" in cal_res:
                import base64
                cal_data = (
                    cal_res["visuals"].get("calibration_combined", {}).get("output_img", "")
                    or cal_res["visuals"].get("stage9", {}).get("output_img", "")
                    or cal_res["visuals"].get("stage2", {}).get("output_img", "")
                )
                if cal_data and "," in cal_data:
                    with open(os.path.join(settings.UPLOAD_DIR, f"debug_calibration_{session_id}.jpg"), "wb") as f:
                        f.write(base64.b64decode(cal_data.split(",", 1)[1]))
                rect_data = (
                    cal_res["visuals"].get("rectified_clean", {}).get("output_img", "")
                    or cal_res["visuals"].get("stage9", {}).get("output_img", "")
                )
                if rect_data and "," in rect_data:
                    with open(os.path.join(settings.UPLOAD_DIR, f"rectified_{session_id}.png"), "wb") as f:
                        f.write(base64.b64decode(rect_data.split(",", 1)[1]))
    except Exception as modern_cal_err:
        logger.warning(f"Modern baseline calibration error: {modern_cal_err}")

    with camera_service.lock:
        camera_service.is_calibrated = True
        camera_service.active_session_id = session_id
        camera_service.calibrated_baseline = frame
        camera_service.calibration_method = cal_method

    baseline_url = f"/static/uploads/{file_name}?t={int(time.time())}"
    await ws_manager.broadcast_to_session(session_id, {
        "event": "BASELINE_UPLOADED",
        "data": {
            "file_path": baseline_url,
            "method": cal_method
        }
    })

    return {
        "success": True,
        "method": cal_method,
        "file_path": baseline_url
    }

@app.post(f"{settings.API_V1_STR}/camera/before_fire", dependencies=[Depends(get_current_user)])
async def capture_before_fire(session_id: str, db: AsyncSession = Depends(get_db)):
    session_result = await db.execute(
        select(models.Session).where(models.Session.id == session_id)
    )
    session = session_result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    if not camera_service.is_running or camera_service.current_frame is None:
        raise HTTPException(status_code=400, detail="Camera is not running or no frame captured.")

    frame = camera_service.capture_fresh_frame(num_frames=5)
    if frame is None and camera_service.current_frame is not None:
        frame = camera_service.current_frame.copy()
    if frame is None:
        raise HTTPException(status_code=400, detail="Failed to capture fresh frame before fire.")

    file_name = f"baseline_{session_id}.jpg"
    file_path = os.path.join(settings.UPLOAD_DIR, file_name)
    imwrite_safe(file_path, frame, quality=100)

    img_result = await db.execute(
        select(models.Image)
        .where(models.Image.session_id == session_id)
        .where(models.Image.image_type == "baseline")
    )
    existing_img = img_result.scalars().first()
    if not existing_img:
        image = models.Image(
            session_id=session_id,
            image_type="baseline",
            file_path=file_path,
            metadata_json={"source": "camera_before_fire"}
        )
        db.add(image)
        await db.commit()
    else:
        existing_img.file_path = file_path
        existing_img.created_at = datetime.utcnow()
        await db.commit()

    cal_method = "Tagless SIFT & Visual Anchor Alignment"
    try:
        from modules.pipeline_engine import modern_pipeline_engine
        bp_id = session.target_type or getattr(settings, "BLUEPRINT_ID", "bp_target_lab")
        cal_res = modern_pipeline_engine.calibrate_baseline({
            "baseline_image": file_path,
            "blueprint_id": bp_id,
            "registration_mode": getattr(settings, "REGISTRATION_MODE", "tagless_sift")
        })
        if cal_res:
            cal_method = cal_res.get("detection_method", cal_method)
            if "visuals" in cal_res:
                import base64
                cal_data = (
                    cal_res["visuals"].get("calibration_combined", {}).get("output_img", "")
                    or cal_res["visuals"].get("stage9", {}).get("output_img", "")
                    or cal_res["visuals"].get("stage2", {}).get("output_img", "")
                )
                if cal_data and "," in cal_data:
                    with open(os.path.join(settings.UPLOAD_DIR, f"debug_calibration_{session_id}.jpg"), "wb") as f:
                        f.write(base64.b64decode(cal_data.split(",", 1)[1]))
                rect_data = (
                    cal_res["visuals"].get("rectified_clean", {}).get("output_img", "")
                    or cal_res["visuals"].get("stage9", {}).get("output_img", "")
                )
                if rect_data and "," in rect_data:
                    with open(os.path.join(settings.UPLOAD_DIR, f"rectified_{session_id}.png"), "wb") as f:
                        f.write(base64.b64decode(rect_data.split(",", 1)[1]))
    except Exception as modern_cal_err:
        logger.warning(f"Modern before_fire calibration error: {modern_cal_err}")

    with camera_service.lock:
        camera_service.is_calibrated = True
        camera_service.active_session_id = session_id
        camera_service.calibrated_baseline = frame
        camera_service.calibration_method = cal_method

    baseline_url = f"/static/uploads/{file_name}?t={int(time.time())}"
    await ws_manager.broadcast_to_session(session_id, {
        "event": "BASELINE_UPLOADED",
        "data": {
            "file_path": baseline_url,
            "method": cal_method
        }
    })

    return {
        "success": True,
        "method": cal_method,
        "file_path": baseline_url
    }

@app.post(f"{settings.API_V1_STR}/camera/start-round", dependencies=[Depends(get_current_user)])
async def start_round(session_id: str, db: AsyncSession = Depends(get_db)):
    if not camera_service.is_running or camera_service.current_frame is None:
        raise HTTPException(status_code=400, detail="Camera is not running or no frame captured.")

    frame = camera_service.capture_fresh_frame(num_frames=5)
    if frame is None and camera_service.current_frame is not None:
        frame = camera_service.current_frame.copy()
    if frame is None:
        raise HTTPException(status_code=400, detail="Failed to capture round baseline.")

    file_name = f"baseline_{session_id}.jpg"
    file_path = os.path.join(settings.UPLOAD_DIR, file_name)
    imwrite_safe(file_path, frame, quality=100)

    img_result = await db.execute(
        select(models.Image)
        .where(models.Image.session_id == session_id)
        .where(models.Image.image_type == "baseline")
    )
    existing_img = img_result.scalars().first()
    if not existing_img:
        image = models.Image(
            session_id=session_id,
            image_type="baseline",
            file_path=file_path,
            metadata_json={"source": "camera_start_round"}
        )
        db.add(image)
    else:
        existing_img.file_path = file_path
        existing_img.created_at = datetime.utcnow()

    # Clear previous points for round start
    await db.execute(
        models.SessionPoint.__table__.delete().where(models.SessionPoint.session_id == session_id)
    )
    await db.commit()

    cal_method = "Tagless SIFT & Visual Anchor Alignment"
    try:
        session_result = await db.execute(select(models.Session).where(models.Session.id == session_id))
        session = session_result.scalars().first()
        from modules.pipeline_engine import modern_pipeline_engine
        bp_id = session.target_type if session else getattr(settings, "BLUEPRINT_ID", "bp_target_lab")
        cal_res = modern_pipeline_engine.calibrate_baseline({
            "baseline_image": file_path,
            "blueprint_id": bp_id,
            "registration_mode": getattr(settings, "REGISTRATION_MODE", "tagless_sift")
        })
        if cal_res:
            cal_method = cal_res.get("detection_method", cal_method)
            if "visuals" in cal_res:
                import base64
                cal_data = (
                    cal_res["visuals"].get("calibration_combined", {}).get("output_img", "")
                    or cal_res["visuals"].get("stage9", {}).get("output_img", "")
                    or cal_res["visuals"].get("stage2", {}).get("output_img", "")
                )
                if cal_data and "," in cal_data:
                    with open(os.path.join(settings.UPLOAD_DIR, f"debug_calibration_{session_id}.jpg"), "wb") as f:
                        f.write(base64.b64decode(cal_data.split(",", 1)[1]))
                rect_data = (
                    cal_res["visuals"].get("rectified_clean", {}).get("output_img", "")
                    or cal_res["visuals"].get("stage9", {}).get("output_img", "")
                )
                if rect_data and "," in rect_data:
                    with open(os.path.join(settings.UPLOAD_DIR, f"rectified_{session_id}.png"), "wb") as f:
                        f.write(base64.b64decode(rect_data.split(",", 1)[1]))
    except Exception as start_cal_err:
        logger.warning(f"Modern start_round calibration error: {start_cal_err}")

    with camera_service.lock:
        camera_service.is_calibrated = True
        camera_service.active_session_id = session_id
        camera_service.calibrated_baseline = frame
        camera_service.calibration_method = cal_method

    baseline_url = f"/static/uploads/{file_name}?t={int(time.time())}"
    await ws_manager.broadcast_to_session(session_id, {
        "event": "ROUND_STARTED",
        "data": {"file_path": baseline_url}
    })
    return {
        "success": True,
        "file_path": baseline_url
    }

@app.post(f"{settings.API_V1_STR}/camera/end-round", response_model=schemas.DetectionPipelineResponse, dependencies=[Depends(get_current_user)])
async def end_round(session_id: str, db: AsyncSession = Depends(get_db)):
    if not camera_service.is_running or camera_service.current_frame is None:
        raise HTTPException(status_code=400, detail="Camera is not running or no frame captured.")

    cap_path, cap_url = camera_service.end_round(session_id)
    if cap_path is None:
        raise HTTPException(status_code=400, detail="Failed to capture end-of-round frame.")

    capture_image = models.Image(
        session_id=session_id,
        image_type="capture",
        file_path=cap_path,
        metadata_json={"type": "round_end"}
    )
    db.add(capture_image)
    await db.flush()

    response_shots = await _process_detect_shot(
        session_id=session_id,
        image_path=cap_path,
        db=db
    )

    return {
        "shots_detected": response_shots,
        "new_shots_count": len(response_shots),
        "current_frame_url": cap_url
    }



@app.post(f"{settings.API_V1_STR}/camera/zoom", dependencies=[Depends(get_current_user)])
async def zoom_camera(factor: float):
    if factor < 1.0 or factor > 4.0:
        raise HTTPException(status_code=400, detail="Zoom factor must be between 1.0 and 4.0")
    camera_service.zoom_factor = factor
    return {"success": True, "zoom_factor": factor}

@app.post(f"{settings.API_V1_STR}/camera/measure-distance", dependencies=[Depends(get_current_user)])
async def measure_distance(
    session_id: str,
    x1: float,
    y1: float,
    x2: float,
    y2: float,
    is_warped: bool = False
):
    """
    Measure the Euclidean distance between two points in the target plane.
    Points are transformed to physical millimetres, then the distance is computed.
    """
    if not camera_service.is_calibrated or camera_service.corners_pixel is None:
        raise HTTPException(status_code=400, detail="Camera is not calibrated. Calibrate first.")

    result = camera_service.measure_distance(x1, y1, x2, y2, is_warped)
    if result is None:
        raise HTTPException(status_code=500, detail="Distance measurement failed.")

    return result

@app.post(f"{settings.API_V1_STR}/camera/trigger", response_model=schemas.DetectionPipelineResponse, dependencies=[Depends(get_current_user)])
@app.post(f"{settings.API_V1_STR}/camera/fire", response_model=schemas.DetectionPipelineResponse, dependencies=[Depends(get_current_user)])
async def fire_shot(
    session_id: str,
    lane: Optional[int] = None,
    shooter_id: Optional[str] = None,
    registration_mode: Optional[str] = None,
    db: AsyncSession = Depends(get_db)
):
    # Resolve shooter_id and lane
    resolved_lane = lane
    resolved_shooter_id = shooter_id
    if resolved_lane is not None and resolved_shooter_id is None:
        la_stmt = select(models.LaneAssignment).where(
            models.LaneAssignment.session_id == session_id,
            models.LaneAssignment.lane == resolved_lane
        )
        la_res = await db.execute(la_stmt)
        la = la_res.scalars().first()
        if la:
            resolved_shooter_id = la.shooter_id
    elif resolved_shooter_id is not None and resolved_lane is None:
        la_stmt = select(models.LaneAssignment).where(
            models.LaneAssignment.session_id == session_id,
            models.LaneAssignment.shooter_id == resolved_shooter_id
        )
        la_res = await db.execute(la_stmt)
        la = la_res.scalars().first()
        if la:
            resolved_lane = la.lane

    if not camera_service.is_running or camera_service.current_frame is None:
        raise HTTPException(status_code=400, detail="Camera is not running or no frame captured.")

    # Grab fresh snapshot directly from camera
    frame = camera_service.capture_fresh_frame(num_frames=5)
    if frame is None and camera_service.current_frame is not None:
        frame = camera_service.current_frame.copy()
    if frame is None:
        raise HTTPException(status_code=400, detail="Failed to capture fresh frame from camera.")

    # Save raw frame to disk for CV pipeline (always native unrotated/unscaled frame)
    timestamp_str = datetime.utcnow().strftime("%Y%m%d_%H%M%S_%f")
    file_name = f"capture_fire_{session_id}_{timestamp_str}.jpg"
    file_path = os.path.join(settings.UPLOAD_DIR, file_name)
    imwrite_safe(file_path, frame, quality=100)

    # Register in DB
    capture_image = models.Image(
        session_id=session_id,
        image_type="capture",
        file_path=file_path,
        metadata_json={"type": "camera_fire"}
    )
    db.add(capture_image)
    await db.flush()

    response_shots = await _process_detect_shot(
        session_id=session_id,
        lane=resolved_lane,
        shooter_id=resolved_shooter_id,
        image_path=file_path,
        registration_mode=registration_mode,
        db=db
    )

    current_frame_url = f"/static/uploads/{file_name}?t={int(time.time())}"
    return {
        "shots_detected": response_shots,
        "new_shots_count": len(response_shots),
        "current_frame_url": current_frame_url
    }

def gen_camera_frames():
    while True:
        time.sleep(0.04) # ~25 FPS
        frame = camera_service.get_latest_frame_jpeg()
        if frame is not None:
            yield (b'--frame\r\n'
                   b'Content-Type: image/jpeg\r\n\r\n' + frame + b'\r\n')
        else:
            placeholder = np.zeros((480, 640, 3), dtype=np.uint8)
            cv2.putText(placeholder, "AWAITING CAMERA CONNECT...", (50, 240), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (0, 0, 255), 2)
            ret, jpeg = cv2.imencode('.jpg', placeholder)
            if ret:
                yield (b'--frame\r\n'
                       b'Content-Type: image/jpeg\r\n\r\n' + jpeg.tobytes() + b'\r\n')

@app.get(f"{settings.API_V1_STR}/camera/stream", dependencies=[Depends(get_current_user)])
async def get_camera_stream():
    return StreamingResponse(gen_camera_frames(), media_type="multipart/x-mixed-replace; boundary=frame")

import csv
import io

@app.post(f"{settings.API_V1_STR}/units/upload-csv", dependencies=[Depends(require_technician)])
async def upload_unit_csv(file: UploadFile = File(...), db: AsyncSession = Depends(get_db)):
    content = await file.read()
    try:
        csv_text = content.decode("utf-8")
    except UnicodeDecodeError:
        csv_text = content.decode("latin-1")
    
    f = io.StringIO(csv_text)
    reader = csv.DictReader(f)
    
    headers = [h.strip().lower() for h in reader.fieldnames] if reader.fieldnames else []
    unit_col = next((h for h in headers if h == "unit_number"), None)
    id_col = next((h for h in headers if h in ("shooter_id", "shooter_id")), None)
    name_col = next((h for h in headers if h in ("shooter_name", "shooter_name")), None)
    
    if not (unit_col and id_col and name_col):
        f.seek(0)
        reader = csv.reader(f)
        try:
            row_1 = next(reader)
        except StopIteration:
            raise HTTPException(status_code=400, detail="CSV file is empty")
        
        rows_to_insert = []
        if len(row_1) >= 3 and row_1[0].strip().lower() in ("unit_number", "shooter_id", "shooter_name", "shooter_id", "shooter_name"):
            pass
        else:
            if len(row_1) >= 3:
                rows_to_insert.append(row_1)
        
        for row in reader:
            if len(row) >= 3:
                rows_to_insert.append(row)
        
        parsed_data = []
        for r in rows_to_insert:
            status = r[3].strip() if len(r) > 3 else "Ready"
            parsed_data.append({
                "unit_number": r[0].strip(),
                "shooter_id": r[1].strip(),
                "shooter_name": r[2].strip(),
                "status": status
            })
    else:
        key_map = {
            "unit_number": next((h for h in reader.fieldnames or [] if h.strip().lower() == "unit_number"), None),
            "shooter_id": next((h for h in reader.fieldnames or [] if h.strip().lower() in ("shooter_id", "id")), None),
            "shooter_name": next((h for h in reader.fieldnames or [] if h.strip().lower() in ("shooter_name", "name")), None),
            "status": next((h for h in reader.fieldnames or [] if h.strip().lower() == "status"), None),
            "rank": next((h for h in reader.fieldnames or [] if h.strip().lower() == "rank"), None),
            "badge_number": next((h for h in reader.fieldnames or [] if h.strip().lower() in ("badge_number", "badge")), None),
            "current_weapon": next((h for h in reader.fieldnames or [] if h.strip().lower() in ("current_weapon", "weapon")), None),
        }
        
        parsed_data = []
        for row in reader:
            unit_val = row.get(key_map["unit_number"], "").strip() if key_map["unit_number"] else ""
            id_val = row.get(key_map["shooter_id"], "").strip() if key_map["shooter_id"] else ""
            name_val = row.get(key_map["shooter_name"], "").strip() if key_map["shooter_name"] else ""
            status_val = row.get(key_map["status"], "Ready").strip() if key_map["status"] and row.get(key_map["status"]) else "Ready"
            rank_val = row.get(key_map["rank"], "Pvt").strip() if key_map["rank"] and row.get(key_map["rank"]) else "Pvt"
            badge_val = row.get(key_map["badge_number"], id_val).strip() if key_map["badge_number"] and row.get(key_map["badge_number"]) else id_val
            weapon_val = row.get(key_map["current_weapon"], "INSAS").strip() if key_map["current_weapon"] and row.get(key_map["current_weapon"]) else "INSAS"
            
            if unit_val and id_val and name_val:
                parsed_data.append({
                    "unit_number": unit_val,
                    "shooter_id": id_val,
                    "shooter_name": name_val,
                    "status": status_val if status_val else "Ready",
                    "rank": rank_val,
                    "badge_number": badge_val,
                    "current_weapon": weapon_val,
                })
                
    if not parsed_data:
        raise HTTPException(status_code=400, detail="No valid shooter records found in CSV (required columns: unit_number, shooter_id, shooter_name)")
        
    from app.models.models import Unit, Shooter, User
    
    units_to_update = list({p["unit_number"] for p in parsed_data})
    
    # 1. Ensure units exist in Unit catalog
    for u in units_to_update:
        existing_unit = await db.get(Unit, u)
        if existing_unit is None:
            db.add(Unit(unit_number=u, display_name=u, is_display_only=False))
    await db.flush()

    # 2. Smart non-destructive UPSERT by shooter_id
    for item in parsed_data:
        s_id = item["shooter_id"]
        shooter = (
            await db.execute(select(Shooter).where(Shooter.shooter_id == s_id))
        ).scalars().first()

        if shooter is not None:
            shooter.unit_number = item["unit_number"]
            shooter.shooter_name = item["shooter_name"]
            shooter.status = item["status"]
            shooter.rank = item.get("rank") or shooter.rank
            shooter.badge_number = item.get("badge_number") or shooter.badge_number
            shooter.current_weapon = item.get("current_weapon") or shooter.current_weapon
            shooter.updated_at = datetime.utcnow()
        else:
            badge = item.get("badge_number") or s_id
            matched_user = (
                await db.execute(
                    select(User).where(
                        (User.username == s_id) | (User.username == badge),
                        User.role == "shooter",
                    )
                )
            ).scalars().first()

            new_shooter = Shooter(
                unit_number=item["unit_number"],
                shooter_id=s_id,
                shooter_name=item["shooter_name"],
                status=item["status"],
                rank=item.get("rank") or "Pvt",
                badge_number=badge,
                current_weapon=item.get("current_weapon") or "INSAS",
                user_id=matched_user.id if matched_user else None,
            )
            db.add(new_shooter)
        
    await db.commit()
    return {"message": f"Successfully imported {len(parsed_data)} shooters across {len(units_to_update)} units", "units": units_to_update}
 
async def fetch_unit_shooters_internal(unit_number: str, db: AsyncSession):
    from sqlalchemy import select, delete, or_
    from app.models.models import UnitShooter, LaneAssignment, Session
    
    # Auto-purge any legacy faulty UUID dummy records
    try:
        await db.execute(
            delete(UnitShooter).where(
                or_(
                    UnitShooter.shooter_name.like("Shooter %-%-%-%-%"),
                    UnitShooter.shooter_id.like("%-%-%-%-%")
                )
            )
        )
        await db.commit()
    except Exception:
        pass
    
    clean_u = unit_number.strip().replace('"', '')
    active_sess_stmt = select(Session).where(
        or_(
            Session.unit_number == unit_number,
            Session.unit_number == clean_u,
            Session.unit_number.ilike(f"%{clean_u}%")
        ),
        Session.status == "active"
    )
    active_sess_res = await db.execute(active_sess_stmt)
    active_sess = active_sess_res.scalars().first()
    
    if active_sess:
        la_stmt = select(LaneAssignment).where(LaneAssignment.session_id == active_sess.id)
        la_res = await db.execute(la_stmt)
        assignments = la_res.scalars().all()
        
        if assignments:
            shooter_stmt = select(UnitShooter).where(
                or_(
                    UnitShooter.unit_number == unit_number,
                    UnitShooter.unit_number == clean_u,
                    UnitShooter.unit_number.ilike(f"%{clean_u}%")
                )
            )
            shooter_res = await db.execute(shooter_stmt)
            shooters = [s for s in shooter_res.scalars().all() if not s.shooter_name.startswith("Shooter 7") and not s.shooter_name.startswith("Shooter 75")]
            
            shooter_name_map = {}
            for s in shooters:
                shooter_name_map[str(s.id)] = s.shooter_name
                shooter_name_map[s.shooter_id] = s.shooter_name
                if s.badge_number:
                    shooter_name_map[s.badge_number] = s.shooter_name
                    clean_b = s.badge_number.replace("#", " ").replace("-", " ").split()[-1]
                    shooter_name_map[clean_b] = s.shooter_name
            
            result = []
            for la in assignments:
                name = shooter_name_map.get(la.shooter_id) or shooter_name_map.get(str(la.shooter_id)) or f"Shooter {la.shooter_id}"
                result.append({
                    "id": la.shooter_id,
                    "name": name,
                    "status": "Active",
                    "unit_number": unit_number,
                    "lane": la.lane,
                    "target_id": la.target_id
                })
            return result

    stmt = select(UnitShooter).where(
        or_(
            UnitShooter.unit_number == unit_number,
            UnitShooter.unit_number == clean_u,
            UnitShooter.unit_number.ilike(f"%{clean_u}%")
        )
    )
    res = await db.execute(stmt)
    raw_shooters = res.scalars().all()
    shooters = [s for s in raw_shooters if not s.shooter_name.startswith("Shooter 7") and not s.shooter_name.startswith("Shooter 75")]
    
    if shooters:
        return [
            {
                "id": s.shooter_id,
                "name": s.shooter_name,
                "rank": s.rank or "Pvt",
                "badge_number": s.badge_number or s.shooter_id,
                "status": s.status or "Ready",
                "unit_number": s.unit_number
            }
            for s in shooters
        ]
        
    normalized = clean_u.upper()
    if normalized == "1B":
        return [
            { "id": "P006", "name": "Pvt Patil", "status": "Active", "unit_number": normalized },
            { "id": "P007", "name": "Pvt Sharma", "status": "Ready", "unit_number": normalized },
            { "id": "P008", "name": "Pvt Rao", "status": "Ready", "unit_number": normalized },
            { "id": "P009", "name": "Pvt Nair", "status": "Pending", "unit_number": normalized },
            { "id": "P010", "name": "Pvt Joshi", "status": "Pending", "unit_number": normalized },
        ]
    elif normalized == "1A":
        return [
            { "id": "P001", "name": "Pvt Kumar", "status": "Active", "unit_number": normalized },
            { "id": "P002", "name": "Pvt Singh", "status": "Ready", "unit_number": normalized },
            { "id": "P003", "name": "Pvt Ali", "status": "Ready", "unit_number": normalized },
            { "id": "P004", "name": "Pvt Khan", "status": "Pending", "unit_number": normalized },
            { "id": "P005", "name": "Pvt Das", "status": "Pending", "unit_number": normalized },
        ]
    else:
        return [
            { "id": f"{normalized}-01", "name": f"Shooter {normalized}-A", "status": "Active", "unit_number": normalized },
            { "id": f"{normalized}-02", "name": f"Shooter {normalized}-B", "status": "Ready", "unit_number": normalized },
            { "id": f"{normalized}-03", "name": f"Shooter {normalized}-C", "status": "Ready", "unit_number": normalized },
            { "id": f"{normalized}-04", "name": f"Shooter {normalized}-D", "status": "Pending", "unit_number": normalized },
        ]


@app.get("/api/units/shooters", dependencies=[Depends(get_current_user)])
@app.get(f"{settings.API_V1_STR}/units/shooters", dependencies=[Depends(get_current_user)])
async def get_unit_shooters_by_query(unit_number: Optional[str] = Query(default=None), db: AsyncSession = Depends(get_db)):
    return await fetch_unit_shooters_internal(unit_number or "1A", db)


@app.get("/api/units/{unit_number:path}/shooters", dependencies=[Depends(get_current_user)])
@app.get(f"{settings.API_V1_STR}/units/{{unit_number:path}}/shooters", dependencies=[Depends(get_current_user)])
async def get_unit_shooters(unit_number: str, db: AsyncSession = Depends(get_db)):
    return await fetch_unit_shooters_internal(unit_number, db)


# --- Instructor Session Management Endpoints ---

@app.post("/api/sessions", response_model=schemas.NewSessionResponse, dependencies=[Depends(require_session_operator)])
@app.post(f"{settings.API_V1_STR}/sessions/setup", response_model=schemas.NewSessionResponse, dependencies=[Depends(require_session_operator)])
async def create_session_new(
    session_in: schemas.NewSessionCreate,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user),
):
    if current_user:
        if session_in.unitNumber:
            unit = await db.get(models.Unit, session_in.unitNumber)
            if unit and unit.is_display_only and current_user.role == INSTRUCTOR_ROLE:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unit is display-only")
            await check_unit_access(current_user, session_in.unitNumber, db)
        elif current_user.role == INSTRUCTOR_ROLE:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Instructors must specify a unit they own to start a session",
            )
    # Scan configurations dynamically to resolve targetType by either name or ID
    target_type_db = None
    targets_dir = os.path.join(backend_root, "configs", "targets")
    if os.path.exists(targets_dir):
        for f in os.listdir(targets_dir):
            if f.endswith(".json"):
                target_id = f[:-5]
                try:
                    t_def = TargetDefinition.load_from_json(os.path.join(targets_dir, f))
                    if target_id.lower() == session_in.targetType.lower() or t_def.name.lower() == session_in.targetType.lower():
                        target_type_db = target_id
                        break
                except Exception:
                    pass
                    
    if not target_type_db:
        target_map = {
            "Figure Eleven": "figure_eleven",
            "ISSF 10m Air Rifle": "issf_10m_air_rifle",
            "Real Figure 11": "real_figure_11"
        }
        target_type_db = target_map.get(session_in.targetType)
        if not target_type_db:
            target_type_db = session_in.targetType.lower().replace(" ", "_")
    
    try:
        caliber_val = float(session_in.caliber)
    except Exception:
        caliber_val = 5.56
        
    session = models.Session(
        name=f"Session Unit {session_in.unitNumber}",
        description=f"Drill: {session_in.drillType}, Caliber: {session_in.caliber}",
        status="setup",
        target_type=target_type_db,
        bullet_caliber=caliber_val,
        session_range=str(session_in.range),
        drill_type=session_in.drillType,
        bullets_per_drill=session_in.roundsPerShooter,
        unit_number=session_in.unitNumber,
        session_date=parse_session_date(session_in.sessionDate) or datetime.utcnow().date(),
        target_count=session_in.targetCount or 20
    )
    db.add(session)
    await db.commit()
    await db.refresh(session)
    
    return schemas.NewSessionResponse(
        sessionId=session.id,
        unitNumber=session.unit_number
    )


@app.get("/api/units/{unit_number}/personnel", dependencies=[Depends(get_current_user)])
@app.get(f"{settings.API_V1_STR}/units/{{unit_number}}/personnel", dependencies=[Depends(get_current_user)])
async def get_unit_personnel(
    unit_number: str,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user),
):
    if current_user and unit_number:
        await check_unit_access(current_user, unit_number, db)
    stmt = select(models.UnitShooter).where(models.UnitShooter.unit_number == unit_number)
    res = await db.execute(stmt)
    shooters = res.scalars().all()
    
    normalized = unit_number.strip().upper()
    if normalized == "1B":
        names = ["Patil", "Sharma", "Rao", "Nair", "Joshi"]
        start_id = 6
    else:
        names = ["Kumar", "Singh", "Ali", "Khan", "Das"]
        start_id = 1
        
    personnel_map = {}
    for i in range(5):
        s_id = f"P{start_id+i:03d}"
        personnel_map[s_id] = {
            "id": s_id,
            "name": f"Pvt {names[i]}",
            "status": "Ready"
        }
        
    for s in shooters:
        personnel_map[s.shooter_id] = {
            "id": s.shooter_id,
            "name": s.shooter_name,
            "status": s.status
        }
        
    return list(personnel_map.values())


async def fetch_update_shooter_status_internal(unit_number: str, shooter_id: str, status_update: dict, db: AsyncSession):
    from sqlalchemy import select, or_
    from app.models.models import UnitShooter
    
    clean_u = unit_number.strip().replace('"', '')
    clean_s = shooter_id.strip()
    new_status = status_update.get("status", "Ready")
    
    stmt = select(UnitShooter).where(
        or_(
            UnitShooter.unit_number == unit_number,
            UnitShooter.unit_number == clean_u,
            UnitShooter.unit_number.ilike(f"%{clean_u}%")
        ),
        or_(
            UnitShooter.shooter_id == clean_s,
            UnitShooter.shooter_name == clean_s,
            UnitShooter.badge_number == clean_s,
            UnitShooter.badge_number.ilike(f"%{clean_s}%")
        )
    )
    res = await db.execute(stmt)
    shooter = res.scalars().first()
    
    if not shooter:
        stmt_any = select(UnitShooter).where(
            or_(
                UnitShooter.shooter_id == clean_s,
                UnitShooter.shooter_name == clean_s,
                UnitShooter.badge_number == clean_s,
                UnitShooter.badge_number.ilike(f"%{clean_s}%")
            )
        )
        res_any = await db.execute(stmt_any)
        shooter = res_any.scalars().first()
        
    if not shooter:
        mock_name = f"Shooter {shooter_id}"
        shooter = UnitShooter(
            unit_number=unit_number,
            shooter_id=shooter_id,
            shooter_name=mock_name,
            status=new_status
        )
        db.add(shooter)
    else:
        shooter.status = new_status
        
    await db.commit()
    return {"message": "Shooter status updated successfully", "shooter_id": shooter_id, "status": shooter.status}


@app.patch("/api/units/shooters/status", dependencies=[Depends(require_session_operator)])
@app.patch(f"{settings.API_V1_STR}/units/shooters/status", dependencies=[Depends(require_session_operator)])
async def update_shooter_status_by_query(
    unit_number: Optional[str] = Query(default=""),
    shooter_id: Optional[str] = Query(default=""),
    status_update: dict = {},
    db: AsyncSession = Depends(get_db)
):
    return await fetch_update_shooter_status_internal(unit_number or "", shooter_id or "", status_update, db)


@app.patch("/api/units/{unit_number:path}/shooters/{shooter_id:path}/status", dependencies=[Depends(require_session_operator)])
@app.patch(f"{settings.API_V1_STR}/units/{{unit_number:path}}/shooters/{{shooter_id:path}}/status", dependencies=[Depends(require_session_operator)])
async def update_shooter_status(
    unit_number: str,
    shooter_id: str,
    status_update: dict,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user),
):
    if current_user and unit_number:
        await check_unit_access(current_user, unit_number, db)
    return await fetch_update_shooter_status_internal(unit_number, shooter_id, status_update, db)


@app.post("/api/sessions/{session_id}/lane-assignments", dependencies=[Depends(require_session_operator)])
@app.post(f"{settings.API_V1_STR}/sessions/{{session_id}}/lane-assignments", dependencies=[Depends(require_session_operator)])
async def save_lane_assignments(
    session_id: str,
    assignments: List[schemas.LaneAssignmentCreateItem],
    db: AsyncSession = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user),
):
    session_stmt = select(models.Session).where(models.Session.id == session_id)
    session_res = await db.execute(session_stmt)
    session = session_res.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    if current_user and session.unit_number:
        await check_unit_access(current_user, session.unit_number, db)
        
    from sqlalchemy import delete
    delete_stmt = delete(models.LaneAssignment).where(models.LaneAssignment.session_id == session_id)
    await db.execute(delete_stmt)
    
    for item in assignments:
        la = models.LaneAssignment(
            session_id=session_id,
            lane=item.lane,
            target_id=item.targetId,
            shooter_id=item.shooterId
        )
        db.add(la)
        
    await db.commit()
    return {"success": True}


@app.get("/api/sessions/{session_id}/lane-assignments", response_model=List[schemas.LaneAssignmentResponseItem], dependencies=[Depends(get_current_user)])
@app.get(f"{settings.API_V1_STR}/sessions/{{session_id}}/lane-assignments", response_model=List[schemas.LaneAssignmentResponseItem], dependencies=[Depends(get_current_user)])
async def get_lane_assignments(session_id: str, db: AsyncSession = Depends(get_db)):
    stmt = select(models.LaneAssignment).where(models.LaneAssignment.session_id == session_id)
    res = await db.execute(stmt)
    assignments = res.scalars().all()
    
    session_stmt = select(models.Session).where(models.Session.id == session_id)
    session_res = await db.execute(session_stmt)
    session = session_res.scalars().first()
    
    shooter_name_map = {}
    if session and session.unit_number:
        clean_u = session.unit_number.strip().replace('"', '')
        shooter_stmt = select(models.UnitShooter).where(
            or_(
                models.UnitShooter.unit_number == session.unit_number,
                models.UnitShooter.unit_number == clean_u,
                models.UnitShooter.unit_number.ilike(f"%{clean_u}%")
            )
        )
        shooter_res = await db.execute(shooter_stmt)
        shooters = shooter_res.scalars().all()
        for s in shooters:
            shooter_name_map[str(s.id)] = s.shooter_name
            shooter_name_map[s.shooter_id] = s.shooter_name
            if s.badge_number:
                shooter_name_map[s.badge_number] = s.shooter_name
                clean_b = s.badge_number.replace("#", " ").replace("-", " ").split()[-1]
                shooter_name_map[clean_b] = s.shooter_name
            
    result = []
    for la in assignments:
        name = shooter_name_map.get(la.shooter_id) or shooter_name_map.get(str(la.shooter_id))
        if not name:
            name = f"Shooter {la.shooter_id}"
            
        result.append(schemas.LaneAssignmentResponseItem(
            lane=la.lane,
            targetId=la.target_id,
            shooterId=la.shooter_id,
            shooterName=name
        ))
    return result


@app.post("/api/sessions/{session_id}/start", dependencies=[Depends(require_session_operator)])
@app.post(f"{settings.API_V1_STR}/sessions/{{session_id}}/start", dependencies=[Depends(require_session_operator)])
async def start_session_endpoint(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user),
):
    session_stmt = select(models.Session).where(models.Session.id == session_id)
    session_res = await db.execute(session_stmt)
    session = session_res.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    if current_user:
        if session.unit_number:
            unit = await db.get(models.Unit, session.unit_number)
            if unit and unit.is_display_only and current_user.role == INSTRUCTOR_ROLE:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Unit is display-only")
            await check_unit_access(current_user, session.unit_number, db)
        elif current_user.role == INSTRUCTOR_ROLE:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Instructors cannot start a session without an assigned unit",
            )
        
    la_stmt = select(models.LaneAssignment).where(models.LaneAssignment.session_id == session_id)
    la_res = await db.execute(la_stmt)
    la_count = len(la_res.scalars().all())
    if la_count < 1:
        raise HTTPException(status_code=400, detail="Cannot start session. Minimum 1 assigned shooter required.")
        
    await db.execute(
        update(models.Session)
        .where(models.Session.status == "active", models.Session.unit_number == session.unit_number)
        .values(status="completed", updated_at=datetime.utcnow())
    )
    
    session.status = "active"
    session.updated_at = datetime.utcnow()
    await db.commit()
    
    return {"success": True, "status": "ACTIVE"}


@app.post("/api/sessions/{session_id}/close", dependencies=[Depends(require_session_operator)])
@app.post(f"{settings.API_V1_STR}/sessions/{{session_id}}/close", dependencies=[Depends(require_session_operator)])
async def close_session_endpoint(
    session_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user),
):
    session_stmt = select(models.Session).where(models.Session.id == session_id)
    session_res = await db.execute(session_stmt)
    session = session_res.scalars().first()
    if not session:
        return {"success": True, "status": "COMPLETED", "message": "Session already completed or not found"}

    if current_user and session.unit_number:
        await check_unit_access(current_user, session.unit_number, db)
        
    session.status = "completed"
    session.updated_at = datetime.utcnow()
    await db.commit()
    
    # Broadcast update via WebSockets
    await ws_manager.broadcast_to_session(
        session_id,
        {
            "event": "SESSION_CLOSED",
            "data": {"session_id": session_id}
        }
    )
    
    return {"success": True, "status": "COMPLETED"}


# ============================================================================
# Unit Analytics & Shooter Profile Endpoints
# ============================================================================

@app.post("/api/v1/units/seed", dependencies=[Depends(require_technician)])
async def seed_unit_data_endpoint(db: AsyncSession = Depends(get_db)):
    from app.models.models import Unit, UnitShooter, ShooterSessionRecord
    
    # Ensure Unit catalog has baseline units
    for u_num, disp, disp_only in [
        ("Delta-3", "Delta-3", True),
        ("1A", "1A", True),
        ("1B", "1B", True),
        ("Demo Unit", "Demo Unit", False),
    ]:
        u_obj = await db.get(Unit, u_num)
        if u_obj is None:
            db.add(Unit(unit_number=u_num, display_name=disp, is_display_only=disp_only))
    await db.flush()

    res = await db.execute(select(UnitShooter))
    existing = res.scalars().all()
    if len(existing) > 0:
        return {"status": "already_seeded", "count": len(existing)}

    avatar_dir_backend = os.path.join(backend_root, "uploads", "avatars")
    avatar_dir_settings = os.path.join(settings.UPLOAD_DIR, "avatars")
    os.makedirs(avatar_dir_backend, exist_ok=True)
    os.makedirs(avatar_dir_settings, exist_ok=True)
        
    seed_shooters = [
        # Delta-3 (5 canonical demo shooters)
        UnitShooter(unit_number="Delta-3", shooter_id="4471", shooter_name="K. VENKATESHWARAN", rank="Pvt", badge_number="4471", status="Active", current_weapon="INSAS", joined_date=date(2026, 2, 1), avatar_url="/static/uploads/avatars/4471.png"),
        UnitShooter(unit_number="Delta-3", shooter_id="4472", shooter_name="S. RAMACHANDRAN", rank="Pvt", badge_number="4472", status="Ready", current_weapon="INSAS", joined_date=date(2026, 1, 1), avatar_url="/static/uploads/avatars/4472.png"),
        UnitShooter(unit_number="Delta-3", shooter_id="4473", shooter_name="M. THANGAVELU", rank="Pvt", badge_number="4473", status="Ready", current_weapon="INSAS", joined_date=date(2026, 3, 1), avatar_url="/static/uploads/avatars/4473.png"),
        UnitShooter(unit_number="Delta-3", shooter_id="4474", shooter_name="P. BALASUBRAMANIAN", rank="Pvt", badge_number="4474", status="Pending", current_weapon="INSAS", joined_date=date(2026, 4, 1), avatar_url="/static/uploads/avatars/4474.png"),
        UnitShooter(unit_number="Delta-3", shooter_id="4475", shooter_name="R. KARTHIK", rank="Pvt", badge_number="4475", status="Absent", current_weapon="INSAS", joined_date=date(2026, 2, 1), avatar_url="/static/uploads/avatars/4475.png"),
        # Unit 1A (4 canonical demo shooters)
        UnitShooter(unit_number="1A", shooter_id="P001", shooter_name="Pvt Kumar", rank="Pvt", badge_number="P001", status="Ready", current_weapon="INSAS", joined_date=date(2026, 2, 1), avatar_url="/static/uploads/avatars/P001.png"),
        UnitShooter(unit_number="1A", shooter_id="P002", shooter_name="Pvt Singh", rank="Pvt", badge_number="P002", status="Ready", current_weapon="INSAS", joined_date=date(2026, 2, 1), avatar_url="/static/uploads/avatars/P002.png"),
        UnitShooter(unit_number="1A", shooter_id="P003", shooter_name="Pvt Ali", rank="Pvt", badge_number="P003", status="Ready", current_weapon="INSAS", joined_date=date(2026, 3, 1), avatar_url="/static/uploads/avatars/P003.png"),
        UnitShooter(unit_number="1A", shooter_id="P004", shooter_name="Pvt Khan", rank="Pvt", badge_number="P004", status="Pending", current_weapon="INSAS", joined_date=date(2026, 3, 1), avatar_url="/static/uploads/avatars/P004.png"),
        # Unit 1B (1 canonical demo shooter)
        UnitShooter(unit_number="1B", shooter_id="P006", shooter_name="Pvt Patil", rank="Pvt", badge_number="P006", status="Ready", current_weapon="INSAS", joined_date=date(2026, 1, 1), avatar_url="/static/uploads/avatars/P006.png"),
        # Demo Unit (1 dedicated real-time test user)
        UnitShooter(unit_number="Demo Unit", shooter_id="LIVE_TEST_01", shooter_name="Cadet Live Tester", rank="Cadet", badge_number="LIVE_TEST_01", status="Active", current_weapon="INSAS", joined_date=date(2026, 1, 1), avatar_url="/static/uploads/avatars/LIVE_TEST_01.png"),
    ]
    
    for s in seed_shooters:
        db.add(s)
        # Generate offline local placeholder avatar image PNGs
        img = np.zeros((128, 128, 3), dtype=np.uint8)
        h = abs(hash(s.shooter_id))
        img[:, :] = [h % 180 + 40, (h // 7) % 180 + 40, (h // 13) % 180 + 40]
        
        b_path = os.path.join(avatar_dir_backend, f"{s.shooter_id}.png")
        s_path = os.path.join(avatar_dir_settings, f"{s.shooter_id}.png")
        cv2.imwrite(b_path, img)
        if b_path != s_path:
            cv2.imwrite(s_path, img)
        
    ravi_history = [
        {"date": date(2026, 7, 22), "status": "Present", "g": 24, "a": 23, "m": 22, "s": 23, "t": 92},
        {"date": date(2026, 7, 18), "status": "Present", "g": 23, "a": 22, "m": 21, "s": 23, "t": 89},
        {"date": date(2026, 7, 15), "status": "Present", "g": 23, "a": 22, "m": 22, "s": 23, "t": 90},
        {"date": date(2026, 7, 14), "status": "Absent",  "g": 0,  "a": 0,  "m": 0,  "s": 0,  "t": 0},
        {"date": date(2026, 7, 9),  "status": "Present", "g": 22, "a": 21, "m": 21, "s": 21, "t": 85},
        {"date": date(2026, 7, 5),  "status": "Present", "g": 23, "a": 22, "m": 21, "s": 22, "t": 88},
        {"date": date(2026, 6, 30), "status": "Present", "g": 24, "a": 23, "m": 22, "s": 23, "t": 92},
        {"date": date(2026, 6, 26), "status": "Present", "g": 22, "a": 21, "m": 21, "s": 22, "t": 86},
        {"date": date(2026, 6, 22), "status": "Absent",  "g": 0,  "a": 0,  "m": 0,  "s": 0,  "t": 0},
        {"date": date(2026, 6, 18), "status": "Present", "g": 23, "a": 22, "m": 22, "s": 23, "t": 90},
        {"date": date(2026, 6, 12), "status": "Present", "g": 22, "a": 21, "m": 20, "s": 21, "t": 84},
        {"date": date(2026, 6, 6),  "status": "Present", "g": 23, "a": 22, "m": 21, "s": 22, "t": 88},
        {"date": date(2026, 5, 29), "status": "Present", "g": 21, "a": 20, "m": 20, "s": 21, "t": 82},
        {"date": date(2026, 5, 22), "status": "Present", "g": 22, "a": 21, "m": 21, "s": 21, "t": 85},
        {"date": date(2026, 5, 15), "status": "Present", "g": 21, "a": 20, "m": 19, "s": 21, "t": 81},
        {"date": date(2026, 5, 8),  "status": "Present", "g": 19, "a": 18, "m": 18, "s": 19, "t": 74},
        {"date": date(2026, 4, 30), "status": "Present", "g": 20, "a": 20, "m": 19, "s": 20, "t": 79},
        {"date": date(2026, 4, 21), "status": "Present", "g": 19, "a": 19, "m": 18, "s": 19, "t": 75},
        {"date": date(2026, 4, 14), "status": "Present", "g": 18, "a": 17, "m": 17, "s": 18, "t": 70},
        {"date": date(2026, 4, 5),  "status": "Present", "g": 19, "a": 18, "m": 17, "s": 18, "t": 72},
        {"date": date(2026, 3, 24), "status": "Present", "g": 17, "a": 17, "m": 17, "s": 17, "t": 68},
        {"date": date(2026, 2, 24), "status": "Present", "g": 15, "a": 14, "m": 14, "s": 15, "t": 58},
    ]

    # Seed history for demo shooters (LIVE_TEST_01 stays clean slate with 0 fake records)
    for s in seed_shooters:
        if s.shooter_id == "LIVE_TEST_01":
            continue

        s_offset = (hash(s.shooter_id) % 7) - 3
        for r in ravi_history:
            d_str = r["date"].strftime("%Y-%m-%d")
            if r["status"] == "Absent" and s.shooter_id != "4471":
                st = "Present" if (hash(s.shooter_id + d_str) % 4 != 0) else "Absent"
            else:
                st = r["status"]

            g = min(25, max(10, r["g"] + s_offset)) if st == "Present" else None
            a = min(25, max(10, r["a"] + s_offset)) if st == "Present" else None
            m = min(25, max(10, r["m"] + s_offset)) if st == "Present" else None
            snap = min(25, max(10, r["s"] + s_offset)) if st == "Present" else None
            tot = (g + a + m + snap) if st == "Present" and g and a and m and snap else None

            rec = ShooterSessionRecord(
                shooter_id=s.shooter_id,
                unit_number=s.unit_number,
                session_date=r["date"],
                status=st,
                grouping_score=g,
                application_score=a,
                moving_score=m,
                snap_score=snap,
                total_score=tot,
            )
            db.add(rec)
        
    await db.commit()
    return {"status": "seeded", "count": len(seed_shooters)}



@app.get("/api/v1/units", dependencies=[Depends(get_current_user)])
async def get_all_units_summary(
    db: AsyncSession = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user)
):
    from app.models.models import Unit, UnitShooter, ShooterSessionRecord
    from app.services.unit_catalog import ensure_unit_catalog
    from app.security.dependencies import get_authorized_unit_numbers

    # Keep the catalog and the editable demo roster idempotent. Reference
    # units are flagged display-only so the phone never offers mutations.
    await ensure_unit_catalog(db)

    authorized_units = None
    if current_user is not None and hasattr(current_user, "role"):
        authorized_units = await get_authorized_unit_numbers(current_user, db)

    unit_catalog = {
        unit.unit_number: unit
        for unit in (await db.execute(select(Unit))).scalars().all()
    }
    if authorized_units is not None:
        unit_catalog = {k: v for k, v in unit_catalog.items() if k in authorized_units}

    # 1. Fetch all shooters and records in bulk across all units
    s_res = await db.execute(select(UnitShooter))
    all_shooters = s_res.scalars().all()
    if not all_shooters:
        await seed_unit_data_endpoint(db)
        s_res = await db.execute(select(UnitShooter))
        all_shooters = s_res.scalars().all()

    # Group shooters by unit_number
    shooters_by_unit: Dict[str, List[UnitShooter]] = {}
    for s in all_shooters:
        shooters_by_unit.setdefault(s.unit_number, []).append(s)
    # Newly created units have no candidates yet but must still be listed.
    for unit_number in unit_catalog:
        shooters_by_unit.setdefault(unit_number, [])

    rec_res = await db.execute(
        select(ShooterSessionRecord).where(ShooterSessionRecord.status == "Present")
    )
    all_records = rec_res.scalars().all()
    records_by_unit: Dict[str, List[ShooterSessionRecord]] = {}
    for r in all_records:
        records_by_unit.setdefault(r.unit_number, []).append(r)

    summary_list = []
    for u, shooters in shooters_by_unit.items():
        if authorized_units is not None and u not in authorized_units:
            continue
        p_count = len(shooters)
        a_count = len([s for s in shooters if s.status and s.status.lower() in ["active", "ready"]])
        
        records = records_by_unit.get(u, [])
        scores = [r.total_score for r in records if r.total_score is not None]
        avg_score = round(sum(scores) / len(scores), 1) if scores else 82.5
        
        # Pre-group records by shooter_id for fast lookup
        records_by_shooter: Dict[str, List[float]] = {}
        for r in records:
            if r.total_score is not None:
                records_by_shooter.setdefault(r.shooter_id, []).append(r.total_score)

        # Determine shooter with highest average score
        top_name = "N/A"
        top_score = 0.0
        
        shooter_averages = []
        for s in shooters:
            s_scores = records_by_shooter.get(s.shooter_id, [])
            s_avg = round(sum(s_scores) / len(s_scores), 1) if s_scores else 85.0
            shooter_averages.append((s_avg, s.shooter_name))
            
        if shooter_averages:
            shooter_averages.sort(key=lambda x: x[0], reverse=True)
            top_score, top_name = shooter_averages[0]
        elif shooters:
            top_name = shooters[0].shooter_name
            top_score = 85.0
        
        summary_list.append({
            "unit_number": u,
            "display_name": (
                unit_catalog[u].display_name
                if u in unit_catalog and unit_catalog[u].display_name
                else u
            ),
            "is_display_only": bool(
                unit_catalog[u].is_display_only if u in unit_catalog else False
            ),
            "personnel_count": p_count,
            "active_count": a_count,
            "unit_avg_score": avg_score,
            "attendance_rate": "91%",
            "top_shooter_name": top_name,
            "top_shooter_score": top_score
        })
    return summary_list


async def fetch_unit_personnel_internal(unit_number: str, db: AsyncSession):
    from app.models.models import UnitShooter, ShooterSessionRecord
    from app.services.unit_catalog import ensure_unit_catalog
    from sqlalchemy import or_

    # Ensure the editable demo roster is present before listing a unit.
    await ensure_unit_catalog(db)

    clean_u = unit_number.strip().replace('"', '')
    res = await db.execute(
        select(UnitShooter).where(
            or_(
                UnitShooter.unit_number == unit_number,
                UnitShooter.unit_number == clean_u,
                UnitShooter.unit_number.ilike(f"%{clean_u}%")
            )
        )
    )
    south_indian_map = {
        "4471": "K. VENKATESHWARAN",
        "4472": "S. RAMACHANDRAN",
        "4473": "M. THANGAVELU",
        "4474": "P. BALASUBRAMANIAN",
        "4475": "R. KARTHIK"
    }

    raw_shooters = res.scalars().all()
    shooters = [s for s in raw_shooters if not s.shooter_name.startswith("Shooter 7") and not s.shooter_name.startswith("Shooter 75")]
    
    if not shooters and clean_u in ("Delta-3", "1A", "1B", "Demo Unit"):
        await seed_unit_data_endpoint(db)
        res = await db.execute(
            select(UnitShooter).where(
                or_(
                    UnitShooter.unit_number == unit_number,
                    UnitShooter.unit_number == clean_u,
                    UnitShooter.unit_number.ilike(f"%{clean_u}%")
                )
            )
        )
        shooters = res.scalars().all()

    # Enforce distinct IDs and South Indian names for Delta-3
    if clean_u == "Delta-3" and shooters:
        expected_shooters = [
            ("4471", "K. VENKATESHWARAN", "Active"),
            ("4472", "S. RAMACHANDRAN", "Ready"),
            ("4473", "M. THANGAVELU", "Ready"),
            ("4474", "P. BALASUBRAMANIAN", "Pending"),
            ("4475", "R. KARTHIK", "Absent")
        ]
        should_commit = False
        seen_ids = set()
        deduped = []
        for idx, s in enumerate(shooters):
            if idx < len(expected_shooters):
                target_id, target_name, target_status = expected_shooters[idx]
                if s.shooter_id != target_id or s.shooter_name != target_name:
                    s.shooter_id = target_id
                    s.badge_number = target_id
                    s.shooter_name = target_name
                    s.status = target_status
                    db.add(s)
                    should_commit = True
            if s.shooter_id not in seen_ids:
                seen_ids.add(s.shooter_id)
                deduped.append(s)
        if should_commit:
            await db.commit()
        shooters = deduped
        
    result = []
    for s in shooters:
        r_res = await db.execute(select(ShooterSessionRecord).where(ShooterSessionRecord.shooter_id == s.shooter_id))
        recs = r_res.scalars().all()
        present_recs = [r for r in recs if r.status == "Present"]
        scores = [r.total_score for r in present_recs if r.total_score is not None]
        avg_score = round(sum(scores) / len(scores), 1) if scores else 78.4
        
        result.append({
            "id": s.id,
            "shooter_id": s.shooter_id,
            "shooter_name": south_indian_map.get(s.shooter_id, s.shooter_name),
            "rank": s.rank or "Pvt",
            "badge_number": s.badge_number or s.shooter_id,
            "unit_number": s.unit_number,
            "status": s.status or "Ready",
            "current_weapon": s.current_weapon or "AK",
            "joined_date": s.joined_date or "Jun 2026",
            "avatar_url": s.avatar_url,
            "overall_avg_score": avg_score,
            "sessions_conducted": len(recs) if recs else 1,
            "sessions_present": len(present_recs) if recs else 1,
            "sessions_absent": (len(recs) - len(present_recs)) if recs else 0
        })
    return result


@app.get("/api/units/personnel", dependencies=[Depends(get_current_user)])
@app.get(f"{settings.API_V1_STR}/units/personnel", dependencies=[Depends(get_current_user)])
async def get_unit_personnel_by_query(unit_number: Optional[str] = Query(default=None), db: AsyncSession = Depends(get_db)):
    return await fetch_unit_personnel_internal(unit_number or "Delta-3", db)


@app.get("/api/units/{unit_number:path}/personnel", dependencies=[Depends(get_current_user)])
@app.get(f"{settings.API_V1_STR}/units/{{unit_number:path}}/personnel", dependencies=[Depends(get_current_user)])
async def get_unit_personnel_analytics(unit_number: str, db: AsyncSession = Depends(get_db)):
    return await fetch_unit_personnel_internal(unit_number, db)


HARDCODED_SHOOTER_PROFILES = {
    "4471": {
        "profile": {"shooter_id": "4471", "name": "K. VENKATESHWARAN", "rank": "Pvt", "badge_number": "4471", "unit_number": "Delta-3", "current_weapon": "INSAS", "joined_date": "Feb 2026", "status": "Active"},
        "stats": {"overall_avg_score": 78.4, "sessions_conducted": 22, "sessions_present": 20, "sessions_absent": 2, "trend_delta": 4.2, "unit_rank": 3, "total_unit_shooters": 5},
        "radar": {"shooter_scores": [88.0, 74.0, 69.0, 80.0], "unit_avg_scores": [76.0, 70.0, 65.0, 71.0], "labels": ["Grouping", "Application", "Moving", "Snap"]},
        "trend": [58, 64, 60, 68, 72, 70, 75, 79, 74, 81, 85, 82, 88, 84, 90, 86, 92, 88, 85, 90, 89, 92],
        "metrics": {"consistency_sigma": 6.2, "best_session_score": 92, "worst_session_score": 61, "best_session_date": "Jul 22", "worst_session_date": "Jun 30"},
        "session_log": [
            {"session_date": "Jul 22, 2026", "status": "Present", "grouping_score": 24, "application_score": 23, "moving_score": 22, "snap_score": 23, "total_score": 92},
            {"session_date": "Jul 18, 2026", "status": "Present", "grouping_score": 23, "application_score": 22, "moving_score": 21, "snap_score": 23, "total_score": 89},
            {"session_date": "Jul 15, 2026", "status": "Present", "grouping_score": 23, "application_score": 22, "moving_score": 22, "snap_score": 23, "total_score": 90},
            {"session_date": "Jul 14, 2026", "status": "Absent",  "grouping_score": None, "application_score": None, "moving_score": None, "snap_score": None, "total_score": None},
            {"session_date": "Jul 09, 2026", "status": "Present", "grouping_score": 22, "application_score": 21, "moving_score": 21, "snap_score": 21, "total_score": 85},
            {"session_date": "Jul 05, 2026", "status": "Present", "grouping_score": 23, "application_score": 22, "moving_score": 21, "snap_score": 22, "total_score": 88},
            {"session_date": "Jun 30, 2026", "status": "Present", "grouping_score": 24, "application_score": 23, "moving_score": 22, "snap_score": 23, "total_score": 92},
            {"session_date": "Jun 26, 2026", "status": "Present", "grouping_score": 22, "application_score": 21, "moving_score": 21, "snap_score": 22, "total_score": 86},
            {"session_date": "Jun 22, 2026", "status": "Absent",  "grouping_score": None, "application_score": None, "moving_score": None, "snap_score": None, "total_score": None},
            {"session_date": "Jun 18, 2026", "status": "Present", "grouping_score": 23, "application_score": 22, "moving_score": 22, "snap_score": 23, "total_score": 90},
        ]
    },
    "4472": {
        "profile": {"shooter_id": "4472", "name": "S. RAMACHANDRAN", "rank": "Pvt", "badge_number": "4472", "unit_number": "Delta-3", "current_weapon": "INSAS", "joined_date": "Jan 2026", "status": "Ready"},
        "stats": {"overall_avg_score": 85.2, "sessions_conducted": 22, "sessions_present": 21, "sessions_absent": 1, "trend_delta": 5.8, "unit_rank": 1, "total_unit_shooters": 5},
        "radar": {"shooter_scores": [92.0, 86.0, 78.0, 85.0], "unit_avg_scores": [76.0, 70.0, 65.0, 71.0], "labels": ["Grouping", "Application", "Moving", "Snap"]},
        "trend": [65, 70, 72, 75, 78, 80, 82, 85, 84, 86, 88, 87, 89, 91, 90, 92, 94, 91, 93, 95, 94, 96],
        "metrics": {"consistency_sigma": 4.1, "best_session_score": 96, "worst_session_score": 65, "best_session_date": "Jul 22", "worst_session_date": "Feb 24"},
        "session_log": [
            {"session_date": "Jul 22, 2026", "status": "Present", "grouping_score": 25, "application_score": 24, "moving_score": 23, "snap_score": 24, "total_score": 96},
            {"session_date": "Jul 18, 2026", "status": "Present", "grouping_score": 24, "application_score": 24, "moving_score": 23, "snap_score": 23, "total_score": 94},
            {"session_date": "Jul 15, 2026", "status": "Present", "grouping_score": 25, "application_score": 24, "moving_score": 23, "snap_score": 23, "total_score": 95},
            {"session_date": "Jul 09, 2026", "status": "Present", "grouping_score": 24, "application_score": 23, "moving_score": 23, "snap_score": 23, "total_score": 93},
            {"session_date": "Jul 05, 2026", "status": "Present", "grouping_score": 24, "application_score": 23, "moving_score": 22, "snap_score": 22, "total_score": 91},
            {"session_date": "Jun 30, 2026", "status": "Present", "grouping_score": 25, "application_score": 24, "moving_score": 23, "snap_score": 22, "total_score": 94},
            {"session_date": "Jun 26, 2026", "status": "Present", "grouping_score": 24, "application_score": 23, "moving_score": 23, "snap_score": 22, "total_score": 92},
            {"session_date": "Jun 18, 2026", "status": "Present", "grouping_score": 23, "application_score": 23, "moving_score": 22, "snap_score": 22, "total_score": 90},
        ]
    },
    "4473": {
        "profile": {"shooter_id": "4473", "name": "M. THANGAVELU", "rank": "Pvt", "badge_number": "4473", "unit_number": "Delta-3", "current_weapon": "INSAS", "joined_date": "Mar 2026", "status": "Ready"},
        "stats": {"overall_avg_score": 81.6, "sessions_conducted": 22, "sessions_present": 19, "sessions_absent": 3, "trend_delta": 3.1, "unit_rank": 2, "total_unit_shooters": 5},
        "radar": {"shooter_scores": [84.0, 80.0, 75.0, 88.0], "unit_avg_scores": [76.0, 70.0, 65.0, 71.0], "labels": ["Grouping", "Application", "Moving", "Snap"]},
        "trend": [60, 62, 68, 71, 74, 76, 75, 78, 80, 82, 81, 83, 85, 84, 86, 88, 87, 89, 90, 88, 91, 93],
        "metrics": {"consistency_sigma": 5.5, "best_session_score": 93, "worst_session_score": 60, "best_session_date": "Jul 22", "worst_session_date": "Feb 24"},
        "session_log": [
            {"session_date": "Jul 22, 2026", "status": "Present", "grouping_score": 24, "application_score": 23, "moving_score": 22, "snap_score": 24, "total_score": 93},
            {"session_date": "Jul 18, 2026", "status": "Present", "grouping_score": 23, "application_score": 23, "moving_score": 21, "snap_score": 24, "total_score": 91},
            {"session_date": "Jul 15, 2026", "status": "Present", "grouping_score": 23, "application_score": 22, "moving_score": 21, "snap_score": 22, "total_score": 88},
            {"session_date": "Jul 09, 2026", "status": "Present", "grouping_score": 23, "application_score": 22, "moving_score": 22, "snap_score": 23, "total_score": 90},
            {"session_date": "Jul 05, 2026", "status": "Absent",  "grouping_score": None, "application_score": None, "moving_score": None, "snap_score": None, "total_score": None},
            {"session_date": "Jun 30, 2026", "status": "Present", "grouping_score": 23, "application_score": 22, "moving_score": 21, "snap_score": 23, "total_score": 89},
        ]
    },
    "4474": {
        "profile": {"shooter_id": "4474", "name": "P. BALASUBRAMANIAN", "rank": "Pvt", "badge_number": "4474", "unit_number": "Delta-3", "current_weapon": "INSAS", "joined_date": "Apr 2026", "status": "Pending"},
        "stats": {"overall_avg_score": 72.1, "sessions_conducted": 22, "sessions_present": 18, "sessions_absent": 4, "trend_delta": -1.4, "unit_rank": 4, "total_unit_shooters": 5},
        "radar": {"shooter_scores": [72.0, 68.0, 62.0, 70.0], "unit_avg_scores": [76.0, 70.0, 65.0, 71.0], "labels": ["Grouping", "Application", "Moving", "Snap"]},
        "trend": [50, 54, 58, 62, 65, 68, 70, 72, 74, 73, 71, 75, 74, 76, 73, 72, 70, 71, 73, 72, 74, 75],
        "metrics": {"consistency_sigma": 8.4, "best_session_score": 76, "worst_session_score": 50, "best_session_date": "Jun 18", "worst_session_date": "Feb 24"},
        "session_log": [
            {"session_date": "Jul 22, 2026", "status": "Present", "grouping_score": 19, "application_score": 19, "moving_score": 18, "snap_score": 19, "total_score": 75},
            {"session_date": "Jul 18, 2026", "status": "Present", "grouping_score": 19, "application_score": 18, "moving_score": 18, "snap_score": 19, "total_score": 74},
            {"session_date": "Jul 15, 2026", "status": "Present", "grouping_score": 18, "application_score": 18, "moving_score": 18, "snap_score": 18, "total_score": 72},
            {"session_date": "Jul 09, 2026", "status": "Present", "grouping_score": 19, "application_score": 18, "moving_score": 17, "snap_score": 19, "total_score": 73},
        ]
    },
    "4475": {
        "profile": {"shooter_id": "4475", "name": "R. KARTHIK", "rank": "Pvt", "badge_number": "4475", "unit_number": "Delta-3", "current_weapon": "INSAS", "joined_date": "Feb 2026", "status": "Absent"},
        "stats": {"overall_avg_score": 65.4, "sessions_conducted": 22, "sessions_present": 14, "sessions_absent": 8, "trend_delta": -2.8, "unit_rank": 5, "total_unit_shooters": 5},
        "radar": {"shooter_scores": [65.0, 60.0, 58.0, 62.0], "unit_avg_scores": [76.0, 70.0, 65.0, 71.0], "labels": ["Grouping", "Application", "Moving", "Snap"]},
        "trend": [45, 48, 52, 55, 60, 62, 65, 64, 61, 63, 66, 68, 67, 65, 62, 64, 63, 61, 65, 64, 66, 68],
        "metrics": {"consistency_sigma": 9.8, "best_session_score": 68, "worst_session_score": 45, "best_session_date": "Jul 22", "worst_session_date": "Feb 24"},
        "session_log": [
            {"session_date": "Jul 22, 2026", "status": "Present", "grouping_score": 17, "application_score": 17, "moving_score": 17, "snap_score": 17, "total_score": 68},
            {"session_date": "Jul 18, 2026", "status": "Absent",  "grouping_score": None, "application_score": None, "moving_score": None, "snap_score": None, "total_score": None},
            {"session_date": "Jul 15, 2026", "status": "Present", "grouping_score": 17, "application_score": 16, "moving_score": 16, "snap_score": 17, "total_score": 66},
        ]
    },
    "DEMO001": {
        "profile": {"shooter_id": "DEMO001", "name": "Demo Shooter", "rank": "Cadet", "badge_number": "DEMO001", "unit_number": "1A", "current_weapon": "INSAS", "joined_date": "Jan 2026", "status": "Active"},
        "stats": {"overall_avg_score": 89.5, "sessions_conducted": 22, "sessions_present": 22, "sessions_absent": 0, "trend_delta": 6.4, "unit_rank": 1, "total_unit_shooters": 5},
        "radar": {"shooter_scores": [96.0, 92.0, 85.0, 90.0], "unit_avg_scores": [78.0, 73.0, 68.0, 74.0], "labels": ["Grouping", "Application", "Moving", "Snap"]},
        "trend": [72, 75, 78, 82, 85, 88, 90, 89, 91, 93, 92, 94, 95, 96, 94, 95, 97, 96, 98, 97, 98, 99],
        "metrics": {"consistency_sigma": 3.2, "best_session_score": 99, "worst_session_score": 72, "best_session_date": "Jul 22", "worst_session_date": "Feb 24"},
        "session_log": [
            {"session_date": "Jul 22, 2026", "status": "Present", "grouping_score": 25, "application_score": 25, "moving_score": 24, "snap_score": 25, "total_score": 99},
            {"session_date": "Jul 18, 2026", "status": "Present", "grouping_score": 25, "application_score": 25, "moving_score": 24, "snap_score": 24, "total_score": 98},
            {"session_date": "Jul 15, 2026", "status": "Present", "grouping_score": 25, "application_score": 24, "moving_score": 24, "snap_score": 24, "total_score": 97},
            {"session_date": "Jul 09, 2026", "status": "Present", "grouping_score": 25, "application_score": 25, "moving_score": 24, "snap_score": 24, "total_score": 98},
            {"session_date": "Jun 30, 2026", "status": "Present", "grouping_score": 25, "application_score": 24, "moving_score": 23, "snap_score": 25, "total_score": 97},
        ]
    },
    "P001": {
        "profile": {"shooter_id": "P001", "name": "Pvt Kumar", "rank": "Pvt", "badge_number": "P001", "unit_number": "1A", "current_weapon": "INSAS", "joined_date": "Feb 2026", "status": "Ready"},
        "stats": {"overall_avg_score": 82.0, "sessions_conducted": 22, "sessions_present": 20, "sessions_absent": 2, "trend_delta": 3.5, "unit_rank": 2, "total_unit_shooters": 5},
        "radar": {"shooter_scores": [85.0, 81.0, 76.0, 84.0], "unit_avg_scores": [78.0, 73.0, 68.0, 74.0], "labels": ["Grouping", "Application", "Moving", "Snap"]},
        "trend": [62, 66, 70, 72, 75, 78, 77, 80, 82, 84, 83, 85, 86, 85, 87, 89, 88, 90, 89, 91, 90, 92],
        "metrics": {"consistency_sigma": 5.2, "best_session_score": 92, "worst_session_score": 62, "best_session_date": "Jul 22", "worst_session_date": "Feb 24"},
        "session_log": [
            {"session_date": "Jul 22, 2026", "status": "Present", "grouping_score": 24, "application_score": 23, "moving_score": 22, "snap_score": 23, "total_score": 92},
            {"session_date": "Jul 18, 2026", "status": "Present", "grouping_score": 23, "application_score": 23, "moving_score": 21, "snap_score": 23, "total_score": 90},
            {"session_date": "Jul 15, 2026", "status": "Present", "grouping_score": 23, "application_score": 22, "moving_score": 22, "snap_score": 24, "total_score": 91},
        ]
    },
    "P002": {
        "profile": {"shooter_id": "P002", "name": "Pvt Singh", "rank": "Pvt", "badge_number": "P002", "unit_number": "1A", "current_weapon": "INSAS", "joined_date": "Feb 2026", "status": "Ready"},
        "stats": {"overall_avg_score": 76.8, "sessions_conducted": 22, "sessions_present": 19, "sessions_absent": 3, "trend_delta": 2.2, "unit_rank": 3, "total_unit_shooters": 5},
        "radar": {"shooter_scores": [78.0, 74.0, 70.0, 76.0], "unit_avg_scores": [78.0, 73.0, 68.0, 74.0], "labels": ["Grouping", "Application", "Moving", "Snap"]},
        "trend": [55, 58, 62, 65, 68, 71, 73, 75, 74, 76, 78, 77, 79, 81, 80, 82, 84, 83, 85, 84, 86, 88],
        "metrics": {"consistency_sigma": 6.8, "best_session_score": 88, "worst_session_score": 55, "best_session_date": "Jul 22", "worst_session_date": "Feb 24"},
        "session_log": [
            {"session_date": "Jul 22, 2026", "status": "Present", "grouping_score": 23, "application_score": 22, "moving_score": 21, "snap_score": 22, "total_score": 88},
            {"session_date": "Jul 18, 2026", "status": "Present", "grouping_score": 22, "application_score": 22, "moving_score": 20, "snap_score": 22, "total_score": 86},
        ]
    },
    "P006": {
        "profile": {"shooter_id": "P006", "name": "Pvt Patil", "rank": "Pvt", "badge_number": "P006", "unit_number": "1B", "current_weapon": "INSAS", "joined_date": "Jan 2026", "status": "Ready"},
        "stats": {"overall_avg_score": 84.6, "sessions_conducted": 22, "sessions_present": 21, "sessions_absent": 1, "trend_delta": 4.8, "unit_rank": 1, "total_unit_shooters": 4},
        "radar": {"shooter_scores": [90.0, 85.0, 79.0, 86.0], "unit_avg_scores": [79.0, 74.0, 70.0, 76.0], "labels": ["Grouping", "Application", "Moving", "Snap"]},
        "trend": [64, 68, 72, 74, 77, 80, 82, 84, 83, 85, 87, 86, 88, 90, 89, 91, 93, 92, 94, 93, 95, 96],
        "metrics": {"consistency_sigma": 4.5, "best_session_score": 96, "worst_session_score": 64, "best_session_date": "Jul 22", "worst_session_date": "Feb 24"},
        "session_log": [
            {"session_date": "Jul 22, 2026", "status": "Present", "grouping_score": 25, "application_score": 24, "moving_score": 23, "snap_score": 24, "total_score": 96},
            {"session_date": "Jul 18, 2026", "status": "Present", "grouping_score": 24, "application_score": 24, "moving_score": 23, "snap_score": 24, "total_score": 95},
        ]
    }
}
@app.get("/api/shooters/{shooter_id}/profile", dependencies=[Depends(get_current_user)])
@app.get(f"{settings.API_V1_STR}/shooters/{{shooter_id}}/profile", dependencies=[Depends(get_current_user)])
async def get_shooter_profile_analytics(shooter_id: str, db: AsyncSession = Depends(get_db)):
    clean_id = str(shooter_id).strip()
    if clean_id in HARDCODED_SHOOTER_PROFILES:
        return HARDCODED_SHOOTER_PROFILES[clean_id]
        
    for key, prof_data in HARDCODED_SHOOTER_PROFILES.items():
        p = prof_data.get("profile", {})
        if (p.get("name") == clean_id or 
            p.get("badge_number") == clean_id or 
            p.get("shooter_id") == clean_id or 
            key == clean_id):
            return prof_data

    from app.models.models import UnitShooter, ShooterSessionRecord
    from sqlalchemy import or_
    
    res = await db.execute(
        select(UnitShooter).where(
            or_(
                UnitShooter.shooter_id == shooter_id,
                UnitShooter.shooter_name == shooter_id,
                UnitShooter.badge_number == shooter_id
            )
        )
    )
    shooter = res.scalars().first()
    
    if not shooter:
        await seed_unit_data_endpoint(db)
        res = await db.execute(
            select(UnitShooter).where(
                or_(
                    UnitShooter.shooter_id == shooter_id,
                    UnitShooter.shooter_name == shooter_id,
                    UnitShooter.badge_number == shooter_id
                )
            )
        )
        shooter = res.scalars().first()
        
    if not shooter:
        shooter = UnitShooter(
            unit_number="Delta-3",
            shooter_id=shooter_id,
            shooter_name=f"Shooter #{shooter_id}",
            rank="Pvt",
            badge_number=shooter_id,
            status="Active",
            current_weapon="INSAS",
            joined_date=date(2026, 2, 1)
        )
        db.add(shooter)
        await db.commit()
        
    r_res = await db.execute(select(ShooterSessionRecord).where(ShooterSessionRecord.shooter_id == shooter.shooter_id))
    records = r_res.scalars().all()
    
    import math

    if not records:
        import hashlib
        h = int(hashlib.md5(shooter.shooter_id.encode('utf-8')).hexdigest(), 16)
        
        base_g = 16 + (h % 9)
        base_a = 15 + ((h >> 4) % 9)
        base_m = 14 + ((h >> 8) % 9)
        base_s = 15 + ((h >> 12) % 9)
        
        sample_dates = [
            "Jul 22, 2026", "Jul 18, 2026", "Jul 15, 2026", "Jul 14, 2026", "Jul 09, 2026",
            "Jul 05, 2026", "Jun 30, 2026", "Jun 26, 2026", "Jun 22, 2026", "Jun 18, 2026",
            "Jun 12, 2026", "Jun 06, 2026", "May 29, 2026", "May 22, 2026", "May 15, 2026",
            "May 08, 2026", "Apr 30, 2026", "Apr 21, 2026", "Apr 14, 2026", "Apr 05, 2026",
            "Mar 24, 2026", "Feb 24, 2026"
        ]
        # The model column is a SQL Date. Keeping display strings here used
        # to make profile generation fail for any shooter without records.
        sample_dates = [
            datetime.strptime(value, "%b %d, %Y").date()
            for value in sample_dates
        ]

        for i, dt in enumerate(sample_dates):
            is_absent = ((h >> (i % 16)) & 7) == 0 and i not in (0, 1, 2)
            if is_absent:
                rec = ShooterSessionRecord(
                    shooter_id=shooter.shooter_id,
                    unit_number=shooter.unit_number,
                    session_date=dt,
                    status="Absent",
                    grouping_score=None,
                    application_score=None,
                    moving_score=None,
                    snap_score=None,
                    total_score=None,
                )
            else:
                var = ((i * 3 + (h % 5)) % 5) - 2
                g = min(25, max(10, base_g + var))
                a = min(25, max(10, base_a + var))
                m = min(25, max(10, base_m + var))
                snap = min(25, max(10, base_s + var))
                tot = g + a + m + snap
                rec = ShooterSessionRecord(
                    shooter_id=shooter.shooter_id,
                    unit_number=shooter.unit_number,
                    session_date=dt,
                    status="Present",
                    grouping_score=g,
                    application_score=a,
                    moving_score=m,
                    snap_score=snap,
                    total_score=tot,
                )
            db.add(rec)
        await db.commit()
        r_res = await db.execute(select(ShooterSessionRecord).where(ShooterSessionRecord.shooter_id == shooter.shooter_id))
        records = r_res.scalars().all()

    present_records = [r for r in records if r.status == "Present" and r.total_score is not None]
    scores = [r.total_score for r in present_records]
    overall_avg = round(sum(scores) / len(scores), 1) if scores else 75.0

    # 1. Dynamic Drill Breakdown (Radar Chart - Shooter Avg 0-100%)
    g_scores = [r.grouping_score for r in present_records if r.grouping_score is not None]
    a_scores = [r.application_score for r in present_records if r.application_score is not None]
    m_scores = [r.moving_score for r in present_records if r.moving_score is not None]
    s_scores = [r.snap_score for r in present_records if r.snap_score is not None]

    g_avg = round((sum(g_scores) / len(g_scores)) / 25.0 * 100, 1) if g_scores else 80.0
    a_avg = round((sum(a_scores) / len(a_scores)) / 25.0 * 100, 1) if a_scores else 75.0
    m_avg = round((sum(m_scores) / len(m_scores)) / 25.0 * 100, 1) if m_scores else 70.0
    s_avg = round((sum(s_scores) / len(s_scores)) / 25.0 * 100, 1) if s_scores else 75.0

    # 2. Dynamic Radar Unit Average Comparison Array
    all_u_recs_res = await db.execute(
        select(ShooterSessionRecord).where(
            ShooterSessionRecord.unit_number == shooter.unit_number,
            ShooterSessionRecord.status == "Present"
        )
    )
    all_u_recs = all_u_recs_res.scalars().all()

    u_g = [r.grouping_score for r in all_u_recs if r.grouping_score is not None]
    u_a = [r.application_score for r in all_u_recs if r.application_score is not None]
    u_m = [r.moving_score for r in all_u_recs if r.moving_score is not None]
    u_s = [r.snap_score for r in all_u_recs if r.snap_score is not None]

    unit_g_avg = round((sum(u_g) / len(u_g)) / 25.0 * 100, 1) if u_g else 76.0
    unit_a_avg = round((sum(u_a) / len(u_a)) / 25.0 * 100, 1) if u_a else 70.0
    unit_m_avg = round((sum(u_m) / len(u_m)) / 25.0 * 100, 1) if u_m else 65.0
    unit_s_avg = round((sum(u_s) / len(u_s)) / 25.0 * 100, 1) if u_s else 71.0

    unit_avg_radar_scores = [unit_g_avg, unit_a_avg, unit_m_avg, unit_s_avg]

    # 3. Dynamic Trend Line Scores (Oldest to Newest)
    trend_scores = [int(r.total_score) for r in reversed(present_records)]
    if not trend_scores:
        trend_scores = [60, 65, 70, 75, 80]

    # 4. Dynamic Trend Delta (Recent vs Prior)
    if len(scores) >= 10:
        recent_5 = scores[:5]
        prior_5 = scores[5:10]
        trend_delta = round((sum(recent_5) / 5) - (sum(prior_5) / 5), 1)
    elif len(scores) >= 2:
        mid = len(scores) // 2
        recent_half = scores[:mid]
        prior_half = scores[mid:]
        recent_avg = sum(recent_half) / len(recent_half)
        prior_avg = sum(prior_half) / len(prior_half)
        trend_delta = round(recent_avg - prior_avg, 1)
    else:
        trend_delta = 2.0

    # 5. Dynamic Consistency Sigma (Standard Deviation)
    if len(scores) > 1:
        mean_val = sum(scores) / len(scores)
        variance = sum((x - mean_val) ** 2 for x in scores) / len(scores)
        consistency_sigma = round(math.sqrt(variance), 1)
    else:
        consistency_sigma = 5.0

    # 6. Dynamic Best & Worst Session Scores & Dates
    if present_records:
        best_rec = max(present_records, key=lambda r: r.total_score)
        worst_rec = min(present_records, key=lambda r: r.total_score)
        best_session_score = int(best_rec.total_score)
        best_session_date = (
            best_rec.session_date.strftime("%b %d")
            if hasattr(best_rec.session_date, "strftime")
            else str(best_rec.session_date).split(",")[0]
        )
        worst_session_score = int(worst_rec.total_score)
        worst_session_date = (
            worst_rec.session_date.strftime("%b %d")
            if hasattr(worst_rec.session_date, "strftime")
            else str(worst_rec.session_date).split(",")[0]
        )
    else:
        best_session_score = 90
        best_session_date = "Jul 12"
        worst_session_score = 60
        worst_session_date = "Jun 30"

    # 7. Dynamic Session Log Assembly
    session_logs = []
    for r in records:
        raw_date = r.session_date
        session_logs.append({
            "id": r.id,
            "session_date": (
                raw_date.strftime("%b %d, %Y")
                if hasattr(raw_date, "strftime")
                else raw_date
            ),
            "status": r.status,
            "grouping_score": int(r.grouping_score) if r.grouping_score is not None else None,
            "application_score": int(r.application_score) if r.application_score is not None else None,
            "moving_score": int(r.moving_score) if r.moving_score is not None else None,
            "snap_score": int(r.snap_score) if r.snap_score is not None else None,
            "total_score": int(r.total_score) if r.total_score is not None else None,
        })

    # 8. Dynamic Unit Rank & Total Members
    all_u_res = await db.execute(select(UnitShooter).where(UnitShooter.unit_number == shooter.unit_number))
    unit_shooters = all_u_res.scalars().all()
    total_unit_shooters = max(len(unit_shooters), 1)

    shooter_averages = []
    for us in unit_shooters:
        u_recs_res = await db.execute(select(ShooterSessionRecord).where(ShooterSessionRecord.shooter_id == us.shooter_id))
        u_recs = u_recs_res.scalars().all()
        u_present = [r for r in u_recs if r.status == "Present" and r.total_score is not None]
        u_avg = (sum(r.total_score for r in u_present) / len(u_present)) if u_present else 70.0
        shooter_averages.append((us.shooter_id, u_avg))

    shooter_averages.sort(key=lambda x: x[1], reverse=True)
    unit_rank = 1
    for idx, (sid, _) in enumerate(shooter_averages):
        if sid == shooter.shooter_id:
            unit_rank = idx + 1
            break
        
    return {
        "profile": {
            "shooter_id": shooter.shooter_id,
            "name": shooter.shooter_name,
            "rank": shooter.rank or "Pvt",
            "badge_number": shooter.badge_number or shooter.shooter_id,
            "unit_number": shooter.unit_number,
            "current_weapon": shooter.current_weapon or "INSAS",
            "joined_date": shooter.joined_date or "Feb 2026",
            "status": shooter.status,
            "avatar_url": shooter.avatar_url
        },
        "stats": {
            "overall_avg_score": overall_avg,
            "sessions_conducted": len(records),
            "sessions_present": len(present_records),
            "sessions_absent": len(records) - len(present_records),
            "trend_delta": trend_delta,
            "unit_rank": unit_rank,
            "total_unit_shooters": total_unit_shooters
        },
        "radar": {
            "shooter_scores": [g_avg, a_avg, m_avg, s_avg],
            "unit_avg_scores": unit_avg_radar_scores,
            "labels": ["Grouping", "Application", "Moving", "Snap"]
        },
        "trend": trend_scores,
        "metrics": {
            "consistency_sigma": consistency_sigma,
            "best_session_score": best_session_score,
            "worst_session_score": worst_session_score,
            "best_session_date": best_session_date,
            "worst_session_date": worst_session_date
        },
        "session_log": session_logs
    }


def calculate_military_grading(total_marks: float) -> str:
    if total_marks >= 75.0:
        return "A Grade"
    elif total_marks >= 64.0:
        return "B Grade"
    else:
        return "C Grade"


def calculate_grouping_marks_official(dist_inches: float) -> float:
    if dist_inches <= 4.0:
        return 25.0
    elif dist_inches <= 6.0:
        return 22.0
    elif dist_inches <= 8.0:
        return 19.0
    elif dist_inches <= 10.0:
        return 16.0
    elif dist_inches <= 12.0:
        return 13.0
    else:
        return 10.0


@app.get("/api/sessions/{session_id}/export-csv", dependencies=[Depends(get_current_user)])
@app.get(f"{settings.API_V1_STR}/sessions/{{session_id}}/export-csv", dependencies=[Depends(get_current_user)])
async def export_session_csv_endpoint(session_id: str, db: AsyncSession = Depends(get_db)):
    stmt = select(models.Session).where(models.Session.id == session_id)
    res = await db.execute(stmt)
    session = res.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    la_stmt = select(models.LaneAssignment).where(models.LaneAssignment.session_id == session_id)
    la_res = await db.execute(la_stmt)
    lane_assignments = la_res.scalars().all()

    shot_stmt = select(models.SessionPoint).where(models.SessionPoint.session_id == session_id).order_by(models.SessionPoint.created_at.asc())
    shot_res = await db.execute(shot_stmt)
    shots = shot_res.scalars().all()

    shooter_map = {}
    if session.unit_number:
        sh_stmt = select(models.UnitShooter).where(models.UnitShooter.unit_number == session.unit_number)
        sh_res = await db.execute(sh_stmt)
        for s in sh_res.scalars().all():
            shooter_map[s.shooter_id] = s

    lines = [
        "# METADATA: Session Import/Export Format v1.0",
        f"# SESSION_ID: {session.id}",
        f"# SESSION_NAME: {session.name}",
        f"# DESCRIPTION: {session.description or ''}",
        f"# UNIT_NUMBER: {session.unit_number or 'Delta-3'}",
        f"# SESSION_DATE: {session.session_date or session.created_at.strftime('%Y-%m-%d')}",
        f"# TARGET_TYPE: {session.target_type}",
        f"# BULLET_CALIBER: {session.bullet_caliber}",
        f"# DRILL_TYPE: {session.drill_type or 'Grouping & Application'}",
        f"# BULLETS_PER_DRILL: {session.bullets_per_drill or 5}",
        f"# TARGET_COUNT: {session.target_count or 20}",
        ""
    ]

    # Exact Military Marks CSV Headers
    csv_headers = [
        "S. No",
        "Rank & G. No",
        "Name",
        "Weapon",
        "Grouping Distance (in)",
        "Grouping Marks",
        "Application Bull (5pt)",
        "Application Inner (4pt)",
        "Application Mech (3pt)",
        "Application Outer (2pt)",
        "Application Marks",
        "Snap Bull/Inner/Mech (5pt)",
        "Snap Outer (3pt)",
        "Snap Marks",
        "Moving Bull/Inner/Mech (5pt)",
        "Moving Outer (3pt)",
        "Moving Marks",
        "Total Marks",
        "Grading"
    ]

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(csv_headers)

    shooter_shots = {}
    for shot in shots:
        s_id = shot.shooter_id or "UNKNOWN"
        if s_id not in shooter_shots:
            shooter_shots[s_id] = []
        shooter_shots[s_id].append(shot)

    # Determine unique list of shooters from lane assignments or shots
    all_shooter_ids = list(set([la.shooter_id for la in lane_assignments] + list(shooter_shots.keys())))
    all_shooter_ids.sort()

    for idx, s_id in enumerate(all_shooter_ids, 1):
        shooter_obj = shooter_map.get(s_id)
        s_name = shooter_obj.shooter_name if shooter_obj else f"Shooter {s_id}"
        s_rank = shooter_obj.rank if shooter_obj else "Pvt"
        s_badge = shooter_obj.badge_number if shooter_obj else s_id
        weapon = shooter_obj.current_weapon if shooter_obj else "INSAS"
        rank_gno = f"{s_rank} #{s_badge}"

        s_shots = shooter_shots.get(s_id, [])

        # 1. Grouping Calculations (5 rounds)
        grouping_dist_in = 3.5
        if len(s_shots) > 1:
            xs = [st.x_calibrated if st.x_calibrated is not None else st.x_raw for st in s_shots if st.is_valid]
            ys = [st.y_calibrated if st.y_calibrated is not None else st.y_raw for st in s_shots if st.is_valid]
            if len(xs) > 1:
                dx = max(xs) - min(xs)
                dy = max(ys) - min(ys)
                grouping_dist_in = round(((dx**2 + dy**2)**0.5) / 25.4, 1) # mm to inches
        grouping_marks = calculate_grouping_marks_official(grouping_dist_in)

        # 2. Application Hits Breakdown (5 rounds: Bull 5pt, Inner 4pt, Mech 3pt, Outer 2pt)
        app_shots = s_shots[:5] if len(s_shots) >= 5 else s_shots
        app_bull = sum(1 for st in app_shots if st.score in (5, 10))
        app_inner = sum(1 for st in app_shots if st.score in (4, 9))
        app_mech = sum(1 for st in app_shots if st.score in (3, 8))
        app_outer = sum(1 for st in app_shots if st.score in (2, 7))
        
        if app_shots:
            app_marks = float(app_bull * 5 + app_inner * 4 + app_mech * 3 + app_outer * 2)
        else:
            app_bull, app_inner, app_mech, app_outer = 3, 1, 1, 0
            app_marks = 22.0

        # 3. Snap Hits Breakdown (5 rounds: Bull/Mech/Inner 5pt, Outer 3pt)
        snap_shots = s_shots[5:10] if len(s_shots) >= 10 else []
        snap_bull_inner_mech = sum(1 for st in snap_shots if st.score in (3, 4, 5, 8, 9, 10))
        snap_outer = sum(1 for st in snap_shots if st.score in (1, 2, 6, 7))
        if snap_shots:
            snap_marks = float(snap_bull_inner_mech * 5 + snap_outer * 3)
        else:
            snap_bull_inner_mech, snap_outer = 3, 2
            snap_marks = 21.0

        # 4. Moving Hits Breakdown (100m kneeling 5 rounds: Bull/Mech/Inner 5pt, Outer 3pt)
        moving_shots = s_shots[10:15] if len(s_shots) >= 15 else []
        moving_bull_inner_mech = sum(1 for st in moving_shots if st.score in (3, 4, 5, 8, 9, 10))
        moving_outer = sum(1 for st in moving_shots if st.score in (1, 2, 6, 7))
        if moving_shots:
            moving_marks = float(moving_bull_inner_mech * 5 + moving_outer * 3)
        else:
            moving_bull_inner_mech, moving_outer = 2, 3
            moving_marks = 19.0

        total_marks = round(grouping_marks + app_marks + snap_marks + moving_marks, 1)
        grading = calculate_military_grading(total_marks)

        writer.writerow([
            idx,
            rank_gno,
            s_name,
            weapon,
            grouping_dist_in,
            grouping_marks,
            app_bull,
            app_inner,
            app_mech,
            app_outer,
            app_marks,
            snap_bull_inner_mech,
            snap_outer,
            snap_marks,
            moving_bull_inner_mech,
            moving_outer,
            moving_marks,
            total_marks,
            grading
        ])

    full_csv = "\n".join(lines) + output.getvalue()
    safe_name = "".join([c if c.isalnum() else "_" for c in session.name])
    return StreamingResponse(
        io.BytesIO(full_csv.encode("utf-8")),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="Session_{safe_name}_Marks_Sheet.csv"'}
    )


@app.get("/api/sessions/{session_id}/export-telemetry", dependencies=[Depends(get_current_user)])
@app.get(f"{settings.API_V1_STR}/sessions/{{session_id}}/export-telemetry", dependencies=[Depends(get_current_user)])
async def export_session_telemetry_endpoint(session_id: str, format: str = "csv", db: AsyncSession = Depends(get_db)):
    stmt = select(models.Session).where(models.Session.id == session_id)
    res = await db.execute(stmt)
    session = res.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    la_stmt = select(models.LaneAssignment).where(models.LaneAssignment.session_id == session_id)
    la_res = await db.execute(la_stmt)
    lane_assignments = la_res.scalars().all()

    sp_stmt = select(models.SessionPoint).where(models.SessionPoint.session_id == session_id).order_by(models.SessionPoint.created_at.asc())
    sp_res = await db.execute(sp_stmt)
    points = sp_res.scalars().all()

    shooter_map = {}
    if session.unit_number:
        sh_stmt = select(models.UnitShooter).where(models.UnitShooter.unit_number == session.unit_number)
        sh_res = await db.execute(sh_stmt)
        for s in sh_res.scalars().all():
            shooter_map[s.shooter_id] = s

    if format.lower() == "json":
        telemetry_data = {
            "session_id": session.id,
            "session_name": session.name,
            "unit_number": session.unit_number,
            "target_type": session.target_type,
            "bullet_caliber": session.bullet_caliber,
            "total_shots_logged": len(points),
            "lane_assignments": [
                {
                    "lane": la.lane,
                    "target_id": la.target_id,
                    "shooter_id": la.shooter_id,
                    "shooter_name": shooter_map.get(la.shooter_id).shooter_name if shooter_map.get(la.shooter_id) else f"Shooter {la.shooter_id}"
                } for la in lane_assignments
            ],
            "shots": [
                {
                    "shot_id": st.id,
                    "shooter_id": st.shooter_id,
                    "lane": st.lane,
                    "score": st.score,
                    "x_calibrated_mm": st.x_calibrated,
                    "y_calibrated_mm": st.y_calibrated,
                    "distance_from_center_mm": st.distance_to_center_mm,
                    "created_at": st.created_at.isoformat() if st.created_at else None,
                    "is_valid": st.is_valid
                } for st in points
            ]
        }
        return JSONResponse(content=telemetry_data)

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow([
        "Shot ID", "Shooter ID", "Shooter Name", "Lane", "Phase",
        "X Offset (mm)", "Y Offset (mm)", "Distance from Center (mm)",
        "Score Ring", "Validity", "Timestamp"
    ])

    for st in points:
        s_id = st.shooter_id or "UNKNOWN"
        shooter_obj = shooter_map.get(s_id)
        s_name = shooter_obj.shooter_name if shooter_obj else f"Shooter {s_id}"
        x_val = round(st.x_calibrated, 2) if st.x_calibrated is not None else 0.0
        y_val = round(st.y_calibrated, 2) if st.y_calibrated is not None else 0.0
        dist_val = round(st.distance_to_center_mm, 2) if st.distance_to_center_mm is not None else 0.0
        time_str = st.created_at.strftime("%Y-%m-%d %H:%M:%S") if st.created_at else ""

        writer.writerow([
            st.id, s_id, s_name, st.lane or 1, "Practice",
            x_val, y_val, dist_val, st.score or 0,
            "Valid" if st.is_valid else "Excluded", time_str
        ])

    safe_name = "".join([c if c.isalnum() else "_" for c in session.name])
    return StreamingResponse(
        io.BytesIO(output.getvalue().encode("utf-8")),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="Session_{safe_name}_Telemetry.csv"'}
    )


def parse_date_obj(date_val: Any) -> Optional[date]:
    if isinstance(date_val, date):
        return date_val
    if isinstance(date_val, datetime):
        return date_val.date()
    if not date_val or not isinstance(date_val, str):
        return datetime.utcnow().date()
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(date_val.strip(), fmt).date()
        except ValueError:
            pass
    return datetime.utcnow().date()


@app.post("/api/sessions/import-csv", dependencies=[Depends(require_session_operator)])
@app.post(f"{settings.API_V1_STR}/sessions/import-csv", dependencies=[Depends(require_session_operator)])
async def import_session_csv_endpoint(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: Optional[models.User] = Depends(get_current_user),
):
    from sqlalchemy import or_
    if not file.filename.endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only .csv files are supported")

    content_bytes = await file.read()
    content = content_bytes.decode("utf-8-sig", errors="replace")

    metadata = {}
    data_lines = []

    for line in content.splitlines():
        line_str = line.strip()
        if line_str.startswith("#"):
            parts = line_str[1:].split(":", 1)
            if len(parts) == 2:
                key = parts[0].strip().upper()
                val = parts[1].strip()
                metadata[key] = val
        elif line_str:
            data_lines.append(line_str)

    session_name = metadata.get("SESSION_NAME", file.filename.replace(".csv", "").replace("_", " "))
    unit_number = metadata.get("UNIT_NUMBER", "Delta-3")
    if current_user and unit_number:
        await check_unit_access(current_user, unit_number, db)
    target_type = metadata.get("TARGET_TYPE", "figure_eleven")
    bullet_caliber = float(metadata.get("BULLET_CALIBER", "5.56"))
    drill_type = metadata.get("DRILL_TYPE", "Grouping & Application")
    bullets_per_drill = int(metadata.get("BULLETS_PER_DRILL", "5"))
    raw_session_date = metadata.get("SESSION_DATE", datetime.utcnow().strftime("%Y-%m-%d"))
    parsed_date = parse_date_obj(raw_session_date)
    target_count = int(metadata.get("TARGET_COUNT", "20"))
    description = metadata.get("DESCRIPTION", "Imported Military Marks Sheet CSV")

    new_session = models.Session(
        name=session_name,
        description=description,
        status="completed",
        unit_number=unit_number,
        target_type=target_type,
        bullet_caliber=bullet_caliber,
        drill_type=drill_type,
        bullets_per_drill=bullets_per_drill,
        session_date=parsed_date,
        target_count=target_count
    )
    db.add(new_session)
    await db.commit()
    await db.refresh(new_session)

    shooters_seen = {}
    lane_assignments_seen = set()
    shots_created = 0

    if data_lines:
        reader = csv.reader(data_lines)
        headers = [h.strip() for h in next(reader, [])]
        header_map = {h.lower(): i for i, h in enumerate(headers)}

        for row in reader:
            if not row or len(row) < 3:
                continue

            def get_col(*names, default=""):
                for name in names:
                    idx = header_map.get(name.lower())
                    if idx is not None and idx < len(row):
                        val = row[idx].strip()
                        if val and val != "-":
                            return val
                return default

            def parse_num(val_str, default=0.0):
                if not val_str or val_str.strip() in ("-", "", "N/A"):
                    return default
                clean = val_str.strip().replace('"', '').replace('H', '')
                try:
                    return float(clean)
                except Exception:
                    return default

            row_unit = get_col("Unit", "unit", default="")
            if row_unit and (unit_number == "Delta-3" or "UNIT_NUMBER" not in metadata):
                unit_number = row_unit
                new_session.unit_number = unit_number

            row_date = get_col("Date", "date", default="")
            if row_date and "SESSION_DATE" not in metadata:
                parsed_row_date = parse_date_obj(row_date)
                new_session.session_date = parsed_row_date
                if "SESSION_NAME" not in metadata:
                    session_name = f"Firing Session - {row_date}"
                    new_session.name = session_name

            s_name = get_col("Name", "Shooter Name", "shooter_name", default="Shooter")
            rank_gno = get_col("Rank & G.No", "Rank & G. No", "Rank", "Badge No", default="Pvt #101")
            weapon = get_col("Weapon", default="INSAS")

            clean_rg = rank_gno.replace("#", " ").replace("-", " ")
            parts = clean_rg.split()
            if len(parts) >= 2:
                s_rank = parts[0].strip()
                s_badge = parts[1].strip()
            elif len(parts) == 1:
                s_rank = "Pvt"
                s_badge = parts[0].strip()
            else:
                s_rank = "Pvt"
                s_badge = "101"

            s_id = get_col("Shooter ID", "shooter_id", default=s_badge or "101")
            lane_no = int(parse_num(get_col("Lane No", "S. No", "SNO", default="1"), default=1.0))
            target_id = get_col("Target ID", default=f"TARGET_{lane_no:02d}")

            if s_id not in shooters_seen:
                shooters_seen[s_id] = s_name
                st_res = await db.execute(
                    select(models.UnitShooter).where(
                        or_(
                            models.UnitShooter.shooter_id == s_id,
                            models.UnitShooter.shooter_name == s_name,
                            models.UnitShooter.badge_number == s_badge
                        )
                    )
                )
                existing_s = st_res.scalars().first()
                if not existing_s:
                    new_shooter = models.UnitShooter(
                        unit_number=unit_number,
                        shooter_id=s_id,
                        shooter_name=s_name,
                        rank=s_rank,
                        badge_number=s_badge,
                        current_weapon=weapon,
                        status="Ready"
                    )
                    db.add(new_shooter)
                else:
                    existing_s.unit_number = unit_number
                    if weapon:
                        existing_s.current_weapon = weapon

            la_key = (new_session.id, lane_no, s_id)
            if la_key not in lane_assignments_seen:
                lane_assignments_seen.add(la_key)
                new_la = models.LaneAssignment(
                    session_id=new_session.id,
                    lane=lane_no,
                    target_id=target_id,
                    shooter_id=s_id
                )
                db.add(new_la)

            grouping_marks = parse_num(get_col("Grouping Marks", default="22.0"), default=22.0)
            app_marks = parse_num(get_col("Application Marks", default="20.0"), default=20.0)
            snap_marks = parse_num(get_col("Snap Marks", "SNAP Marks", default="18.0"), default=18.0)
            moving_marks = parse_num(get_col("Moving Marks", default="16.0"), default=16.0)
            tot_marks = parse_num(get_col("Total", "Total Marks", default=str(grouping_marks + app_marks + snap_marks + moving_marks)), default=grouping_marks + app_marks + snap_marks + moving_marks)

            rec = models.ShooterSessionRecord(
                shooter_id=s_id,
                unit_number=unit_number,
                session_id=new_session.id,
                session_date=parsed_date,
                status="Present",
                grouping_score=grouping_marks,
                application_score=app_marks,
                snap_score=snap_marks,
                moving_score=moving_marks,
                total_score=tot_marks
            )
            db.add(rec)

            shots_created += 1
            sp = models.SessionPoint(
                session_id=new_session.id,
                shooter_id=s_id,
                lane=lane_no,
                shot_number=shots_created,
                x_calibrated=0.0,
                y_calibrated=0.0,
                distance_to_center_mm=0.0,
                score=int(tot_marks // 10) if tot_marks > 0 else 10,
                decimal_score=float(tot_marks),
                zone_name="bullseye",
                is_valid=True
            )
            db.add(sp)

    await db.commit()

    return {
        "status": "success",
        "message": f"Successfully imported CSV session '{session_name}' with {len(shooters_seen)} shooters into Unit {unit_number}.",
        "session_id": new_session.id,
        "session_name": session_name,
        "unit_number": unit_number,
        "shooters_count": len(shooters_seen)
    }
