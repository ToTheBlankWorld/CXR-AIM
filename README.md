<div align="center">

# 🎯 TARIS

**Target Alignment, Registration & Impact Scoring**

*Sub-millimetre impact localization and real-time ballistic scoring for precision ranges.*

[![Python](https://img.shields.io/badge/Python-3.12%2B-blue.svg?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.110%2B-009688.svg?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![Next.js](https://img.shields.io/badge/Next.js-16%20(React%2019)-black.svg?logo=next.js&logoColor=white)](https://nextjs.org/)
[![OpenCV](https://img.shields.io/badge/OpenCV-4.9%2B-5C3EE8.svg?logo=opencv&logoColor=white)](https://opencv.org/)

[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16%20(Port%205434)-4169E1.svg?logo=postgresql&logoColor=white)](https://www.postgresql.org/)
[![React Native](https://img.shields.io/badge/React%20Native-Range%20Console-61DAFB.svg?logo=react&logoColor=white)](https://reactnative.dev/)
[![Kotlin](https://img.shields.io/badge/Kotlin-Jetpack%20Compose-7F52FF.svg?logo=kotlin&logoColor=white)](https://kotlinlang.org/)
[![Docs](https://img.shields.io/badge/Standards-ASD--STE100%20(80%25)-F59E0B.svg)](docs/final_documentation/00_INDEX.md)

**Precision optics · Sub-pixel localization · Explainable scoring · Live telemetry**

</div>

> **TARIS** is an industrial-grade, computer-vision-powered target analysis and ballistic scoring platform. It inspects, aligns, and grades projectile impacts on physical paper targets, translates camera coordinates into millimetre-accurate positions, evaluates official ISSF and polygonal combat scores, and streams the result to web and mobile operators in real time.

> [!TIP]
> **First run?** Jump to [Quick Start](#-quick-start), launch the platform, then open the dashboard at `http://localhost:3000`.

---

## 🔎 At a Glance

| Pillar | What TARIS delivers |
| :--- | :--- |
| 🎯 **Measurement** | Homography-based registration, sub-pixel centroid fusion, and millimetre-space scoring |
| 🧠 **Perception** | Method C Hessian-curvature detection with motion and concussion compensation |
| ⚡ **Realtime** | Per-shot evaluation in under 50 ms, broadcast over session WebSockets |
| 🖥 **Operations** | Role-aware web console for shooters, instructors, technicians, and administrators |
| 📱 **Mobility** | React Native and Kotlin clients for live session monitoring and lane control |
| 🗄 **Persistence** | PostgreSQL for multi-user ranges, with automatic SQLite fallback |

---

## 📑 Table of Contents

**Product**
- [✨ What's New](#-whats-new)
- [🌟 Key Features](#-key-features)
- [🎨 Interface & Design System](#-interface--design-system)

**Engineering**
- [🏗 System Architecture](#-system-architecture)
- [🔄 Session Lifecycle](#-session-lifecycle)
- [🧠 Computer Vision Pipeline](#-modern-computer-vision-pipeline-12-stage-decoupled-engine)
- [🗄 Dual-Database Architecture](#-dual-database-architecture)
- [🎯 Target Profiles](#-target-profiles)

**Operations**
- [🚀 Quick Start](#-quick-start)
- [📷 Camera & Hardware](#-camera--hardware-specifications)
- [🧪 Testing & Quality](#-testing--quality-verification)
- [📂 Repository Structure](#-repository-structure)
- [📚 Documentation Suite](#-complete-documentation-suite-asd-ste100)
- [📄 License & Attribution](#-license--attribution)

---

## ✨ What's New

| Area | Update |
| :--- | :--- |
| 🪟 **Themed dialogs** | Every native `confirm`, `alert`, and `prompt` in the web console now uses one TARIS dialog host — awaitable, queued, tone-aware, keyboard accessible, and LIGHT/DARK aware. |
| 🎨 **Theme parity** | LIGHT, DARK, and SYSTEM share a single token layer. The preference persists across sessions, and SYSTEM follows OS changes live. |
| 📱 **Live-session mobile console** | Shot updates arrive reliably over the session WebSocket, markers redraw in warped target space, and the refreshed-photo swap is guarded. |
| 🧭 **Role-aware shell** | One hotbar adapts the console for Shooters, Instructors, Technicians, and Administrators without duplicate pages. |
| 🔐 **Account administration** | Administrators can approve, reject, delete, reset passwords, and pair devices from a single panel. |

---

## 🌟 Key Features

### 🎯 Vision & Scoring

| Capability | Detail |
| :--- | :--- |
| **Approach B** | Detects bullet-hole contours in native sensor space *before* applying the projective homography $H$ — preserving sub-pixel edge sharpness and avoiding interpolation blur. |
| **Sub-pixel localization** | Fuses four independent centroid estimators: Spatial Moments, Direct Ellipse Fitting, Caliber-Constrained Circle Fitting, and Intensity-Weighted Mass. |
| **Fiducial calibration** | Extracts AprilTag corner markers (IDs 0–3) to solve $H$, with automatic fallback to adaptive paper-contour detection when tags are obscured. |
| **Motion compensation** | Registers post-shot frames against the pristine baseline using ORB matching, RANSAC outlier filtering, and sub-pixel ECC alignment. |
| **Method C** | Evaluates the differential Determinant of Hessian curvature field to isolate 2D puncture bowls while annihilating 1D printed lines and paper creases. |
| **Ballistic scoring** | Grades circular ISSF targets (decimal and integer) and Figure 11 polygonal combat zones with tangential caliber line-breaking rules. |
| **Registration modes** | Tag Homography and Force SIFT Homography are selectable live from the console header. |

### 🖥 Platform & Interface

| Capability | Detail |
| :--- | :--- |
| **Role surfaces** | Purpose-built layouts for shooters, instructors, technicians, and administrators. |
| **Unified dialogs** | One themed modal system replaces OS dialogs, with danger / warning / success / info tones and inline-validated prompts. |
| **Theme system** | DARK, LIGHT, and SYSTEM modes with persistence and live OS tracking. |
| **Live telemetry** | Shot coordinates, MPI, and extreme spread stream to web and mobile clients. |
| **Resilient sync** | Mobile treats REST as the source of truth and WebSocket frames as change signals, so missed frames never leave the list stale. |
| **Zero-friction storage** | PostgreSQL for concurrency; SQLite fallback when Docker is unavailable. |

---

## 🏗 System Architecture

```mermaid
flowchart TD
    subgraph Hardware["🔭 Optical & Target Layer"]
        CAM["Live Video Sensor<br/>(USB DirectShow / RTSP IP)"]
        TARGET["Physical Paper Target<br/>(AprilTags or Paper Quad)"]
        CAM -.->|Optical Capture| TARGET
    end

    subgraph Backend["⚡ TARIS Core Backend (FastAPI :8000)"]
        CS["Camera Service<br/>(Buffer Flush & Snapshot)"]
        AP["AprilTag / SIFT Provider<br/>(Homography H)"]
        CV["Method C Engine<br/>(Hessian Curvature + Scale Field)"]
        LOC["Sub-Pixel Localizer<br/>(Moments + Ellipse + Caliber)"]
        TRANS["Coordinate Transformer<br/>(Raw px → Target mm)"]
        SCORE["Zone Scoring Engine<br/>(ISSF & Figure 11)"]
        WS["WebSocket Manager<br/>(/ws/session/{id})"]

        CAM --> CS
        CS --> AP
        CS --> CV
        CV --> LOC
        LOC --> TRANS
        TRANS --> SCORE
        SCORE --> WS
    end

    subgraph Storage["🗄 Persistence Layer"]
        PG[("PostgreSQL 16 (Docker :5434)<br/>Primary Multi-User Storage")]
        SQLITE[("SQLite (target_analysis.db)<br/>Auto-Fallback")]
        FS[("File Storage<br/>uploads/ & debug/alignment/")]

        Backend --> PG
        Backend -.->|Fallback| SQLITE
        Backend --> FS
    end

    subgraph Clients["🖥 Presentation Layer"]
        WEB["Next.js 16 Dashboard (:3000)<br/>React 19 / Canvas / Zustand"]
        MOB["TARIS Mobile Clients<br/>React Native / Kotlin Compose"]

        WS -->|Telemetry| WEB
        WS -->|Telemetry| MOB
        Backend <-->|REST /api/v1| WEB
        Backend <-->|REST /api/v1| MOB
    end
```

### 🧰 Platform Matrix

| Service | Port | Stack | Responsibility |
| :--- | :---: | :--- | :--- |
| **Backend API** | `8000` | FastAPI · SQLAlchemy · OpenCV | Capture, registration, localization, scoring, telemetry |
| **Web console** | `3000` | Next.js 16 · React 19 · Zustand | Live target canvas, session control, administration |
| **Database** | `5434` | PostgreSQL 16 (Docker) | Durable multi-user persistence |
| **Mobile client** | LAN | React Native · Kotlin | Live session monitoring, lane actions, diagnostics |

---

## 🔄 Session Lifecycle

```mermaid
sequenceDiagram
    autonumber
    participant T as 🔧 Technician
    participant W as 🖥 Web Console
    participant B as ⚡ FastAPI Backend
    participant C as 📷 Camera
    participant M as 📱 Mobile Console

    T->>W: Register target baseline
    W->>B: POST /api/v1/camera/before_fire
    B->>C: Capture pristine frame
    C-->>B: Frame + fiducials
    Note over B: Solve H and cache BaselineSession

    T->>W: Trigger shot
    W->>B: POST /api/v1/camera/trigger
    B->>C: Capture post-shot frame
    B->>B: Align → detect → localize → score
    B-->>W: Shot record + scorecard
    B-->>M: WebSocket notification
    M->>B: REST resync (session, shots, stats)
```

---

## 🚀 Quick Start

TARIS ships with a single-command launcher that prepares the virtual environment, verifies Docker, installs dependencies, generates the local LAN configuration, and starts every service.

### ✅ Prerequisites

| Requirement | Notes |
| :--- | :--- |
| [**Python 3.12+**](https://www.python.org/downloads/) | Backend and computer-vision engines |
| [**Node.js 18+ (npm)**](https://nodejs.org/) | Next.js dashboard and React Native tooling |
| [**Docker Desktop**](https://www.docker.com/products/docker-desktop/) | Recommended for PostgreSQL persistence |

### 🧭 Launch Sequence

1. **Clone the repository**

   ```bash
   git clone https://github.com/Joel-GJA/TARIS.git
   cd TARIS
   ```

2. **Start the platform**

   Double-click [**`START_TARIS.bat`**](START_TARIS.bat), or run:

   ```powershell
   python start_platform.py
   ```

3. **Watch the automated startup**

   | Step | Action |
   | :---: | :--- |
   | 🐳 | Starts Docker and boots `taris-postgres` on port `5434` |
   | 🐍 | Creates `tarisVenv` and installs `requirements.txt` |
   | 📦 | Runs `npm install` inside `frontend/` |
   | 🌐 | Detects the LAN IP and writes `frontend/.env` for mobile pairing |
   | ⚡ | Starts FastAPI on **`http://localhost:8000`** |
   | 🖥 | Starts Next.js on **`http://localhost:3000`** |

4. **Open the dashboard**

   Browse to [**`http://localhost:3000`**](http://localhost:3000).

> [!NOTE]
> **Mobile testing:** use `10.0.2.2:8000` from the Android emulator, or the workstation's LAN IP from a physical device.

---

## 🎨 Interface & Design System

TARIS uses one visual language across web and mobile.

### 🧭 Role Surfaces

| Role | Primary surface | Capabilities |
| :--- | :--- | :--- |
| 🎯 **Shooter** | Live target, shots, metrics | Personal plots, score breakdown, audio callouts |
| 🧑‍🏫 **Instructor** | Session workspace, review queue | Start/stop sessions, override scores, approve shots |
| 🔧 **Technician** | Camera and target tools | Registration mode, calibration, target management |
| 🛡 **Administrator** | Admin panel | Users, approvals, passwords, devices, logs |

### 🪟 Dialog System

The web console no longer calls browser-native dialogs. A single `DialogHost` mounted in the root layout exposes:

| API | Purpose |
| :--- | :--- |
| `confirmDialog` | Destructive or reversible confirmations with a danger/warning tone |
| `alertDialog` | Success, info, warning, and error notices |
| `promptDialog` | Labelled input with password masking, defaults, and inline validation |

Requests are **queued**, so overlapping actions never stack modals. Radix supplies the focus trap, Escape handling, and ARIA wiring. All colour comes from the TARIS token layer, and destructive dialogs focus **Cancel** by default.

### 🎨 Theme Modes

| Mode | Behaviour |
| :--- | :--- |
| 🌙 **DARK** | Default TARIS range palette |
| ☀️ **LIGHT** | High-contrast daylight palette |
| 🖥 **SYSTEM** | Follows the OS preference live |

The selection is stored under `taris-theme` and applied before first paint, so login, signup, and dashboard routes never flash the wrong palette.

### 🔊 Feedback Layers

- **Audio**: capture, success, neutral, and error cues for range operators.
- **Visual**: toast stack for background events, dialogs for decisions.
- **Tactile**: mobile haptics on capture and session transitions.

---

## 🧠 Modern Computer Vision Pipeline (12-Stage Decoupled Engine)

TARIS runs a decoupled, two-tier Directed Acyclic Graph implemented in [`backend/modules/pipeline_engine.py`](backend/modules/pipeline_engine.py).

```mermaid
flowchart TD
    subgraph TierA["Tier A · One-Time Baseline Calibration (~120 ms)"]
        S1A["1a. Pristine Baseline Ingestion"] --> S2["2. AprilTag / Tagless SIFT Registration"]
        S2 --> S4["4. Blueprint Silhouette & 2-Stage Domain Split"]
        S2 --> S6A["6a. Analytic Jacobian Scale Field S(x,y) & DoH Base"]
        S4 --> S9["9. TBAS Vector Blueprint Model Alignment"]
        S6A --> S9
        S9 --> BS[("Cached BaselineSession")]
    end

    subgraph TierB["Tier B · Real-Time Per-Shot Evaluation (< 50 ms)"]
        S1B["1b. Post-Fire Capture"] --> S3["3. Subpixel Vibration Alignment (ORB + ECC)"]
        BS -.-> S3
        S3 --> S5["5. Method C Scale-Space Hessian Differential Curvature"]
        BS -.-> S5
        S5 --> S7["7. Perspective Scale Gating (Zero-Loss)"]
        BS -.-> S7
        S7 --> S8["8. Multi-Caliber Candidate Extraction (EDT + Circle Fit)"]
        BS -.-> S8
        S8 --> S10["10. Strict Target Silhouette Filtering (+3 mm)"]
        BS -.-> S10
        S10 --> S11["11. Batched YOLOv8s AI Patch Verification"]
        S11 --> S12["12. Official Scorecard & Extreme Spread Metrics"]
    end
```

---

## 📚 Complete Documentation Suite (ASD-STE100)

The final documentation lives in [**`docs/final_documentation/`**](docs/final_documentation/00_INDEX.md). All documents target **ASD-STE100 (Simplified Technical English)** at roughly 80% compliance.

| Document | Audience | Description |
| :--- | :--- | :--- |
| [**00_INDEX.md**](docs/final_documentation/00_INDEX.md) | All | Master index, navigation, and approved vocabulary |
| [**01_SYSTEM_DESCRIPTION.md**](docs/final_documentation/01_SYSTEM_DESCRIPTION.md) | All | Purpose, capabilities, architecture, and stack |
| [**02_USER_OPERATING_MANUAL.md**](docs/final_documentation/02_USER_OPERATING_MANUAL.md) | Operators | Shooter, instructor, and technician workflows |
| [**03_HARDWARE_AND_CAMERA_GUIDE.md**](docs/final_documentation/03_HARDWARE_AND_CAMERA_GUIDE.md) | Technicians | Mounting, geometry, AprilTags, lens distortion |
| [**04_SOFTWARE_ARCHITECTURE_REFERENCE.md**](docs/final_documentation/04_SOFTWARE_ARCHITECTURE_REFERENCE.md) | Developers | Full-stack architecture across all clients |
| [**05_COMPUTER_VISION_PIPELINE_REFERENCE.md**](docs/final_documentation/05_COMPUTER_VISION_PIPELINE_REFERENCE.md) | CV engineers | Method C mathematics and localization theory |
| [**06_API_AND_WEBSOCKET_SPECIFICATION.md**](docs/final_documentation/06_API_AND_WEBSOCKET_SPECIFICATION.md) | Integrators | REST routes, schemas, and realtime protocol |
| [**07_DATABASE_AND_STORAGE_SPECIFICATION.md**](docs/final_documentation/07_DATABASE_AND_STORAGE_SPECIFICATION.md) | Developers / DBA | Models, ER diagram, and storage layout |
| [**08_TARGET_CONFIGURATION_MANUAL.md**](docs/final_documentation/08_TARGET_CONFIGURATION_MANUAL.md) | Technicians | JSON schema, geometry, and custom targets |
| [**09_DEPLOYMENT_AND_MAINTENANCE_RUNBOOK.md**](docs/final_documentation/09_DEPLOYMENT_AND_MAINTENANCE_RUNBOOK.md) | DevOps | Setup, launch scripts, and Docker |
| [**10_TESTING_AND_VERIFICATION_GUIDE.md**](docs/final_documentation/10_TESTING_AND_VERIFICATION_GUIDE.md) | QA | Unit tests, benchmark, and acceptance criteria |
| [**11_TROUBLESHOOTING_AND_MAINTENANCE.md**](docs/final_documentation/11_TROUBLESHOOTING_AND_MAINTENANCE.md) | All | Fault isolation and corrective actions |
| [**12_MODERN_BACKEND_PIPELINE.md**](docs/final_documentation/12_MODERN_BACKEND_PIPELINE.md) ([PDF](docs/final_documentation/12_MODERN_BACKEND_PIPELINE.pdf)) | CV engineers | Unified Tier A / Tier B pipeline reference |

---

## 📷 Camera & Hardware Specifications

| Parameter | Specification |
| :--- | :--- |
| **Sensor** | USB 3.0 UVC webcam or RTSP/ONVIF camera, perpendicular to the target |
| **Resolution** | 1080p minimum · 4K UHD (3840×2160) recommended |
| **Lighting** | Diffused and uniform, $800\text{–}1200\text{ lux}$, no specular glare |
| **Capture backend** | DirectShow (`CAP_DSHOW`) on Windows, with MSMF / V4L2 fallback |
| **Registration** | AprilTag corner fiducials or tagless SIFT homography |

> [!WARNING]
> **Wide-angle lenses:** the default calibration fits a planar homography from corner tags to physical dimensions. If barrel distortion exceeds 10%, insert chessboard undistortion before feature extraction. See [**`03_HARDWARE_AND_CAMERA_GUIDE.md`**](docs/final_documentation/03_HARDWARE_AND_CAMERA_GUIDE.md).

---

## 🗄 Dual-Database Architecture

TARIS supports both zero-friction single-workstation drills and multi-user range deployments.

| Mode | Engine | Connection | Purpose |
| :--- | :--- | :--- | :--- |
| 🐘 **Primary** | PostgreSQL 16 | `taris-postgres` · port `5434` · `taris_db` | Multi-user ranges, concurrency, durability |
| 🪶 **Fallback** | SQLite 3 | `backend/data/target_analysis.db` via `aiosqlite` | Automatic fallback when Docker is stopped |

### 🌱 Seeding Demo Data

Tables bootstrap automatically on startup. To seed demo shooters and units:

```bash
curl -X POST http://localhost:8000/api/v1/units/seed
```

---

## 🎯 Target Profiles

Target geometries are defined as JSON under [`backend/configs/targets/`](backend/configs/targets):

| Profile | File | Geometry |
| :--- | :--- | :--- |
| **ISSF 10 m Air Rifle** | `issf_10m_air_rifle.json` | $170 \times 170\text{ mm}$, rings 1–10, 4.5 mm caliber |
| **Figure 11 Combat** | `figure_eleven.json` | A4 ($210 \times 297\text{ mm}$), head, chest, torso, outer body |
| **Figure 11 + AprilTags** | `fig11_47mm_tag.json` | A4 with 47 mm corner tags for automatic scale |
| **Custom** | *your profile* | Author with the schema in [**`08_TARGET_CONFIGURATION_MANUAL.md`**](docs/final_documentation/08_TARGET_CONFIGURATION_MANUAL.md) |

---

## 🧪 Testing & Quality Verification

Run each suite with the virtual-environment Python executable.

### 🐍 Backend

```powershell
# Explicit auth module
.\tarisVenv\Scripts\python.exe -m pytest backend/tests/test_auth_endpoints.py -q

# Scoring engine
.\tarisVenv\Scripts\python.exe -m unittest backend/tests/test_scoring.py

# Computer-vision localization
.\tarisVenv\Scripts\python.exe -m unittest backend/tests/test_cv_engine.py

# Synthetic localization benchmark
.\tarisVenv\Scripts\python.exe backend/src/evaluation/evaluation_runner.py
```

> [!CAUTION]
> **Do not use broad discovery** (`unittest discover -s backend/tests` or bare `pytest backend/tests`). Several modules drop and recreate all tables, and four script-style modules perform heavy CV work at import. Destructive modules fail closed unless `DATABASE_URL` points at a validated disposable test database. Use the explicit module lists from the release reports.

### 🖥 Web Frontend

```powershell
cd frontend
npm test
```

### 📱 Mobile Clients

```powershell
cd react-app
npm test
npm run lint
```

---

## 📂 Repository Structure

```text
TARIS/
├── backend/                       # FastAPI service and algorithmic core
│   ├── app/                       # REST endpoints, WebSocket router, SQLAlchemy models
│   │   ├── core/                  # Database, config, role definitions
│   │   ├── models/                # Session, SessionPoint, User, Shooter, units
│   │   ├── routers/               # Pipeline, auth, admin, mobile, operations
│   │   └── services/              # CameraService, AprilTagProvider
│   ├── src/                       # Core algorithmic engines
│   │   ├── calibration/           # AprilTag detection, homography H
│   │   ├── localization/          # CV engine, hole detection, ORB, YOLO
│   │   ├── scoring/               # ISSF, polygon, line-break verification
│   │   ├── target_definition/     # Ring and polygon geometry loaders
│   │   ├── transformation/        # Pixel → millimetre mapping
│   │   └── visualization/         # Telemetry, debug visualizer, WebSocket
│   ├── configs/targets/           # Target profile JSON files
│   ├── data/                      # SQLite database and registration metrics
│   ├── debug/alignment/           # Per-frame debug output
│   ├── tests/                     # Unit and integration suites
│   └── uploads/                   # Baseline and post-shot frames
├── docs/                          # Technical documentation
│   ├── final_documentation/       # ASD-STE100 suite (00–12)
│   └── mobile/                    # Mobile architecture and lifecycle specs
├── frontend/                      # Next.js 16 web dashboard (React 19)
│   ├── src/
│   │   ├── app/                   # App Router pages and layouts
│   │   ├── components/dashboard/  # Live canvas, shot tables, modals
│   │   ├── components/ui/         # Buttons, dialogs, inputs, toasts
│   │   ├── lib/                   # API client, audio, theme manager
│   │   └── store/                 # Zustand state store
│   └── package.json
├── react-app/                     # React Native range console
│   ├── src/screens/               # Pairing, login, live session, tools
│   ├── src/services/              # REST client, WebSocket bridge
│   └── android/                   # Native Android shell and WS module
├── Mobile-App/                    # Kotlin / Jetpack Compose client
├── start_platform.py              # Unified single-command launcher
├── START_TARIS.bat                # Windows quick-launch script
└── docker-compose.yml             # PostgreSQL 16 container (port 5434)
```

---

## 📄 License & Attribution

This project is developed for defence and precision-marksmanship research. Built with Python, OpenCV, FastAPI, Next.js, React Native, and Kotlin.

<div align="center">

---

**🎯 TARIS** — *measure precisely · score consistently · train confidently*

</div>
