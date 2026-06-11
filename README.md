# CXR-AIM Shooting Target Analysis Platform

CXR-AIM is a professional-grade computer vision platform built to detect, align, and analyze bullet impacts on paper targets. Starting with a binarized shape differencing prototype (marker dots), it is architecturally structured to scale to military-grade shooting performance analytics.

## 💻 Technology Stack

*   **Backend Services**: 
    *   **Core Engine**: Python 3.12, FastAPI
    *   **Computer Vision**: OpenCV (image processing, contour filtering, homography mapping), pupil-apriltags (AprilTag detection & A4 warp)
    *   **Database**: SQLite (default local development) & PostgreSQL (production Docker compose setup)
    *   **ORM**: SQLAlchemy 2.0 (fully async via `aiosqlite` and `asyncpg`)
    *   **Server**: Uvicorn (real-time ASGI server)
*   **Frontend Dashboard**:
    *   **Framework**: Next.js 15+ (App Router, React 19)
    *   **Styling**: Tailwind CSS
    *   **State Management**: Zustand
    *   **Icons**: Lucide React
    *   **Interactive Graphics**: HTML5 Canvas API (dynamic rendering, coordinate scaling, vector overlays)
*   **DevOps & Deployment**:
    *   **Containerization**: Docker & Docker Compose
    *   **Unified Orchestrator**: Python background manager (`start_platform.py`)

---

## 🚀 Key Features
1. **Single-Command Launcher**: A unified launcher script automatically provisions virtual environments, installs Python/Node dependencies, manages background servers, and handles clean terminations.
2. **Robust Target Calibration**: Multi-strategy border detection (Adaptive Gaussian Thresholding, Canny edges + morph dilation, and Otsu global thresholding) combined with dynamic epsilon scanning to lock 4-corner paper quads under complex room lighting.
3. **AprilTag-Based Auto-Calibration**: Primary calibration method using `pupil-apriltags` to detect Tag36h11 markers, recover paper corners from 3+ tags, and warp to A4 (2100x2970) canonical size. Falls back to contour detection if tags are not found.
4. **Autonomous Pipeline**: Background thread continuously monitors for 3+ stable AprilTags across consecutive frames and auto-calibrates without user intervention.
5. **Round-Based Shooting Workflow**: `start-round` / `end-round` API endpoints for structured shooting sessions with automatic recalibration, baseline capture, live monitoring, and end-of-round detection using `detect_all_holes()` for maximum sensitivity.
6. **Lanczos & Lossless Image Quality**: Employs bicubic Lanczos-4 interpolation for perspective warping and saves capture frames at 100% JPEG quality to eliminate lossy compression artifacts.
7. **Before/After Differencing Engine**: Warps frame captures using locked homography matrices, syncs threshold levels, and uses dilated baseline masks to completely ignore pre-existing lines, rings, and target branding.
8. **End-of-Round All-Holes Detection**: `detect_all_holes()` uses CLAHE + absolute differencing + combined Otsu/fixed thresholding for detecting ALL changes (paint, holes, marks) at round completion.
9. **Real-time Synchronization**: Streams new shot events from the FastAPI engine to Next.js clients over WebSockets in sub-100ms.
10. **Interactive Vector Canvas**: Renders scalable overlay bounding circles, raw pixel coordinates, and shot index tags with high-quality browser smoothing.

---

## 📁 Repository Structure
```
cxr-aim-platform/
├── backend/                       # Python FastAPI Backend
│   ├── app/
│   │   ├── core/                  # Database & config initializers
│   │   │   ├── config.py          # Settings (DB URL, upload dir, etc.)
│   │   │   └── database.py        # Async SQLAlchemy engine & session
│   │   ├── models/                # SQLAlchemy models (Session, Shot, Image, Detection)
│   │   ├── schemas/               # Pydantic validation schemas
│   │   ├── services/
│   │   │   ├── cv_engine.py       # OpenCV differencing pipeline + detect_all_holes()
│   │   │   ├── camera_service.py  # Camera control, calibration, auto-pipeline, rounds
│   │   │   ├── apriltag_service.py # AprilTag detection, paper recovery, A4 warp
│   │   │   └── ws_manager.py      # WebSocket session manager
│   │   └── main.py                # FastAPI app entry point
│   ├── data/                      # SQLite database storage
│   ├── uploads/                   # Captured baseline & detection images
│   ├── Dockerfile
│   ├── generate_test_images.py    # Synthetic target generator for offline test runs
│   ├── requirements.txt           # Backend Python dependencies (incl. pupil-apriltags)
│   └── run.py                     # Local uvicorn backend runner
├── frontend/                      # Next.js React Dashboard
│   ├── src/
│   │   ├── app/                   # Next.js App Router (Layout & Pages)
│   │   ├── components/dashboard/  # UI components (Canvas, Table, Stats, etc.)
│   │   └── store/                 # Zustand global state
│   ├── public/                    # Static assets
│   └── Dockerfile
├── docker-compose.yml             # Single-command container orchestrator
├── requirements.txt               # Unified Python package lists (Root level)
├── start_platform.py              # Unified single-command launcher
└── README.md
```

---

## 🛠️ Getting Started (Local Run)

You can run the entire platform locally on your machine with SQLite (default) in just a single command.

### Single-Command Start
Ensure you have Python 3.12+ and Node.js 18+ installed. From the root directory:
```bash
python start_platform.py
```
This launcher will automatically:
1. Initialize the Python virtual environment (`backend/venv`) and upgrade `pip`.
2. Install all backend python packages from the root `requirements.txt`.
3. Check and install all frontend node packages via `npm install`.
4. Spin up the FastAPI backend on port `8000` and the Next.js frontend on port `3000`.
5. Gracefully terminate all subprocesses when you press `Ctrl+C`.

Open **[http://localhost:3000](http://localhost:3000)** in your browser.

---

## 📷 Live Physical Camera Workflow

If using an external webcam pointed at a physical paper target on a wall:

### Standard Workflow
1. **Connect Camera**:
   - In the "Live Camera Integration" panel, enter your webcam index (typically `0` or `1`) or an IP Stream URL, and click **CONNECT**.
2. **Step 1: Calibrate Target**:
   - Hang a rectangular target sheet on the wall and click **CALIBRATE**. 
   - The platform first attempts **AprilTag-based calibration**: if 3+ Tag36h11 tags are detected, it recovers paper corners and warps to A4 (2100x2970) before resizing to `1000x1000`.
   - Falls back to contour-based paper border detection if tags are not found.
   - Final fallback uses a central square crop.
   - Check the console logs for the calibration method used.
3. **Step 2: Before Fire**:
   - Clear any previous shots, then click **📷 BEFORE FIRE** to capture a pristine reference snapshot of the target rings.
4. **Step 3: Trigger Fired**:
   - Shoot the target (or mark a dark dot with a marker), then click **🔥 TRIGGER FIRED**.
   - The platform warps the current feed, subtracts the baseline target elements, overlays a green mark, and publishes the shot instantly to the history table.
   - Click **CLEAR MARKS** in the visualizer header to reset the canvas back to your baseline.

### Round-Based Workflow (Auto-Calibration)
If your target has AprilTags (Tag36h11) attached in the corners:
1. **Connect Camera** with a session ID: `POST /api/v1/camera/start?source=0&session_id=<id>`
2. **Auto-Calibration**: The background auto-pipeline thread continuously checks for 3+ stable AprilTags. Once detected for 3 consecutive frames, calibration happens automatically without user action.
3. **Start Round**: `POST /api/v1/camera/start-round?session_id=<id>` — recalibrates, captures baseline, clears old shots, and starts live monitoring.
4. **Fire** at the physical target. The monitoring loop (1s polling) detects new holes via WebSocket broadcasts.
5. **End Round**: `POST /api/v1/camera/end-round?session_id=<id>` — stops monitoring, captures the final frame, and runs `detect_all_holes()` with CLAHE + absolute differencing for maximum sensitivity (no deduplication).

---

## 🎯 Offline Testing (Synthetic Target Generator)

To test the OpenCV target registration, image warping, and marker-hole extraction immediately without a physical camera:

1. **Generate Test Images**:
   Inside the `backend/` directory, run:
   ```bash
   python generate_test_images.py
   ```
   This creates two high-resolution files:
   - `test_baseline.jpg`: A clean circular shooting target.
   - `test_capture.jpg`: The same target with **3 simulated bullet holes** (marker dots), offset by a translation shift and rotated by $0.8^\circ$ to simulate tripod jitter.

2. **Initialize Session**:
   - Open the Dashboard ([http://localhost:3000](http://localhost:3000)).
   - Click **NEW SESSION** and create a default or custom session.

3. **Upload Files Manually**:
   - Select **UPLOAD BASE** under manual uploads (bottom of left panel) and choose `test_baseline.jpg`.
   - Select **ANALYZE FILE** and choose `test_capture.jpg`.
   - The pipeline will execute homography perspective correction, difference the frames, extract the 3 new shots, record them in the database, and instantly push them over the WebSocket pipeline to the canvas overlay and shot history table!

---

## 📡 API Endpoints

### Session Management
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/sessions` | Create a new session (deactivates existing active session) |
| GET | `/api/v1/sessions/active` | Get the currently active session |
| GET | `/api/v1/sessions/{session_id}/baseline` | Get baseline image for a session |
| POST | `/api/v1/sessions/{session_id}/baseline` | Upload baseline image |
| POST | `/api/v1/sessions/{session_id}/detect` | Upload capture frame and run detection |
| GET | `/api/v1/sessions/{session_id}/shots` | List all shots in a session |
| GET | `/api/v1/sessions/{session_id}/statistics` | Get aggregated statistics |
| DELETE | `/api/v1/sessions/{session_id}/shots` | Clear all shots in a session |
| DELETE | `/api/v1/sessions/{session_id}` | Delete a session |

### Camera Integration
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/camera/start?source=0&session_id=` | Start camera (optional session_id for auto-calibration) |
| POST | `/api/v1/camera/stop` | Stop camera |
| POST | `/api/v1/camera/calibrate?session_id=` | Calibrate (AprilTag → contour → fallback) |
| POST | `/api/v1/camera/before_fire?session_id=` | Capture baseline reference |
| POST | `/api/v1/camera/fire?session_id=` | Fire shot detection |

### Round-Based Workflow (AprilTag-Enabled)
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/camera/start-round?session_id=` | Recalibrate, clear shots, start monitoring |
| POST | `/api/v1/camera/end-round?session_id=` | Stop monitoring, detect ALL holes (no dedup) |

### Monitoring & Streaming
| Method | Endpoint | Description |
|--------|----------|-------------|
| POST | `/api/v1/camera/monitoring/start?session_id=` | Start 1s-polling live monitoring |
| POST | `/api/v1/camera/monitoring/stop` | Stop monitoring |
| POST | `/api/v1/camera/zoom?factor=1.0-4.0` | Set digital zoom |
| GET | `/api/v1/camera/stream` | MJPEG camera stream |

### WebSocket
| Endpoint | Description |
|----------|-------------|
| `ws://host/ws/session/{session_id}` | Real-time shot events (`SHOT_DETECTED`, `BASELINE_UPLOADED`, `ROUND_STARTED`, `SHOTS_CLEARED`) |

---

## 🐳 Running with Docker (Production PostgreSQL setup)
You can run the entire production-grade platform including a PostgreSQL instance with one command:
```bash
docker-compose up --build
```
* Dashboard will be served on **`http://localhost:3000`**
* FastAPI API docs on **`http://localhost:8000/docs`**
* PostgreSQL DB listens on port **`5432`**
