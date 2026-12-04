import os
import cv2
import numpy as np
import pytest

from src.transformation.display_transformer import (
    should_rotate_for_display,
    transform_point_for_display,
    transform_image_and_detections_for_display
)


def test_should_rotate_for_display():
    landscape_img = np.zeros((100, 200, 3), dtype=np.uint8)
    portrait_img = np.zeros((200, 100, 3), dtype=np.uint8)

    assert should_rotate_for_display(landscape_img, 90, auto_rotate_landscape=True) == 90
    assert should_rotate_for_display(portrait_img, 90, auto_rotate_landscape=True) == 0
    assert should_rotate_for_display(landscape_img, 0, auto_rotate_landscape=True) == 0
    assert should_rotate_for_display(portrait_img, 90, auto_rotate_landscape=False) == 90


def test_transform_point_for_display():
    w, h = 2592, 1944
    x, y = 100.0, 200.0

    # 90 CW: (x, y) -> (h - 1 - y, x)
    rx, ry = transform_point_for_display(x, y, w, h, rotation_deg=90, scale=1.0)
    assert rx == 1944 - 1 - 200.0
    assert ry == 100.0

    # 90 CW with scale 0.5
    sx, sy = transform_point_for_display(x, y, w, h, rotation_deg=90, scale=0.5)
    assert sx == (1944 - 1 - 200.0) * 0.5
    assert sy == 100.0 * 0.5


def test_transform_image_and_detections_for_display():
    # 1944 H, 2592 W (landscape)
    img = np.zeros((1944, 2592, 3), dtype=np.uint8)
    img[200, 100] = [255, 255, 255]

    detections = [
        {
            "x_raw": 100.0,
            "y_raw": 200.0,
            "diameter_px": 10.0,
            "raw_contour": [[100.0, 200.0], [105.0, 205.0]],
            "centroid_x_raw": 100.0,
            "centroid_y_raw": 200.0,
            "subpixel_center": [100.0, 200.0]
        }
    ]

    disp_img, trans_dets, scale, eff_rot = transform_image_and_detections_for_display(
        img, detections, rotation_deg=90, auto_rotate_landscape=True, max_dim=1400
    )

    assert eff_rot == 90
    assert scale == 1400.0 / 2592.0
    assert disp_img.shape[0] == 1400
    assert disp_img.shape[1] == int(round(1944 * scale))

    trans = trans_dets[0]
    expected_x = (1944 - 1 - 200.0) * scale
    expected_y = 100.0 * scale

    assert abs(trans["x_raw"] - expected_x) < 1e-4
    assert abs(trans["y_raw"] - expected_y) < 1e-4
    assert abs(trans["subpixel_center"][0] - expected_x) < 1e-4
    assert abs(trans["subpixel_center"][1] - expected_y) < 1e-4
    assert abs(trans["raw_contour"][0][0] - expected_x) < 1e-4
    assert abs(trans["raw_contour"][0][1] - expected_y) < 1e-4
    assert abs(trans["diameter_px"] - (10.0 * scale)) < 1e-4
