"""Quick test: can we auto-segment the target silhouette (orange + dark body) from background?"""
import cv2
import numpy as np
import sys

img = cv2.imread(sys.argv[1])
h, w = img.shape[:2]
hsv = cv2.cvtColor(img, cv2.COLOR_BGR2HSV)

# Orange is the target's signature color (jacket/outline) — very distinct from grass/dirt/wall.
orange = cv2.inRange(hsv, (5, 90, 90), (25, 255, 255))

# The dark silhouette body (low value), but not the (often dark) background — we gate it to
# the region near the orange by dilating orange and intersecting.
v = hsv[:, :, 2]
dark = cv2.inRange(v, 0, 80)

# Build a coarse target region: orange, dilated a lot, used to pull in the adjacent dark body.
orange_big = cv2.dilate(orange, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (61, 61)), iterations=2)
body = cv2.bitwise_and(dark, orange_big)
mask = cv2.bitwise_or(orange, body)

# Clean + keep the largest blob.
mask = cv2.morphologyEx(mask, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (35, 35)), iterations=2)
mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)), iterations=1)
contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
if contours:
    c = max(contours, key=cv2.contourArea)
    area_frac = cv2.contourArea(c) / (h * w)
    x, y, bw, bh = cv2.boundingRect(c)
    out = img.copy()
    cv2.drawContours(out, [c], -1, (0, 255, 0), 4)
    cv2.rectangle(out, (x, y), (x + bw, y + bh), (0, 0, 255), 3)
    cv2.imwrite(r"D:\CXR_AIM\backend\uploads\_seg_test.jpg", out)
    print(f"target area fraction: {area_frac:.2f}, bbox=({x},{y},{bw},{bh})")
else:
    print("no target found")
