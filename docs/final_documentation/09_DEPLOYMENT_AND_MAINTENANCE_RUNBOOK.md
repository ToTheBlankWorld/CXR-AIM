# Deployment and Operations Runbook

This runbook provides installation, operational management, maintenance procedures, and configuration settings for the TARIS workstation.

---

## 1. Prerequisites and System Requirements

### Hardware Requirements
- **Host Processor**: Intel Core i5 / AMD Ryzen 5 (6 cores or higher recommended).
- **System Memory**: 8 GB RAM minimum (16 GB recommended for 4K video feeds).
- **Storage**: 10 GB available SSD space for video caching and databases.
- **USB Interface**: USB 3.0 controller for optical capture cameras.

### Software Requirements
- **Operating System**: Windows 10 / 11 (64-bit) or Ubuntu Linux 22.04 LTS.
- **Python**: Version 3.12 or higher.
- **Node.js**: Version 18.x or 20.x with `npm`.
- **Docker Desktop**: Version 24+ (recommended for PostgreSQL 16 persistence).

---

## 2. First-Time Installation Procedure

Follow these steps to deploy the system from source:

### Step 1: Clone Repository
Open PowerShell or bash and execute:
```bash
git clone https://github.com/Joel-GJA/Precision-Impact-Localization-and-Scoring-System.git
cd Precision-Impact-Localization-and-Scoring-System
```

### Step 2: Start PostgreSQL Database Container
Run Docker Compose:
```bash
docker compose up -d
```
This starts the `pilss-postgres` container on host port `5434`.

> [!NOTE]
> If Docker is not available on the workstation, TARIS automatically falls back to SQLite (`backend/data/target_analysis.db`).

### Step 3: Launch Unified Platform
Execute the platform launcher:
```powershell
python start_platform.py
```
On initial execution, the script automatically:
1. Creates the Python virtual environment (`pilssVenv`).
2. Installs Python packages from `requirements.txt`.
3. Installs frontend Node dependencies via `npm install`.
4. Boots the database schema.
5. Starts the FastAPI backend (port `8000`) and the Next.js frontend (port `3000`).

---

## 3. Platform Launcher Operations (`start_platform.py`)

The unified launcher script ([`start_platform.py`](../../start_platform.py)) manages the entire process tree:

- **Signal Handling**: Intercepts `Ctrl+C` and sends clean termination signals (`SIGTERM`) to both Python and Node processes.
- **Port Conflict Resolution**: Automatically checks whether ports `8000` or `3000` are blocked before launching sub-processes.
- **Docker Health Check**: Probes the Docker daemon. If Docker is installed but stopped, it attempts to launch Docker Desktop automatically.

---

## 4. Configuration and Environment Variables

Configuration options are managed in [`backend/app/core/config.py`](../../backend/app/core/config.py):

| Variable | Default Value | Description |
| :--- | :--- | :--- |
| `API_V1_STR` | `"/api/v1"` | URL prefix for REST API endpoints. |
| `POSTGRES_PORT` | `5434` | Host port for PostgreSQL database container. |
| `CAMERA_WIDTH` | `3840` | Requested capture resolution width (pixels). |
| `CAMERA_HEIGHT` | `2160` | Requested capture resolution height (pixels). |
| `CAMERA_ROTATE_90_CW` | `False` | Rotates input frames 90 degrees clockwise for portrait targets. |
| `AI_VERIFIER_ENABLED` | `True` | Enables YOLOv8 candidate verification. |
| `SAHI_ENABLED` | `False` | Enables Slicing Aided Hyper Inference for small holes. |

---

## 5. Routine Maintenance and Backup Procedures

### PostgreSQL Database Backup
To create a timestamped database backup from the Docker container, run:
```powershell
docker exec -t pilss-postgres pg_dump -U postgres -d pilss_db > "backup_$(Get-Date -Format 'yyyyMMdd_HHmmss').sql"
```

### PostgreSQL Database Restore
To restore from a backup file:
```powershell
cat backup_file.sql | docker exec -i pilss-postgres psql -U postgres -d pilss_db
```

### Storage Directory Cleanup
The system accumulates capture frames and debug images during live drills. Clean temporary image files with this command:
```powershell
# Remove debug alignment files older than 7 days
Get-ChildItem -Path "backend/debug/alignment" | Where-Object { $_.LastWriteTime -lt (Get-Date).AddDays(-7) } | Remove-Item -Force
```
