# Hardware and Camera Setup Guide

This guide describes physical range installation, camera hardware specifications, optical alignment procedures, and camera calibration limitations.

---

## 1. Physical Range and Lighting Specifications

To achieve sub-millimeter bullet hole localization, configure the shooting range environment according to these specifications:

### Target Mounting Requirements
- Mount the target paper completely flat against a solid, non-reflective backing board (high-density foam or plywood).
- Do not allow wrinkles, folds, or paper curling. Wrinkled paper causes perspective errors during homography transformation.
- Ensure the target backing board has a dark, contrasting color (matte black or dark gray). This ensures maximum contrast when a bullet punches through light-colored target paper.

### Lighting Conditions
- Provide uniform, diffused illumination across the target face ($800\text{ to }1200\text{ lux}$).
- Avoid direct sunlight or single-point halogen lamps that produce harsh shadows, specular reflections, or glare on printed inks.
- Position lights symmetrically at 45-degree angles relative to the target plane to prevent direct reflections into the camera lens.

---

## 2. Camera Hardware Requirements

| Parameter | Minimum Specification | Recommended Specification |
| :--- | :--- | :--- |
| **Sensor Resolution** | 1920 x 1080 (Full HD 1080p) | 3840 x 2160 (4K UHD) |
| **Frame Rate** | 15 frames per second (FPS) | 30 or 60 FPS |
| **Lens Type** | Fixed focal length (Low distortion) | Manual prime lens (C/CS mount, low distortion $<1\%$) |
| **Interface** | USB 3.0 / UVC or Ethernet (RTSP / ONVIF) | High-speed USB 3.0 or Gigabit Ethernet IP |
| **Shutter Type** | Rolling shutter | Global shutter (prevents vibration artifacts) |
| **Mounting** | Rigid metal tripod / vibration-damped bracket | Ceiling-bolted steel arm with vibration isolators |

> [!IMPORTANT]
> The optical sensor must remain completely stationary during a firing drill. Any camera movement degrades frame registration and shifts calculated shot coordinates.

---

## 3. Optical Positioning and Field of View (FOV)

1. **Distance**: Position the camera between $1.5\text{ m}$ and $3.0\text{ m}$ in front of the target, protected by a ballistic baffle or steel deflector plate.
2. **Alignment**: Align the optical axis perpendicular (normal) to the center of the target face.
3. **Framing**: Adjust the zoom so that the target sheet occupies at least $70\%\text{ to }85\%$ of the total camera field of view.
4. **Orientation**:
   - For vertical A4 targets (Figure 11), use portrait sensor orientation or set `CAMERA_ROTATE_90_CW=True` in the backend configuration.
   - For square targets (ISSF 10m Air Rifle), use standard landscape orientation.

---

## 4. AprilTag Fiducial Specifications

TARIS uses AprilTag fiducial markers to detect paper corners and calculate physical scale.

```
+-------------------------------------------------------------+
| [Tag 0]                                             [Tag 1] |
| (Top-Left)                                     (Top-Right)  |
|                                                             |
|                         TARGET FACE                         |
|                         (Scoring)                           |
|                                                             |
| [Tag 3]                                             [Tag 2] |
| (Bottom-Left)                                 (Bottom-Right)|
+-------------------------------------------------------------+
```

### Marker Rules
- **Tag Family**: `tag36h11` (Default) or `tagStandard41h12`.
- **Corner Assignments**:
  - Top-Left: **Tag ID 0**
  - Top-Right: **Tag ID 1**
  - Bottom-Right: **Tag ID 2**
  - Bottom-Left: **Tag ID 3**
- **Physical Size**: 47 mm or 50 mm outer border width.
- **Quiet Zone**: Maintain a white border of at least 10 mm around each AprilTag. Do not place scoring rings or lines inside this quiet zone.
- **Print Quality**: Print at 300 DPI or higher using matte black ink on non-glossy white paper.

---

## 5. Video Capture Backends in Camera Service

The backend [`CameraService`](../../backend/src/calibration/camera_service.py) supports multiple video capture interfaces:

### Windows USB DirectShow (`CAP_DSHOW`)
On Windows operating systems, the service opens camera indices using the DirectShow backend:
```python
self.cap = cv2.VideoCapture(src, cv2.CAP_DSHOW)
```
DirectShow prevents the slow initialization times and resolution negotiation failures common to the default Windows Media Foundation (MSMF) backend.

### RTSP IP Stream
For industrial range surveillance cameras, specify the RTSP URI:
```
rtsp://user:password@192.168.1.50:554/h264Preview_01_main
```
The service configures a lightweight frame buffer (`num_frames=5` burst drain) to discard buffered latency frames before triggering impact detection.

---

## 6. Camera Calibration and Lens Distortion Audit

The TARIS platform underwent a comprehensive optical audit regarding wide-angle and barrel lens distortion. The following table details system status:

| Optical Function | Implementation Status | Technical Details |
| :--- | :--- | :--- |
| **Pinhole Intrinsics ($K$)** | ❌ Not implemented | No focal length ($f_x, f_y$) or principal point ($c_x, c_y$) matrix. |
| **Distortion Coefficients ($D$)**| ❌ Not implemented | Radial ($k_1, k_2, k_3$) and tangential ($p_1, p_2$) coefficients are zero. |
| **Lens Undistortion Routine** | ❌ Not called | `cv2.undistort()` is not executed on raw video frames. |
| **Planar 2D Homography ($H$)** | ✅ Implemented | Computes flat projective mapping using AprilTag pixel corners. |

### Technical Analysis of Accuracy Limits
1. **Linearity Conflict**: Perspective homography assumes linear projective geometry (straight optical rays stay straight). Lens barrel distortion is non-linear.
2. **Peripheral Degradation**: Homography error is minimal near the AprilTag calibration points and image center. Error increases toward target edges.
3. **Measured Dispersion**:
   - **Central Bullseye Zone**: Error $\le 0.5\text{ mm}$ (acceptable for precision grading).
   - **Midfield Scoring Rings**: Error between $1.0\text{ mm}$ and $2.5\text{ mm}$.
   - **Outer Target Perimeter**: Error can exceed $5.0\text{ mm}$ if using a lens with $>10\%$ barrel distortion.

---

## 7. Recommended Lens Remediation Procedure

To eliminate lens distortion completely for high-precision competition grading, implement the following four-step remediation:

### Step 1: Perform Chessboard Intrinsics Calibration
1. Print a standardized OpenCV chessboard pattern ($9 \times 6$ internal corners, $25\text{ mm}$ square size).
2. Capture 20 to 30 frames of the chessboard held at various angles across the full camera field of view.
3. Execute `cv2.calibrateCamera()` to calculate:
   - Camera matrix $K$ (3x3):
     $$K = \begin{bmatrix} f_x & 0 & c_x \\ 0 & f_y & c_y \\ 0 & 0 & 1 \end{bmatrix}$$
   - Distortion vector $D = [k_1, k_2, p_1, p_2, k_3]$.

### Step 2: Insert Frame Undistortion Step
In [`backend/src/calibration/camera_service.py`](../../backend/src/calibration/camera_service.py#L90), apply `cv2.undistort()` immediately after acquiring the raw frame from `cap.read()`:
```python
# Apply optical rectification to incoming frame
undistorted_frame = cv2.undistort(raw_frame, self.camera_matrix, self.dist_coeffs)
```

### Step 3: Run Feature Detection on Undistorted Frames
Execute AprilTag detection, ORB keypoint extraction, and differencing masks strictly on `undistorted_frame`.

### Step 4: Compute Planar Homography on Undistorted Coordinates
Calculate the 2D homography matrix $H$ once from the undistorted AprilTag corners. Because barrel curvature is removed in Step 2, the planar homography remains accurate across the entire paper surface.
