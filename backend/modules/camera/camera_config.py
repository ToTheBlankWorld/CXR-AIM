"""
Configuration Models for Camera Connections and GStreamer Ingestion.
"""

from __future__ import annotations
import os
import re
from dataclasses import dataclass, field
from typing import Optional
from urllib.parse import quote


@dataclass
class CameraConfig:
    """Configuration for camera connection and source stream."""
    url: Optional[str] = None
    ip: str = "192.168.1.101"
    username: str = "admin"
    password: str = "admin@123"
    rtsp_port: int = 554
    stream: str = "/cam/realmonitor?channel=1&subtype=1"
    source_name: str = "camera_stream"

    def get_effective_url(self) -> str:
        """Returns the full connection URL, constructing it if not directly provided."""
        if self.url and self.url.strip():
            return self.url.strip()

        # Build RTSP URL from component parameters
        u = quote(self.username, safe="")
        p = quote(self.password, safe="")
        st = self.stream if self.stream.startswith("/") else f"/{self.stream}"
        return f"rtsp://{u}:{p}@{self.ip}:{self.rtsp_port}{st}"

    @property
    def is_test_stream(self) -> bool:
        """Determines if the URL requests a synthetic test stream."""
        eff = self.get_effective_url().lower()
        return eff.startswith("test://") or eff.startswith("videotestsrc") or eff == "test"

    @property
    def is_webcam(self) -> bool:
        """Determines if the URL requests a local USB/V4L2/DirectShow camera."""
        eff = self.get_effective_url().lower()
        if eff.isdigit():
            return True
        return (
            eff.startswith("camera://") or
            eff.startswith("webcam://") or
            eff.startswith("device://") or
            eff.startswith("ksvideosrc") or
            eff.startswith("mfvideosrc") or
            eff.startswith("dshowvideosrc")
        )

    def get_webcam_index(self) -> int:
        """Extracts the integer index for a local webcam."""
        eff = self.get_effective_url()
        digits = re.findall(r'\d+', eff)
        return int(digits[0]) if digits else 0

    @property
    def is_file(self) -> bool:
        """Determines if the URL points to a local video file."""
        eff = self.get_effective_url()
        if eff.lower().startswith("file://"):
            return True
        ext = os.path.splitext(eff)[1].lower()
        return ext in [".mp4", ".mkv", ".avi", ".mov", ".ts", ".flv", ".webm", ".m4v"]

    @property
    def is_http(self) -> bool:
        """Determines if the URL is an HTTP/HTTPS stream."""
        eff = self.get_effective_url().lower()
        return eff.startswith("http://") or eff.startswith("https://")


@dataclass
class GStreamerConfig:
    """Tuning parameters for the low-latency GStreamer pipeline."""
    latency: int = 50                   # Jitter buffer in ms (50-100ms for network stability, 0 for pure local)
    protocol: str = "tcp"               # "tcp" (most reliable/NAT friendly), "udp", or "udp+tcp"
    decoder: str = "auto"               # "auto" (uridecodebin handles H.264/H.265/MJPEG), "avdec_h264", "avdec_h265"
    queue_size: int = 1                 # Max buffers in appsink queue
    drop_frames: bool = True            # Drop old buffers when consumer is busy
    sync: bool = False                  # Synchronize appsink to clock (False for live low latency)
    width: Optional[int] = None         # Target output width
    height: Optional[int] = None        # Target output height
    framerate: Optional[int] = None     # Optional fps cap
