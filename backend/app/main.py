import os
import shutil
import cv2
import numpy as np
import time
import logging
from contextlib import asynccontextmanager
from datetime import datetime
from typing import List, Optional

logger = logging.getLogger("app.main")

from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import StreamingResponse
from sqlalchemy import select, update, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.config import settings
from app.core.database import engine, Base, get_db
from app.models import models
from app.schemas import schemas
from app.services.cv_engine import cv_engine
from app.services.ws_manager import ws_manager
from app.services.camera_service import camera_service
from app.services import scoring_service

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Initialize SQLite/PostgreSQL schema dynamically on startup
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    # Add any missing additive columns to pre-existing tables (scoring/target fields)
    from app.core.database import run_additive_migrations
    try:
        await run_additive_migrations()
    except Exception as e:
        logger.error(f"Additive migration step failed (non-fatal): {e}")

    # Load the active model version from the database on startup
    try:
        from app.core.database import AsyncSessionLocal
        from app.services.ai_verifier import ai_verifier
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(models.ModelVersion).where(models.ModelVersion.is_active == True)
            )
            active_model = result.scalars().first()
            if active_model and os.path.exists(active_model.model_path):
                ai_verifier.load_model(active_model.model_path)
                logger.info(f"Loaded active model version from DB: {active_model.version_str} ({active_model.model_path})")
            else:
                logger.info("No active model found in DB or file doesn't exist, using default.")
    except Exception as e:
        logger.error(f"Failed to load active model on startup: {e}")
    yield

app = FastAPI(
    title=settings.PROJECT_NAME,
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    lifespan=lifespan
)

# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount the upload directory to serve captured frames to the dashboard canvas
app.mount("/static/uploads", StaticFiles(directory=settings.UPLOAD_DIR), name="uploads")


async def check_and_reload_active_model(db: AsyncSession):
    try:
        from app.services.ai_verifier import ai_verifier
        result = await db.execute(
            select(models.ModelVersion).where(models.ModelVersion.is_active == True)
        )
        active_model = result.scalars().first()
        if active_model and os.path.exists(active_model.model_path):
            if ai_verifier.model_path != active_model.model_path:
                logger.info(f"Model version change detected in database. Reloading verifier with: {active_model.model_path}")
                ai_verifier.load_model(active_model.model_path)
        elif not active_model and ai_verifier.model_path != "yolov8s.pt":
            logger.info("No active model found in DB, resetting verifier to default yolov8s.pt")
            ai_verifier.load_model("yolov8s.pt")
    except Exception as e:
        logger.error(f"Failed to check and reload active model: {e}")


# --- Scoring helpers (additive; do not affect detection) ---

def apply_scoring_to_shot(shot, session) -> None:
    """Populate scoring fields on a freshly-detected Shot using the session's target template.
    Runs after detection; never raises (scoring_service swallows errors)."""
    try:
        target = scoring_service.load_target(getattr(session, "target_type", None))
        caliber = getattr(session, "bullet_caliber", None) or 5.56
        result = scoring_service.score_warped_shot(
            x_warped=shot.x_raw,
            y_warped=shot.y_raw,
            diameter_px_warped=shot.diameter_px,
            target=target,
            bullet_caliber_mm=caliber,
            geometry_homography_mm=getattr(session, "geometry_homography_json", None),
        )
        for key, value in result.items():
            setattr(shot, key, value)
    except Exception as e:
        logger.error(f"apply_scoring_to_shot failed: {e}")


def build_shot_response(shot, det) -> schemas.ShotResponse:
    """Builds a ShotResponse including scoring fields, from a Shot (+ optional Detection)."""
    return schemas.ShotResponse(
        id=shot.id,
        session_id=shot.session_id,
        image_id=shot.image_id,
        shot_number=shot.shot_number,
        x_raw=shot.x_raw,
        y_raw=shot.y_raw,
        x_calibrated=shot.x_calibrated,
        y_calibrated=shot.y_calibrated,
        diameter_px=shot.diameter_px,
        diameter_mm=shot.diameter_mm,
        confidence=shot.confidence,
        is_valid=shot.is_valid,
        detection_method=shot.detection_method,
        score=shot.score,
        decimal_score=shot.decimal_score,
        nearest_ring_value=shot.nearest_ring_value,
        distance_to_nearest_ring_mm=shot.distance_to_nearest_ring_mm,
        bullseye_id=shot.bullseye_id,
        distance_to_center_mm=shot.distance_to_center_mm,
        boundary_status=shot.boundary_status,
        localization_error_mm=shot.localization_error_mm,
        created_at=shot.created_at,
        detection=schemas.DetectionResponse(
            id=det.id,
            area=det.area,
            circularity=det.circularity,
            solidity=det.solidity,
            aspect_ratio=det.aspect_ratio,
            raw_contour=det.raw_contour,
        ) if det else None,
    )


# --- HTTP Endpoints ---

@app.post(f"{settings.API_V1_STR}/sessions", response_model=schemas.SessionResponse)
async def create_session(session_in: schemas.SessionCreate, db: AsyncSession = Depends(get_db)):
    """
    Creates a new shooting session. If there's an existing 'active' session,
    it marks it as 'completed' first.
    """
    # Deactivate existing sessions
    await db.execute(
        update(models.Session)
        .where(models.Session.status == "active")
        .values(status="completed", updated_at=datetime.utcnow())
    )
    
    # Reset camera service calibration/homography state for the new session
    camera_service.reset_calibration()
    
    # Create new session
    session = models.Session(
        name=session_in.name,
        description=session_in.description,
        status="active",
        target_type=session_in.target_type or "figure_11",
        bullet_caliber=session_in.bullet_caliber or 5.56,
        unit_number=session_in.unit_number,
        session_date=session_in.session_date,
        session_range=session_in.session_range,
        drill_type=session_in.drill_type,
        bullets_per_drill=session_in.bullets_per_drill,
    )
    db.add(session)
    await db.commit()
    await db.refresh(session)
    return session


# --- Target configuration & scoring endpoints ---

@app.get(f"{settings.API_V1_STR}/targets")
async def list_targets():
    """Lists available target templates for the scoring/settings panel."""
    return scoring_service.list_targets()


@app.get(f"{settings.API_V1_STR}/targets/{{target_id}}")
async def get_target(target_id: str):
    """Returns the full JSON definition of a target template."""
    data = scoring_service.get_target_raw(target_id)
    if data is None:
        raise HTTPException(status_code=404, detail="Target configuration not found")
    return data


@app.post(f"{settings.API_V1_STR}/targets")
async def create_target(target_data: dict):
    """Creates/saves a target template JSON (optional base64 preview image)."""
    try:
        return scoring_service.create_target(target_data)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to write target config: {e}")


@app.put(f"{settings.API_V1_STR}/sessions/{{session_id}}/target", response_model=schemas.SessionResponse)
async def update_session_target(
    session_id: str,
    update_in: schemas.SessionTargetUpdate,
    db: AsyncSession = Depends(get_db)
):
    """Sets the scoring target template and/or bullet caliber for a session."""
    result = await db.execute(select(models.Session).where(models.Session.id == session_id))
    session = result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if update_in.target_type is not None and update_in.target_type != session.target_type:
        session.target_type = update_in.target_type
        # Different template invalidates any previously fitted zone alignment.
        session.geometry_homography_json = None
    if update_in.bullet_caliber is not None:
        session.bullet_caliber = update_in.bullet_caliber
    session.updated_at = datetime.utcnow()
    await db.commit()
    await db.refresh(session)
    return session


@app.get(f"{settings.API_V1_STR}/sessions/{{session_id}}/projected-zones")
async def get_projected_zones(session_id: str, db: AsyncSession = Depends(get_db)):
    """Returns the session's target scoring geometry projected into 1000x1000 warped-pixel
    coordinates so the dashboard can overlay it on the warped target view."""
    result = await db.execute(select(models.Session).where(models.Session.id == session_id))
    session = result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    try:
        target = scoring_service.load_target(getattr(session, "target_type", None))
        return scoring_service.compute_projected_zones(
            target, geometry_homography_mm=getattr(session, "geometry_homography_json", None)
        )
    except Exception as e:
        logger.error(f"Failed to compute projected zones: {e}")
        return {"warped_size_px": 1000.0, "target_name": None, "scoring_regions": [], "bullseyes": []}


@app.post(f"{settings.API_V1_STR}/sessions/{{session_id}}/detect-zones")
async def detect_zones(session_id: str, db: AsyncSession = Depends(get_db)):
    """
    Target Geometry Alignment: detect the real printed scoring zones/rings in the session's
    warped baseline, fit a template-mm -> observed-mm homography, store it on the session, and
    return the fit diagnostics. Subsequent projected-zones and scoring use this alignment.
    """
    from app.services import zone_geometry

    result = await db.execute(select(models.Session).where(models.Session.id == session_id))
    session = result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    baseline_res = await db.execute(
        select(models.Image)
        .where(models.Image.session_id == session_id)
        .where(models.Image.image_type == "baseline")
    )
    baseline_image = baseline_res.scalars().first()
    if not baseline_image:
        raise HTTPException(status_code=400, detail="No baseline captured. Capture 'Before Fire' first.")

    baseline_path = baseline_image.file_path
    if baseline_path.startswith("/static/uploads/") or baseline_path.startswith("static/uploads/"):
        baseline_path = os.path.join(settings.UPLOAD_DIR, os.path.basename(baseline_path))

    target = scoring_service.load_target(getattr(session, "target_type", None))
    fit = zone_geometry.compute_geometry_homography(baseline_path, target)

    # Persist (or clear) the fitted homography for this session.
    session.geometry_homography_json = fit["geometry_homography_mm"] if fit["success"] else None
    session.updated_at = datetime.utcnow()
    await db.commit()

    # Return the diagnostics plus the freshly aligned zone overlay.
    projected = scoring_service.compute_projected_zones(
        target, geometry_homography_mm=session.geometry_homography_json
    )

    # Refresh the calibration/homography diagnostic view with the aligned zones.
    try:
        debug_path = os.path.join(settings.UPLOAD_DIR, f"debug_calibration_{session_id}.jpg")
        scoring_service.generate_calibration_debug_image(
            baseline_path, debug_path, target, geometry_homography_mm=session.geometry_homography_json
        )
    except Exception as e:
        logger.warning(f"Calibration debug refresh failed: {e}")

    await ws_manager.broadcast_to_session(session_id, {
        "event": "ZONES_ALIGNED",
        "data": {"success": fit["success"], "message": fit["message"]}
    })
    return {**fit, "projected_zones": projected, "calibration_debug_url": f"/static/uploads/debug_calibration_{session_id}.jpg?t={int(time.time())}"}


@app.get(f"{settings.API_V1_STR}/sessions/active", response_model=Optional[schemas.SessionResponse])
async def get_active_session(db: AsyncSession = Depends(get_db)):
    """
    Retrieves the currently active session, if any exists.
    """
    result = await db.execute(
        select(models.Session).where(models.Session.status == "active")
    )
    return result.scalars().first()


@app.get(f"{settings.API_V1_STR}/sessions/{{session_id}}/baseline", response_model=Optional[schemas.ImageResponse])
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
        file_path=f"/static/uploads/{filename}?t={int(time.time())}",
        metadata_json=db_image.metadata_json,
        created_at=db_image.created_at
    )


@app.post(f"{settings.API_V1_STR}/sessions/{{session_id}}/baseline", response_model=schemas.ImageResponse)
async def upload_baseline(
    session_id: str,
    file: UploadFile = File(...),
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

    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    # Save reference in database
    image = models.Image(
        session_id=session_id,
        image_type="baseline",
        file_path=file_path,
        metadata_json={"filename": file.filename, "content_type": file.content_type}
    )
    db.add(image)
    await db.commit()
    await db.refresh(image)
    
    # Broadcast session update
    await ws_manager.broadcast_to_session(session_id, {
        "event": "BASELINE_UPLOADED",
        "data": {
            "image_id": image.id,
            "file_path": f"/static/uploads/{file_name}"
        }
    })

    return image


@app.post(f"{settings.API_V1_STR}/sessions/{{session_id}}/detect", response_model=schemas.DetectionPipelineResponse)
async def run_detection(
    session_id: str,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db)
):
    """
    Uploads the current frame, runs the OpenCV differencing pipeline against the session's
    baseline image, registers new bullet holes in the database, and broadcasts updates over WebSockets.
    """
    # 1. Fetch Session & baseline image
    session_result = await db.execute(
        select(models.Session).where(models.Session.id == session_id)
    )
    session = session_result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    baseline_result = await db.execute(
        select(models.Image)
        .where(models.Image.session_id == session_id)
        .where(models.Image.image_type == "baseline")
    )
    baseline_image = baseline_result.scalars().first()
    if not baseline_image:
        raise HTTPException(status_code=400, detail="No baseline image uploaded for this session")

    # self-healing for corrupted baseline path
    baseline_path = baseline_image.file_path
    if baseline_path.startswith("/static/uploads/") or baseline_path.startswith("static/uploads/"):
        filename = os.path.basename(baseline_path)
        baseline_path = os.path.join(settings.UPLOAD_DIR, filename)
        baseline_image.file_path = baseline_path

    # 2. Save current frame to disk
    file_ext = os.path.splitext(file.filename)[1]
    timestamp_str = datetime.utcnow().strftime("%Y%m%d_%H%M%S_%f")
    file_name = f"capture_{session_id}_{timestamp_str}{file_ext}"
    file_path = os.path.join(settings.UPLOAD_DIR, file_name)

    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)

    capture_image = models.Image(
        session_id=session_id,
        image_type="capture",
        file_path=file_path,
        metadata_json={"filename": file.filename}
    )
    db.add(capture_image)
    await db.flush() # Generate ID for capture_image

    # 3. Retrieve all existing shots in this session for proximity deduplication
    shots_result = await db.execute(
        select(models.Shot).where(models.Shot.session_id == session_id)
    )
    existing_shots = [
        {"x_raw": s.x_raw, "y_raw": s.y_raw, "diameter_px": s.diameter_px} 
        for s in shots_result.scalars().all()
    ]

    # 4. Count current shots to establish shot numbering sequence
    current_count_result = await db.execute(
        select(func.count(models.Shot.id)).where(models.Shot.session_id == session_id)
    )
    shot_sequence_counter = current_count_result.scalar() or 0

    # 5. Run CV Engine Detection
    new_hole_detections = cv_engine.detect_holes(
        baseline_path=baseline_path,
        current_path=capture_image.file_path,
        existing_shots=existing_shots
    )

    new_shots_saved = []

    # 6. Save new shots & detailed metrics
    for detection in new_hole_detections:
        shot_sequence_counter += 1
        
        new_shot = models.Shot(
            session_id=session_id,
            image_id=capture_image.id,
            shot_number=shot_sequence_counter,
            x_raw=detection["x_raw"],
            y_raw=detection["y_raw"],
            x_calibrated=None, # Future: ArUco scale
            y_calibrated=None, # Future: ArUco scale
            diameter_px=detection["diameter_px"],
            diameter_mm=None, # Future: scaled mm
            confidence=detection["confidence"],
            is_valid=True,
            detection_method=detection.get("verification_method", "opencv")
        )
        db.add(new_shot)
        await db.flush() # Generate new_shot.id

        # Score the shot against the session's target template (additive; never blocks)
        apply_scoring_to_shot(new_shot, session)

        new_detection_record = models.Detection(
            shot_id=new_shot.id,
            area=detection["area"],
            circularity=detection["circularity"],
            solidity=detection["solidity"],
            aspect_ratio=detection["aspect_ratio"],
            raw_contour=detection["raw_contour"]
        )
        db.add(new_detection_record)

        # Keep reference to shape contour in response payload
        new_shots_saved.append((new_shot, new_detection_record))

    await db.commit()

    # 7. Construct response list & WebSocket broadcasts
    response_shots = []
    for shot, det in new_shots_saved:
        shot_data = build_shot_response(shot, det)
        response_shots.append(shot_data)

        # Broadcast each shot to live UI clients immediately
        await ws_manager.broadcast_to_session(session_id, {
            "event": "SHOT_DETECTED",
            "data": shot_data.dict()
        })

    return {
        "shots_detected": response_shots,
        "new_shots_count": len(response_shots),
        "current_frame_url": f"/static/uploads/{file_name}?t={int(time.time())}"
    }


@app.get(f"{settings.API_V1_STR}/sessions/{{session_id}}/shots", response_model=List[schemas.ShotResponse])
async def get_session_shots(session_id: str, db: AsyncSession = Depends(get_db)):
    """
    Fetches all shots recorded in the session, sorted by sequence number.
    """
    result = await db.execute(
        select(models.Shot)
        .where(models.Shot.session_id == session_id)
        .options(selectinload(models.Shot.detection))
        .order_by(models.Shot.shot_number.asc())
    )
    return result.scalars().all()


@app.get(f"{settings.API_V1_STR}/sessions/{{session_id}}/statistics", response_model=schemas.StatisticsResponse)
async def get_session_statistics(session_id: str, db: AsyncSession = Depends(get_db)):
    """
    Calculates aggregated statistics for the shooting session.
    """
    session_result = await db.execute(
        select(models.Session).where(models.Session.id == session_id)
    )
    session = session_result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    stats_query = select(
        func.count(models.Shot.id).label("total"),
        func.avg(models.Shot.diameter_px).label("avg_dia"),
        func.max(models.Shot.diameter_px).label("max_dia"),
        func.min(models.Shot.diameter_px).label("min_dia"),
        func.max(models.Shot.created_at).label("last_shot")
    ).where(models.Shot.session_id == session_id).where(models.Shot.is_valid == True)

    result = await db.execute(stats_query)
    row = result.first()

    return schemas.StatisticsResponse(
        total_shots=row.total or 0,
        average_diameter_px=round(row.avg_dia or 0.0, 2),
        largest_diameter_px=round(row.max_dia or 0.0, 2),
        smallest_diameter_px=round(row.min_dia or 0.0, 2),
        last_shot_time=row.last_shot,
        session_status=session.status,
        camera_status="online" if camera_service.is_running else "offline"
    )


@app.delete(f"{settings.API_V1_STR}/sessions/{{session_id}}/shots")
async def clear_session_shots(session_id: str, db: AsyncSession = Depends(get_db)):
    """
    Deletes all shot and detection records for the session, allowing a clean slate.
    """
    # Delete all shots (cascades to detections in DB)
    await db.execute(
        models.Shot.__table__.delete().where(models.Shot.session_id == session_id)
    )
    await db.commit()
    
    # Broadcast to websocket that shots were cleared
    await ws_manager.broadcast_to_session(session_id, {
        "event": "SHOTS_CLEARED",
        "data": {}
    })
    return {"success": True}


@app.delete(f"{settings.API_V1_STR}/sessions/{{session_id}}")
async def delete_session(session_id: str, db: AsyncSession = Depends(get_db)):
    """
    Deletes the shooting session and cleans up its database records and uploads.
    """
    result = await db.execute(
        select(models.Session).where(models.Session.id == session_id)
    )
    session = result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    await db.delete(session)
    await db.commit()
    return {"success": True}


# --- WebSocket Route ---

@app.websocket("/ws/session/{session_id}")
async def websocket_endpoint(websocket: WebSocket, session_id: str):
    """
    Handles real-time dashboard subscriptions. Clients connect to this socket
    to receive live telemetry messages when shots are detected.
    """
    await ws_manager.connect(websocket, session_id)
    try:
        while True:
            # Maintain connection, handle client pings
            data = await websocket.receive_text()
            # Simple Echo/Heartbeat support
            await websocket.send_text(f"heartbeat: {data}")
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket, session_id)
    except Exception as e:
        logger.error(f"WebSocket error: {e}")
        ws_manager.disconnect(websocket, session_id)


# --- Camera & Capture Integration Endpoints ---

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

@app.get("/camera/stream")
@app.get(f"{settings.API_V1_STR}/camera/stream")
async def get_camera_stream():
    return StreamingResponse(gen_camera_frames(), media_type="multipart/x-mixed-replace; boundary=frame")


@app.post("/camera/connect")
@app.post(f"{settings.API_V1_STR}/camera/connect")
async def camera_connect(source: str = "0", session_id: Optional[str] = None, db: AsyncSession = Depends(get_db)):
    # Resolve active session or create a new one
    if not session_id:
        result = await db.execute(
            select(models.Session).where(models.Session.status == "active")
        )
        session = result.scalars().first()
        if session:
            session_id = session.id
        else:
            session = models.Session(
                name="Default Session",
                description="Live capture session"
            )
            db.add(session)
            await db.commit()
            await db.refresh(session)
            session_id = session.id
    
    success = camera_service.start_camera(source)
    if not success:
        raise HTTPException(status_code=400, detail=f"Failed to connect to camera source: {source}")
    
    camera_service.set_active_session(session_id)
    return {
        "success": True,
        "session_id": session_id,
        "warning": camera_service.connect_warning,
        "resolution": f"{camera_service.actual_width}x{camera_service.actual_height}",
    }


@app.post("/camera/disconnect")
@app.post(f"{settings.API_V1_STR}/camera/disconnect")
async def camera_disconnect():
    camera_service.stop_camera()
    return {"success": True}


# --- Additive controls (camera zoom, AI-verifier config, shot review) ---

@app.post("/camera/zoom")
@app.post(f"{settings.API_V1_STR}/camera/zoom")
async def camera_zoom(factor: float = 1.0):
    """Sets the digital zoom factor applied to the live capture loop (1.0 = no zoom)."""
    camera_service.zoom_factor = max(1.0, min(float(factor), 5.0))
    return {"success": True, "zoom_factor": camera_service.zoom_factor}


@app.get("/config/ai-verifier")
@app.get(f"{settings.API_V1_STR}/config/ai-verifier")
async def get_ai_verifier_config():
    """Returns whether YOLO/SAHI verification is active or bypassed."""
    from app.services.ai_verifier import ai_verifier, YOLO_AVAILABLE
    return {"enabled": bool(ai_verifier.enabled), "yolo_available": YOLO_AVAILABLE,
            "active_model_path": ai_verifier.model_path}


@app.post("/config/ai-verifier")
@app.post(f"{settings.API_V1_STR}/config/ai-verifier")
async def set_ai_verifier_config(enabled: bool = True):
    """Enables/bypasses the YOLO/SAHI verification layer (OpenCV candidates always still run)."""
    from app.services.ai_verifier import ai_verifier
    ai_verifier.enabled = bool(enabled)
    logger.info(f"AI verifier set to {'ENABLED' if ai_verifier.enabled else 'BYPASSED'}")
    return {"success": True, "enabled": ai_verifier.enabled}


@app.get("/shots/review", response_model=List[schemas.ShotResponse])
@app.get(f"{settings.API_V1_STR}/shots/review")
async def get_shots_for_review(db: AsyncSession = Depends(get_db)):
    """Lists shots flagged for manual review (line-break boundary cases) in the active session."""
    result = await db.execute(select(models.Session).where(models.Session.status == "active"))
    session = result.scalars().first()
    if not session:
        return []
    shots_res = await db.execute(
        select(models.Shot)
        .where(models.Shot.session_id == session.id)
        .where(models.Shot.boundary_status == "review_required")
        .options(selectinload(models.Shot.detection))
        .order_by(models.Shot.shot_number.asc())
    )
    return [build_shot_response(s, s.detection) for s in shots_res.scalars().all()]


@app.patch("/shots/{shot_id}", response_model=schemas.ShotResponse)
@app.patch(f"{settings.API_V1_STR}/shots/{{shot_id}}")
async def update_shot(shot_id: str, update_in: schemas.ShotUpdate, db: AsyncSession = Depends(get_db)):
    """Manually update a shot's validity / boundary decision (operator review)."""
    result = await db.execute(
        select(models.Shot).where(models.Shot.id == shot_id).options(selectinload(models.Shot.detection))
    )
    shot = result.scalars().first()
    if not shot:
        raise HTTPException(status_code=404, detail="Shot not found")
    if update_in.is_valid is not None:
        shot.is_valid = update_in.is_valid
    if update_in.boundary_status is not None:
        shot.boundary_status = update_in.boundary_status
    await db.commit()
    await db.refresh(shot)
    await ws_manager.broadcast_to_session(shot.session_id, {
        "event": "SHOT_UPDATED",
        "data": {"shot_id": shot.id, "is_valid": shot.is_valid, "boundary_status": shot.boundary_status},
    })
    return build_shot_response(shot, shot.detection)


# --- Camera endpoint aliases (compat for the role-based dashboard UI) ---
# These map the dashboard's camera verb names onto the existing capture pipeline.
# They are thin wrappers — detection/OpenCV/YOLO logic is unchanged.

@app.post(f"{settings.API_V1_STR}/camera/start")
async def camera_start(source: str = "0", session_id: Optional[str] = None, db: AsyncSession = Depends(get_db)):
    return await camera_connect(source=source, session_id=session_id, db=db)


@app.post(f"{settings.API_V1_STR}/camera/stop")
async def camera_stop():
    return await camera_disconnect()


@app.get(f"{settings.API_V1_STR}/camera/ping")
async def camera_ping():
    return {
        "online": camera_service.is_running,
        "resolution": f"{camera_service.actual_width}x{camera_service.actual_height}",
    }


@app.post(f"{settings.API_V1_STR}/camera/calibrate")
async def camera_calibrate(session_id: Optional[str] = None, bypass_apriltag: bool = False, db: AsyncSession = Depends(get_db)):
    """Calibrates the target homography for the session (alias used by the dashboard)."""
    if not session_id:
        result = await db.execute(select(models.Session).where(models.Session.status == "active"))
        session = result.scalars().first()
        if not session:
            raise HTTPException(status_code=400, detail="No active session found.")
        session_id = session.id
    if not camera_service.is_running or camera_service.current_frame is None:
        raise HTTPException(status_code=400, detail="Camera is not connected or streaming.")
    success = camera_service.calibrate_homography(session_id)
    if not success:
        raise HTTPException(status_code=400, detail="Calibration failed — ensure the target and AprilTags are visible.")
    return {"success": True, "method": camera_service.calibration_method}


@app.post(f"{settings.API_V1_STR}/camera/before_fire")
async def camera_before_fire_alias(session_id: Optional[str] = None, db: AsyncSession = Depends(get_db)):
    return await capture_before_fire(session_id=session_id, db=db)


@app.post(f"{settings.API_V1_STR}/camera/fire", response_model=schemas.CaptureAfterFireResponse)
async def camera_fire_alias(session_id: Optional[str] = None, db: AsyncSession = Depends(get_db)):
    return await capture_after_fire(session_id=session_id, db=db)


@app.post("/capture/before-fire")
@app.post(f"{settings.API_V1_STR}/capture/before-fire")
async def capture_before_fire(session_id: Optional[str] = None, db: AsyncSession = Depends(get_db)):
    if not session_id:
        result = await db.execute(
            select(models.Session).where(models.Session.status == "active")
        )
        session = result.scalars().first()
        if not session:
            raise HTTPException(status_code=400, detail="No active session found. Create a session first.")
        session_id = session.id
    else:
        result = await db.execute(
            select(models.Session).where(models.Session.id == session_id)
        )
        session = result.scalars().first()
        if not session:
            raise HTTPException(status_code=404, detail="Session not found.")

    if not camera_service.is_running or camera_service.current_frame is None:
        raise HTTPException(status_code=400, detail="Camera is not connected or streaming.")

    # Always calibrate homography on Before Fire to calculate a fresh homography matrix for the current session/target position
    success = camera_service.calibrate_homography(session_id)
    if not success:
        raise HTTPException(status_code=400, detail="Failed to calibrate target baseline. Ensure target paper is in frame.")

    rectified = camera_service.capture_before_fire(session_id)
    if rectified is None:
        raise HTTPException(status_code=400, detail="Failed to capture reference image before fire.")

    file_path = os.path.join(settings.UPLOAD_DIR, f"baseline_{session_id}.jpg")

    # Update/insert baseline image in DB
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

    # A new baseline already contains every previously-detected hole, so all prior shot
    # records are now stale. Clear them so After Fire only ever reports holes created
    # *after* this baseline (matches the Before Fire -> shoot -> After Fire workflow).
    await db.execute(
        models.Shot.__table__.delete().where(models.Shot.session_id == session_id)
    )
    # The zone alignment is specific to the previous baseline image; invalidate it so the
    # user re-runs "Align Zones" against the new baseline.
    await db.execute(
        update(models.Session).where(models.Session.id == session_id).values(geometry_homography_json=None)
    )
    await db.commit()
    await ws_manager.broadcast_to_session(session_id, {
        "event": "SHOTS_CLEARED",
        "data": {"reason": "new_baseline"}
    })

    # Generate the calibration/homography diagnostic view (AprilTags + template zones) for the new baseline.
    try:
        target = scoring_service.load_target(getattr(session, "target_type", None))
        debug_path = os.path.join(settings.UPLOAD_DIR, f"debug_calibration_{session_id}.jpg")
        scoring_service.generate_calibration_debug_image(file_path, debug_path, target, geometry_homography_mm=None)
    except Exception as e:
        logger.warning(f"Calibration debug generation failed: {e}")

    file_url = f"/static/uploads/baseline_{session_id}.jpg?t={int(time.time())}"

    # Broadcast updated baseline to websocket
    await ws_manager.broadcast_to_session(session_id, {
        "event": "BASELINE_UPLOADED",
        "data": {
            "file_path": file_url,
            "method": camera_service.calibration_method
        }
    })

    return {
        "success": True,
        "method": camera_service.calibration_method,
        "file_path": file_url
    }


@app.post("/capture/after-fire", response_model=schemas.CaptureAfterFireResponse)
@app.post(f"{settings.API_V1_STR}/capture/after-fire", response_model=schemas.CaptureAfterFireResponse)
async def capture_after_fire(session_id: Optional[str] = None, db: AsyncSession = Depends(get_db)):
    if not session_id:
        result = await db.execute(
            select(models.Session).where(models.Session.status == "active")
        )
        session = result.scalars().first()
        if not session:
            raise HTTPException(status_code=400, detail="No active session found.")
        session_id = session.id
    else:
        result = await db.execute(
            select(models.Session).where(models.Session.id == session_id)
        )
        session = result.scalars().first()
        if not session:
            raise HTTPException(status_code=404, detail="Session not found.")

    # Ensure verifier active model is synchronized with the DB state
    await check_and_reload_active_model(db)

    if not camera_service.is_running or camera_service.current_frame is None:
        raise HTTPException(status_code=400, detail="Camera is not connected or streaming.")

    # Fetch baseline image
    baseline_result = await db.execute(
        select(models.Image)
        .where(models.Image.session_id == session_id)
        .where(models.Image.image_type == "baseline")
    )
    baseline_image = baseline_result.scalars().first()
    if not baseline_image:
        raise HTTPException(status_code=400, detail="No baseline image captured. Capture 'Before Fire' first.")

    baseline_path = baseline_image.file_path
    if baseline_path.startswith("/static/uploads/") or baseline_path.startswith("static/uploads/"):
        filename = os.path.basename(baseline_path)
        baseline_path = os.path.join(settings.UPLOAD_DIR, filename)

    # Capture after fire frame
    with camera_service.lock:
        frame = camera_service.current_frame.copy()

    rectified_current = camera_service.rectify_frame(frame)
    timestamp_str = datetime.utcnow().strftime("%Y%m%d_%H%M%S_%f")
    current_filename = f"capture_{session_id}_{timestamp_str}.jpg"
    current_path = os.path.join(settings.UPLOAD_DIR, current_filename)
    cv2.imwrite(current_path, rectified_current, [int(cv2.IMWRITE_JPEG_QUALITY), 100])

    diff_filename = f"difference_{session_id}_{timestamp_str}.jpg"
    diff_path = os.path.join(settings.UPLOAD_DIR, diff_filename)

    # Register capture image in DB
    capture_image = models.Image(
        session_id=session_id,
        image_type="capture",
        file_path=current_path,
        metadata_json={"type": "capture_after_fire"}
    )
    db.add(capture_image)
    await db.flush()

    # Retrieve existing shots for proximity check
    shots_result = await db.execute(
        select(models.Shot).where(models.Shot.session_id == session_id)
    )
    existing_shots = [
        {"x_raw": s.x_raw, "y_raw": s.y_raw, "diameter_px": s.diameter_px}
        for s in shots_result.scalars().all()
    ]

    # Get current sequence count
    current_count_result = await db.execute(
        select(func.count(models.Shot.id)).where(models.Shot.session_id == session_id)
    )
    shot_sequence_counter = current_count_result.scalar() or 0

    # Run detection pipeline and save difference image
    new_hole_detections = cv_engine.detect_holes(
        baseline_path=baseline_path,
        current_path=current_path,
        existing_shots=existing_shots,
        align=True,
        save_diff_path=diff_path
    )

    # Register difference image in DB
    diff_image = models.Image(
        session_id=session_id,
        image_type="difference",
        file_path=diff_path,
        metadata_json={"type": "difference_image"}
    )
    db.add(diff_image)
    await db.flush()

    new_shots_saved = []
    for detection in new_hole_detections:
        shot_sequence_counter += 1
        new_shot = models.Shot(
            session_id=session_id,
            image_id=capture_image.id,
            shot_number=shot_sequence_counter,
            x_raw=detection["x_raw"],
            y_raw=detection["y_raw"],
            diameter_px=detection["diameter_px"],
            confidence=detection["confidence"],
            is_valid=True,
            detection_method=detection.get("verification_method", "opencv")
        )
        db.add(new_shot)
        await db.flush()

        # Score the shot against the session's target template (additive; never blocks)
        apply_scoring_to_shot(new_shot, session)

        new_detection_record = models.Detection(
            shot_id=new_shot.id,
            area=detection["area"],
            circularity=detection["circularity"],
            solidity=detection["solidity"],
            aspect_ratio=detection["aspect_ratio"],
            raw_contour=detection["raw_contour"]
        )
        db.add(new_detection_record)
        new_shots_saved.append((new_shot, new_detection_record))

    await db.commit()

    response_shots = []
    for shot, det in new_shots_saved:
        shot_data = build_shot_response(shot, det)
        response_shots.append(shot_data)

        # Broadcast each shot to live UI clients immediately
        await ws_manager.broadcast_to_session(session_id, {
            "event": "SHOT_DETECTED",
            "data": shot_data.dict()
        })

    baseline_filename = os.path.basename(baseline_path)
    baseline_url = f"/static/uploads/{baseline_filename}"
    current_url = f"/static/uploads/{current_filename}"
    difference_url = f"/static/uploads/{diff_filename}"

    # Broadcast image details (CURRENT_IMAGE_UPDATED for legacy clients; FRAME_UPDATED for the dashboard)
    await ws_manager.broadcast_to_session(session_id, {
        "event": "CURRENT_IMAGE_UPDATED",
        "data": {
            "baseline_url": baseline_url,
            "current_url": current_url,
            "difference_url": difference_url
        }
    })
    await ws_manager.broadcast_to_session(session_id, {
        "event": "FRAME_UPDATED",
        "data": {"current_frame_url": current_url, "difference_url": difference_url}
    })

    return {
        "baseline_url": baseline_url,
        "current_url": current_url,
        "current_frame_url": current_url,
        "difference_url": difference_url,
        "shots_detected": response_shots,
        "new_shots_count": len(response_shots)
    }


@app.post("/detect", response_model=schemas.DetectionPipelineResponse)
@app.post(f"{settings.API_V1_STR}/detect", response_model=schemas.DetectionPipelineResponse)
async def run_detect(session_id: Optional[str] = None, db: AsyncSession = Depends(get_db)):
    """Runs detection comparing latest baseline image and latest capture image for the session."""
    if not session_id:
        result = await db.execute(
            select(models.Session).where(models.Session.status == "active")
        )
        session = result.scalars().first()
        if not session:
            raise HTTPException(status_code=400, detail="No active session found.")
        session_id = session.id
    else:
        result = await db.execute(
            select(models.Session).where(models.Session.id == session_id)
        )
        session = result.scalars().first()
        if not session:
            raise HTTPException(status_code=404, detail="Session not found.")

    # Ensure verifier active model is synchronized with the DB state
    await check_and_reload_active_model(db)

    # Fetch baseline image
    baseline_res = await db.execute(
        select(models.Image)
        .where(models.Image.session_id == session_id)
        .where(models.Image.image_type == "baseline")
    )
    baseline_image = baseline_res.scalars().first()
    if not baseline_image:
        raise HTTPException(status_code=400, detail="No baseline image found.")

    # Fetch latest capture image
    capture_res = await db.execute(
        select(models.Image)
        .where(models.Image.session_id == session_id)
        .where(models.Image.image_type == "capture")
        .order_by(models.Image.created_at.desc())
    )
    capture_image = capture_res.scalars().first()
    if not capture_image:
        raise HTTPException(status_code=400, detail="No capture image found.")

    baseline_path = baseline_image.file_path
    if baseline_path.startswith("/static/uploads/") or baseline_path.startswith("static/uploads/"):
        filename = os.path.basename(baseline_path)
        baseline_path = os.path.join(settings.UPLOAD_DIR, filename)

    current_path = capture_image.file_path
    if current_path.startswith("/static/uploads/") or current_path.startswith("static/uploads/"):
        filename = os.path.basename(current_path)
        current_path = os.path.join(settings.UPLOAD_DIR, filename)

    # Fetch existing shots
    shots_res = await db.execute(
        select(models.Shot).where(models.Shot.session_id == session_id)
    )
    existing_shots = [
        {"x_raw": s.x_raw, "y_raw": s.y_raw, "diameter_px": s.diameter_px}
        for s in shots_res.scalars().all()
    ]

    # Get sequence count
    count_res = await db.execute(
        select(func.count(models.Shot.id)).where(models.Shot.session_id == session_id)
    )
    shot_counter = count_res.scalar() or 0

    # Define difference path
    timestamp_str = datetime.utcnow().strftime("%Y%m%d_%H%M%S_%f")
    diff_filename = f"difference_{session_id}_{timestamp_str}.jpg"
    diff_path = os.path.join(settings.UPLOAD_DIR, diff_filename)

    # Run detection
    new_holes = cv_engine.detect_holes(
        baseline_path=baseline_path,
        current_path=current_path,
        existing_shots=existing_shots,
        align=True,
        save_diff_path=diff_path
    )

    # Register difference image in database
    diff_image = models.Image(
        session_id=session_id,
        image_type="difference",
        file_path=diff_path,
        metadata_json={"type": "difference_image"}
    )
    db.add(diff_image)
    await db.flush()

    new_shots_saved = []
    for hole in new_holes:
        shot_counter += 1
        new_shot = models.Shot(
            session_id=session_id,
            image_id=capture_image.id,
            shot_number=shot_counter,
            x_raw=hole["x_raw"],
            y_raw=hole["y_raw"],
            diameter_px=hole["diameter_px"],
            confidence=hole["confidence"],
            is_valid=True,
            detection_method=hole.get("verification_method", "opencv")
        )
        db.add(new_shot)
        await db.flush()

        # Score the shot against the session's target template (additive; never blocks)
        apply_scoring_to_shot(new_shot, session)

        new_det = models.Detection(
            shot_id=new_shot.id,
            area=hole["area"],
            circularity=hole["circularity"],
            solidity=hole["solidity"],
            aspect_ratio=hole["aspect_ratio"],
            raw_contour=hole["raw_contour"]
        )
        db.add(new_det)
        new_shots_saved.append((new_shot, new_det))

    await db.commit()

    response_shots = []
    for shot, det in new_shots_saved:
        shot_data = build_shot_response(shot, det)
        response_shots.append(shot_data)

        # Broadcast event
        await ws_manager.broadcast_to_session(session_id, {
            "event": "SHOT_DETECTED",
            "data": shot_data.dict()
        })

    baseline_filename = os.path.basename(baseline_path)
    baseline_url = f"/static/uploads/{baseline_filename}"
    current_url = f"/static/uploads/{os.path.basename(current_path)}"
    difference_url = f"/static/uploads/{diff_filename}"

    # Broadcast updated images
    await ws_manager.broadcast_to_session(session_id, {
        "event": "CURRENT_IMAGE_UPDATED",
        "data": {
            "baseline_url": baseline_url,
            "current_url": current_url,
            "difference_url": difference_url
        }
    })

    return {
        "shots_detected": response_shots,
        "new_shots_count": len(response_shots),
        "current_frame_url": current_url
    }


# --- Model Management, Training, & Telemetry Routes ---

@app.post("/train", response_model=schemas.TrainingRunResponse)
@app.post(f"{settings.API_V1_STR}/train", response_model=schemas.TrainingRunResponse)
async def start_training(
    run_in: Optional[schemas.TrainingRunCreate] = None,
    db: AsyncSession = Depends(get_db)
):
    """Launches the YOLOv8s target training pipeline in the background."""
    epochs = run_in.epochs if (run_in and run_in.epochs) else 5
    batch_size = run_in.batch_size if (run_in and run_in.batch_size) else 8
    img_size = run_in.img_size if (run_in and run_in.img_size) else 640
    device_choice = (run_in.device if (run_in and run_in.device) else "auto").lower()

    # Resolve the requested device to a concrete YOLO device string.
    # "0" = first CUDA GPU, "cpu" = processor. "auto"/"gpu" fall back gracefully.
    import torch
    cuda_ok = torch.cuda.is_available()
    if device_choice in ("gpu", "cuda", "0"):
        if not cuda_ok:
            raise HTTPException(
                status_code=400,
                detail="GPU requested but no CUDA-capable GPU is available. Install the CUDA build of PyTorch or choose CPU."
            )
        resolved_device = "0"
    elif device_choice == "cpu":
        resolved_device = "cpu"
    else:  # auto
        resolved_device = "0" if cuda_ok else "cpu"
    logger.info(f"Training device choice '{device_choice}' resolved to '{resolved_device}' (cuda_available={cuda_ok})")

    # 1. Create a running training run database record
    run = models.TrainingRun(
        status="running",
        epochs=epochs,
        batch_size=batch_size,
        img_size=img_size,
        created_at=datetime.utcnow()
    )
    db.add(run)
    await db.commit()
    await db.refresh(run)
    
    # 2. Resolve paths for the train.py script
    base_dir = os.path.abspath(os.path.dirname(__file__))
    root_dir = os.path.abspath(os.path.join(base_dir, "..", ".."))
    
    import subprocess
    import sys
    
    python_exe = sys.executable
    venv_bin = "Scripts" if os.name == "nt" else "bin"
    venv_exe = "python.exe" if os.name == "nt" else "python"
    local_venv = os.path.join(root_dir, "backend", "venv", venv_bin, venv_exe)
    if os.path.exists(local_venv):
        python_exe = local_venv
        
    train_script = os.path.join(root_dir, "train.py")
    
    cmd = [
        python_exe,
        train_script,
        "--epochs", str(epochs),
        "--batch", str(batch_size),
        "--img-size", str(img_size),
        "--device", resolved_device,
        "--run-id", str(run.id)
    ]
    
    logger.info(f"Spawning training subprocess in background: {' '.join(cmd)}")
    subprocess.Popen(cmd, cwd=root_dir)
    
    return run


@app.get("/shots", response_model=List[schemas.ShotResponse])
@app.get(f"{settings.API_V1_STR}/shots", response_model=List[schemas.ShotResponse])
async def get_active_session_shots(db: AsyncSession = Depends(get_db)):
    """Retrieves all shots for the currently active shooting session."""
    result = await db.execute(
        select(models.Session).where(models.Session.status == "active")
    )
    session = result.scalars().first()
    if not session:
        return []
    return await get_session_shots(session_id=session.id, db=db)


@app.get("/statistics", response_model=schemas.StatisticsResponse)
@app.get(f"{settings.API_V1_STR}/statistics", response_model=schemas.StatisticsResponse)
async def get_active_session_statistics(db: AsyncSession = Depends(get_db)):
    """Retrieves analytics and statistics summary for the active session."""
    result = await db.execute(
        select(models.Session).where(models.Session.status == "active")
    )
    session = result.scalars().first()
    if not session:
        return schemas.StatisticsResponse(
            total_shots=0,
            average_diameter_px=0.0,
            largest_diameter_px=0.0,
            smallest_diameter_px=0.0,
            last_shot_time=None,
            session_status="inactive",
            camera_status="offline"
        )
    return await get_session_statistics(session_id=session.id, db=db)


@app.get("/models", response_model=List[schemas.ModelVersionResponse])
@app.get(f"{settings.API_V1_STR}/models", response_model=List[schemas.ModelVersionResponse])
async def get_all_model_versions(db: AsyncSession = Depends(get_db)):
    """Lists all trained/available model versions."""
    result = await db.execute(
        select(models.ModelVersion).order_by(models.ModelVersion.created_at.desc())
    )
    return result.scalars().all()


def _device_info():
    """Reports which compute devices are available for training/inference."""
    info = {"cuda_available": False, "gpu_name": None, "devices": [{"value": "cpu", "label": "CPU"}]}
    try:
        import torch
        if torch.cuda.is_available():
            name = torch.cuda.get_device_name(0)
            info["cuda_available"] = True
            info["gpu_name"] = name
            info["devices"].insert(0, {"value": "gpu", "label": f"GPU — {name}"})
    except Exception as e:
        logger.warning(f"Device detection failed: {e}")
    return info


@app.get("/training/devices")
@app.get(f"{settings.API_V1_STR}/training/devices")
async def get_training_devices():
    """Lists compute devices the dashboard can offer for training (CPU always, GPU if available)."""
    return _device_info()


@app.get("/health")
@app.get(f"{settings.API_V1_STR}/health")
async def health_check():
    """System health check showing active configurations, models, and device info."""
    from app.services.ai_verifier import ai_verifier, YOLO_AVAILABLE
    dev = _device_info()
    return {
        "status": "healthy",
        "timestamp": datetime.utcnow(),
        "camera_status": "online" if camera_service.is_running else "offline",
        "yolo_available": YOLO_AVAILABLE,
        "active_model_path": ai_verifier.model_path if ai_verifier else None,
        "device": ai_verifier.device if ai_verifier else "cpu",
        "cuda_available": dev["cuda_available"],
        "gpu_name": dev["gpu_name"]
    }


@app.get(f"{settings.API_V1_STR}/models/active", response_model=Optional[schemas.ModelVersionResponse])
async def get_active_model_version(db: AsyncSession = Depends(get_db)):
    """Retrieves details of the currently active YOLOv8s model version."""
    # Synchronize the in-memory AI verifier active weights with the database
    await check_and_reload_active_model(db)
    result = await db.execute(
        select(models.ModelVersion).where(models.ModelVersion.is_active == True)
    )
    return result.scalars().first()


@app.get(f"{settings.API_V1_STR}/training/runs", response_model=List[schemas.TrainingRunResponse])
async def get_all_training_runs(db: AsyncSession = Depends(get_db)):
    """Lists all historical and running background training executions."""
    result = await db.execute(
        select(models.TrainingRun).order_by(models.TrainingRun.created_at.desc())
    )
    return result.scalars().all()


@app.get("/training/dataset-stats")
@app.get(f"{settings.API_V1_STR}/training/dataset-stats")
async def get_dataset_stats():
    import json
    import subprocess
    import sys
    from pathlib import Path
    
    base_dir = os.path.abspath(os.path.dirname(__file__))
    root_dir = os.path.abspath(os.path.join(base_dir, "..", ".."))
    report_path = Path(root_dir) / "datasets" / "dataset_report.json"
    
    if not report_path.exists():
        try:
            python_exe = sys.executable
            venv_bin = "Scripts" if os.name == "nt" else "bin"
            venv_exe = "python.exe" if os.name == "nt" else "python"
            local_venv = os.path.join(root_dir, "backend", "venv", venv_bin, venv_exe)
            if os.path.exists(local_venv):
                python_exe = local_venv
            
            pipeline_script = os.path.join(root_dir, "dataset_pipeline.py")
            logger.info(f"Running dataset pipeline in background via subprocess: {python_exe} {pipeline_script}")
            
            res = subprocess.run([python_exe, pipeline_script], cwd=root_dir, capture_output=True, text=True)
            if res.returncode != 0:
                logger.error(f"Dataset pipeline subprocess failed with code {res.returncode}: {res.stderr}")
        except Exception as e:
            logger.error(f"Failed to run dataset pipeline on demand: {e}")
            
    if report_path.exists():
        try:
            with open(report_path, "r") as f:
                return json.load(f)
        except Exception as e:
            return {"error": f"Failed to read dataset report: {e}"}
            
    return {
        "total_raw_images": 0,
        "total_valid_images": 0,
        "split_counts": {"train": 0, "val": 0, "test": 0},
        "class_counts": {"bullet_hole": 0, "paper_tear": 0, "false_positive": 0}
    }

