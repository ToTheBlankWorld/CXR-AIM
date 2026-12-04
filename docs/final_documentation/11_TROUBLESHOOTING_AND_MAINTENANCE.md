# Troubleshooting and Maintenance Manual

This manual provides diagnostic procedures, fault isolation trees, and corrective action tables for common TARIS system errors.

---

## 1. Primary Diagnostic Triage Flowchart

Follow this flowchart to isolate faults when an error occurs:

```mermaid
flowchart TD
    Start["System Anomaly Detected"] --> Q1{"Is Video Stream Live?"}
    Q1 -->|No| FixCam["Section 2: Camera & Video Feed Faults"]
    Q1 -->|Yes| Q2{"Is Baseline Calibrated (Green Status)?"}
    Q2 -->|No| FixCal["Section 3: AprilTag & Calibration Faults"]
    Q2 -->|Yes| Q3{"Did the Shot Register after Firing?"}
    Q3 -->|No| FixReg["Section 4: Registration & Detection Faults"]
    Q3 -->|Yes| Q4{"Is the Score Accurate?"}
    Q4 -->|No| FixScore["Section 5: Scoring & Geometry Verification"]
    Q4 -->|Yes| OK["System Operating Correctly"]
```

---

## 2. Camera and Video Feed Faults

| Symptom | Probable Cause | Corrective Action |
| :--- | :--- | :--- |
| **"Failed to open video source: 0"** | 1. Camera is unplugged.<br/>2. Another application (e.g. Teams, Zoom) has locked the device.<br/>3. Incorrect device index. | 1. Disconnect and reconnect USB cable.<br/>2. Close all background camera software.<br/>3. In **Camera Settings**, change device index from `0` to `1` or `2`. |
| **Black Screen in Preview Window** | Camera lens cap attached, or auto-exposure set to zero. | Remove lens cap. In camera hardware settings, enable auto-exposure or increase manual exposure. |
| **Frame Captured Before Firing (Lag)** | Hardware buffer contains stale frames. | The system automatically drains 5 frames. If latency persists, increase `num_frames=8` in [`camera_service.py`](../../backend/src/calibration/camera_service.py#L102). |
| **DirectShow Backend Fails on Windows** | Camera does not support DirectShow media types. | The service automatically falls back to MSMF. Check Windows Privacy settings: allow desktop apps to access the camera. |

---

## 3. Optical Calibration and AprilTag Faults

| Symptom | Probable Cause | Corrective Action |
| :--- | :--- | :--- |
| **"AprilTagProvider module not available"** | `pupil-apriltags` is commented out in `requirements.txt` due to Windows Python 3.14 build constraints. | Use Python 3.12 or 3.13, uncomment `pupil-apriltags` in `requirements.txt`, and run `pip install -r requirements.txt`. |
| **Yellow Status: "Paper Contour Fallback"** | One or more AprilTags are obscured, shadowed, or torn. | 1. Inspect physical target sheet.<br/>2. Ensure all 4 corner tags are clean and flat.<br/>3. Increase target illumination.<br/>4. Click **Before Fire** again. |
| **Red Status: "Calibration Failed"** | Target paper boundary cannot be resolved against background board. | Increase contrast between white target paper and backing board. Use a dark matte black backing board. |
| **Severe Perspective Skew** | Camera is mounted at a sharp angle to the target face. | Reposition camera so the optical lens axis points perpendicular to the target center. |

---

## 4. Registration and Hole Detection Faults

| Symptom | Probable Cause | Corrective Action |
| :--- | :--- | :--- |
| **Post-Shot Hole Not Detected** | 1. Hole area is smaller than `min_area` ($3.0\text{ px}$).<br/>2. Lighting shifted drastically during shot.<br/>3. Bullet hole punched through black target ink. | 1. In `CVEngine`, adjust `min_area=2.0`.<br/>2. Inspect `backend/debug/alignment/{session}_{ts}_diff.jpg` to check if puncture appears in the binary mask.<br/>3. Verify dark backing board behind target. |
| **False Positive Impacts Detected** | 1. Camera tripod shifted or vibrated.<br/>2. Paper fluttered from muzzle blast.<br/>3. Insect or dust particle crossed lens. | 1. Secure tripod with sandbags.<br/>2. Inspect `backend/data/registration_metrics.csv` for high `Reprojection_Error`.<br/>3. Click **Delete Shot** in Shot Table to remove invalid points. |
| **Previous Shots Detected Again** | Candidate was not deduplicated against stored points. | Verify that past session shots have valid `x_calibrated` coordinates in database. Check that `proximity_threshold_px` equals `15.0`. |

---

## 5. Scoring and Geometry Verification Faults

| Symptom | Probable Cause | Corrective Action |
| :--- | :--- | :--- |
| **Impact Appears Shifted on Target Canvas** | Printed paper target was loaded upside-down or rotated. | 1. Check `CAMERA_ROTATE_90_CW` setting in `config.py`.<br/>2. Verify that AprilTag ID 0 is in the Top-Left corner.<br/>3. Recalibrate baseline. |
| **Line-Break Score Not Awarded** | Bullet caliber setting in session is smaller than true bullet caliber. | 1. Verify session caliber matches ammunition (e.g. `5.56` vs `7.62`).<br/>2. Use **Instructor Override** in the Shot Table to award point manually. |
| **Wrong Bullseye Assigned** | Target configuration has multiple bullseyes with overlapping coordinate zones. | Review target JSON in `backend/configs/targets/` and verify `center_x_mm` and `center_y_mm`. |

---

## 6. Database and Docker Recovery Procedures

### Docker Database Container Will Not Start
1. Open PowerShell as Administrator.
2. Check Docker daemon status:
   ```powershell
   docker info
   ```
3. If port `5434` is reported as occupied:
   ```powershell
   Get-NetTCPConnection -LocalPort 5434
   ```
   Identify the conflicting PID and terminate the process, or restart Docker Desktop.
4. Restart the PostgreSQL container:
   ```powershell
   docker compose down
   docker compose up -d
   ```

### Recovering from Corrupted Local SQLite Database
If the fallback database `backend/data/target_analysis.db` becomes corrupted:
1. Stop all platform services (`Ctrl+C`).
2. Move the corrupted file:
   ```powershell
   Move-Item backend/data/target_analysis.db backend/data/target_analysis.db.bak
   ```
3. Restart `start_platform.py`.
4. The system creates a fresh database file automatically and runs all table schemas.
5. Call `POST http://localhost:8000/api/v1/units/seed` to re-populate demo units and shooters.

---

## 7. WebSocket Telemetry and Frontend Troubleshooting

### WebSocket Reconnect Loop
If the browser console repeatedly logs `WebSocket disconnected. Retrying...`:
1. Verify that the FastAPI backend is running on `http://localhost:8000`.
2. Test backend health:
   ```powershell
   curl http://localhost:8000/api/v1/camera/ping
   ```
3. Verify that your firewall allows traffic on port `8000`.

### Audio Synthesizer Silent
If the browser does not speak shot scores aloud:
1. Browser security policies block autoplay audio until the user interacts with the page.
2. Click anywhere on the dashboard canvas to grant audio permissions.
3. Check browser volume and verify that the sound toggle in the dashboard header is set to **Unmuted**.
