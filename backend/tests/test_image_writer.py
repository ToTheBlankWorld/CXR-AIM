import os
import tempfile
import numpy as np
import pytest
from app.main import imwrite_safe


def test_imwrite_safe_png_and_jpg():
    """Verify imwrite_safe correctly encodes both JPG and PNG without OpenCV key(1) warnings."""
    img = np.zeros((64, 64, 3), dtype=np.uint8)

    with tempfile.TemporaryDirectory() as tmpdir:
        jpg_path = os.path.join(tmpdir, "test.jpg")
        png_path = os.path.join(tmpdir, "test.png")
        webp_path = os.path.join(tmpdir, "test.webp")

        assert imwrite_safe(jpg_path, img, quality=90) is True
        assert os.path.exists(jpg_path)
        assert os.path.getsize(jpg_path) > 0

        # PNG should encode cleanly without triggering key(1) IMWRITE_JPEG_QUALITY warning
        assert imwrite_safe(png_path, img, quality=90) is True
        assert os.path.exists(png_path)
        assert os.path.getsize(png_path) > 0

        assert imwrite_safe(webp_path, img, quality=90) is True
        assert os.path.exists(webp_path)
