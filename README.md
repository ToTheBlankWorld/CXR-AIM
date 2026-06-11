# CXR-AIM Shooting Target Analysis Platform

CXR-AIM is a professional-grade computer vision platform built to detect, align, and analyze bullet impacts on paper targets. Starting with a binarized shape differencing prototype (marker dots), it is architecturally structured to scale to military-grade shooting performance analytics.

## 💻 Technology Stack

*   **Backend Services**: 
    *   **Core Engine**: Python 3.12, FastAPI
    *   **Computer Vision**: OpenCV (image processing, contour filtering, homography mapping)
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
3. **Lanczos & Lossless Image Quality**: Employs bicubic Lanczos-4 interpolation for perspective warping and saves capture frames at 100% JPEG quality to eliminate lossy compression artifacts.
4. **Before/After Differencing Engine**: Warps frame captures using locked homography matrices, syncs threshold levels, and uses dilated baseline masks to completely ignore pre-existing lines, rings, and target branding.
5. **Real-time Synchronization**: Streams new shot events from the FastAPI engine to Next.js clients over WebSockets in sub-100ms.
6. **Interactive Vector Canvas**: Renders scalable overlay bounding circles, raw pixel coordinates, and shot index tags with high-quality browser smoothing.

---

## 📁 Repository Structure
```
cxr-aim-platform/
├── backend/                       # Python FastAPI Backend
│   ├── app/
│   │   ├── api/                   # Router endpoints
│   │   ├── core/                  # Database & config initializers
│   │   ├── models/                # SQLAlchemy models (Session, Shot, etc.)
│   │   ├── schemas/               # Pydantic validation schemas
│   │   ├── services/              # OpenCV CVEngine & WS Manager
│   │   └── main.py                # Server entry point
│   ├── Dockerfile
│   ├── generate_test_images.py    # Synthetic target generator for offline test runs
│   └── run.py                     # Local uvicorn backend runner
├── frontend/                      # Next.js React Dashboard
│   ├── src/
│   │   ├── app/                   # Next.js App Router (Layout & Pages)
│   │   ├── components/            # UI components (Canvas Target, Table, Stats)
│   │   ├── store/                 # Zustand global store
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

1. **Connect Camera**:
   - In the "Live Camera Integration" panel, enter your webcam index (typically `0` or `1`) or an IP Stream URL, and click **CONNECT**.
2. **Step 1: Calibrate Target**:
   - Hang a rectangular target sheet on the wall and click **CALIBRATE**. 
   - The platform will auto-detect the paper borders and warp the perspective to a centered `1000x1000` grid with a `15%` margin (preventing edge crop-offs). 
   - Check the console logs: if room lighting is uneven, the launcher will warn you if it fell back to a default center crop.
3. **Step 2: Before Fire**:
   - Clear any previous shots, then click **📷 BEFORE FIRE** to capture a pristine reference snapshot of the target rings.
4. **Step 3: Trigger Fired**:
   - Shoot the target (or mark a dark dot with a marker), then click **🔥 TRIGGER FIRED**.
   - The platform warps the current feed, subtracts the baseline target elements, overlays a green mark, and publishes the shot instantly to the history table.
   - Click **CLEAR MARKS** in the visualizer header to reset the canvas back to your baseline.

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

## 🐳 Running with Docker (Production PostgreSQL setup)
You can run the entire production-grade platform including a PostgreSQL instance with one command:
```bash
docker-compose up --build
```
* Dashboard will be served on **`http://localhost:3000`**
* FastAPI API docs on **`http://localhost:8000/docs`**
* PostgreSQL DB listens on port **`5432`**
