# System Description

## 1. System Purpose

The **Target Alignment, Registration & Impact Scoring (TARIS)** platform is an automated ballistic analysis system. The system uses computer vision to detect, localize, and score bullet impacts on paper shooting targets in real time.

TARIS replaces manual target grading with optical sensors. The system converts raw digital camera coordinates into physical millimeter measurements, determines official scoring values, and broadcasts live results to networked displays.

---

## 2. Core Capabilities

1. **Sub-Millimeter Impact Localization**: The system combines four centroid algorithms to calculate bullet hole centers with sub-pixel and sub-millimeter precision.
2. **Approach B (Detect-then-Transform)**: The vision engine detects bullet holes directly in the raw camera frame before coordinate transformation. This prevents image resampling blur and preserves edge sharpness.
3. **Automatic Perspective and Scale Calibration**: The system uses printed AprilTag fiducial markers (or automatic paper boundary detection) to compute a 2D planar homography matrix ($H$).
4. **Vibration and Motion Compensation**: The system aligns each post-shot frame against the baseline frame using ORB feature matching, RANSAC outlier rejection, and sub-pixel Enhanced Correlation Coefficient (ECC) registration.
5. **Method C Differential Curvature Detection**: The system computes the scale-space Determinant of Hessian (DoH) curvature field to isolate 2D bullet puncture bowls while mathematically zeroing out 1D printed lines and paper creases.
6. **Continuous Perspective Scale Field**: The vision engine computes an analytic Jacobian scale field $S(x, y)$ in mm/pixel to gate puncture candidates without perspective loss.
7. **ISSF and Combat Scoring**: The scoring engine evaluates circular bullseye rings (ISSF decimal and integer rules) and complex polygonal combat zones (Figure 11 military targets).
8. **Tangential Line-Break Verification**: The system evaluates if the physical bullet radius breaks a scoring boundary line and flags uncertain shots for instructor review.
9. **Real-Time Telemetry**: The platform streams shot coordinates, scores, Mean Point of Impact (MPI), and extreme spread to web and mobile clients using WebSockets.

---

## 3. High-Level System Architecture

The following diagram shows the primary components of the TARIS platform and their data flows:

```mermaid
flowchart TD
    subgraph Hardware["Range Hardware Layer"]
        CAM["Optical Sensor / Camera<br/>(USB DirectShow / RTSP IP / V4L2)"]
        TGT["Physical Target Sheet<br/>(Paper + AprilTags)"]
        CAM -.->|Captures Image Feed| TGT
    end

    subgraph BackendLayer["Backend Application Layer (FastAPI)"]
        API["REST API & WebSocket Handlers<br/>(backend/app/main.py)"]
        CAM_SVC["Camera Service<br/>(backend/src/calibration/camera_service.py)"]
        APRIL["AprilTag Provider<br/>(backend/src/calibration/apriltag_service.py)"]
        CV_ENG["CV Engine & Registration<br/>(backend/src/localization/cv_engine.py)"]
        COORD["Coordinate Transformer<br/>(backend/src/transformation/coordinate_transformer.py)"]
        SCORE["Zone Scoring Engine<br/>(backend/src/scoring/zone_scoring.py)"]
        WS_MGR["WebSocket Manager<br/>(backend/src/visualization/ws_manager.py)"]

        CAM -->|Raw Video Frames| CAM_SVC
        CAM_SVC --> APRIL
        CAM_SVC --> CV_ENG
        CV_ENG --> COORD
        COORD --> SCORE
        SCORE --> API
        API --> WS_MGR
    end

    subgraph DataLayer["Storage Layer"]
        PG["PostgreSQL 16 (Primary)<br/>Host Port 5434"]
        SQLITE["SQLite (Automatic Fallback)<br/>backend/data/target_analysis.db"]
        FS["File System Storage<br/>uploads/ & backend/debug/"]
        API --> PG
        API -.->|Fallback| SQLITE
        API --> FS
    end

    subgraph ClientLayer["User Presentation Layer"]
        WEB["Next.js Web Dashboard<br/>(React 19 / Canvas / Zustand)"]
        MOB["Android Mobile Application<br/>(Jetpack Compose / Kotlin)"]
        WS_MGR -->|WebSocket Events| WEB
        WS_MGR -->|WebSocket Events| MOB
        API <-->|REST Endpoints| WEB
        API <-->|REST Endpoints| MOB
    end
```

---

## 4. Software Technology Stack

| Component | Technology | Version | Purpose |
| :--- | :--- | :--- | :--- |
| **Backend Framework** | [FastAPI](../../backend/app/main.py) | 0.110+ | Asynchronous REST API and WebSocket server. |
| **ASGI Server** | Uvicorn | 0.28+ | High-performance asynchronous HTTP server. |
| **Primary Database** | PostgreSQL | 16.0 | Relational database for multi-user and historical data. |
| **Fallback Database** | SQLite (`aiosqlite`) | 3.x | Zero-configuration single-user fallback database. |
| **ORM** | [SQLAlchemy](../../backend/app/core/database.py) | 2.0+ | Asynchronous database object-relational mapping. |
| **Computer Vision** | OpenCV (`cv2`) | 4.9+ | Image processing, feature matching, and homography. |
| **Numerical Processing**| NumPy | 1.26+ | Fast matrix math and coordinate transformations. |
| **Fiducial Tracking** | Pupil-AprilTags / DLL | 1.0.4 | Sub-pixel fiducial marker identification. |
| **Web Frontend** | Next.js / React | 16 / 19 | Interactive operator dashboard and live canvas. |
| **State Management** | [Zustand](../../frontend/src/store/useStore.ts) | 4.5+ | Client-side reactive session state store. |
| **Mobile Client** | Android (Kotlin / Jetpack Compose) | SDK 34 | Handheld monitor for lane shooters and range officers. |
| **Containerization** | Docker / Docker Compose | 24+ | Container runtime for the PostgreSQL database service. |

---

## 5. Supported Target Profiles

The system loads target geometries from JSON configuration files in [`backend/configs/targets/`](../../backend/configs/targets):

1. **ISSF 10m Air Rifle Target** (`issf_10m_air_rifle.json`):
   - Sheet Size: 170 mm x 170 mm.
   - Geometry: Concentric circles (rings 1 through 10).
   - Scoring Rule: Inward scoring with 4.5 mm caliber standard.
2. **Figure 11 Combat Target** (`figure_eleven.json`):
   - Sheet Size: 210 mm x 297 mm (Standard A4) or custom military dimensions.
   - Geometry: Human silhouette with head, chest, torso, and outer scoring zones.
   - Scoring Rule: Inward tangential caliber scoring across polygonal regions.
3. **Figure 11 with Corner AprilTags** (`fig11_47mm_tag.json` / `50mm_tags_cutout.json`):
   - Sheet Size: 210 mm x 297 mm.
   - Fiducials: 47 mm or 50 mm AprilTags placed at the four corners.
   - Scoring Rule: Full polygonal military grading with automatic scale recovery.

---

## 6. User Roles and Operational Modes

The platform supports four user roles with distinct access rights:

| Role | Operational Scope | Permitted Actions |
| :--- | :--- | :--- |
| **Shooter** | Personal lane monitoring | Views personal target plot, shot table, grouping dispersion, and audio callouts. |
| **Instructor** | Session and squad command | Creates sessions, assigns shooters to lanes, manages rosters, and overrides scores. |
| **Technician** | Hardware and optical calibration | Configures camera mapping, runs homography calibration, inspects registration debug output. |
| **Developer / Admin** | Platform maintenance | Audits database records, manages user accounts, updates target geometry profiles. |
