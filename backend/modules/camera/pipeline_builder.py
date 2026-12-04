"""
GStreamer Launch Pipeline Builder for Low-Latency Camera Ingestion.
Supports RTSP streams, USB/DirectShow webcams, video files, HTTP streams, and test patterns.
"""

from __future__ import annotations
import os
import sys
from typing import Optional
from modules.camera.camera_config import CameraConfig, GStreamerConfig


class GStreamerPipelineBuilder:
    """
    Builds optimized GStreamer launch strings for RTSP, camera streams,
    local webcams, files, and synthetic test patterns with zero-backlog buffer dropping.
    """

    def __init__(
        self,
        camera_config: CameraConfig,
        gstreamer_config: Optional[GStreamerConfig] = None
    ) -> None:
        self.camera_config = camera_config
        self.gstreamer_config = gstreamer_config or GStreamerConfig()

    def build(self) -> str:
        """Constructs and returns the GStreamer launch string."""
        gst_cfg = self.gstreamer_config
        drop_str = "true" if gst_cfg.drop_frames else "false"
        sync_str = "true" if gst_cfg.sync else "false"

        # Output format & caps
        caps_filter = "video/x-raw,format=BGR"
        if gst_cfg.width and gst_cfg.height:
            caps_filter = f"video/x-raw,format=BGR,width={gst_cfg.width},height={gst_cfg.height}"

        appsink_str = (
            f'appsink name=video_sink '
            f'emit-signals=true '
            f'max-buffers={gst_cfg.queue_size} '
            f'drop={drop_str} '
            f'sync={sync_str}'
        )

        # 1. Synthetic test stream (for development & validation)
        if self.camera_config.is_test_stream:
            return (
                f'videotestsrc is-live=true '
                f'! timeoverlay valignment=bottom halignment=right font-desc="Sans, 18" '
                f'! videoconvert '
                f'! {caps_filter} '
                f'! {appsink_str}'
            )

        url = self.camera_config.get_effective_url()

        # 2. Local USB / DirectShow / MediaFoundation webcam
        if self.camera_config.is_webcam:
            dev_idx = self.camera_config.get_webcam_index()
            if sys.platform == "win32":
                src_elem = f'ksvideosrc device-index={dev_idx}'
            else:
                src_elem = f'v4l2src device=/dev/video{dev_idx}'
            return (
                f'{src_elem} '
                f'! videoconvert '
                f'! {caps_filter} '
                f'! {appsink_str}'
            )

        # 3. Local video file or HTTP/HTTPS stream
        if self.camera_config.is_file or self.camera_config.is_http:
            file_url = url
            if self.camera_config.is_file and not url.lower().startswith("file://"):
                abs_path = os.path.abspath(url).replace("\\", "/")
                file_url = f"file:///{abs_path}"
            return (
                f'uridecodebin uri="{file_url}" '
                f'! videoconvert '
                f'! {caps_filter} '
                f'! {appsink_str}'
            )

        # 4. RTSP Camera Stream
        decoder = (gst_cfg.decoder or "auto").lower()

        if decoder in ["auto", "uridecodebin"]:
            return (
                f'uridecodebin uri="{url}" '
                f'! videoconvert '
                f'! {caps_filter} '
                f'! {appsink_str}'
            )

        protocol = gst_cfg.protocol or "tcp"
        latency = gst_cfg.latency if gst_cfg.latency is not None else 50

        if "h265" in decoder or "hevc" in decoder:
            return (
                f'rtspsrc location="{url}" latency={latency} protocols={protocol} drop-on-latency=true '
                f'! rtph265depay '
                f'! h265parse '
                f'! {decoder} '
                f'! videoconvert '
                f'! {caps_filter} '
                f'! {appsink_str}'
            )

        return (
            f'rtspsrc location="{url}" latency={latency} protocols={protocol} drop-on-latency=true '
            f'! rtph264depay '
            f'! h264parse '
            f'! {decoder} '
            f'! videoconvert '
            f'! {caps_filter} '
            f'! {appsink_str}'
        )
