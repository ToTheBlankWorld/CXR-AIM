# Modern Backend Pipeline Reference

This document provides the definitive technical specification for the modern, production computer vision and ballistics pipeline in TARIS. The engine implementation resides in [`backend/modules/pipeline_engine.py`](../../backend/modules/pipeline_engine.py).

---

## 1. Executive Summary and Architecture Overview

TARIS operates a high-speed, 12-stage Directed Acyclic Graph (DAG) computer vision pipeline. The engine evaluates bullet impacts on target papers with sub-millimeter precision.

### Core Architecture Concepts
1. **Detect-then-Transform (Approach B)**: The pipeline detects punctures directly in native camera pixels. The engine projects only the sub-pixel centroids through homography $H$ to physical millimeters. This prevents image resampling blur and preserves sharp gradient edges.
2. **Decoupled Two-Tier Execution**:
   - **Tier A (Baseline Calibration)**: Executes computationally heavy operations (fiducial registration, blueprint parsing, continuous Jacobian scale mapping, baseline Hessian caching) once at session startup.
   - **Tier B (Per-Shot Evaluation)**: Executes lightweight differential operations in under 50 milliseconds per fired shot.
3. **Dual Pipeline Execution Modes**:
   - `pipeline_mode="tiered"`: Default live mode. Tier B reuses the active `BaselineSession` cache for real-time firing drills.
   - `pipeline_mode="full"`: Diagnostic DAG recompute mode. Re-evaluates all 12 stages sequentially and measures individual stage latencies.

### 12-Stage Pipeline Architecture Blueprint

The complete two-tier execution DAG connects Tier A baseline calibration directly into the live Tier B ballistics evaluation engine:

```mermaid
flowchart TD
    subgraph Calibration ["Tier A: One-Time Baseline Target Calibration (Session Startup)"]
        direction TB
        S1A["Stage 1a: Pristine Baseline Frame Ingestion"] --> S2["Stage 2: Target Registration (AprilTag / Tagless SIFT)"]
        S2 --> S4["Stage 4: Target Silhouette & 2-Stage Domain Split"]
        S2 --> S6A["Stage 6a: Continuous Perspective Scale Field S(x,y) & DoH Base"]
        S4 --> S9["Stage 9: TBAS Vector Blueprint Model Alignment"]
        S6A --> S9
        S9 --> BS[("BaselineSession: Cached Spatial Geometry & Optical Properties")]
    end

    Calibration ==>|"Warm Baseline Session Injection"| LiveExecution

    subgraph LiveExecution ["Tier B: Ultra-Fast Per-Shot Ballistics Evaluation (&lt;50 ms)"]
        direction TB
        S1B["Stage 1b: Live Post-Fire Capture"] --> S3["Stage 3: Subpixel Camera Vibration Alignment (ORB + ECC)"]
        S3 --> S5["Stage 5: Method C Scale-Space Hessian Differential Curvature"]
        S5 --> S7["Stage 7: Perspective-Aware Scale Gating (Zero-Loss)"]
        S7 --> S8["Stage 8: Multi-Caliber Candidate Extraction (EDT + Circle Fit)"]
        S8 --> S10["Stage 10: Strict Silhouette Mask Filtering (+3mm Margin)"]
        S10 --> S11["Stage 11: 3-Method Deep Learning & Patch Verification (YOLOv8s)"]
        S11 --> S12["Stage 12: Official Verdict & Precision Scorecard (ES / MR / MPI)"]
    end
```

---

## 2. Decoupled Two-Tier Execution Model

### 2.1 Tier A: One-Time Baseline Target Calibration

Tier A establishes the spatial geometry and optical properties of the target board. The method `ModernPipelineEngine.calibrate_baseline()` executes Tier A when:
- A new shooting session begins.
- The operator mounts a new target paper.
- Target configuration parameters (such as `blueprint_id` or `silhouette_margin_mm`) change.

```mermaid
sequenceDiagram
    autonumber
    participant App as Client / Operator
    participant Eng as ModernPipelineEngine
    participant Reg as AprilTag / SIFT Aligner
    participant BP as BlueprintAdapter
    participant Diff as DifferencingEngine
    participant Cache as BaselineSession Cache

    App->>Eng: POST /api/v1/pipeline/calibrate
    Eng->>Eng: Ingest pristine baseline image (Stage 1a)
    Eng->>Reg: Detect fiducials & compute homography H_bp (Stage 2)
    Reg-->>Eng: Homography H_bp, paper quad, tag exclusion mask
    Eng->>BP: Transform vector silhouette & decompose domains (Stage 4)
    BP-->>Eng: Interior domain mask, edge strip mask, camera polygons
    Eng->>Diff: Calculate continuous Jacobian scale field S(x,y) (Stage 6a)
    Eng->>Diff: Precompute baseline Hessian curvature DoH_base (Stage 6a)
    Eng->>BP: Align TBAS vector blueprint zones to camera frame (Stage 9)
    Eng->>Cache: Store warm BaselineSession instance
    Eng-->>App: Return calibration metadata (live mm/px, zones, latency)
```

#### Cached `BaselineSession` Data Structure
The engine caches the following objects in memory:
- `img_baseline` / `gray_baseline` / `blur_base`: Pristine target image arrays.
- `H_bp`: $3 \times 3$ projective homography matrix mapping blueprint millimeters to camera pixels.
- `corners_pixel`: 4 detected paper corner coordinates.
- `tag_exclusion_mask`: Binary mask masking out optical AprilTag markers.
- `paper_quad_mask`: Binary mask defining the physical paper sheet boundary.
- `transformed_geom`: Transformed vector silhouette and scoring zone polygons.
- `domain_interior_mask` / `domain_edge_mask`: Spatial domain decomposition masks.
- `scale_map`: Continuous 2D perspective scale field $S(x, y)$ in millimeters per pixel.
- `doh_base`: Multi-scale Determinant of Hessian curvature field of the pristine target.
- `base_orb_features`: Pre-extracted ORB keypoints, descriptors, and focus mask for camera vibration alignment.

**Typical Tier A Latency**: 120 to 240 ms (executed once).

---

### 2.2 Tier B: Ultra-Fast Per-Shot Ballistics Evaluation

Tier B evaluates live shots fired during training. The method `ModernPipelineEngine.process_shot()` reuses the warm `BaselineSession`.

```mermaid
sequenceDiagram
    autonumber
    participant Cam as Camera Service
    participant Eng as ModernPipelineEngine
    participant Mot as Motion Alignment (Stage 3)
    participant Hess as Hessian Curvature (Stage 5)
    participant Scale as Scale Gating (Stage 7)
    participant Cand as Candidate Extractor (Stage 8)
    participant Silh as Silhouette Filter (Stage 10)
    participant YOLO as YOLOv8s Verifier (Stage 11)
    participant Score as Precision Scorecard (Stage 12)
    participant WS as WebSocket Clients

    Cam->>Eng: POST /api/v1/pipeline/run (live fire frame)
    Eng->>Eng: Verify active BaselineSession is warm
    Eng->>Mot: Align camera vibration (ORB + ECC) against baseline
    Mot-->>Eng: Vibration-compensated aligned frame
    Eng->>Hess: Compute live DoH and differential curvature ΔDoH
    Hess-->>Eng: Differential puncture binary mask
    Eng->>Scale: Filter components using local Jacobian scale S(x,y)
    Scale-->>Eng: Scale-gated candidate components
    Eng->>Cand: Extract sub-pixel centers (EDT + Caliber fit + 360° ring)
    Cand-->>Eng: Caliber-fitted impact candidates
    Eng->>Silh: Apply strict blueprint silhouette boundary filter (+3mm)
    Silh-->>Eng: Accepted in-mask impacts vs rejected off-mask debris
    Eng->>YOLO: Batched YOLOv8s patch classification (64x64px)
    YOLO-->>Eng: Verified bullet punctures with confidence scores
    Eng->>Score: Calculate zone score, line-breaks, MPI, ES, and MR
    Score-->>Eng: Final scorecard and diagnostic overlays
    Eng->>WS: Broadcast real-time SHOT_DETECTED event
```

**Typical Tier B Latency**: 18 to 45 ms end-to-end.

---

## 3. Stage-by-Stage Functional Specification

### Stage 1: Optical Frame Ingestion and Buffer Drain
- **Execution Tier**: Tier A (Stage 1a: baseline) and Tier B (Stage 1b: live shot).
- **Purpose**: Acquires raw sensor frames, clears hardware video buffer queues, and verifies dimensions.
- **Operations**:
  1. Drains residual driver video buffer frames to ensure zero frame latency.
  2. Ingests full-resolution BGR frame from optical sensor or storage.
  3. Validates frame dimensions against session baseline dimensions $(W_b, H_b)$.
  4. Encodes web-ready Base64 JPEG preview for UI telemetry.
- **Diagnostic Output**: `visuals["stage1"]` (Baseline frame side-by-side with current capture).

---

### Stage 2: Target Registration and Spatial Calibration
- **Execution Tier**: Tier A (One-Time Calibration).
- **Purpose**: Establishes mathematical projective mapping between physical target coordinates (mm) and sensor pixels.
- **Supported Registration Modes**:
  1. `auto` (Default): Uses AprilTag markers when $\ge 3$ tags are detected. Falls back automatically to Tagless SIFT & Visual Anchor Alignment if tags are missing or occluded.
  2. `apriltag`: Strict AprilTag registration (family `tag36h11`, IDs 0 to 3).
  3. `tagless_sift`: Tagless feature matching between target artwork and camera frame.
- **Operations**:
  1. Detects AprilTag corners with sub-pixel corner refinement.
  2. Estimates $3 \times 3$ homography matrix $H_{bp}$ using RANSAC.
  3. Derives live target pixel scale ($\text{px/mm}$ and $\text{mm/px}$).
  4. Generates `paper_quad_mask` (eroded paper perimeter boundary).
  5. Generates `tag_exclusion_mask` (dilated circular exclusion zones around markers).
- **Diagnostic Output**: `visuals["stage2"]` (Detected fiducial quad overlay and derived millimeter scale).

---

### Stage 3: Subpixel Camera Vibration Alignment
- **Execution Tier**: Tier B (Live Per-Shot Execution).
- **Purpose**: Compensates for camera vibration, muzzle blast shockwaves, and optical mount flutter.
- **Operations**:
  1. Masks input frame using the precomputed target focus mask to ignore background movement.
  2. Extracts fast ORB keypoints (1,500 features) on contrast-enhanced grayscale frame.
  3. Computes rigid homography using RANSAC keypoint matching against cached baseline features.
  4. Refines alignment to sub-pixel accuracy using the Enhanced Correlation Coefficient (ECC) algorithm (`cv2.findTransformECC`).
  5. Applies projective warp to align current shot frame with baseline geometry.
- **Diagnostic Output**: `visuals["stage3"]` (Unregistered frame compared against sub-pixel registered frame).

---

### Stage 4: Target Silhouette and 2-Stage Domain Decomposition
- **Execution Tier**: Tier A (One-Time Calibration).
- **Purpose**: Isolates the valid target paper silhouette and separates interior paper from printed boundary graphics.
- **Operations**:
  1. Loads vector target blueprint (`blueprint_id`) containing silhouette and zone geometry.
  2. Projects vector silhouette polygon to camera space using homography $H_{bp}$.
  3. Expands silhouette polygon by dynamic physical margin (default: $+3.0\text{ mm}$) to accommodate edge-breaking bullet entries.
  4. Computes Canny edges on baseline image (`canny_low=50`, `canny_high=150`) and dilates edges (`edge_dilate_px=5`).
  5. Decomposes target area into two distinct computational domains:
     - **Domain Interior Mask**: Paper surface free of high-contrast printed graphics:
       $$\text{Mask}_{\text{interior}} = \text{Mask}_{\text{expanded\_silhouette}} \land \neg(\text{Mask}_{\text{dilated\_edges}})$$
     - **Domain Edge Strip Mask**: High-contrast graphic lines requiring specialized spatial gating:
       $$\text{Mask}_{\text{edge}} = \text{Mask}_{\text{expanded\_silhouette}} \land \text{Mask}_{\text{dilated\_edges}}$$
- **Diagnostic Output**: `visuals["stage4"]` (Green interior domain overlay vs red graphic edge strip).

---

### Stage 5: Method C Scale-Space Determinant of Hessian Curvature
- **Execution Tier**: Tier B (Live Per-Shot Execution).
- **Purpose**: Detects 2D puncture geometry while eliminating 1D printed lines, paper creases, and illumination gradients.
- **Mathematical Principle**:
  1. Computes continuous 2D Hessian matrix $H(x, y; \sigma)$ across multi-scale standard deviations $\sigma \in \{1.5, 2.5, 3.5\}$ pixels:
     $$H(x, y; \sigma) = \begin{bmatrix} I_{xx}(x, y; \sigma) & I_{xy}(x, y; \sigma) \\ I_{xy}(x, y; \sigma) & I_{yy}(x, y; \sigma) \end{bmatrix}$$
  2. Evaluates the Determinant of Hessian (DoH):
     $$\det(H) = I_{xx} I_{yy} - I_{xy}^2 = \lambda_1 \lambda_2$$
  3. **1D Line Annihilation**: Along printed lines, cross-line curvature $\lambda_1 \gg 0$, but collinear curvature $\lambda_2 \approx 0$. Thus:
     $$\det(H) = \lambda_1 \cdot 0 \equiv 0$$
  4. **2D Puncture Spike**: At bullet holes, intensity changes radially in all directions. Thus $\lambda_1 > 0$ and $\lambda_2 > 0$:
     $$\det(H) = \lambda_1 \lambda_2 \gg 0$$
  5. Enforces bowl constraint ($\text{tr}(H) = I_{xx} + I_{yy} > 0$) to isolate local dark minimums.
  6. Computes differential birth-of-puncture curvature against precomputed baseline field:
     $$\Delta \text{DoH}(x, y) = \max\left(0, \; \text{DoH}_{\text{curr}}(x, y) - \text{DoH}_{\text{base}}(x, y)\right)$$
  7. Thresholds normalized response at $\tau = 0.05$ to produce binary candidate puncture mask.
- **Hardware Acceleration**:
  - **GPU**: Dispatches tensor convolutions via PyTorch CUDA (`torch.nn.functional.conv2d`). Latency: 8 to 14 ms.
  - **CPU**: Dispatches AVX2 SIMD vectorized 2D Sobel operators on Gaussian tiles via OpenCV. Latency: 22 to 36 ms.
- **Diagnostic Output**: `visuals["stage5"]` (Magma colormap differential curvature response map).

---

### Stage 6: Continuous Perspective Scale Field $S(x, y)$
- **Execution Tier**: Tier A (Precomputed & Cached).
- **Purpose**: Computes exact physical scale (millimeters per pixel) across every coordinate of an angled camera frame.
- **Formulation via Analytic Jacobian**:
  1. Let inverse homography $H^{-1}$ map camera pixel $(x, y)$ to target plane millimeters $(u, v)$:
     $$\begin{bmatrix} \tilde{u} \\ \tilde{v} \\ W \end{bmatrix} = H^{-1} \begin{bmatrix} x \\ y \\ 1 \end{bmatrix}, \quad u(x, y) = \frac{\tilde{u}}{W}, \quad v(x, y) = \frac{\tilde{v}}{W}$$
  2. Computes analytic Jacobian matrix $J(x, y)$ using the quotient rule:
     $$J(x, y) = \begin{bmatrix} \frac{\partial u}{\partial x} & \frac{\partial u}{\partial y} \\ \frac{\partial v}{\partial x} & \frac{\partial v}{\partial y} \end{bmatrix}$$
  3. Continuous isotropic millimeter scale field:
     $$S(x, y) = \sqrt{\det(J(x, y))} \cdot \text{ref\_mm\_per\_pixel}$$
- **Diagnostic Output**: `visuals["stage6"]` (Turbo colormap continuous scale field showing top vs bottom mm/px).

---

### Stage 7: Perspective-Aware Scale Gating (Zero-Loss Calibration Filter)
- **Execution Tier**: Tier B (Live Per-Shot Execution).
- **Purpose**: Filters candidate components without losing real bullet punctures under acute perspective angles.
- **Operations**:
  1. Performs 8-connected component labeling on differential binary mask.
  2. For each component $i$ with pixel area $A_i$ and centroid $(c_x, c_y)$, queries local scale:
     $$s_i = S(c_x, c_y) \quad [\text{mm/px}]$$
  3. Derives equivalent physical circle diameter:
     $$d_{\text{equiv}, i} = 2 \sqrt{\frac{A_i}{\pi}} \cdot s_i \quad [\text{mm}]$$
  4. Computes dynamic area bounds for nominal caliber range $[5.56\text{ mm}, 9.0\text{ mm}]$:
     $$A_{\text{lower}}(c_x, c_y) = \max\left(4.0, \; 0.10 \cdot \pi \left(\frac{5.56 / 2}{s_i}\right)^2\right)$$
     $$A_{\text{upper}}(c_x, c_y) = 5.0 \cdot \pi \left(\frac{9.0 / 2}{s_i}\right)^2$$
  5. Rejects components outside $[A_{\text{lower}}, A_{\text{upper}}]$. Retains valid candidates and identifies best-fit nominal caliber $c^*$.
- **Diagnostic Output**: `visuals["stage7"]` (Cleaned binary mask with isolated puncture blobs).

---

### Stage 8: Multi-Caliber Perspective Candidate Extraction
- **Execution Tier**: Tier B (Live Per-Shot Execution).
- **Purpose**: Resolves sub-pixel impact center coordinates and validates geometric puncture properties.
- **Operations**:
  1. **Caliber-Constrained Circle Fitting**: Runs 30 iterations of gradient descent to fit circle radius $R_{\text{cal, px}} = \frac{c^* / 2}{s_i}$ to contour boundary points.
  2. **Direct Least Squares Ellipse Fitting**: Solves Fitzgibbon algebraic conic eigensystem ($4ac - b^2 = 1$) to calculate eccentricity and entry angle for oblique bullet impacts.
  3. **Euclidean Distance Transform (EDT) Core Isolation**: Identifies point of maximum interior clearance inside paper tear fringe:
     $$\mathbf{c}_{\text{EDT}} = \arg\max_{(x, y) \in \Omega} \text{EDT}(x, y)$$
  4. **360-Degree Radial Enclosure Gating**: Samples contrast in 8 radial sectors at $1.6 \times R_{\text{cal, px}}$. Verifies that radial contrast score:
     $$E_{\text{radial}} = \frac{N_{\text{valid}}}{8} \ge 0.625$$
  5. **Gradient Balance Ratio (GBR)**: Checks 2D radial symmetry against directional 1D edges:
     $$\text{GBR} = \frac{\min\left(\sum |\nabla_x I|, \; \sum |\nabla_y I|\right)}{\max\left(\sum |\nabla_x I|, \; \sum |\nabla_y I|\right) + \epsilon} \ge 0.40$$
- **Diagnostic Output**: `visuals["stage8"]` (Caliber-fitted circles with caliber tags in camera frame).

---

### Stage 9: TBAS Vector Blueprint Model Precision Alignment
- **Execution Tier**: Tier A (One-Time Calibration).
- **Purpose**: Transforms vector silhouette polygons and scoring zone boundaries directly into camera pixel space.
- **Operations**:
  1. Maps vector polygon vertices from blueprint millimeters to camera pixels using homography $H_{bp}$.
  2. Builds OpenCV polygon hierarchies for nested scoring rings (ISSF concentric circles or Figure 11 polygon zones).
  3. Pre-renders diagnostic vector overlay templates for real-time scorecard generation.
- **Diagnostic Output**: `visuals["stage9"]` (Overlay of vector blueprint boundaries projected on target paper).

---

### Stage 10: Strict Target Silhouette Mask Filtering
- **Execution Tier**: Tier B (Live Per-Shot Execution).
- **Purpose**: Rejects off-target impacts, ricochets, frame punctures, and backer board debris.
- **Operations**:
  1. Tests each candidate sub-pixel center $(c_x, c_y)$ against the camera-projected expanded silhouette mask (+3.0 mm dynamic physical margin).
  2. Classifies candidates inside the silhouette polygon as **Accepted In-Mask Impacts**.
  3. Classifies candidates outside the silhouette polygon as **Rejected Off-Mask Debris**.
- **Diagnostic Output**: `visuals["stage10"]` (Green markers for accepted in-mask impacts vs red cross markers for rejected off-mask noise).

---

### Stage 11: 3-Method Deep Learning and Patch Verification
- **Execution Tier**: Tier B (Live Per-Shot Execution).
- **Purpose**: Receptive field classification using a custom-trained YOLOv8s neural network model.
- **Operations**:
  1. Extracts a $64 \times 64$ pixel receptive field patch around each candidate centroid.
  2. Batches all candidate patches into a single tensor array.
  3. Executes a single forward inference pass through the YOLOv8s model (`custom_yolov8s.pt`):
     - Predicts class label (`bullet_hole`, `paper_tear`, `none`) and confidence score.
  4. Computes shape metrics:
     $$\text{ShapeScore} = 0.5 \cdot \text{circularity} + 0.5 \cdot \text{solidity}$$
  5. Approves candidates matching either criterion:
     - YOLO verified: `yolo_score >= yolo_conf_thresh` (default: 0.20) and class is valid.
     - Shape verified: `ShapeScore >= 0.40`.
- **Diagnostic Output**: `visuals["stage11"]` (Candidate patches with classification badges and confidence scores).

---

### Stage 12: Official Verdict and Precision Scorecard Dashboard
- **Execution Tier**: Tier B (Live Per-Shot Execution).
- **Purpose**: Evaluates match scoring rules, line-breaking gauges, dispersion metrics, and shot history.
- **Operations**:
  1. **Scoring Zone Assignment**: Performs point-in-polygon tests (`cv2.pointPolygonTest`) from sub-pixel center to zone boundaries.
  2. **Tangential Line-Break Gauge Rule**: If the outer radius of the bullet ($R_{\text{cal, px}}$) touches or crosses an inner boundary ($\text{dist} \ge -R_{\text{cal, px}}$), assigns the higher point score (inward line-break).
  3. **Precision Dispersion Metrics**:
     - **Extreme Spread (ES)**: Maximum Euclidean distance between any two shot centers in physical millimeters and inches:
       $$\text{ES} = \max_{i < j} \| \mathbf{c}_i - \mathbf{c}_j \|_2 \cdot \text{mm\_per\_pixel}$$
     - **Mean Point of Impact (MPI)**: Group centroid coordinate:
       $$\text{MPI} = \frac{1}{N} \sum_{k=1}^N \mathbf{c}_k$$
     - **Mean Radius (MR)**: Average distance of all shots to the MPI:
       $$\text{MR} = \frac{1}{N} \sum_{k=1}^N \| \mathbf{c}_k - \text{MPI} \|_2 \cdot \text{mm\_per\_pixel}$$
  4. **Multi-Shot Session History Tracking**: Compares candidate coordinates against prior session shots. Deduplicates existing impacts using a spatial distance threshold ($0.85 \times R_{\text{cal, px}}$).
- **Diagnostic Output**: `visuals["stage12"]` (Official target overlay showing scored hits, zone values, and Extreme Spread baseline line).

---

## 4. Performance Profile and Latency Budgets

The following table summarizes execution latencies measured on standard target imagery ($1920 \times 1080$ resolution):

| Stage | Operation Description | Execution Tier | Latency (CUDA GPU) | Latency (AVX2 CPU) |
| :--- | :--- | :--- | :--- | :--- |
| **Stage 1** | Optical Frame Ingestion & Buffer Drain | Tier A / B | 1.8 ms | 2.1 ms |
| **Stage 2** | AprilTag / SIFT Target Registration | Tier A (Once) | 65.0 ms | 82.0 ms |
| **Stage 3** | Subpixel Camera Vibration Alignment | Tier B (Per-Shot) | 7.5 ms | 11.2 ms |
| **Stage 4** | Silhouette & 2-Stage Domain Split | Tier A (Once) | 18.0 ms | 24.0 ms |
| **Stage 5** | Method C Scale-Space Hessian Curvature | Tier B (Per-Shot) | **8.5 ms** | **28.0 ms** |
| **Stage 6** | Analytic Jacobian Scale Field $S(x,y)$ | Tier A (Once) | 32.0 ms | 45.0 ms |
| **Stage 7** | Perspective Scale Gating (Zero-Loss) | Tier B (Per-Shot) | 2.0 ms | 2.5 ms |
| **Stage 8** | Multi-Caliber Candidate Extraction | Tier B (Per-Shot) | 4.2 ms | 5.8 ms |
| **Stage 9** | TBAS Vector Blueprint Model Alignment | Tier A (Once) | 1.5 ms | 2.0 ms |
| **Stage 10** | Strict Silhouette Boundary Filter | Tier B (Per-Shot) | 0.8 ms | 1.1 ms |
| **Stage 11** | Batched YOLOv8s Patch Verification | Tier B (Per-Shot) | **6.5 ms** | **14.0 ms** |
| **Stage 12** | Scorecard, Line-Break & Extreme Spread | Tier B (Per-Shot) | 1.2 ms | 1.5 ms |
| **TOTAL** | **Tier A (One-Time Baseline Calibration)** | **Tier A** | **~120 ms** | **~155 ms** |
| **TOTAL** | **Tier B (Per-Shot Evaluation)** | **Tier B** | **~32 ms** | **~66 ms** |

> [!NOTE]
> In live shooting drills (`pipeline_mode="tiered"`), Tier A runs once when establishing the baseline. Every subsequent live shot processes through Tier B in approximately 32 ms on GPU systems and under 70 ms on CPU systems.

---

## 5. REST API Specification

The FastAPI router in [`backend/app/routers/pipeline.py`](../../backend/app/routers/pipeline.py) exposes the modern pipeline engine:

### 5.1 POST `/api/v1/pipeline/calibrate`
Triggers Tier A baseline target calibration.

**Request Payload (`PipelineCalibrateRequest`)**:
```json
{
  "baseline_image": "001-20261001181635292.png",
  "blueprint_id": "bp_target_lab",
  "registration_mode": "auto",
  "bullet_caliber_mm": 7.62,
  "silhouette_margin_mm": 3.0,
  "differencing_mode": "hessian_only"
}
```

**Response Payload**:
```json
{
  "success": true,
  "status": "calibrated",
  "baseline_filename": "001-20261001181635292.png",
  "blueprint_id": "bp_target_lab",
  "detection_method": "AprilTag Fiducial Alignment",
  "use_apriltag": true,
  "tags_detected": 4,
  "live_mm_px": 0.7852,
  "live_px_mm": 1.2735,
  "zones_count": 5,
  "calibration_time_ms": 128.45,
  "stage_latencies": {
    "stage2_apriltag": 64.2,
    "stage4_domain": 18.5,
    "stage6_method_b": 32.1,
    "stage9_tbas_p5": 1.5
  }
}
```

---

### 5.2 POST `/api/v1/pipeline/run`
Executes Tier B per-shot ballistics evaluation or diagnostic full-DAG recompute.

**Request Payload (`PipelineRunRequest`)**:
```json
{
  "pipeline_mode": "tiered",
  "baseline_image": "001-20261001181635292.png",
  "current_image": "001-20261001181838521.png",
  "differencing_mode": "hessian_only",
  "registration_mode": "auto",
  "bullet_caliber_mm": 7.62,
  "yolo_conf_thresh": 0.20,
  "scorecard_filter": "All Approved (Both)",
  "show_extreme_spread": true,
  "force_all": false
}
```

**Key Response Fields**:
```json
{
  "success": true,
  "recompute_info": {
    "tier": "per_shot_evaluation",
    "pipeline_mode": "tiered",
    "recomputed_stages": [1, 3, 5, 7, 8, 10, 11, 12],
    "cached_stages": [2, 4, 6, 9],
    "recompute_time_ms": 32.4
  },
  "latencies": {
    "stage1_ingestion": 1.8,
    "stage3_motion": 7.5,
    "stage5_method_a": 8.5,
    "stage7_morphology": 2.0,
    "stage8_candidates": 4.2,
    "stage10_silhouette_filter": 0.8,
    "stage11_verification": 6.5,
    "stage12_scorecard": 1.1,
    "total_pipeline_ms": 32.4
  },
  "kpis": {
    "total_score": 48,
    "max_possible": 50,
    "accuracy_pct": 96.0,
    "shots_count": 5,
    "extreme_spread_mm": 24.35,
    "extreme_spread_in": 0.96,
    "mean_radius_mm": 8.12,
    "pixels_per_mm": 1.274
  }
}
```

---

### 5.3 GET `/api/v1/pipeline/session_info`
Returns current baseline session state and verification status.

---

### 5.4 POST `/api/v1/pipeline/clear_history`
Clears accumulated shot history cache and resets run counter.

---

## 6. Verification and Testing

To verify pipeline integrity, run the automated test suite from the backend directory:

```powershell
# Run unit tests for modern pipeline engine
pytest backend/tests/test_pipeline_engine.py -v

# Run dry check verification script
python backend/dry_check.py
```
