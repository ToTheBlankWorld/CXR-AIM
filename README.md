# CXR-AIM Shooting Target Analysis Platform

CXR-AIM is a professional-grade computer vision platform built to detect, align, and analyze bullet impacts on paper targets. Starting with a binarized shape differencing prototype (marker dots), it is architecturally structured to scale to military-grade shooting performance analytics.

## 🚀 Key Features
1. **Adaptive Target Registration**: Combines ORB keypoints and RANSAC Homography mapping to align current target feeds with original baselines, neutralizing camera shake or windage.
2. **Precision Image Differencing**: Extracts new bullet impacts using Gaussian blur filter noise reduction and Otsu threshold binarization.
3. **Contour Profiling Filter**: Rejects dust and target glare by filtering shape area, solidity ($S > 0.80$), circularity ($C > 0.65$), and aspect ratio.
4. **Real-time Synchronization**: Streams new shot events from the FastAPI engine to Next.js clients over WebSockets in sub-100ms.
5. **Interactive Vector Canvas**: Renders scalable overlay bounding circles, raw pixel coordinates, and shot index tags.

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
│   ├── generate_test_images.py    # Synthetic target generator for test runs
│   ├── requirements.txt           # Python package lists
│   └── run.py                     # Local uvicorn launcher
├── frontend/                      # Next.js React Dashboard
│   ├── src/
│   │   ├── app/                   # Next.js App Router (Layout & Pages)
│   │   ├── components/            # UI components (Canvas Target, Table, Stats)
│   │   ├── store/                 # Zustand global store
│   └── Dockerfile
├── docker-compose.yml             # Single-command container orchestrator
└── README.md
```

---

## 🛠️ Getting Started (Local Run)

You can run the entire platform locally on your machine with SQLite (default) in just a few steps.

### 1. Start the Backend Service
Ensure you have Python 3.12+ installed.
```bash
# Navigate to backend directory
cd backend

# Create virtual environment
python -m venv venv
# Activate virtual env:
# Windows:
.\venv\Scripts\activate
# Linux/macOS:
source venv/bin/activate

# Install requirements
pip install -r requirements.txt

# Start the server (runs on http://localhost:8000)
python run.py
```

### 2. Run the Next.js Frontend Dashboard
Ensure you have Node.js 18+ installed.
```bash
# Navigate to frontend directory (in a new terminal tab)
cd frontend

# Install package dependencies
npm install

# Start local server (runs on http://localhost:3000)
npm run dev
```
Open **[http://localhost:3000](http://localhost:3000)** in your browser.

---

## 🎯 Testing the CV Pipeline (Synthetic Target Generator)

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
   - Click **NEW SESSION** and type a session name (e.g., "Morning Calibration").
   - Click **CREATE SESSION**.

3. **Upload Baseline Target**:
   - In the "Session Calibration" panel, select **UPLOAD BASE** under Step 1.
   - Select the generated `test_baseline.jpg` file.
   - The canvas will render the target baseline.

4. **Process Shooting Frame**:
   - Under Step 2, select **ANALYZE FRAME**.
   - Select the generated `test_capture.jpg` file.
   - The platform will execute homography perspective correction, difference the frames, extract the 3 new shots, record them in the database, and instantly push them over the WebSocket pipeline to the canvas overlay and shot history table!

---

## 🐳 Running with Docker (Production PostgreSQL setup)
You can run the entire production-grade platform including a PostgreSQL instance with one command:
```bash
docker-compose up --build
```
* Dashboard will be served on **`http://localhost:3000`**
* FastAPI API docs on **`http://localhost:8000/docs`**
* PostgreSQL DB listens on port **`5432`**
