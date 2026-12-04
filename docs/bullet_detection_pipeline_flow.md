# TARIS Bullet Detection & Scoring Pipeline Flow

This document details the end-to-end execution flow of the **Target Alignment, Registration & Impact Scoring (TARIS)** bullet detection and scoring pipeline. It traces execution from the moment an instructor or technician clicks **"Before Fire"** or **"After Fire"** in the frontend dashboard down to image registration, computer vision processing, sub-pixel localization, coordinate transformation, target scoring, database persistence, and WebSocket telemetry.

---

## 1. Architectural Pipeline Overview

```mermaid
flowchart TD
    subgraph Phase 1: Before Fire (Calibration & Reference Capture)
        A1["User Clicks 'Before Fire'"] --> A2["POST /api/v1/camera/before_fire"]
        A2 --> A3["AprilTag & Paper Quad Detection<br/>(apriltag_service / _find_paper_contour)"]
        A3 --> A4["Compute Homography Matrix (H)<br/>& Raw Corner Coordinates (corners_pixel)"]
        A4 --> A5["Save Rectified Baseline Target Image<br/>(baseline_session_id.jpg)"]
        A5 --> A6["Save models.Image (baseline) & Broadcast BASELINE_UPLOADED"]
    end

    subgraph Phase 2: After Fire (Frame Capture & Preprocessing)
        B1["User Clicks 'After Fire' / 'Fire'"] --> B2["POST /api/v1/camera/fire"]
        B2 --> B3["Capture Fresh Video Frame<br/>(camera_service.capture_fresh_frame)"]
        B3 --> B4["Save Raw Frame to Disk & Create models.Image (capture)"]
    end

    subgraph Phase 3: Registration & Differencing (CV Engine)
        C1["cv_engine.detect_holes()"] --> C2["Align Frame to Baseline<br/>(ORB/ECC RANSAC Feature Matching)"]
        C2 --> C3["Grayscale + Illumination Scale Normalization"]
        C3 --> C4["Generate Exclusion Masks<br/>(AprilTag Halo + Edge Dilation + Paper Quad 15px Margin)"]
        C4 --> C5["Compute Dual Diff Masks:<br/>1. Directed Dark-Change Mask (Base - Curr)<br/>2. SSIM Structural Damage Map"]
        C5 --> C6["Bitwise OR Combination + Morphological Cleaning<br/>(Open 3x3, Close 3x3)"]
    end

    subgraph Phase 4: Contour Extraction & Sub-Pixel Localization
        D1["cv2.findContours()"] --> D2["Filter Candidates<br/>(Area, Circularity >= 0.20, Solidity >= 0.40, Aspect Ratio)"]
        D2 --> D3["Caliber-Based Physical Scaling Check<br/>(Area within 35%-250% of Caliber, Diam 55%-160%)"]
        D3 --> D4["Sub-Pixel Localization Algorithms<br/>(Centroid, Ellipse Fit, Caliber Circle, Weighted Intensity)"]
        D4 --> D5["Deduplicate against Existing Shots<br/>(proximity_threshold_px = 15px in Raw Space)"]
        D5 --> D6["Optional AI Verification Layer<br/>(YOLO Candidate ROI + SAHI)"]
    end

    subgraph Phase 5: Coordinate Transformation & Scoring
        E1["CoordinateTransformer.raw_pixel_to_target_mm()"] --> E2["Transform (x_raw, y_raw) -> Physical Target mm (x_mm, y_mm)"]
        E2 --> E3["ZoneScoringEngine.score_hole_in_mm()"]
        E3 --> E4["Bullet Caliber Tangential/Gauge Scoring<br/>(edge_dist = center_dist - bullet_radius - ring_radius)"]
        E4 --> E5["Determine Score, Decimal Score, Distance to Center, Zone Name"]
    end

    subgraph Phase 6: Persistence & Real-Time Telemetry
        F1["Save models.SessionPoint to Database"] --> F2["Broadcast SHOT_DETECTED via WebSockets (ws_manager)"]
        F2 --> F3["Frontend UI Updates Target Plot, Stats & Shot Table"]
    end

    Phase 1 --> Phase 2
    Phase 2 --> Phase 3
    Phase 3 --> Phase 4
    Phase 4 --> Phase 5
    Phase 5 --> Phase 6
```

---

## 2. Phase-by-Phase Technical Flow

### Phase 1: "Before Fire" (Pristine Reference Capture & Calibration)

1. **User Action**: The operator clicks the **"Before Fire"** button on the live dashboard.
2. **Frontend Handler**: Handled in [`handleBeforeFire`](../frontend/src/app/page.tsx#L1850-L1874) in [page.tsx](../frontend/src/app/page.tsx), issuing a `POST` request to `/api/v1/camera/before_fire?session_id=...`.
3. **Backend Endpoint**: Routed to `capture_before_fire()` in [main.py](../backend/app/main.py#L1496-L1553).
4. **Target Corner & AprilTag Detection**:
   - Calls `camera_service.calibrate_homography()` in [camera_service.py](../backend/src/calibration/camera_service.py).
   - Uses `apriltag_service.detect_and_warp()` in [apriltag_service.py](../backend/src/calibration/apriltag_service.py) to locate corner AprilTags (Tag IDs 0–3).
   - **Fallback 1**: If AprilTags are missing or obscured, runs `_find_paper_contour()` using adaptive Gaussian thresholding, Canny edge detection, and Otsu thresholding to resolve the 4-corner paper border.
   - **Fallback 2**: Uses full image boundary coordinates.
5. **Homography Matrix Calculation**:
   - Computes the transformation matrix $H$ mapping the raw 4 corner pixel positions (`corners_pixel`) to physical millimeter dimensions (`target_width_mm` $\times$ `target_height_mm`).
   - Rectifies (unwarps) the reference image and saves it to disk at `uploads/baseline_{session_id}.jpg`.
6. **Persistence & Broadcast**:
   - Stores/updates a `models.Image` record with `image_type="baseline"`.
   - Emits a `BASELINE_UPLOADED` WebSocket notification via [ws_manager.py](../backend/src/visualization/ws_manager.py) to sync connected client viewports.

---

### Phase 2: "After Fire" / "Fire" (Capture & Ingestion)

1. **User Action**: The shooter fires and the system triggers the **"After Fire"** / **"Fire"** routine.
2. **Frontend Handler**: Executed by [`handleFire`](../frontend/src/app/page.tsx#L1888-L1945) in [page.tsx](../frontend/src/app/page.tsx), issuing a `POST` request to `/api/v1/camera/fire?session_id=...&shooter_id=...&lane=...`.
3. **Backend Endpoint**: Handled by `fire_shot()` in [main.py](../backend/app/main.py#L1691-L1840).
4. **Fresh Frame Snapshot**:
   - `camera_service.capture_fresh_frame(num_frames=5)` flushes stale OpenCV frame buffers and captures fresh frames.
   - Applies landscape-to-portrait sensor correction (`ROTATE_90_CW`) if configured.
   - Saves raw capture image to disk (`uploads/capture_fire_{session_id}_{timestamp}.jpg`).
   - Registers a `models.Image` record with `image_type="capture"`.

---

### Phase 3: Image Registration & Frame Differencing (CV Engine)

1. **Pipeline Execution**: The backend invokes `cv_engine.detect_holes()` in [cv_engine.py](../backend/src/localization/cv_engine.py#L700-L840).
2. **Motion Alignment / Image Registration**:
   - `align_target_frame()` aligns the after-fire frame to the baseline frame using **ORB feature matching + RANSAC / ECC** to correct for camera movement, tripod vibration, or wind drift.
3. **Illumination Normalization & Noise Reduction**:
   - Grayscale conversion + Gaussian blur ($3 \times 3$).
   - Brightness scaling factor ($\mu_{\text{baseline}} / \mu_{\text{current}}$ capped between $[0.7, 1.3]$) compensates for ambient light and auto-exposure shifts.
4. **Mask & Artifact Exclusion Generation**:
   - **Target Marking Edge Mask**: Canny edge detection + morphological dilation on the baseline suppresses false diff signals along dark printed lines.
   - **AprilTag Exclusion Mask**: `_baseline_exclusion_mask()` masks out AprilTag region borders to prevent edge warp jitter.
   - **Target Boundary Mask**: Restricts diff detection strictly within the paper quad, incorporating a 15-pixel interior erosion margin.
5. **Dual Difference Mask Generation**:
   - **Method A (Directed Dark Change)**: $(\text{Blur}_{\text{base}} - \text{Blur}_{\text{curr}}) > \text{dark\_change\_threshold}$ (captures dark bullet holes).
   - **Method B (SSIM Structural Damage)**: Identifies structural paper damage where $\text{SSIM} < 0.60$.
   - **Combination & Morphological Cleaning**: Combines both difference maps using bitwise OR, followed by Morphological Opening ($3 \times 3$) and Closing ($3 \times 3$).

---

### Phase 4: Contour Extraction, Sub-Pixel Localization & Deduplication

1. **Contour Extraction**: `cv2.findContours()` extracts candidate hole contours from the cleaned difference mask.
2. **Candidate Filtering (`_score_hole_candidate`)**:
   - **Area & Perimeter**: Area within $[\text{min\_area}, \text{max\_area}]$.
   - **Circularity**: $4\pi \cdot \frac{\text{Area}}{\text{Perimeter}^2} \ge 0.20$.
   - **Solidity**: $\frac{\text{Area}}{\text{ConvexHull Area}} \ge 0.40$.
   - **Aspect Ratio**: Width-to-height ratio in $[0.2, 5.0]$.
3. **Physical Caliber Scaling**:
   - Uses `CoordinateTransformer` to verify that pixel area corresponds to $35\% - 250\%$ of physical bullet caliber area ($\pi r_{\text{bullet}}^2$) and physical diameter is within $55\% - 160\%$ of caliber.
4. **Sub-Pixel Localization**:
   - Computes candidate coordinates $(x_{\text{raw}}, y_{\text{raw}})$ using 4 sub-pixel algorithms:
     1. **Centroid**: Spatial moments $(\frac{m_{10}}{m_{00}}, \frac{m_{01}}{m_{00}})$.
     2. **Ellipse Fit**: OpenCV `fitEllipse`.
     3. **Caliber-Constrained Circle Fit**: Expected radius-constrained circle fitting.
     4. **Weighted Intensity Center**: Dark-pixel weighted center of mass.
5. **Deduplication against Existing Shots**:
   - Converts previously recorded session points back into raw pixel space using `session_points_to_pixel_shots()`.
   - Rejects candidate holes within `proximity_threshold_px` (15 pixels) of existing shots.
6. **Optional AI Verification Layer**:
   - If enabled (`AI_VERIFIER_ENABLED=True`), crops an ROI patch around the candidate and passes it to the YOLO classifier/detector ([ai_verifier.py](../backend/src/localization/ai_verifier.py)) with SAHI (Slicing Aided Hyper Inference) for small hole verification.

---

### Phase 5: Coordinate Transformation & Target Scoring

1. **Coordinate Transformation**:
   - [`CoordinateTransformer.raw_pixel_to_target_mm()`](../backend/src/transformation/coordinate_transformer.py) transforms raw pixel coordinates $(x_{\text{raw}}, y_{\text{raw}})$ into physical target millimeter coordinates $(x_{\text{mm}}, y_{\text{mm}})$.
2. **Target Zone & Ring Scoring**:
   - [`ZoneScoringEngine.score_hole_in_mm()`](../backend/src/scoring/zone_scoring.py#L22-L100) evaluates the impact point against target definitions (e.g. `figure_eleven.json`):
     - **Euclidean Ring Distance**: $d = \sqrt{(x_{\text{mm}} - cx_{\text{mm}})^2 + (y_{\text{mm}} - cy_{\text{mm}})^2}$.
     - **Bullet Caliber Tangential/Gauge Scoring**: Calculates edge distance $d_{\text{edge}} = d - r_{\text{bullet}} - r_{\text{ring\_outer}}$. If $d_{\text{edge}} \le 0$, the bullet tear overlaps the outer ring line, awarding the higher point value.
     - **Polygonal & Rectangular Scoring Regions**: Evaluated using `cv2.pointPolygonTest()` minus bullet radius for region-based targets.
   - Computes integer score, decimal score, zone name (e.g. "Ring 10"), and radial distance to center in mm.

---

### Phase 6: Persistence & Real-Time Dashboard Synchronization

1. **Database Storage**:
   - Stores `models.SessionPoint` record in the database with `x_calibrated` ($x_{\text{mm}}$), `y_calibrated` ($y_{\text{mm}}$), `score`, `decimal_score`, `zone_name`, `distance_to_center_mm`, `shot_number`, `shooter_id`, and `lane`.
2. **WebSocket Telemetry Broadcast**:
   - `ws_manager.broadcast_to_session()` sends a `SHOT_DETECTED` event containing full `ShotResponse` details to all connected clients.
3. **Frontend Visualization**:
   - The React dashboard plots new shot coordinates on the target SVG/Canvas, updates group metrics (MPI offset, group diameter, average score), and appends the result to the live shot table.
