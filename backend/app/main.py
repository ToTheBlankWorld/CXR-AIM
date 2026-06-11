import os
import shutil
import cv2
import numpy as np
import time
from contextlib import asynccontextmanager
from datetime import datetime
from typing import List, Optional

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

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Initialize SQLite/PostgreSQL schema dynamically on startup
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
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
    
    # Create new session
    session = models.Session(
        name=session_in.name,
        description=session_in.description,
        status="active"
    )
    db.add(session)
    await db.commit()
    await db.refresh(session)
    return session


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
        file_path=f"/static/uploads/{filename}",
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
            is_valid=True
        )
        db.add(new_shot)
        await db.flush() # Generate new_shot.id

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
        shot_data = schemas.ShotResponse(
            id=shot.id,
            session_id=shot.session_id,
            image_id=shot.image_id,
            shot_number=shot.shot_number,
            x_raw=shot.x_raw,
            y_raw=shot.y_raw,
            diameter_px=shot.diameter_px,
            confidence=shot.confidence,
            is_valid=shot.is_valid,
            created_at=shot.created_at,
            detection=schemas.DetectionResponse(
                id=det.id,
                area=det.area,
                circularity=det.circularity,
                solidity=det.solidity,
                aspect_ratio=det.aspect_ratio,
                raw_contour=det.raw_contour
            )
        )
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


# --- Camera Integration Endpoints ---

@app.post(f"{settings.API_V1_STR}/camera/start")
async def start_camera(source: str = "0", session_id: Optional[str] = None):
    success = camera_service.start_camera(source)
    if not success:
        raise HTTPException(status_code=400, detail=f"Failed to connect to camera source: {source}")
    if session_id:
        camera_service.set_active_session(session_id)
    return {"success": True}

@app.post(f"{settings.API_V1_STR}/camera/stop")
async def stop_camera():
    camera_service.stop_camera()
    return {"success": True}

@app.post(f"{settings.API_V1_STR}/camera/calibrate")
async def calibrate_camera(session_id: str, db: AsyncSession = Depends(get_db)):
    # Verify session exists
    session_result = await db.execute(
        select(models.Session).where(models.Session.id == session_id)
    )
    session = session_result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    success = camera_service.calibrate_homography(session_id)
    if not success:
        raise HTTPException(status_code=400, detail="Failed to calibrate target baseline. Ensure camera is running and target sheet is visible.")

    # Save baseline image in db
    file_path = os.path.join(settings.UPLOAD_DIR, f"baseline_{session_id}.jpg")
    
    # Check if there is an existing baseline image for this session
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

    # Broadcast baseline uploaded
    await ws_manager.broadcast_to_session(session_id, {
        "event": "BASELINE_UPLOADED",
        "data": {
            "file_path": f"/static/uploads/baseline_{session_id}.jpg?t={int(time.time())}",
            "method": camera_service.calibration_method
        }
    })

    return {
        "success": True,
        "method": camera_service.calibration_method,
        "file_path": f"/static/uploads/baseline_{session_id}.jpg?t={int(time.time())}"
    }

@app.post(f"{settings.API_V1_STR}/camera/before_fire")
async def capture_before_fire(session_id: str, db: AsyncSession = Depends(get_db)):
    # Verify session exists
    session_result = await db.execute(
        select(models.Session).where(models.Session.id == session_id)
    )
    session = session_result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")

    if camera_service.homography_matrix is None:
        # If not calibrated, try to calibrate first
        success = camera_service.calibrate_homography(session_id)
        if not success:
            raise HTTPException(status_code=400, detail="Camera has not been calibrated. Run /calibrate first.")

    rectified = camera_service.capture_before_fire(session_id)
    if rectified is None:
        raise HTTPException(status_code=400, detail="Failed to capture reference image before fire.")

    file_path = os.path.join(settings.UPLOAD_DIR, f"baseline_{session_id}.jpg")

    # Update or insert in database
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

    # Broadcast baseline uploaded so frontend refreshes the reference image
    await ws_manager.broadcast_to_session(session_id, {
        "event": "BASELINE_UPLOADED",
        "data": {
            "file_path": f"/static/uploads/baseline_{session_id}.jpg?t={int(time.time())}",
            "method": camera_service.calibration_method
        }
    })

    return {
        "success": True,
        "method": camera_service.calibration_method,
        "file_path": f"/static/uploads/baseline_{session_id}.jpg?t={int(time.time())}"
    }

@app.post(f"{settings.API_V1_STR}/camera/start-round")
async def start_round(session_id: str, db: AsyncSession = Depends(get_db)):
    if not camera_service.is_calibrated or camera_service.active_session_id != session_id:
        raise HTTPException(status_code=400, detail="Camera not calibrated. Wait for auto-calibration.")
    file_path = camera_service.start_round(session_id)
    if file_path is None:
        raise HTTPException(status_code=400, detail="Failed to capture round baseline.")
    await db.execute(
        models.Shot.__table__.delete().where(models.Shot.session_id == session_id)
    )
    await db.commit()
    await ws_manager.broadcast_to_session(session_id, {
        "event": "ROUND_STARTED",
        "data": {"file_path": f"/static/uploads/baseline_{session_id}.jpg?t={int(time.time())}"}
    })
    return {
        "success": True,
        "file_path": f"/static/uploads/baseline_{session_id}.jpg?t={int(time.time())}"
    }

@app.post(f"{settings.API_V1_STR}/camera/end-round", response_model=schemas.DetectionPipelineResponse)
async def end_round(session_id: str, db: AsyncSession = Depends(get_db)):
    if not camera_service.is_running or camera_service.current_frame is None:
        raise HTTPException(status_code=400, detail="Camera is not running or no frame captured.")
    if not camera_service.is_calibrated or camera_service.active_session_id != session_id:
        raise HTTPException(status_code=400, detail="Camera has not been calibrated for this session.")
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
    baseline_res = await db.execute(
        select(models.Image)
        .where(models.Image.session_id == session_id)
        .where(models.Image.image_type == "baseline")
    )
    baseline_image = baseline_res.scalars().first()
    if not baseline_image:
        raise HTTPException(status_code=400, detail="No baseline target found.")
    baseline_path = baseline_image.file_path
    if baseline_path.startswith("/static/uploads/") or baseline_path.startswith("static/uploads/"):
        filename = os.path.basename(baseline_path)
        baseline_path = os.path.join(settings.UPLOAD_DIR, filename)
        baseline_image.file_path = baseline_path
    new_holes = cv_engine.detect_holes(
        baseline_path=baseline_path,
        current_path=cap_path,
        existing_shots=[],
        align=False,
    )
    response_shots = []
    shot_counter = 0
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
            is_valid=True
        )
        db.add(new_shot)
        await db.flush()
        new_det = models.Detection(
            shot_id=new_shot.id,
            area=hole["area"],
            circularity=hole["circularity"],
            solidity=hole["solidity"],
            aspect_ratio=hole["aspect_ratio"],
            raw_contour=hole["raw_contour"]
        )
        db.add(new_det)
        shot_data = schemas.ShotResponse(
            id=new_shot.id,
            session_id=new_shot.session_id,
            image_id=new_shot.image_id,
            shot_number=new_shot.shot_number,
            x_raw=new_shot.x_raw,
            y_raw=new_shot.y_raw,
            diameter_px=new_shot.diameter_px,
            confidence=new_shot.confidence,
            is_valid=new_shot.is_valid,
            created_at=new_shot.created_at,
            detection=schemas.DetectionResponse(
                id=new_det.id,
                area=new_det.area,
                circularity=new_det.circularity,
                solidity=new_det.solidity,
                aspect_ratio=new_det.aspect_ratio,
                raw_contour=new_det.raw_contour
            )
        )
        response_shots.append(shot_data)
        await ws_manager.broadcast_to_session(session_id, {
            "event": "SHOT_DETECTED",
            "data": shot_data.dict()
        })
    await db.commit()
    return {
        "shots_detected": response_shots,
        "new_shots_count": len(response_shots),
        "current_frame_url": cap_url
    }

@app.post(f"{settings.API_V1_STR}/camera/monitoring/start")
async def start_monitoring(session_id: str):
    if not camera_service.is_calibrated:
        raise HTTPException(status_code=400, detail="Camera has not been calibrated. Run /calibrate first.")
    camera_service.start_monitoring(session_id)
    return {"success": True}

@app.post(f"{settings.API_V1_STR}/camera/monitoring/stop")
async def stop_monitoring():
    camera_service.stop_monitoring()
    return {"success": True}

@app.post(f"{settings.API_V1_STR}/camera/zoom")
async def zoom_camera(factor: float):
    if factor < 1.0 or factor > 4.0:
        raise HTTPException(status_code=400, detail="Zoom factor must be between 1.0 and 4.0")
    camera_service.zoom_factor = factor
    return {"success": True, "zoom_factor": factor}

@app.post(f"{settings.API_V1_STR}/camera/fire", response_model=schemas.DetectionPipelineResponse)
async def fire_shot(session_id: str, db: AsyncSession = Depends(get_db)):
    if not camera_service.is_running or camera_service.current_frame is None:
        raise HTTPException(status_code=400, detail="Camera is not running or no frame captured.")
    if not camera_service.is_calibrated or camera_service.active_session_id != session_id:
        raise HTTPException(status_code=400, detail="Camera has not been calibrated for this session.")

    # Grab latest frame from camera
    with camera_service.lock:
        frame = camera_service.current_frame.copy()

    # Rectify perspective using locked homography matrix
    rectified_current = camera_service.rectify_frame(frame)

    # Save to disk
    timestamp_str = datetime.utcnow().strftime("%Y%m%d_%H%M%S_%f")
    file_name = f"capture_fire_{session_id}_{timestamp_str}.jpg"
    file_path = os.path.join(settings.UPLOAD_DIR, file_name)
    cv2.imwrite(file_path, rectified_current, [int(cv2.IMWRITE_JPEG_QUALITY), 100])

    # Register in DB
    capture_image = models.Image(
        session_id=session_id,
        image_type="capture",
        file_path=file_path,
        metadata_json={"type": "camera_fire"}
    )
    db.add(capture_image)
    await db.flush()

    # Fetch baseline
    baseline_res = await db.execute(
        select(models.Image)
        .where(models.Image.session_id == session_id)
        .where(models.Image.image_type == "baseline")
    )
    baseline_image = baseline_res.scalars().first()
    if not baseline_image:
        raise HTTPException(status_code=400, detail="No baseline calibrated target found.")

    # self-healing for corrupted baseline path
    baseline_path = baseline_image.file_path
    if baseline_path.startswith("/static/uploads/") or baseline_path.startswith("static/uploads/"):
        filename = os.path.basename(baseline_path)
        baseline_path = os.path.join(settings.UPLOAD_DIR, filename)
        baseline_image.file_path = baseline_path

    # Fetch existing shots
    shots_res = await db.execute(
        select(models.Shot).where(models.Shot.session_id == session_id)
    )
    existing_shots = [
        {"x_raw": s.x_raw, "y_raw": s.y_raw, "diameter_px": s.diameter_px} 
        for s in shots_res.scalars().all()
    ]

    # Get sequence number
    count_res = await db.execute(
        select(func.count(models.Shot.id)).where(models.Shot.session_id == session_id)
    )
    shot_counter = count_res.scalar() or 0

    # Run CV Pipeline
    new_holes = cv_engine.detect_holes(
        baseline_path=baseline_path,
        current_path=file_path,
        existing_shots=existing_shots,
        align=False
    )

    response_shots = []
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
            is_valid=True
        )
        db.add(new_shot)
        await db.flush()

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

    # Construct response & broadcast over WebSocket
    for shot, det in new_shots_saved:
        shot_data = schemas.ShotResponse(
            id=shot.id,
            session_id=shot.session_id,
            image_id=shot.image_id,
            shot_number=shot.shot_number,
            x_raw=shot.x_raw,
            y_raw=shot.y_raw,
            diameter_px=shot.diameter_px,
            confidence=shot.confidence,
            is_valid=shot.is_valid,
            created_at=shot.created_at,
            detection=schemas.DetectionResponse(
                id=det.id,
                area=det.area,
                circularity=det.circularity,
                solidity=det.solidity,
                aspect_ratio=det.aspect_ratio,
                raw_contour=det.raw_contour
            )
        )
        response_shots.append(shot_data)

        # Broadcast event
        await ws_manager.broadcast_to_session(session_id, {
            "event": "SHOT_DETECTED",
            "data": shot_data.dict()
        })

    return {
        "shots_detected": response_shots,
        "new_shots_count": len(response_shots),
        "current_frame_url": f"/static/uploads/{file_name}?t={int(time.time())}"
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

@app.get(f"{settings.API_V1_STR}/camera/stream")
async def get_camera_stream():
    return StreamingResponse(gen_camera_frames(), media_type="multipart/x-mixed-replace; boundary=frame")
