"""
AppSink Signal Handler with Low-Latency Buffer Dropping and Telemetry.
"""

from __future__ import annotations
import time
import threading
from typing import Callable, Optional, Tuple, Dict, Any

from modules.camera.gstreamer_runtime import initialize_gstreamer
Gst, _ = initialize_gstreamer()

from modules.camera.decoder import GStreamerDecoder, IngestedFrame


class AppSinkHandler:
    """
    Handles samples emitted by GStreamer appsink with buffer dropping and statistics.
    """

    def __init__(
        self,
        source_name: str,
        frame_callback: Callable[[IngestedFrame], None],
    ) -> None:
        self.decoder = GStreamerDecoder(source_name)
        self.frame_callback = frame_callback

        self._frame_id = 0
        self._lock = threading.Lock()

        self._frames_received = 0
        self._frames_decoded = 0
        self._frames_failed = 0
        self._start_time: Optional[float] = None
        self._last_frame_time: Optional[float] = None
        self._recent_intervals: list[float] = []

    def on_new_sample(self, sink: Gst.Element) -> Gst.FlowReturn:
        """Called by GStreamer whenever appsink receives a new buffer."""
        now = time.monotonic()
        sample = sink.emit("pull-sample")

        if sample is None:
            return Gst.FlowReturn.ERROR

        with self._lock:
            if self._start_time is None:
                self._start_time = now
            if self._last_frame_time is not None:
                dt = now - self._last_frame_time
                if len(self._recent_intervals) >= 30:
                    self._recent_intervals.pop(0)
                self._recent_intervals.append(dt)
            self._last_frame_time = now

            frame_id = self._frame_id
            self._frame_id += 1
            self._frames_received += 1

        try:
            frame = self.decoder.decode(sample, frame_id)
            with self._lock:
                self._frames_decoded += 1

            self.frame_callback(frame)
            return Gst.FlowReturn.OK

        except Exception as exc:
            with self._lock:
                self._frames_failed += 1
            return Gst.FlowReturn.ERROR

    def get_stats(self) -> Dict[str, Any]:
        """Returns live statistics about frame rates and decoding performance."""
        with self._lock:
            fps = 0.0
            if self._recent_intervals:
                avg_dt = sum(self._recent_intervals) / len(self._recent_intervals)
                if avg_dt > 0:
                    fps = round(1.0 / avg_dt, 1)

            uptime_sec = round(time.monotonic() - self._start_time, 1) if self._start_time else 0.0

            return {
                "frames_received": self._frames_received,
                "frames_decoded": self._frames_decoded,
                "frames_failed": self._frames_failed,
                "fps": fps,
                "uptime_sec": uptime_sec,
            }
