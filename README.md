# CXR-AIM — AI Marksmanship Analysis Platform

**Computer-vision shooting-performance analytics: real-time bullet-hole detection, shot tracking, and training analytics over a private network.**

![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-async-009688?logo=fastapi&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-App%20Router-000000?logo=nextdotjs&logoColor=white)
![OpenCV](https://img.shields.io/badge/OpenCV-Difference%20Engine-5C3EE8?logo=opencv&logoColor=white)
![YOLOv8](https://img.shields.io/badge/YOLOv8s-Verification%20Layer-orange)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)

CXR-AIM monitors a shooting target through a camera, detects each newly created bullet hole the moment it appears, registers every shot with full forensic metrics (position, diameter, confidence, contour), and streams results live to a web dashboard. It is built as a complete analytics platform — sessions, shot history, model registry, and training pipeline included — not a single-model demo.

---

## 🧠 Detection Architecture

CXR-AIM deliberately does **not** run YOLO as the primary detector. The target is static; the only thing that changes is a new hole. A difference engine finds *what changed*, and YOLO verifies *whether it is a hole*:

```
            Live Camera Feed
                   │
        ┌──────────▼──────────┐
        │   BEFORE-FIRE CAPTURE│  AprilTag detection (pupil-apriltags, tag36h11)
        │  perspective-warped  │  → paper corner recovery → homography warp
        │   1000×1000 baseline │  → rectified baseline registered to session
        └──────────┬──────────┘
                   │   ── shooter fires ──
        ┌──────────▼──────────┐
        │   AFTER-FIRE CAPTURE │  re-warped via AprilTags / stored homography
        └──────────┬──────────┘
                   │
        ┌──────────▼──────────┐
        │  OPENCV DIFF ENGINE  │  ORB re-alignment → brightness normalization
        │                      │  → directed binary diff + absolute diff
        │                      │  → AprilTag & dark-region exclusion masks
        │                      │  → border filtering → morphology → contours
        └──────────┬──────────┘
                   │  candidate ROIs (area / circularity / solidity / aspect gates)
        ┌──────────▼──────────┐
        │  YOLOv8s VERIFICATION│  custom-trained "hole" model confirms or
        │  (+ optional SAHI)   │  rejects each candidate; SAHI slicing kicks in
        └──────────┬──────────┘  only for sub-threshold ROIs (off by default)
                   │
        ┌──────────▼──────────┐
        │   SHOT REGISTRATION  │  dedup vs. session history → SQL persistence
        └──────────┬──────────┘  → WebSocket broadcast → dashboard overlay
                   ▼
              Web Dashboard
```

Key properties:

- **AprilTags are detected with a dedicated AprilTag library** — never trained into YOLO. Multi-scale detection with CLAHE preprocessing recovers the target plane from as few as 3 visible tags (4th corner via parallelogram completion).
- **The difference engine guarantees recall**; the YOLO layer guarantees precision. Tag regions, warp-seam borders, and pre-existing marks are masked out before candidates are ever generated.
- **Every shot is traceable**: shot → detection metrics (area, circularity, solidity, aspect ratio, raw contour) → source image → session.

---

## ✨ Features

- **Single-command launch** — `python start_platform.py` provisions the venv, installs dependencies, and starts both servers with unified, color-coded logs.
- **Live camera integration** — webcams, phone cameras (DroidCam etc.), or IP/RTSP stream URLs, with an MJPEG positioning preview and connection health warnings (e.g., detects a virtual camera broadcasting black frames).
- **Before/After fire workflow** — one click captures a perspective-rectified baseline; one click after firing detects, verifies, and registers new holes. Calibration fails loudly rather than accepting a frame without a visible target.
- **Interactive review station** — overlay / baseline / current / difference tabs plus a 2×2 compare grid, with clickable vector hole markers on an HTML5 canvas.
- **Real-time telemetry** — WebSocket-pushed shot events, session statistics, camera and model status.
- **Integrated training pipeline** — Pascal VOC → YOLO conversion, automatic train/val/test splits, dataset reports, one-click training runs from the dashboard, GPU auto-detection with CPU fallback.
- **Model registry** — every training run records precision/recall/mAP50/mAP50-95; the active model version is tracked in the database, hot-reloaded into the verifier, and rollback-capable.

---

## 🛠️ Technology Stack

| Layer | Technology |
|---|---|
| Backend | Python 3.12, FastAPI, Uvicorn, async SQLAlchemy 2.0 |
| Computer vision | OpenCV (differencing, ORB registration, homography), pupil-apriltags |
| AI verification | Ultralytics YOLOv8s, optional SAHI sliced inference, PyTorch (CUDA/CPU) |
| Database | SQLite (development) / PostgreSQL (production, via Docker Compose) |
| Frontend | Next.js (App Router), React, Zustand, Tailwind CSS, HTML5 Canvas |
| Realtime | Native WebSockets, MJPEG camera streaming |
| Ops | Docker & Docker Compose, unified Python launcher |

---

## 📁 Repository Structure

```
CXR-AIM/
├── backend/
│   ├── app/
│   │   ├── core/                   # Settings & async database session
│   │   ├── models/                 # ORM: Session, Image, Shot, Detection,
│   │   │                           #      ModelVersion, TrainingRun
│   │   ├── schemas/                # Pydantic request/response schemas
│   │   ├── services/
│   │   │   ├── cv_engine.py        # OpenCV difference engine (candidate detection)
│   │   │   ├── ai_verifier.py      # YOLOv8s / SAHI verification layer
│   │   │   ├── apriltag_service.py # AprilTag detection & perspective warp
│   │   │   ├── camera_service.py   # Camera lifecycle, calibration, capture
│   │   │   └── ws_manager.py       # WebSocket session broadcaster
│   │   └── main.py                 # FastAPI application & routes
│   └── run.py                      # Uvicorn dev runner (auto-reload)
├── frontend/                       # Next.js dashboard
│   └── src/
│       ├── app/                    # Pages & global styles
│       ├── components/dashboard/   # Review station, shot table, telemetry
│       └── store/                  # Zustand global state
├── dataset_pipeline.py             # Pascal VOC → YOLO conversion, splits, reports
├── train.py                        # YOLOv8s training + model registry integration
├── inference.py                    # Standalone CLI inference on image pairs
├── scripts/
│   ├── verify_detection.py         # Offline pipeline regression check
│   └── probe_cams.py               # Enumerate working camera indices/backends
├── docs/
│   └── frontend-blueprint.md       # Frontend specification & rebuild reference
├── docker-compose.yml              # Full stack + PostgreSQL
├── requirements.txt                # Unified backend dependency list
└── start_platform.py               # One-command platform launcher
```

> **Not in git (by design):** `dataset/` (raw annotated images), `datasets/` (generated YOLO splits), `runs/` & `backend/uploads/models/` (training artifacts), `*.pt` weights, `uploads/` captures, and `*.db` databases. See [Training](#-training--model-registry) for how these are produced.

---

## 🚀 Quick Start

**Prerequisites:** Python 3.12+, Node.js 18+.

```bash
git clone https://github.com/ToTheBlankWorld/CXR-AIM.git
cd CXR-AIM
python start_platform.py
```

The launcher creates `backend/venv`, installs Python and npm dependencies, then starts:

- **Dashboard** → http://localhost:3000
- **API + Swagger docs** → http://localhost:8000/docs

Press `Ctrl+C` in the launcher terminal for a clean shutdown of both servers.

---

## 📷 Shooting Session Workflow

1. **Connect camera** — enter a source index (`0`, `1`, …) or stream URL and click **CONNECT CAMERA**. Use `scripts/probe_cams.py` to discover which index belongs to which device.
2. **Position target** — confirm the target sheet and all four AprilTags are visible and well lit in the live preview.
3. **Before Fire** — captures and registers the perspective-rectified baseline. If no AprilTags or paper outline are detected (wrong camera, target out of frame), calibration is rejected with a clear error.
4. **Fire.**
5. **After Fire** — captures the current frame, aligns it to the baseline, runs the difference engine, verifies candidates with YOLOv8s, registers the new shots, and updates the dashboard in real time.
6. Repeat steps 4–5 per shot or volley; **CLEAR MARKS** resets the canvas.

> **Phone cameras (DroidCam):** start the DroidCam phone app *and* connect the desktop client before connecting in CXR-AIM. If the virtual camera is idle, the platform reports a "near-black frames" warning instead of silently capturing the placeholder screen.

---

## 🎓 Training & Model Registry

The verification model is trained on your own targets — the dataset is replaceable without code changes.

1. **Provide data** in `dataset/` as image + Pascal VOC XML pairs annotating the single class `hole`:
   ```
   dataset/
   ├── IMG_0001.jpg
   ├── IMG_0001.xml
   └── ...
   ```
2. **Build the YOLO dataset** (also runs automatically before training):
   ```bash
   python dataset_pipeline.py
   ```
   Produces `datasets/images`, `datasets/labels`, `dataset.yaml`, and JSON/Markdown dataset reports with split counts and class distribution.
3. **Train** — from the dashboard's training panel, via API, or CLI:
   ```bash
   python train.py --epochs 50 --batch 8 --img-size 640
   ```
   GPU is auto-detected (CUDA) with CPU fallback. On completion the run's metrics are parsed, a new `ModelVersion` is registered as active in the database, and the live verifier hot-swaps to the new weights — no restart required.
4. **Verify offline** before going live:
   ```bash
   python scripts/verify_detection.py path/to/baseline.jpg path/to/capture.jpg
   ```

---

## 📡 API Reference (summary)

### Camera & capture
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/v1/camera/connect?source=0` | Connect a camera source (returns health warnings) |
| `POST` | `/api/v1/camera/disconnect` | Release the camera |
| `GET`  | `/api/v1/camera/stream` | Live MJPEG preview |
| `POST` | `/api/v1/capture/before-fire` | Calibrate + register the session baseline |
| `POST` | `/api/v1/capture/after-fire` | Capture, detect, verify, and register new shots |
| `POST` | `/api/v1/detect` | Re-run detection on stored baseline/capture |

### Sessions & telemetry
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/v1/sessions` | Create a session (completes any active one) |
| `GET`  | `/api/v1/sessions/active` | Current active session |
| `GET`  | `/api/v1/shots` | Shots in the active session |
| `GET`  | `/api/v1/statistics` | Aggregated session statistics |
| `GET`  | `/api/v1/health` | System, camera, and model status |

### Training & models
| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/v1/train` | Launch a background training run |
| `GET`  | `/api/v1/training/runs` | Training run history & status |
| `GET`  | `/api/v1/training/dataset-stats` | Dataset distribution report |
| `GET`  | `/api/v1/models` | All registered model versions with metrics |
| `GET`  | `/api/v1/models/active` | Currently active verification model |

### Realtime
| Protocol | Endpoint | Events |
|---|---|---|
| WebSocket | `/ws/session/{session_id}` | `SHOT_DETECTED`, `BASELINE_UPLOADED`, `CURRENT_IMAGE_UPDATED`, `SHOTS_CLEARED` |

Full interactive documentation: **http://localhost:8000/docs**.

---

## ⚙️ Configuration

Settings live in `backend/app/core/config.py` (overridable via environment variables):

| Setting | Default | Description |
|---|---|---|
| `DATABASE_URL` | SQLite in `data/` | Swap to `postgresql+asyncpg://...` for production |
| `UPLOAD_DIR` | `uploads` | Capture and baseline storage |
| `SAHI_ENABLED` | `false` | Sliced inference for tiny candidate ROIs |
| `SAHI_MIN_ROI_SIZE` | `32.0` | ROI size (px) below which SAHI is used when enabled |
| `CORS_ORIGINS` | `*` | Restrict to the dashboard origin in production |

---

## 🐳 Docker (PostgreSQL stack)

```bash
docker-compose up --build
```

Runs the backend, frontend, and a PostgreSQL service (port `5432`).

---

## 🗺️ Roadmap

- [ ] Shooter posture analysis (Camera B — depth camera module)
- [ ] Multi-camera / multi-target lane support
- [ ] Millimeter-true calibration from known AprilTag spacing
- [ ] Session comparison, heatmaps, and performance prediction
- [ ] Real-time scoring and AI coaching
- [ ] Mobile dashboard
