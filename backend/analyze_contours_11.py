import cv2
import numpy as np
import os

img = cv2.imread("warped_baseline_11.png")
gray = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
h, w = gray.shape[:2]

print(f"Image dimensions: {w}x{h}")

# Let's check a wide range of thresholds
for th_val in range(50, 221, 10):
    _, thresh = cv2.threshold(gray, th_val, 255, cv2.THRESH_BINARY)
    contours, _ = cv2.findContours(thresh, cv2.RETR_TREE, cv2.CHAIN_APPROX_SIMPLE)
    found_any = False
    for c in contours:
        area = cv2.contourArea(c)
        if 500 < area < 500000:
            peri = cv2.arcLength(c, True)
            approx = cv2.approxPolyDP(c, 0.02 * peri, True)
            x, y, w_box, h_box = cv2.boundingRect(c)
            cx = x + w_box / 2.0
            cy = y + h_box / 2.0
            
            # Check if close to center
            if 300 < cx < 700 and 300 < cy < 700:
                print(f"Thresh {th_val}: Convex={cv2.isContourConvex(approx)}, ApproxPts={len(approx)}, Center=({cx:.1f}, {cy:.1f}), Area={area:.1f}, w_box={w_box}, h_box={h_box}")
                found_any = True
