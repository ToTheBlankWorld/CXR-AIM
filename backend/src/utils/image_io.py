"""
Crash-free image writing for files that are served over HTTP while they are being
regenerated.

The uploads directory is mounted with StaticFiles, and the dashboard re-requests
`baseline_*.jpg`, `rectified_*.png` and the `debug_*` frames constantly. A plain
`cv2.imwrite` truncates the target file and refills it, so a request that has already
read the old size off `stat()` ends up sending fewer bytes than its own
Content-Length header promised, and uvicorn dies with:

    h11._util.LocalProtocolError: Too little data for declared Content-Length

Writing to a temporary file in the same directory and then renaming over the target
keeps every reader on a complete file. On Windows the rename fails while another
process still holds the destination open, so it is retried briefly and, as a last
resort, falls back to writing in place - a rare truncated read beats losing the frame.
"""

import logging
import os
import time
import uuid
from typing import List, Optional

import cv2
import numpy as np

logger = logging.getLogger("app.image_io")

_REPLACE_ATTEMPTS = 6
_REPLACE_DELAY_S = 0.05


def atomic_imwrite(path: str, image: np.ndarray, params: Optional[List[int]] = None) -> bool:
    """Encode `image` to `path` without ever exposing a partially written file."""
    directory = os.path.dirname(os.path.abspath(path))
    try:
        os.makedirs(directory, exist_ok=True)
    except OSError:
        pass

    extension = os.path.splitext(path)[1] or ".png"
    tmp_path = os.path.join(directory, f".{uuid.uuid4().hex}{extension}")

    try:
        ok = cv2.imwrite(tmp_path, image, params) if params else cv2.imwrite(tmp_path, image)
    except Exception as e:
        logger.error(f"Failed encoding image to {tmp_path}: {e}")
        ok = False

    if not ok:
        _cleanup(tmp_path)
        return cv2.imwrite(path, image, params) if params else cv2.imwrite(path, image)

    for attempt in range(_REPLACE_ATTEMPTS):
        try:
            os.replace(tmp_path, path)
            return True
        except OSError:
            # Destination still open by a request in flight (Windows). Give it a moment.
            if attempt < _REPLACE_ATTEMPTS - 1:
                time.sleep(_REPLACE_DELAY_S)

    logger.warning(f"Atomic replace of {path} kept failing; writing in place instead.")
    _cleanup(tmp_path)
    return cv2.imwrite(path, image, params) if params else cv2.imwrite(path, image)


def _cleanup(tmp_path: str) -> None:
    try:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
    except OSError:
        pass
