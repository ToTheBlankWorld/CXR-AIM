"""
Fast Buffer Decoder converting GStreamer Sample objects to OpenCV NumPy BGR Frames.
"""

from __future__ import annotations
import time
from dataclasses import dataclass
from typing import Optional
import numpy as np

from modules.camera.gstreamer_runtime import initialize_gstreamer
Gst, _ = initialize_gstreamer()


@dataclass
class FrameMetadata:
    """Metadata associated with an ingested video frame."""
    source_name: str
    pts_ns: Optional[int]
    dts_ns: Optional[int]
    received_at_ns: int
    decoded_at_ns: int
    width: int
    height: int
    source_format: str = "BGR"
    frame_number: int = 0


@dataclass
class IngestedFrame:
    """Container for decoded frame array and its metadata."""
    frame_id: int
    image: np.ndarray
    metadata: FrameMetadata


class GStreamerDecoder:
    """
    Decodes GStreamer Gst.Sample buffers into high-performance NumPy arrays.
    """

    def __init__(self, source_name: str = "camera_stream") -> None:
        self.source_name = source_name

    def decode(self, sample: Gst.Sample, frame_id: int) -> IngestedFrame:
        """Extracts and maps buffer data into a NumPy BGR image array."""
        received_at_ns = time.monotonic_ns()

        buffer = sample.get_buffer()
        if buffer is None:
            raise RuntimeError("GStreamer sample contains no buffer")

        caps = sample.get_caps()
        if caps is None:
            raise RuntimeError("GStreamer sample contains no caps")

        structure = caps.get_structure(0)
        width = structure.get_value("width")
        height = structure.get_value("height")

        success, map_info = buffer.map(Gst.MapFlags.READ)
        if not success:
            raise RuntimeError("Failed to map GStreamer buffer memory")

        try:
            # Reinterpret raw buffer data as contiguous uint8 BGR image
            image = np.frombuffer(
                map_info.data,
                dtype=np.uint8,
            ).reshape((height, width, 3)).copy()
        finally:
            buffer.unmap(map_info)

        decoded_at_ns = time.monotonic_ns()

        pts_ns = buffer.pts if buffer.pts != Gst.CLOCK_TIME_NONE else None
        dts_ns = buffer.dts if buffer.dts != Gst.CLOCK_TIME_NONE else None

        metadata = FrameMetadata(
            source_name=self.source_name,
            pts_ns=pts_ns,
            dts_ns=dts_ns,
            received_at_ns=received_at_ns,
            decoded_at_ns=decoded_at_ns,
            width=width,
            height=height,
            source_format="BGR",
            frame_number=frame_id,
        )

        return IngestedFrame(
            frame_id=frame_id,
            image=image,
            metadata=metadata,
        )
