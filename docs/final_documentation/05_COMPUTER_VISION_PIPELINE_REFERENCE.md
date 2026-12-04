# Computer Vision Pipeline Reference (Method C)

This document provides the definitive mathematical and computer vision reference for the TARIS pipeline, covering **Method C (Scale-Space Determinant of Hessian Differential Curvature & Continuous Perspective Scale Field Filtering)**.

---

## 1. Architectural Strategy: Detect-then-Transform (Approach B)

TARIS implements the **Detect-then-Transform** architectural strategy for all computer vision calculations:

```mermaid
flowchart LR
    B1["Raw Captured Frame"] --> B2["Scale-Space Curvature Detection (Native Pixels)"]
    B2 --> B3["Sub-Pixel Centroid Extraction (x_raw, y_raw)"]
    B3 --> B4["Projective Homography Transformation (H)"]
    B4 --> B5["Physical Target Coordinates (x_mm, y_mm)"]
    B5 --> B6["Ballistic Score Calculation"]
```

### Core Technical Advantages
1. **Zero Interpolation Artifacts**: The engine detects punctures on native camera pixels without resampling or bilinear interpolation blur.
2. **Native Sensor Fidelity**: Impact features preserve maximum gradient sharpness for sub-pixel localization.
3. **Low Computational Latency**: The engine transforms only candidate 2D point coordinates through homography $H$, rather than resampling entire image arrays.

---

## 2. End-to-End Pipeline Execution Flow

```mermaid
sequenceDiagram
    autonumber
    participant Trig as Operator / Hardware Trigger
    participant Cam as Camera Service
    participant Reg as Motion Registration (ORB + ECC)
    participant Hess as Method C: Scale-Space Hessian Engine
    participant Scale as Continuous Perspective Scale Field
    participant Gate as Caliber Perspective Gating
    participant SubPx as Sub-Pixel Ensemble (EDT + Circle Fit)
    participant Trans as Coordinate Transformer (Approach B)
    participant Score as Ballistic Scoring Engine
    participant WS as WebSocket Telemetry

    Trig->>Cam: POST /api/v1/camera/fire
    Cam->>Cam: Flush video buffer (burst drain 5 frames)
    Cam->>Reg: Pass raw frame to align_target_frame()
    Reg->>Reg: ORB feature matching + RANSAC homography + sub-pixel ECC
    Reg->>Hess: Pass illumination-normalized aligned frame
    Hess->>Hess: Compute multi-scale DoH: det(H) = I_xx * I_yy - I_xy^2
    Hess->>Hess: Annihilate 1D printed lines (DoH evaluates to zero)
    Hess->>Hess: Differential curvature: ΔDoH = max(0, DoH_curr - DoH_base)
    Hess->>Scale: Pass differential binary puncture mask
    Scale->>Scale: Compute Jacobian scale field S(x, y) = mm_per_pixel(x, y)
    Scale->>Gate: Dynamic perspective area bounds [A_min(x,y), A_max(x,y)]
    Gate->>SubPx: Filtered candidate puncture contours
    SubPx->>SubPx: Caliber gradient descent fit + EDT core + radial enclosure
    SubPx->>Trans: Verified native sub-pixel centroid (x_raw, y_raw)
    Trans->>Trans: Homography H projection: [x_mm, y_mm, 1]^T = H * [x_raw, y_raw, 1]^T
    Trans->>Score: Calibrated millimeter coordinates
    Score->>Score: Evaluate ISSF concentric rings / Figure 11 polygon zones
    Score->>Score: Apply tangential caliber line-break rule
    Score->>WS: Broadcast SHOT_DETECTED event to clients
```

---

## 3. Mathematical Foundations of Method C

### 3.1 Differential Geometry Principle
Shooting targets present a fundamental computer vision challenge: high-contrast printed graphics and physical paper tears:
- **Printed Target Graphics**: Straight alignment lines, concentric rings, and silhouette borders are **1D manifold structures**. They exhibit high curvature across the boundary, but zero curvature along the tangent.
- **Bullet Impacts**: Punctures are **2D elliptic bowls**. They exhibit strong, positive Gaussian curvature across all radial directions.

Method C uses this differential geometry property to isolate bullet punctures while annihilating printed target lines.

---

### 3.2 The Continuous Hessian Matrix and Derivative Kernels
Let $I(x, y)$ be the 2D continuous grayscale intensity function. The 2D Hessian matrix $H(x, y; \sigma)$ at scale $\sigma$ is:

$$H(x, y; \sigma) = \begin{bmatrix} I_{xx}(x, y; \sigma) & I_{xy}(x, y; \sigma) \\ I_{xy}(x, y; \sigma) & I_{yy}(x, y; \sigma) \end{bmatrix} \quad \text{--- (Equation 1)}$$

The second-order partial derivatives are computed by convolving the image with continuous 2D Gaussian derivative kernels:

$$I_{xx} = I * g_{xx}, \quad I_{yy} = I * g_{yy}, \quad I_{xy} = I * g_{xy} \quad \text{--- (Equation 2)}$$

The 2D Gaussian smoothing function is:

$$g(x, y; \sigma) = \frac{1}{2\pi \sigma^2} \exp\left(-\frac{x^2 + y^2}{2\sigma^2}\right) \quad \text{--- (Equation 3)}$$

The analytic second-order Gaussian derivative kernels are:

$$g_{xx}(x, y; \sigma) = \frac{\partial^2 g}{\partial x^2} = \left(\frac{x^2 - \sigma^2}{\sigma^4}\right) g(x, y; \sigma) \quad \text{--- (Equation 4)}$$

$$g_{yy}(x, y; \sigma) = \frac{\partial^2 g}{\partial y^2} = \left(\frac{y^2 - \sigma^2}{\sigma^4}\right) g(x, y; \sigma) \quad \text{--- (Equation 5)}$$

$$g_{xy}(x, y; \sigma) = \frac{\partial^2 g}{\partial x \partial y} = \left(\frac{x \cdot y}{\sigma^4}\right) g(x, y; \sigma) \quad \text{--- (Equation 6)}$$

---

### 3.3 Determinant of Hessian (DoH) and Line Annihilation Theorem

The Determinant of the Hessian (DoH) equals the product of its eigenvalues $\lambda_1, \lambda_2$ (the principal curvatures $\kappa_1, \kappa_2$):

$$\det(H) = \lambda_1 \lambda_2 = I_{xx} I_{yy} - I_{xy}^2 \quad \text{--- (Equation 7)}$$

#### The 1D Line Annihilation Property:
- Along any 1D printed edge or crease, intensity variation occurs in one direction only (say $x$).
- Therefore, $\lambda_1 \gg 0$ while $\lambda_2 \approx 0$.
- The determinant evaluates to:
  $$\det(H) = \lambda_1 \cdot 0 \equiv 0$$
- **Printed target lines, ring borders, and paper wrinkles are completely annihilated.**

#### The 2D Puncture Property:
- At a 2D bullet puncture, intensity increases radially in both orthogonal directions.
- Both eigenvalues are strictly positive: $\lambda_1 > 0$ and $\lambda_2 > 0$.
- The determinant produces an isolated positive spike:
  $$\det(H) = \lambda_1 \lambda_2 \gg 0$$

#### Bowl Constraint (Local Minimum Isolation):
To reject saddle points ($\det(H) < 0$) and light ridges, Method C enforces the trace constraint ($\text{tr}(H) > 0$):

$$\text{DoH}(x, y; \sigma) = \begin{cases} \sigma^4 \cdot \det(H(x, y; \sigma)) & \text{if } \det(H) > 0 \text{ and } (I_{xx} + I_{yy}) > 0 \\ 0 & \text{otherwise} \end{cases} \quad \text{--- (Equation 8)}$$

Here, $\sigma^4$ is Lindeberg's scale-space normalization factor for second-order differential operators ($\gamma = 2$).

---

### 3.4 Multi-Scale Scale-Space Selection
Because bullet hole diameters vary with caliber and distance, Method C computes a multi-scale response over an ensemble of standard deviations:

$$\sigma \in \{1.5, 2.5, 3.5\} \text{ pixels}$$

The scale-space maximum response is:

$$\text{DoH}_{\text{max}}(x, y) = \max_{\sigma \in \{1.5, 2.5, 3.5\}} \text{DoH}(x, y; \sigma) \quad \text{--- (Equation 9)}$$

---

### 3.5 Differential Curvature (Birth-of-Puncture Detection)
To eliminate pre-existing target graphics, Method C subtracts the baseline curvature field from the live fire curvature field:

$$\Delta \text{DoH}(x, y) = \max\left(0, \; \text{DoH}_{\text{curr}}(x, y) - \text{DoH}_{\text{base}}(x, y)\right) \quad \text{--- (Equation 10)}$$

The baseline map $\text{DoH}_{\text{base}}(x, y)$ is computed once during session calibration and cached in memory.

The normalized differential curvature field is:

$$\Delta \text{DoH}_{\text{norm}}(x, y) = \frac{\Delta \text{DoH}(x, y)}{\max_{u, v} \Delta \text{DoH}(u, v) + \epsilon} \quad \text{--- (Equation 11)}$$

The initial binary puncture candidate mask is:

$$\text{Mask}_{\text{DoH}}(x, y) = \begin{cases} 255 & \text{if } \Delta \text{DoH}_{\text{norm}}(x, y) \ge \tau_{\text{hessian}} \quad (\tau_{\text{hessian}} = 0.05) \\ 0 & \text{otherwise} \end{cases} \quad \text{--- (Equation 12)}$$

---

## 4. Continuous Perspective Scale Field via Analytic Jacobian

Targets placed at oblique camera angles undergo perspective foreshortening. A bullet hole at the top of an angled target covers fewer camera pixels than the same bullet hole at the bottom.

Method C computes a **continuous 2D perspective scale field** $S(x, y) = \text{mm\_per\_pixel}(x, y)$ across every camera pixel using the analytic Jacobian of the inverse homography $H^{-1}$.

```
Camera Frame (x, y) ───────── H^-1 ─────────> Target Plane (u, v) in mm
```

### 4.1 Inverse Projective Mapping
Let $H^{-1}$ be the $3 \times 3$ inverse homography matrix mapping camera coordinates $(x, y)$ to target millimeters $(u, v)$:

$$\begin{bmatrix} \tilde{u} \\ \tilde{v} \\ W \end{bmatrix} = \begin{bmatrix} h_{11} & h_{12} & h_{13} \\ h_{21} & h_{22} & h_{23} \\ h_{31} & h_{32} & h_{33} \end{bmatrix} \begin{bmatrix} x \\ y \\ 1 \end{bmatrix} \quad \text{--- (Equation 13)}$$

The un-normalized coordinates are:

$$\tilde{u} = h_{11}x + h_{12}y + h_{13}, \quad \tilde{v} = h_{21}x + h_{22}y + h_{23}, \quad W = h_{31}x + h_{32}y + h_{33}$$

The physical millimeter coordinates are:

$$u(x, y) = \frac{\tilde{u}}{W}, \quad v(x, y) = \frac{\tilde{v}}{W} \quad \text{--- (Equation 14)}$$

---

### 4.2 Analytic Jacobian Formulation
The local Jacobian matrix $J(x, y)$ describes the coordinate scaling gradient:

$$J(x, y) = \begin{bmatrix} \frac{\partial u}{\partial x} & \frac{\partial u}{\partial y} \\ \frac{\partial v}{\partial x} & \frac{\partial v}{\partial y} \end{bmatrix} \quad \text{--- (Equation 15)}$$

Using the quotient rule:

$$\frac{\partial u}{\partial x} = \frac{h_{11} W - \tilde{u} h_{31}}{W^2}, \quad \frac{\partial u}{\partial y} = \frac{h_{12} W - \tilde{u} h_{32}}{W^2} \quad \text{--- (Equation 16)}$$

$$\frac{\partial v}{\partial x} = \frac{h_{21} W - \tilde{v} h_{31}}{W^2}, \quad \frac{\partial v}{\partial y} = \frac{h_{22} W - \tilde{v} h_{32}}{W^2} \quad \text{--- (Equation 17)}$$

The local differential area scaling factor is the determinant of the Jacobian:

$$\det(J(x, y)) = \left| \frac{\partial u}{\partial x} \frac{\partial v}{\partial y} - \frac{\partial u}{\partial y} \frac{\partial v}{\partial x} \right| \quad \text{--- (Equation 18)}$$

The local isotropic physical scale $S(x, y)$ in millimeters per pixel is:

$$S(x, y) = \sqrt{\det(J(x, y))} \cdot \text{ref\_mm\_per\_pixel} \quad \text{--- (Equation 19)}$$

---

## 5. Perspective-Aware Connected Components Gating

Method C uses the continuous scale field $S(x, y)$ to filter candidate components without information loss.

1. Label all 8-connected components in $\text{Mask}_{\text{DoH}}$ using `cv2.connectedComponentsWithStats`.
2. For each component $i$ with pixel area $A_i$ and centroid $(c_x, c_y)$:
   - Sample the exact local physical scale:
     $$s_i = S(c_x, c_y) \quad [\text{mm/pixel}]$$
   - Calculate the equivalent physical diameter:
     $$d_{\text{equiv}, i} = 2 \sqrt{\frac{A_i}{\pi}} \cdot s_i \quad [\text{mm}] \quad \text{--- (Equation 20)}$$
3. Compute dynamic area acceptance thresholds for nominal caliber set $\mathcal{C} = \{5.56, 7.62, 9.0\}$ mm:
   - Minimum physical radius in pixels:
     $$R_{\text{min, px}} = \frac{\min(\mathcal{C}) / 2}{s_i}$$
   - Nominal minimum area:
     $$A_{\text{nom, min}} = \pi R_{\text{min, px}}^2$$
   - Component area bounds:
     $$A_{\text{lower}} = \max\left(4.0, \; 0.10 \cdot A_{\text{nom, min}}\right) \quad \text{--- (Equation 21)}$$
     $$A_{\text{upper}} = 5.0 \cdot \left(\pi \left(\frac{\max(\mathcal{C}) / 2}{s_i}\right)^2\right) \quad \text{--- (Equation 22)}$$
4. **Acceptance Rule**: If $A_{\text{lower}} \le A_i \le A_{\text{upper}}$, retain component $i$ and assign the best-fit caliber:
   $$c^* = \arg\min_{c \in \mathcal{C}} |d_{\text{equiv}, i} - c| \quad \text{--- (Equation 23)}$$

---

## 6. Sub-Pixel Geometry and Localization Suite

Method C extracts hole coordinates at sub-pixel accuracy using four specialized algorithms:

```
                          Candidate Contour
                                  │
          ┌───────────────────────┼───────────────────────┐
          ▼                       ▼                       ▼
   Caliber Circle Fit      Direct Ellipse Fit      Inscribed Core (EDT)
   (Gradient Descent)     (Fitzgibbon Least Sq)   (Distance Transform)
          │                       │                       │
          └───────────────────────┼───────────────────────┘
                                  ▼
                     Sub-Pixel Centroid Ensemble
```

### 6.1 Caliber-Constrained Circle Fitting (Gradient Descent)
Fits a circle of known physical caliber radius $R_{\text{cal, px}} = \frac{c^* / 2}{s_i}$ to the $N$ contour boundary points $p_k = (x_k, y_k)$:

$$E(c_x, c_y) = \frac{1}{N} \sum_{k=1}^N \left( \|p_k - \mathbf{c}\|_2 - R_{\text{cal, px}} \right)^2 \quad \text{--- (Equation 24)}$$

The gradient with respect to centroid $\mathbf{c} = [c_x, c_y]^T$ is:

$$\nabla_{\mathbf{c}} E = -\frac{2}{N} \sum_{k=1}^N \left(1 - \frac{R_{\text{cal, px}}}{\|p_k - \mathbf{c}\|_2}\right) (p_k - \mathbf{c}) \quad \text{--- (Equation 25)}$$

The centroid updates over 30 iterations with learning rate $\alpha = 0.20$:

$$\mathbf{c}^{(t+1)} = \mathbf{c}^{(t)} - \alpha \nabla_{\mathbf{c}} E \quad \text{--- (Equation 26)}$$

---

### 6.2 Direct Least Squares Ellipse Fitting (Fitzgibbon)
When bullets enter the target obliquely, impacts form ellipses. Method C fits the conic equation:

$$a x^2 + b xy + c y^2 + d x + e y + f = 0 \quad \text{--- (Equation 27)}$$

Subject to the ellipse constraint:

$$4ac - b^2 = 1 \quad \text{--- (Equation 28)}$$

The solution is computed by solving the generalized eigensystem:

$$D^T D \mathbf{u} = \lambda C \mathbf{u} \quad \text{--- (Equation 29)}$$

Where $D$ is the design matrix of contour coordinates and $C$ is the $6 \times 6$ constraint matrix.

---

### 6.3 Euclidean Distance Transform (EDT) Inscribed Core Center
Paper tears around a bullet hole create irregular fringes. Method C isolates the true puncture core using the Euclidean Distance Transform:

$$\text{EDT}(x, y) = \min_{(u, v) \in \partial \Omega} \sqrt{(x - u)^2 + (y - v)^2} \quad \text{--- (Equation 30)}$$

The puncture center $\mathbf{c}_{\text{EDT}}$ is the point of maximum interior clearance:

$$\mathbf{c}_{\text{EDT}} = \arg\max_{(x, y) \in \Omega} \text{EDT}(x, y) \quad \text{--- (Equation 31)}$$

---

### 6.4 360-Degree Radial Enclosure Gating
To verify that an accepted candidate is a true puncture and not a linear shadow or print artifact:
1. Divide the circle around centroid $\mathbf{c}$ at radius $r = 1.6 \cdot R_{\text{cal, px}}$ into 8 angular sectors:
   $$\theta_m = \frac{2\pi m}{8}, \quad m \in \{0, 1, \dots, 7\} \quad \text{--- (Equation 32)}$$
2. Sample local pixel intensities $I_m$ at coordinates:
   $$x_m = c_x + r \cos(\theta_m), \quad y_m = c_y + r \sin(\theta_m)$$
3. Count valid sectors where local contrast exceeds threshold:
   $$|I_m - I_{\text{core}}| \ge 8.0 \quad \text{grayscale units}$$
4. Calculate radial enclosure score:
   $$E_{\text{radial}} = \frac{N_{\text{valid}}}{8} \quad \text{--- (Equation 33)}$$
5. Reject candidates with $E_{\text{radial}} < 0.625$. True punctures exhibit high contrast in almost all radial sectors ($E_{\text{radial}} \ge 0.75$).

---

### 6.5 Gradient Balance Ratio (GBR)
Evaluates 2D radial symmetry against 1D directional edges:

$$\text{GBR} = \frac{\min\left(\sum_{(x, y) \in \Omega} |\nabla_x I|, \; \sum_{(x, y) \in \Omega} |\nabla_y I|\right)}{\max\left(\sum_{(x, y) \in \Omega} |\nabla_x I|, \; \sum_{(x, y) \in \Omega} |\nabla_y I|\right) + \epsilon} \quad \text{--- (Equation 34)}$$

- For 2D circular bullet punctures: $\text{GBR} \approx 0.85\text{--}1.0$.
- For 1D shifted printed lines: $\text{GBR} \le 0.25$.

---

## 7. Performance and Hardware Acceleration

Method C provides dual-execution paths:

| Execution Engine | Technology | Kernel Method | Typical Latency |
| :--- | :--- | :--- | :--- |
| **GPU Acceleration** | PyTorch CUDA | `torch.nn.functional.conv2d` with stacked 2D analytic Gaussian kernels | **8 to 14 ms** |
| **CPU SIMD** | OpenCV AVX2 | Vectorized 2D Sobel derivatives on Gaussian-smoothed tiles | **24 to 38 ms** |

If CUDA is available, `compute_hessian_blob_map` automatically dispatches tensor convolutions to the GPU. If CUDA is not available, the function falls back to CPU SIMD instructions without code changes.
