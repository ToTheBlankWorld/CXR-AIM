# Software Architecture Reference

This document provides a comprehensive technical architecture reference for software engineers and maintainers of the TARIS platform.

---

## 1. Monorepo Organization

The project codebase is organized into four main layers:

```
PILSS/
├── backend/                       # Python FastAPI Backend & Algorithmic Engines
│   ├── app/                       # Web application, routers, schemas, models, security
│   │   ├── core/                  # Database connections, settings, role constants
│   │   ├── models/                # SQLAlchemy ORM model definitions
│   │   ├── routers/               # REST API route handlers (auth, admin, mobile, pipeline)
│   │   ├── schemas/               # Pydantic data validation schemas
│   │   ├── security/              # Session management, password hashing, audit logs
│   │   └── services/              # Camera lifecycle and AprilTag wrapper services
│   ├── src/                       # Algorithmic Computer Vision & Scoring Core
│   │   ├── calibration/           # Camera calibration, AprilTag detection, homography
│   │   ├── localization/          # CV engine, hole detection, ORB motion alignment, YOLO AI
│   │   ├── scoring/               # ISSF scoring, polygon scoring, boundary verification
│   │   ├── target_definition/     # Target geometries, bullseyes, and scoring regions
│   │   ├── transformation/        # Raw-pixel to physical mm coordinate mapping
│   │   └── visualization/         # WebSocket manager, image logging, telemetry
│   ├── configs/targets/           # Target profile JSON configurations
│   ├── data/                      # SQLite database files and registration CSV logs
│   ├── debug/alignment/           # Per-frame visual debugging output images
│   ├── tests/                     # Automated unit and integration test suite
│   └── uploads/                   # Saved baseline images and captured fire frames
├── frontend/                      # Next.js 16 / React 19 Web Dashboard
│   ├── src/
│   │   ├── app/                   # Next.js App Router pages (login, signup, app-config)
│   │   ├── components/dashboard/  # UI components (Canvas, tables, panels, modals)
│   │   ├── lib/                   # API client, audio synthesizer, theme manager
│   │   └── store/                 # Zustand global reactive state store (useStore.ts)
│   └── package.json               # Node.js dependencies and build scripts
├── Mobile-App/                    # Native Android Mobile Client
│   ├── app/src/main/
│   │   ├── java/org/pilss/mobile/ # Kotlin source code (Compose UI, repositories, networking)
│   │   └── AndroidManifest.xml    # Mobile app permissions and lifecycle declarations
│   └── build.gradle.kts           # Android Gradle configuration
├── start_platform.py              # Python launcher script
├── START_TARIS.bat                # Windows quick-start batch script
└── docker-compose.yml             # PostgreSQL 16 container definition
```

---

## 2. Backend Architecture (FastAPI & Engines)

The backend follows a layered architecture pattern:

```mermaid
flowchart TD
    subgraph Presentation["Presentation & API Layer (backend/app)"]
        R1["routers/pipeline.py<br/>(Camera, Detection, Sessions)"]
        R2["routers/auth.py<br/>(Login, Tokens, Roles)"]
        R3["routers/admin.py<br/>(DB Management, System Status)"]
        R4["routers/mobile.py<br/>(Pairing, Device Registration)"]
        WS["visualization/ws_manager.py<br/>(/ws/session/{session_id})"]
    end

    subgraph Service["Service Coordination Layer"]
        CS["services/camera_service.py<br/>(Capture, Buffer Drain, Streaming)"]
        AS["services/apriltag_service.py<br/>(Native DLL Wrapper, Tag Corner Recovery)"]
    end

    subgraph Engine["Modern Algorithmic Engine Core (backend/modules)"]
        PE["pipeline_engine.py<br/>(12-Stage Decoupled Two-Tier Engine)"]
        DE["differencing_engine.py<br/>(Method C Hessian Curvature & Scale Field)"]
        BA["blueprint_adapter.py<br/>(TBAS Blueprint Vector Model & Zones)"]
        TM["target_motion.py<br/>(ORB Features, RANSAC, Subpixel ECC)"]
        AH["apriltag_helper.py<br/>(AprilTag Quad & Exclusion Masks)"]
        SZ["sift_zone_aligner.py<br/>(Tagless SIFT Anchor Alignment)"]
        YV["yolo_verifier.py<br/>(Batched YOLOv8s Patch Verification)"]
    end

    subgraph Persistence["Persistence Layer"]
        DB[(PostgreSQL 16 / SQLite)]
        MOD["models/models.py<br/>(SQLAlchemy ORM)"]
    end

    Presentation --> Service
    Service --> Engine
    Engine --> MOD
    MOD --> DB
    Engine --> WS
```

### Architectural Principles
- **Separation of Concerns**: HTTP request routing and serialization are isolated in `backend/app/routers/`. Algorithmic computation resides exclusively in `backend/modules/` and `backend/src/`.
- **Stateless Execution**: The algorithmic engines do not maintain request state. They receive frames and parameters, execute calculations, and return pure data dictionaries.
- **Async Concurrency**: FastAPI handles network I/O asynchronously via `async/await`. Compute-intensive image processing tasks run synchronously or inside thread workers to avoid blocking the event loop.

---

## 3. Frontend Architecture (Next.js & Zustand)

The web dashboard is built on **Next.js 16** with **React 19** and uses **Tailwind CSS** for layout styling.

### State Architecture (`useStore.ts`)
The entire application state is managed centrally using **Zustand** in [`frontend/src/store/useStore.ts`](../../frontend/src/store/useStore.ts):
- **User Role State**: Tracks the active operational role (`shooter`, `instructor`, `technician`, `developer`).
- **Session State**: Stores current session metadata, target dimensions, caliber, and status.
- **Shots Collection**: Maintains an array of detected `ShotPoint` objects containing millimeter coordinates, scores, zone names, and uncertainty flags.
- **Real-Time WebSocket Handler**: Connects automatically to `/ws/session/{session_id}`, parses incoming JSON events, and immutably appends shot records to the store.

### Canvas Visualization Engine (`LiveTargetView.tsx`)
The interactive target face is rendered using the HTML5 Canvas API in [`frontend/src/components/dashboard/LiveTargetView.tsx`](../../frontend/src/components/dashboard/LiveTargetView.tsx):
- **Coordinate Normalization**: Projects target-space millimeter coordinates into canvas display coordinates based on canvas pixel dimensions.
- **Dynamic Layers**:
  1. Base paper boundary and target geometry rings or polygons.
  2. Baseline optical preview image (when available).
  3. Historical shot markers (translucent colored circles).
  4. Most recent impact marker with animated concentric callout ring.
  5. Mean Point of Impact (MPI) crosshairs and extreme spread boundary circle.
- **Zoom and Pan**: Supports smooth mouse-wheel zooming and drag-to-pan operations.

---

## 4. Mobile Architecture (Android Native)

The handheld client is an Android application written in **Kotlin** using **Jetpack Compose**:

```mermaid
flowchart LR
    subgraph AndroidClient["Android Mobile Client (Mobile-App)"]
        UI["Compose UI Screens<br/>(Shooter, Instructor, Pairing)"]
        VM["Architecture ViewModels<br/>(StateFlow / Coroutines)"]
        REPO["Data Repositories<br/>(Auth, Session, Telemetry)"]
        NET["PilssNetwork<br/>(Retrofit HTTP + OkHttp WebSocket)"]
        STORE["Local DataStore<br/>(Encrypted Auth Tokens, Config)"]

        UI <--> VM
        VM <--> REPO
        REPO <--> NET
        REPO <--> STORE
    end

    subgraph BackendServer["Workstation Backend"]
        REST["FastAPI REST /api/v1"]
        WSS["WebSocket /ws/session"]
    end

    NET <-->|REST Calls| REST
    NET <-->|Bi-Directional JSON| WSS
```

### Key Android Components
- **Pairing Flow**: The app uses ZXing / CameraX to scan the desktop pairing QR code, retrieving a short-lived token to establish an encrypted device session.
- **Telemetry Stream**: An OkHttp WebSocket client maintains a persistent connection to the workstation, parsing incoming shot events into Kotlin data classes.
- **Local Audio Callout**: An integrated Text-to-Speech (TTS) engine speaks detected scores (e.g. *"Lane 1: Bullseye, Ten point nine"*) directly to the shooter's headphones.

---

## 5. Security and Role-Based Access Control

The platform implements unified authentication and role authorization:

### Authentication Tokens
- **Web Clients**: Secure, `HttpOnly`, `SameSite=Lax` cookies store encrypted session identifiers.
- **Mobile Clients**: Issue bearer tokens passed via the HTTP `Authorization: Bearer <token>` header.

### Role Hierarchy & Permissions
1. **Shooter**:
   - `GET /api/v1/sessions/{id}`
   - `GET /api/v1/sessions/{id}/shots`
   - Read-only access to their assigned lane telemetry.
2. **Instructor**:
   - All Shooter permissions.
   - `POST /api/v1/sessions` (Create sessions).
   - `POST /api/v1/camera/start-round` and `/end-round`.
   - Shot score override and manual verification.
3. **Technician**:
   - All Instructor permissions.
   - `POST /api/v1/camera/calibrate` and `/before_fire`.
   - `POST /api/v1/camera/mappings` (Modify camera sources).
   - Access to raw registration debug imagery.
4. **Developer / Admin**:
   - Unrestricted database inspection, user management, and configuration adjustments.
