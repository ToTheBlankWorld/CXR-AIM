"""
High-Level Thread-Safe Camera Stream Interface for Real-Time CV Pipelines.
"""

from __future__ import annotations
import time
import threading
import logging
from typing import Optional, Tuple, Dict, Any, Union
import numpy as np

from modules.camera.camera_config import CameraConfig, GStreamerConfig
from modules.camera.pipeline_builder import GStreamerPipelineBuilder
from modules.camera.gst_capture import GstCapture
from modules.camera.decoder import IngestedFrame

logger = logging.getLogger("camera_stream")


class CameraStream:
    """
    High-level, thread-safe camera interface managing GStreamer ingestion,
    zero-backlog buffer dropping, and live frame grabbing.
    """

    def __init__(
        self,
        config_or_url: Union[CameraConfig, str] = "test://",
        gst_config: Optional[GStreamerConfig] = None,
    ) -> None:
        if isinstance(config_or_url, str):
            self.camera_config = CameraConfig(url=config_or_url)
        else:
            self.camera_config = config_or_url

        self.gst_config = gst_config or GStreamerConfig()

        self._capture: Optional[GstCapture] = None
        self._latest_frame: Optional[IngestedFrame] = None
        self._frame_count = 0
        self._lock = threading.Lock()
        self._running = False
        self._new_frame_event = threading.Event()
        self._last_stats: Dict[str, Any] = {}

    @property
    def is_running(self) -> bool:
        """Returns True if the camera stream pipeline is currently running."""
        with self._lock:
            return self._running and (self._capture is not None and self._capture.is_running)

    def _on_frame(self, frame: IngestedFrame) -> None:
        """Internal callback invoked from GStreamer appsink thread."""
        with self._lock:
            self._latest_frame = frame
            self._frame_count += 1
            self._new_frame_event.set()

    def start(self) -> None:
        """Builds the GStreamer pipeline and starts video ingestion."""
        with self._lock:
            if self._running:
                return

            builder = GStreamerPipelineBuilder(
                camera_config=self.camera_config,
                gstreamer_config=self.gst_config
            )
            pipeline_desc = builder.build()

            self._capture = GstCapture(
                pipeline_description=pipeline_desc,
                source_name=self.camera_config.source_name,
                frame_callback=self._on_frame
            )

            try:
                self._capture.start()
                self._running = True
                logger.info(f"CameraStream started successfully: {self.camera_config.get_effective_url()}")
            except Exception as e:
                self._capture = None
                self._running = False
                logger.error(f"Failed to start CameraStream: {e}")
                raise

    def stop(self) -> None:
        """Stops video ingestion and cleans up pipeline resources."""
        cap = None
        with self._lock:
            if not self._running and self._capture is None:
                return
            self._running = False
            cap = self._capture
            self._capture = None
            self._latest_frame = None
            self._new_frame_event.clear()

        if cap is not None:
            try:
                self._last_stats = cap.get_stats()
                cap.stop()
            except Exception as e:
                logger.warning(f"Error while stopping capture: {e}")

        logger.info("CameraStream stopped.")

    def release(self) -> None:
        """Alias for stop()."""
        self.stop()

    def read(self) -> Tuple[Optional[np.ndarray], int]:
        """
        Instantly reads the latest decoded frame without buffer lag.
        Returns:
            Tuple of (image_array_bgr, frame_count)
        """
        with self._lock:
            if self._latest_frame is None:
                return None, self._frame_count
            return self._latest_frame.image, self._frame_count

    def get_last_error(self) -> Optional[str]:
        """Returns the last bus error recorded from the underlying GStreamer capture."""
        if self._capture is not None:
            return self._capture.get_last_error()
        return None

    def has_error(self) -> bool:
        """Returns True if the GStreamer pipeline encountered a fatal bus error."""
        if self._capture is not None:
            return self._capture.has_error()
        return False

    def grab_snapshot(self, timeout: float = 2.5, raise_on_error: bool = True) -> Optional[np.ndarray]:
        """
        Waits for a fresh incoming frame and returns a copy of the BGR NumPy array.

        Args:
            timeout: Maximum seconds to wait for a decoded frame.
            raise_on_error: If True, raises RuntimeError or TimeoutError on failure instead of returning None.

        Raises:
            RuntimeError: If GStreamer reports a pipeline or connection error.
            TimeoutError: If the wait period expires without receiving any frames.
        """
        if not self.is_running:
            self.start()

        # Check for immediate startup failure
        if self._capture is not None and self._capture.has_error():
            err_msg = self._capture.get_last_error()
            if raise_on_error:
                raise RuntimeError(f"Camera stream error: {err_msg}")
            return None

        # Loop-based wait checking for incoming frames or async bus errors
        self._new_frame_event.clear()
        start_time = time.time()

        while (time.time() - start_time) < timeout:
            if self._capture is not None and self._capture.has_error():
                err_msg = self._capture.get_last_error()
                if raise_on_error:
                    raise RuntimeError(f"Camera stream failed on GStreamer bus: {err_msg}")
                return None

            if not self.is_running:
                if raise_on_error:
                    raise RuntimeError("Camera stream pipeline stopped unexpectedly.")
                return None

            if self._new_frame_event.wait(timeout=0.08):
                with self._lock:
                    if self._latest_frame is not None:
                        return self._latest_frame.image.copy()

        # Final check if frame arrived
        with self._lock:
            if self._latest_frame is not None:
                return self._latest_frame.image.copy()

        # Final check for bus error
        if self._capture is not None and self._capture.has_error():
            err_msg = self._capture.get_last_error()
            if raise_on_error:
                raise RuntimeError(f"Camera stream failed on GStreamer bus: {err_msg}")
            return None

        if raise_on_error:
            eff_url = self.camera_config.get_effective_url()
            proto = self.gst_config.protocol
            raise TimeoutError(
                f"Camera timed out after {timeout:.1f}s waiting for frame from '{eff_url}' (Protocol: {proto}). "
                f"Please verify camera IP/URL, credentials, and network connectivity. If using UDP, try switching to TCP."
            )

        return None

    def get_stats(self) -> Dict[str, Any]:
        """Returns live statistics, dimensions, and connection status."""
        with self._lock:
            stats = self._capture.get_stats() if self._capture else self._last_stats
            if not stats:
                stats = {
                    "frames_received": 0,
                    "frames_decoded": 0,
                    "frames_failed": 0,
                    "fps": 0.0,
                    "uptime_sec": 0.0,
                    "has_error": False,
                    "last_error": None
                }

            width = self._latest_frame.metadata.width if self._latest_frame else 0
            height = self._latest_frame.metadata.height if self._latest_frame else 0

            return {
                "is_running": self._running and (self._capture is not None and self._capture.is_running),
                "url": self.camera_config.get_effective_url(),
                "protocol": self.gst_config.protocol,
                "width": width,
                "height": height,
                "fps": stats.get("fps", 0.0),
                "frames_received": stats.get("frames_received", 0),
                "frames_decoded": stats.get("frames_decoded", 0),
                "frames_failed": stats.get("frames_failed", 0),
                "uptime_sec": stats.get("uptime_sec", 0.0),
                "has_error": stats.get("has_error", False),
                "last_error": stats.get("last_error", None)
            }

    def __enter__(self) -> "CameraStream":
        self.start()
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        self.stop()


# Alias for compatibility with Flight-Tracking-Project terminology
GstCamera = CameraStream
