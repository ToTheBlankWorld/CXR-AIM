import cv2
import numpy as np
import threading
import time
import os
import logging
from typing import Optional, Tuple
from datetime import datetime
from app.core.config import settings
from app.services.cv_engine import cv_engine
from app.services.ws_manager import ws_manager
from app.services.apriltag_service import apriltag_service, A4_W, A4_H
from app.models import models
from app.core.database import AsyncSessionLocal
from sqlalchemy import select, func

logger = logging.getLogger("app.camera_service")

class CameraService:
    def __init__(self):
        self.cap: Optional[cv2.VideoCapture] = None
        self.current_frame: Optional[np.ndarray] = None
        self.is_running = False
        self.is_monitoring = False
        self.camera_source = "0"  # Default webcam index
        self._thread: Optional[threading.Thread] = None
        self._monitor_thread: Optional[threading.Thread] = None
        self._auto_thread: Optional[threading.Thread] = None
        self._auto_session_id: Optional[str] = None
        self._tag_stable_count = 0
        self.is_auto_pipeline = False
        self.lock = threading.Lock()
        
        # Calibration state
        self.calibrated_baseline: Optional[np.ndarray] = None
        self.active_session_id: Optional[str] = None
        self.is_calibrated = False
        self.zoom_factor = 1.0
        self.homography_matrix: Optional[np.ndarray] = None
        self.calibration_method: Optional[str] = None


    def set_active_session(self, session_id: str):
        with self.lock:
            self._auto_session_id = session_id

    def start_camera(self, source: str = "0") -> bool:
        with self.lock:
            if self.is_running:
                if self.camera_source == source:
                    return True
                self.stop_camera_unlocked()

            try:
                src = int(source)
            except ValueError:
                src = source

            if isinstance(src, int):
                if os.name == "nt":
                    logger.info(f"Attempting to open camera index {src} via DirectShow...")
                    self.cap = cv2.VideoCapture(src, cv2.CAP_DSHOW)
                    if not self.cap.isOpened():
                        logger.warning(f"DirectShow failed to open index {src}. Falling back to default MSMF backend...")
                        self.cap = cv2.VideoCapture(src)
                else:
                    self.cap = cv2.VideoCapture(src)
            else:
                self.cap = cv2.VideoCapture(src)

            if not self.cap.isOpened():
                logger.error(f"Failed to open video source: {source}")
                self.cap = None
                return False

            ret, test_frame = self.cap.read()
            if not ret or test_frame is None:
                logger.warning(f"Camera index {source} opened successfully but failed to return frames. The device might be locked by another app or is an inactive virtual camera.")

            self.camera_source = source
            self.is_running = True
            self.is_auto_pipeline = True
            self._thread = threading.Thread(target=self._capture_loop, daemon=True)
            self._thread.start()
            self._auto_thread = threading.Thread(target=self._auto_pipeline_loop, daemon=True)
            self._auto_thread.start()
            logger.info(f"Camera stream started successfully: Source {source}")
            return True

    def stop_camera(self):
        with self.lock:
            self.stop_camera_unlocked()

    def stop_camera_unlocked(self):
        self.is_auto_pipeline = False
        self.is_monitoring = False
        self.is_running = False
        if self.cap:
            self.cap.release()
            self.cap = None
        self.current_frame = None
        self._tag_stable_count = 0
        logger.info("Camera stream stopped.")

    def _capture_loop(self):
        while self.is_running:
            if self.cap:
                ret, frame = self.cap.read()
                if ret:
                    # Apply digital zoom cropping if factor is active
                    if self.zoom_factor > 1.0:
                        h, w = frame.shape[:2]
                        new_h, new_w = int(h / self.zoom_factor), int(w / self.zoom_factor)
                        startY = (h - new_h) // 2
                        startX = (w - new_w) // 2
                        cropped = frame[startY:startY+new_h, startX:startX+new_w]
                        frame = cv2.resize(cropped, (w, h))
                    with self.lock:
                        self.current_frame = frame
                else:
                    time.sleep(0.01)
            time.sleep(0.01)

    def _auto_pipeline_loop(self):
        STABLE_REQUIRED = 3
        CHECK_INTERVAL = 1.0
        while self.is_auto_pipeline:
            time.sleep(CHECK_INTERVAL)
            if self.is_calibrated:
                continue
            session_id = None
            with self.lock:
                session_id = self._auto_session_id
            if not session_id:
                continue
            with self.lock:
                if self.current_frame is None:
                    continue
                frame = self.current_frame.copy()
            try:
                tag_count = apriltag_service.get_tag_count(frame)
            except Exception:
                continue
            if tag_count >= 3:
                self._tag_stable_count += 1
            else:
                self._tag_stable_count = 0
                continue
            if self._tag_stable_count < STABLE_REQUIRED:
                continue
            logger.info(f"Auto-pipeline: {tag_count} tags stable for {STABLE_REQUIRED} frames. Calibrating...")
            success = self.calibrate_homography(session_id)
            if not success:
                logger.warning("Auto-pipeline: calibration failed, retrying...")
                self._tag_stable_count = 0
                continue
            logger.info("Auto-pipeline: calibration succeeded. Ready for rounds.")

    def get_latest_frame_jpeg(self) -> Optional[bytes]:
        with self.lock:
            if self.current_frame is None:
                return None
            # Draw crosshairs/bounding markers on the preview if calibrated
            preview_frame = self.current_frame.copy()
            if self.is_calibrated:
                # Highlight calibration status
                cv2.putText(preview_frame, "CALIBRATED FEED", (20, 40), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 255, 0), 2)
            else:
                cv2.putText(preview_frame, "UNCONNECTED FEED - PLACE TARGET", (20, 40), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 0, 255), 2)
                
            ret, jpeg = cv2.imencode('.jpg', preview_frame, [int(cv2.IMWRITE_JPEG_QUALITY), 100])
            return jpeg.tobytes() if ret else None

    def _find_paper_contour(self, img: np.ndarray) -> Optional[np.ndarray]:
        """
        Robustly finds the 4-corner paper target contour using multiple image processing strategies:
        1. Adaptive Thresholding (great for local shadows/uneven lighting)
        2. Canny Edge Detection + Dilation (great for strong outlines/contrast edges)
        3. Otsu global thresholding (standard fallback)
        """
        try:
            gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
            frame_area = img.shape[0] * img.shape[1]
            
            # Strategies to generate binary/edge images for contour finding
            binaries = []
            
            # Strategy 1: Bilateral Filter + Adaptive Thresholding (handles shadows best)
            try:
                blurred_adaptive = cv2.bilateralFilter(gray, 9, 75, 75)
                thresh_adaptive = cv2.adaptiveThreshold(
                    blurred_adaptive, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                    cv2.THRESH_BINARY_INV, 21, 4
                )
                binaries.append(("adaptive", thresh_adaptive))
            except Exception as e:
                logger.warning(f"Adaptive threshold prep failed: {e}")
                
            # Strategy 2: Gaussian Blur + Canny Edge Detection + Morphological Dilation
            try:
                blurred_canny = cv2.GaussianBlur(gray, (5, 5), 0)
                edged = cv2.Canny(blurred_canny, 30, 150)
                kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3))
                dilated = cv2.dilate(edged, kernel, iterations=1)
                binaries.append(("canny", dilated))
            except Exception as e:
                logger.warning(f"Canny edge prep failed: {e}")

            # Strategy 3: Otsu thresholding (global threshold)
            try:
                blurred_otsu = cv2.GaussianBlur(gray, (5, 5), 0)
                _, thresh_otsu = cv2.threshold(blurred_otsu, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
                binaries.append(("otsu_inv", thresh_otsu))
                
                _, thresh_otsu_normal = cv2.threshold(blurred_otsu, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
                binaries.append(("otsu", thresh_otsu_normal))
            except Exception as e:
                logger.warning(f"Otsu prep failed: {e}")
                
            # Try finding the best quad contour using each binary representation
            for name, binary_img in binaries:
                contours, _ = cv2.findContours(binary_img, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
                contours = sorted(contours, key=cv2.contourArea, reverse=True)
                
                for c in contours:
                    area = cv2.contourArea(c)
                    # Filter out small inner shapes and huge room features (4% to 95% of frame area)
                    if not (0.04 * frame_area <= area <= 0.95 * frame_area):
                        continue
                        
                    peri = cv2.arcLength(c, True)
                    
                    # Scan epsilon factors dynamically to approximate to a 4-point quad
                    approx = None
                    for eps_factor in [0.01, 0.015, 0.02, 0.025, 0.03, 0.04, 0.05, 0.06]:
                        candidate = cv2.approxPolyDP(c, eps_factor * peri, True)
                        if len(candidate) == 4 and cv2.isContourConvex(candidate):
                            approx = candidate
                            break
                    
                    if approx is not None:
                        # Aspect ratio check
                        x, y, w, h = cv2.boundingRect(approx)
                        aspect_ratio = float(w) / h
                        # Accept sheets between 0.5 and 2.0 aspect ratios
                        if 0.5 <= aspect_ratio <= 2.0:
                            logger.info(f"Target paper contour detected using strategy: {name} (area: {area}, aspect: {aspect_ratio:.2f})")
                            return approx.reshape(4, 2)
        except Exception as e:
            logger.error(f"Error in _find_paper_contour: {e}")
            
        logger.warning("No robust 4-corner paper target detected with any strategy.")
        return None

    def rectify_target_paper(self, img: np.ndarray) -> Tuple[np.ndarray, bool]:
        """
        Detects the largest high-contrast rectangular contours (the paper target boundaries)
        and warps perspective to normalize and calibrate the scale to 1000x1000 pixels.
        """
        pts = self._find_paper_contour(img)
        if pts is not None:
            try:
                rect = np.zeros((4, 2), dtype="float32")
                # Order points: top-left, top-right, bottom-right, bottom-left
                s = pts.sum(axis=1)
                rect[0] = pts[np.argmin(s)]
                rect[2] = pts[np.argmax(s)]
                
                diff = np.diff(pts, axis=1)
                rect[1] = pts[np.argmin(diff)]
                rect[3] = pts[np.argmax(diff)]
                
                # Use a 15% (150px) margin to keep target centered, fully visible and zoomed out slightly
                margin = 150
                dst = np.array([
                    [margin, margin],
                    [999 - margin, margin],
                    [999 - margin, 999 - margin],
                    [margin, 999 - margin]
                ], dtype="float32")
                
                M = cv2.getPerspectiveTransform(rect, dst)
                warped = cv2.warpPerspective(img, M, (1000, 1000), flags=cv2.INTER_LANCZOS4)
                return warped, True
            except Exception as e:
                logger.error(f"Error rectifying target paper from detected contour: {e}")
                
        # Fallback to entire image cropped square if paper contour search fails
        h, w = img.shape[:2]
        crop_size = min(h, w)
        startY, startX = (h - crop_size) // 2, (w - crop_size) // 2
        cropped = img[startY:startY+crop_size, startX:startX+crop_size]
        resized = cv2.resize(cropped, (1000, 1000), interpolation=cv2.INTER_LANCZOS4)
        return resized, False

    def calibrate_homography(self, session_id: str) -> bool:
        with self.lock:
            if self.current_frame is None:
                logger.error("No active camera frame to calibrate.")
                return False
            frame_to_calibrate = self.current_frame.copy()

        try:
            warped, corners, tags = apriltag_service.detect_and_warp(frame_to_calibrate)
            if warped is not None and len(tags) >= apriltag_service.min_tags:
                tag_ids = [t["id"] for t in tags]
                logger.info(f"AprilTag calibration: {len(tags)} tags detected (IDs: {tag_ids})")
                rectified_target = cv2.resize(warped, (1000, 1000), interpolation=cv2.INTER_LANCZOS4)
                dst_1k = np.array([[0, 0], [999, 0], [999, 999], [0, 999]], dtype=np.float32)
                M = cv2.getPerspectiveTransform(corners, dst_1k)
                baseline_name = f"baseline_{session_id}.jpg"
                file_path = os.path.join(settings.UPLOAD_DIR, baseline_name)
                cv2.imwrite(file_path, rectified_target, [int(cv2.IMWRITE_JPEG_QUALITY), 100])
                with self.lock:
                    self.homography_matrix = M
                    self.calibrated_baseline = rectified_target
                    self.active_session_id = session_id
                    self.is_calibrated = True
                    self.calibration_method = "apriltag"
                logger.info("Camera calibrated via AprilTag warp.")
                return True
            else:
                logger.info(f"AprilTag calibration: only {len(tags)} tags found, falling back to contour detection.")
        except Exception as e:
            logger.warning(f"AprilTag calibration failed: {e}")

        pts = self._find_paper_contour(frame_to_calibrate)
        if pts is not None:
            try:
                rect = np.zeros((4, 2), dtype="float32")
                s = pts.sum(axis=1)
                rect[0] = pts[np.argmin(s)]
                rect[2] = pts[np.argmax(s)]
                diff = np.diff(pts, axis=1)
                rect[1] = pts[np.argmin(diff)]
                rect[3] = pts[np.argmax(diff)]
                margin = 150
                dst = np.array([
                    [margin, margin],
                    [999 - margin, margin],
                    [999 - margin, 999 - margin],
                    [margin, 999 - margin]
                ], dtype="float32")
                M = cv2.getPerspectiveTransform(rect, dst)
                rectified_target = cv2.warpPerspective(frame_to_calibrate, M, (1000, 1000), flags=cv2.INTER_LANCZOS4)
                baseline_name = f"baseline_{session_id}.jpg"
                file_path = os.path.join(settings.UPLOAD_DIR, baseline_name)
                cv2.imwrite(file_path, rectified_target, [int(cv2.IMWRITE_JPEG_QUALITY), 100])
                with self.lock:
                    self.homography_matrix = M
                    self.calibrated_baseline = rectified_target
                    self.active_session_id = session_id
                    self.is_calibrated = True
                    self.calibration_method = "paper"
                logger.info("Homography matrix calibrated successfully from paper borders.")
                return True
            except Exception as e:
                logger.error(f"Failed to calibrate homography from detected paper borders: {e}")

        try:
            h, w = frame_to_calibrate.shape[:2]
            crop_size = min(h, w)
            startY, startX = (h - crop_size) // 2, (w - crop_size) // 2
            rect = np.array([
                [startX, startY],
                [startX + crop_size - 1, startY],
                [startX + crop_size - 1, startY + crop_size - 1],
                [startX, startY + crop_size - 1]
            ], dtype="float32")
            dst = np.array([
                [0, 0],
                [999, 0],
                [999, 999],
                [0, 999]
            ], dtype="float32")
            M = cv2.getPerspectiveTransform(rect, dst)
            rectified_target = cv2.warpPerspective(frame_to_calibrate, M, (1000, 1000), flags=cv2.INTER_LANCZOS4)
            baseline_name = f"baseline_{session_id}.jpg"
            file_path = os.path.join(settings.UPLOAD_DIR, baseline_name)
            cv2.imwrite(file_path, rectified_target, [int(cv2.IMWRITE_JPEG_QUALITY), 100])
            with self.lock:
                self.homography_matrix = M
                self.calibrated_baseline = rectified_target
                self.active_session_id = session_id
                self.is_calibrated = True
                self.calibration_method = "fallback"
            logger.info("Homography calibrated via fallback central square crop.")
            return True
        except Exception as e:
            logger.error(f"Fallback homography calibration failed: {e}")
            return False

    def capture_before_fire(self, session_id: str) -> Optional[np.ndarray]:
        with self.lock:
            if self.current_frame is None:
                logger.error("No active camera frame to capture before fire.")
                return None
            frame = self.current_frame.copy()
            M = self.homography_matrix

        if M is None:
            logger.error("Cannot capture before fire: Homography not calibrated.")
            return None

        rectified = cv2.warpPerspective(frame, M, (1000, 1000), flags=cv2.INTER_LANCZOS4)
        baseline_name = f"baseline_{session_id}.jpg"
        file_path = os.path.join(settings.UPLOAD_DIR, baseline_name)
        cv2.imwrite(file_path, rectified, [int(cv2.IMWRITE_JPEG_QUALITY), 100])
        with self.lock:
            self.calibrated_baseline = rectified
            self.active_session_id = session_id
        logger.info(f"Captured reference baseline target for session {session_id}")
        return rectified

    def start_round(self, session_id: str) -> Optional[str]:
        if not self.calibrate_homography(session_id):
            logger.warning("start_round: recalibration failed, using existing homography.")
            if self.homography_matrix is None:
                logger.error("start_round: no homography available.")
                return None
        baseline = self.capture_before_fire(session_id)
        if baseline is None:
            logger.error("start_round: baseline capture failed.")
            return None
        baseline_name = f"baseline_{session_id}.jpg"
        file_path = os.path.join(settings.UPLOAD_DIR, baseline_name)
        self.start_monitoring(session_id)
        logger.info(f"Round started for session {session_id} — live monitoring active.")
        return file_path

    def end_round(self, session_id: str) -> Tuple[Optional[str], Optional[str]]:
        self.stop_monitoring()
        logger.info("Live monitoring stopped for end-of-round capture.")
        with self.lock:
            if self.current_frame is None:
                logger.error("No active camera frame to end round.")
                return None, None
        M = None
        with self.lock:
            M = self.homography_matrix
        if M is None:
            logger.error("Cannot end round: Homography not calibrated.")
            return None, None
        with self.lock:
            frame = self.current_frame.copy()
        rectified = cv2.warpPerspective(frame, M, (1000, 1000), flags=cv2.INTER_LANCZOS4)
        timestamp_str = datetime.utcnow().strftime("%Y%m%d_%H%M%S_%f")
        file_name = f"capture_round_{session_id}_{timestamp_str}.jpg"
        file_path = os.path.join(settings.UPLOAD_DIR, file_name)
        cv2.imwrite(file_path, rectified, [int(cv2.IMWRITE_JPEG_QUALITY), 100])
        return file_path, f"/static/uploads/{file_name}?t={int(time.time())}"

    def rectify_frame(self, img: np.ndarray) -> np.ndarray:
        try:
            warped, corners, tags = apriltag_service.detect_and_warp(img)
            if warped is not None and len(tags) >= 3:
                return cv2.resize(warped, (1000, 1000), interpolation=cv2.INTER_LANCZOS4)
        except Exception as e:
            logger.warning(f"AprilTag rectification failed: {e}")
        with self.lock:
            M = self.homography_matrix
        if M is not None:
            return cv2.warpPerspective(img, M, (1000, 1000), flags=cv2.INTER_LANCZOS4)
        warped, _ = self.rectify_target_paper(img)
        return warped

    def start_monitoring(self, session_id: str):
        if not self.is_calibrated or self.active_session_id != session_id:
            logger.error("Cannot monitor: Camera is not calibrated for this session.")
            return

        if self.is_monitoring:
            return

        self.is_monitoring = True
        self._monitor_thread = threading.Thread(
            target=self._monitoring_loop, 
            args=(session_id,), 
            daemon=True
        )
        self._monitor_thread.start()
        logger.info(f"Background target monitoring active for session: {session_id}")

    def stop_monitoring(self):
        self.is_monitoring = False
        logger.info("Background target monitoring stopped.")

    def _monitoring_loop(self, session_id: str):
        """
        Continuous monitoring thread:
        Every 1.0s, snaps current frame, rectifies perspective, compares against
        the calibrated baseline, saves new holes, and broadcasts over websocket.
        """
        import asyncio
        loop = asyncio.new_event_loop()
        
        while self.is_monitoring:
            time.sleep(1.0)  # Polling interval: 1 second
            
            with self.lock:
                if self.current_frame is None or not self.is_running:
                    continue
                frame = self.current_frame.copy()

            # Align perspective using locked homography matrix
            rectified_current = self.rectify_frame(frame)

            # Process detection pipeline asynchronously via DB session
            loop.run_until_complete(self._process_monitor_frame(session_id, rectified_current))

    async def _process_monitor_frame(self, session_id: str, rectified_img: np.ndarray):
        # Save temporary frame to disk
        timestamp_str = datetime.utcnow().strftime("%Y%m%d_%H%M%S_%f")
        file_name = f"capture_live_{session_id}_{timestamp_str}.jpg"
        file_path = os.path.join(settings.UPLOAD_DIR, file_name)
        cv2.imwrite(file_path, rectified_img, [int(cv2.IMWRITE_JPEG_QUALITY), 100])

        async with AsyncSessionLocal() as db:
            try:
                # Fetch baseline reference record
                baseline_res = await db.execute(
                    select(models.Image)
                    .where(models.Image.session_id == session_id)
                    .where(models.Image.image_type == "baseline")
                )
                baseline_image = baseline_res.scalars().first()
                if not baseline_image:
                    return

                # Register current monitoring frame
                capture_image = models.Image(
                    session_id=session_id,
                    image_type="capture",
                    file_path=file_path,
                    metadata_json={"type": "live_monitoring"}
                )
                db.add(capture_image)
                await db.flush()

                # Get existing shots
                shots_res = await db.execute(
                    select(models.Shot).where(models.Shot.session_id == session_id)
                )
                existing_shots = [
                    {"x_raw": s.x_raw, "y_raw": s.y_raw, "diameter_px": s.diameter_px} 
                    for s in shots_res.scalars().all()
                ]

                # Shot count sequence number
                count_res = await db.execute(
                    select(func.count(models.Shot.id)).where(models.Shot.session_id == session_id)
                )
                shot_counter = count_res.scalar() or 0

                # Run CV Pipeline
                baseline_path = baseline_image.file_path
                if baseline_path.startswith("/static/uploads/"):
                    filename = os.path.basename(baseline_path)
                    baseline_path = os.path.join(settings.UPLOAD_DIR, filename)

                new_holes = cv_engine.detect_holes(
                    baseline_path=baseline_path,
                    current_path=file_path,
                    existing_shots=existing_shots,
                    align=False
                )

                if not new_holes:
                    # Clean up unused capture files from disk to prevent storage leaks
                    try:
                        os.remove(file_path)
                    except OSError:
                        pass
                    return

                # Save new holes & broadcast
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

                    # Prepare WebSocket payload
                    from app.schemas import schemas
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
                    await ws_manager.broadcast_to_session(session_id, {
                        "event": "SHOT_DETECTED",
                        "data": shot_data.dict()
                    })

                await db.commit()
                logger.info(f"Monitoring: Saved and broadcasted {len(new_holes)} new shots.")
            except Exception as ex:
                await db.rollback()
                logger.error(f"Background monitoring processing failed: {ex}")

camera_service = CameraService()
