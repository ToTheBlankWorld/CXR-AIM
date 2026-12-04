# 🎯 Target Alignment, Registration & Impact Scoring (TARIS)
## Comprehensive Technical Pipeline Specification

---

### Executive Summary

The **Target Alignment, Registration & Impact Scoring (TARIS)** platform is a real-time computer vision and ballistic scoring platform. It captures paper target images from camera feeds, aligns frames despite environmental vibration and perspective skew, localizes bullet impacts with sub-pixel and sub-millimeter precision, transforms raw digital pixel coordinates into physical target millimeter space, applies official ISSF/zone scoring rules (including caliber tangential line-breaking), and broadcasts telemetry via WebSockets to an interactive Next.js dashboard.

The core CV design follows **Approach B (Detect-then-Transform)**: bullet impacts are localized directly in native sensor space before applying homography matrix transformation $H$, preserving sub-pixel edge fidelity without interpolation blur.

---

### 1. End-to-End Pipeline Architecture

```mermaid
flowchart TD
    subgraph S1["Stage 1: Calibration & Reference Setup ('Before Fire')"]
        A1["Operator clicks 'Before Fire'"] --> A2["POST /api/v1/camera/before_fire"]
        A2 --> A3["CameraService: Flush Buffer & Capture Frame"]
        A3 --> A4["AprilTagProvider: Multi-Family Tag Detection"]
        A4 -->|Fallback 1| A4F["_find_paper_contour: Adaptive Thresholding"]
        A4 -->|Fallback 2| A4FB["Full Image Boundary Quad"]
        A4 --> A5["Compute Homography H (Pixel -> mm / Warped)"]
        A5 --> A6["Generate & Save Rectified Baseline Image"]
        A6 --> A7["Persist models.Image & Broadcast BASELINE_UPLOADED"]
    end

    subgraph S2["Stage 2: Live Ingestion & Frame Alignment ('After Fire')"]
        B1["Shooter Fires -> 'Fire' / 'After Fire' Trigger"] --> B2["POST /api/v1/camera/fire"]
        B2 --> B3["CameraService.capture_fresh_frame (Burst Drain)"]
        B3 --> B4["ORB + RANSAC / ECC Motion Alignment (target_motion.py)"]
        B4 --> B5["Illumination Normalization (μ_base / μ_curr)"]
    end

    subgraph S3["Stage 3: Advanced Differencing & Masking"]
        C1["Generate Exclusion Masks:<br/>1. AprilTag Halos (25px dilation)<br/>2. Paper Quad (15-31px interior erosion)<br/>3. Printed Line Edge Mask (Canny + Dilation)"]
        C2["Compute Dual Difference Maps:<br/>1. Directed Dark-Change Difference: (Base - Curr) > T_dark<br/>2. SSIM Structural Damage Map: SSIM < 0.60"]
        C1 --> C3["Bitwise OR Combination + Mask Intersection"]
        C2 --> C3
        C3 --> C4["Morphological Cleaning (3x3 Open, 3x3 Close)"]
    end

    subgraph S4["Stage 4: Candidate Extraction & Sub-Pixel Localization"]
        D1["cv2.findContours() Candidate Discovery"] --> D2["Geometric Filtering (Circularity >= 0.20, Solidity >= 0.40, Aspect Ratio)"]
        D2 --> D3["Physical Caliber Scaling Check (Area: 35%-250%, Diam: 55%-160%)"]
        D3 --> D4["Sub-Pixel Centroid Algorithms:<br/>- Spatial Moments (m10/m00, m01/m00)<br/>- cv2.fitEllipse<br/>- Caliber-Constrained Circle Fit<br/>- Intensity-Weighted Center"]
        D4 --> D5["Spatial Deduplication vs Existing Shots (15px threshold)"]
        D5 --> D6["Optional AI Verification (YOLOv8 + SAHI ROI Patch)"]
    end

    subgraph S5["Stage 5: Coordinate Transformation (Approach B)"]
        E1["CoordinateTransformer.raw_pixel_to_target_mm()"]
        E1 --> E2["Perspective Homography Matrix H_pixel_to_mm"]
        E2 --> E3["Target Rotation & Coordinate Frame Adjustment"]
    end

    subgraph S6["Stage 6: Target Scoring & Ballistic Analytics"]
        F1["ZoneScoringEngine.score_hole_in_mm()"]
        F1 --> F2["ISSF Ring Scoring (Inward / Outward / Center)"]
        F1 --> F3["Polygonal / Rectangular Zone Scoring (Figure 11)"]
        F2 & F3 --> F4["Tangential Caliber Gauge Rule: d_edge = d - r_bullet - r_ring"]
        F4 --> F5["Calculate Score, ISSF Decimal Score, Distance to Center, Uncertainty"]
    end

    subgraph S7["Stage 7: Persistence & Real-Time Telemetry"]
        G1["Save models.SessionPoint in SQLite Database"] --> G2["ws_manager.broadcast_to_session()"]
        G2 --> G3["Next.js Dashboard: Real-Time Target Plot, Shot Table & Audio Feedback"]
    end

    S1 --> S2
    S2 --> S3
    S3 --> S4
    S4 --> S5
    S5 --> S6
    S6 --> S7
```

---

### 2. Detailed Phase Breakdown

#### Phase 1: Target Setup, AprilTag Calibration & Baseline Reference ("Before Fire")
* **Purpose**: Establish physical scale, correct optical perspective skew, and acquire a clean baseline reference of the target sheet.
* **Entry Point**: [`POST /api/v1/camera/before_fire`](../backend/app/main.py#L1496-L1553) calling [`CameraService.calibrate_homography()`](../backend/src/calibration/camera_service.py).
* **Execution Flow**:
  1. **Buffer Flush & Acquisition**: [`CameraService.capture_fresh_frame()`](../backend/src/calibration/camera_service.py) flushes stale OpenCV hardware buffer frames to retrieve a fresh optical snapshot.
  2. **AprilTag Detection**: Calls native C++ [`apriltag.dll`](../AprilTagProvider/build/Release/apriltag.dll) via [`apriltag_service.py`](../backend/src/calibration/apriltag_service.py#L104). Runs multi-pass detection with CLAHE contrast enhancement and upscaling sweeps ($1.0\times$, $1.5\times$, $2.0\times$, $3.0\times$) across tag families (`tag36h11`, `tag36h10`, `tag25h9`, `tag16h5`, `tagStandard41h12`, `tagAruco4x4`, etc.).
  3. **Corner Recovery & Fallbacks**:
     - *Primary*: Extrapolates standard sheet corners ($210\text{ mm} \times 297\text{ mm}$ for A4 or custom dimensions) from 4 corner AprilTags (IDs 0–3).
     - *Fallback 1*: [`_find_paper_contour()`](../backend/src/calibration/apriltag_service.py) uses adaptive Gaussian thresholding, Canny edge detection, and quadrilateral contour approximation.
     - *Fallback 2*: Full camera image boundaries.
  4. **Homography Matrix Computation**: [`CoordinateTransformer`](../backend/src/transformation/coordinate_transformer.py#L12) computes $H_{\text{pixel} \to \text{mm}}$ and $H_{\text{pixel} \to \text{warped}}$.
  5. **Rectification & Persistence**: Warps canonical target image (`uploads/baseline_{session_id}.jpg`), saves a [`models.Image`](../backend/app/models/models.py#L60) record (`image_type="baseline"`), and broadcasts `BASELINE_UPLOADED` via [`ConnectionManager`](../backend/src/visualization/ws_manager.py#L15).

---

#### Phase 2: Live Frame Ingestion & Motion Alignment ("After Fire")
* **Purpose**: Ingest the target frame immediately post-shot and eliminate camera/tripod displacement.
* **Entry Point**: [`POST /api/v1/camera/fire`](../backend/app/main.py#L1691-L1840) calling [`CVEngine.detect_holes()`](../backend/src/localization/cv_engine.py#L700).
* **Execution Flow**:
  1. **Burst Frame Capture**: [`capture_fresh_frame(num_frames=5)`](../backend/src/calibration/camera_service.py) discards in-flight frames to prevent latency artifacts and applies sensor rotation (`cv2.ROTATE_90_CW`) if portrait mode is configured.
  2. **Image Registration & Motion Compensation**: [`align_target_frame()`](../backend/src/localization/target_motion.py#L20) extracts ORB keypoints, matches descriptors using RANSAC affine/homography estimation, and applies sub-pixel ECC (Enhanced Correlation Coefficient) alignment against the baseline image.
  3. **Illumination Normalization**: Normalizes pixel intensities between baseline and current frames:
     $$\text{scale} = \text{clip}\left(\frac{\mu_{\text{baseline}}}{\mu_{\text{current}}}, 0.7, 1.3\right)$$

---

#### Phase 3: Advanced Differencing & Exclusion Masking
* **Purpose**: Separate genuine bullet hole paper punctures from printed graphic lines, background clutter, and AprilTag edge artifacts.
* **Execution Flow**:
  1. **Exclusion Mask Generation**:
     - **AprilTag Halo Mask**: [`_baseline_exclusion_mask()`](../backend/src/localization/cv_engine.py#L67) dilates AprilTag bounding boxes by 25 px to ignore warp border artifacts.
     - **Paper Quad Mask**: Restricts search area strictly within the paper quadrilateral with an interior erosion margin ($15\text{--}31\text{ px}$).
     - **Printed Edge Suppression**: Canny edge detection on baseline dilates high-contrast printed lines to suppress false diff triggers.
     - **Target Silhouette Mask**: [`_silhouette_mask()`](../backend/src/localization/cv_engine.py#L145) isolates target scoring bodies (e.g. Figure 11 silhouette).
  2. **Dual-Method Differencing**:
     - **Method A (Directed Dark Change)**: 
       $$\Delta_{\text{dark}} = \text{Blur}(\text{Base}) - \text{Blur}(\text{Current}) > T_{\text{dark}}$$
     - **Method B (SSIM Structural Damage)**: Computes local Structural Similarity Index (SSIM); paper tears and punctures exhibit localized structural loss ($\text{SSIM} < 0.60$).
  3. **Mask Combination & Cleaning**: Combines both difference maps using bitwise OR, intersects with exclusion masks, and applies morphological opening ($3\times3$) followed by closing ($3\times3$).

---

#### Phase 4: Candidate Filtering, Sub-Pixel Localization & AI Verification
* **Purpose**: Identify true bullet hole contours, determine exact centers at sub-pixel resolution, and filter out previous shots.
* **Execution Flow**:
  1. **Contour Extraction**: [`cv2.findContours()`](../backend/src/localization/cv_engine.py) extracts all candidate puncture regions.
  2. **Geometric Filtering**:
     - $\text{Circularity} = 4\pi \frac{\text{Area}}{\text{Perimeter}^2} \ge 0.20$
     - $\text{Solidity} = \frac{\text{Area}}{\text{ConvexHull Area}} \ge 0.40$
     - $\text{Aspect Ratio} \in [0.2, 5.0]$
     - $\text{Pixel Area} \in [\text{min\_area}, \text{max\_area}]$
  3. **Physical Caliber Scaling**: Uses pixel-to-millimeter ratio to confirm candidate area is $35\% - 250\%$ of physical bullet cross-section ($\pi r_{\text{bullet}}^2$) and diameter is within $55\% - 160\%$ of caliber.
  4. **Sub-Pixel Localization Suite**:
     - **Spatial Moments**: $(c_x, c_y) = \left(\frac{m_{10}}{m_{00}}, \frac{m_{01}}{m_{00}}\right)$
     - **Direct Ellipse Fit**: `cv2.fitEllipse`
     - **Caliber-Constrained Circle Fit**: Least-squares circular fit bounded by expected caliber radius
     - **Intensity-Weighted Center of Mass**: Dark-pixel weighted centroid
  5. **Spatial Deduplication**: [`session_points_to_pixel_shots()`](../backend/src/localization/cv_engine.py) re-projects recorded session shots back into pixel space; candidates within $15\text{ px}$ of an existing shot are skipped.
  6. **Optional AI Verification Layer**: [`AIVerifier`](../backend/src/localization/ai_verifier.py#L20) crops an ROI bounding box around candidate coordinates and evaluates with **YOLOv8 + SAHI** (Slicing Aided Hyper Inference) for small bullet hole classification.

---

#### Phase 5: Coordinate Transformation (Approach B)
* **Purpose**: Translate raw pixel coordinates $(x_{\text{raw}}, y_{\text{raw}})$ directly into real-world millimeter coordinates $(x_{\text{mm}}, y_{\text{mm}})$ without intermediate image resampling.
* **Component**: [`CoordinateTransformer.raw_pixel_to_target_mm()`](../backend/src/transformation/coordinate_transformer.py#L100).
* **Transformation Formulation**:
  $$\begin{bmatrix} x' \\ y' \\ w' \end{bmatrix} = H_{\text{pixel} \to \text{mm}} \begin{bmatrix} x_{\text{raw}} \\ y_{\text{raw}} \\ 1 \end{bmatrix}, \quad x_{\text{mm}} = \frac{x'}{w'}, \quad y_{\text{mm}} = \frac{y'}{w'}$$
  - Applies target rotation matrix compensation ($\theta_{\text{rad}}$) and origin offset adjustments if configured.

---

#### Phase 6: Ballistic Scoring & Boundary Verification
* **Purpose**: Calculate integer score, ISSF decimal score, zone designation, and line-break qualification.
* **Component**: [`ZoneScoringEngine.score_hole_in_mm()`](../backend/src/scoring/zone_scoring.py#L22).
* **Execution Flow**:
  1. **Target Types Evaluated**:
     - **ISSF Circular Bullseye Rings**: Distance from bullseye center: $d = \sqrt{(x_{\text{mm}} - c_x)^2 + (y_{\text{mm}} - c_y)^2}$.
     - **Polygonal Zones (e.g. Figure 11)**: Evaluated using `cv2.pointPolygonTest()`.
     - **Rectangular Zones**: Point-to-box Euclidean distance.
  2. **Tangential / Gauge Caliber Rule (Line-Break)**:
     $$d_{\text{edge}} = d_{\text{center}} - r_{\text{bullet}} - r_{\text{ring\_outer}}$$
     If $d_{\text{edge}} \le 0$, the physical bullet hole edge breaks or touches the scoring ring line, awarding the higher ring value.
  3. **ISSF Decimal Scoring**: Computes continuous fraction (e.g. $10.0$ to $10.9$) based on ring spacing.
  4. **Boundary Uncertainty**: [`BoundaryVerificationEngine`](../backend/src/scoring/boundary_verification.py#L10) flags line-touching shots with high uncertainty ($\sigma > \text{threshold}$) for manual review.

---

#### Phase 7: Persistence & Real-Time Telemetry
* **Database Models** ([`models.py`](../backend/app/models/models.py)):
  - [`Session`](../backend/app/models/models.py#L20): Target config, shooter ID, caliber, date, status.
  - [`SessionPoint`](../backend/app/models/models.py#L40): Shot index, $(x_{\text{mm}}, y_{\text{mm}})$, integer score, decimal score, zone name, radial distance to center, timestamp.
  - [`Image`](../backend/app/models/models.py#L60): Baseline and capture frame paths, calibration status.
* **WebSocket Dispatch** ([`ws_manager.py`](../backend/src/visualization/ws_manager.py)):
  - Dispatches `SHOT_DETECTED` event payload (`ShotResponse`) containing calibrated mm coordinates, scores, zone names, and updated group stats (Mean Point of Impact / MPI, extreme spread).
* **Frontend Visualization** ([`LiveTargetView.tsx`](../frontend/src/components/dashboard/LiveTargetView.tsx) & [`ShotTable.tsx`](../frontend/src/components/dashboard/ShotTable.tsx)):
  - Renders shot impacts on interactive SVG/Canvas target faces.
  - Displays real-time shot telemetry, grouping diameter, audio callouts, and role-based views (Shooter, Instructor, Technician).

---

### 3. Pipeline Configuration & Target Profiles

| Config / Target Profile | Target Size ($W \times H$) | Description |
| :--- | :--- | :--- |
| [`issf_10m_air_rifle.json`](../backend/configs/targets/issf_10m_air_rifle.json) | $170\text{ mm} \times 170\text{ mm}$ | ISSF 10m Air Rifle concentric rings 1–10, 4.5mm caliber inward scoring |
| [`figure_eleven.json`](../backend/configs/targets/figure_eleven.json) | $210\text{ mm} \times 297\text{ mm}$ | Figure 11 combat target with polygon head/torso zones and rings |
| [`fig11_47mm_tag.json`](../backend/configs/targets/fig11_47mm_tag.json) | $210\text{ mm} \times 297\text{ mm}$ | Figure 11 with 47mm corner AprilTags |
| [`50mm_tags_cutout.json`](../backend/configs/targets/50mm_tags_cutout.json) | Custom cutout | Figure 11 with 50mm corner AprilTags and silhouette cutout |

---

### 4. Key Algorithmic Advantages

1. **Approach B (Detect-then-Transform)**: Bypasses interpolation artifacts inherent to full-image warping by localizing bullet hole features in native camera resolution and transforming only the final centroids.
2. **Dual-Method Differencing**: Merges gradient-based directed darkness differencing with structural SSIM loss, ensuring detection under challenging lighting variations and torn paper edges.
3. **Multi-Algorithm Sub-Pixel Ensemble**: Blends spatial moments, ellipse fitting, caliber-constrained circle fitting, and intensity-weighted centroids for sub-millimeter precision.
4. **Resilient Calibration**: Combines hardware-accelerated AprilTag detection with fallback paper-contour detection for zero-touch auto-calibration.
