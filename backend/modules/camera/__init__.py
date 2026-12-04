"""
GStreamer Camera Ingestion Package with Ultra-Low Latency and Buffer Dropping.
"""

from modules.camera.camera_config import CameraConfig, GStreamerConfig
from modules.camera.camera_stream import CameraStream, GstCamera
from modules.camera.gstreamer_runtime import (
    initialize_gstreamer,
    is_gstreamer_available,
    resolve_gstreamer_root,
    GStreamerRuntimeError
)
from modules.camera.pipeline_builder import GStreamerPipelineBuilder
from modules.camera.decoder import GStreamerDecoder, IngestedFrame, FrameMetadata

__all__ = [
    "CameraConfig",
    "GStreamerConfig",
    "CameraStream",
    "GstCamera",
    "initialize_gstreamer",
    "is_gstreamer_available",
    "resolve_gstreamer_root",
    "GStreamerRuntimeError",
    "GStreamerPipelineBuilder",
    "GStreamerDecoder",
    "IngestedFrame",
    "FrameMetadata"
]
