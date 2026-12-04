# User Operating Manual

This manual provides step-by-step operating instructions for range officers, instructors, technicians, and shooters using the TARIS platform.

---

## 1. System Startup

Follow these steps to start the complete system:

1. Connect the optical capture camera to the host computer with a USB cable or local Ethernet link.
2. Turn on the host computer and open Windows File Explorer.
3. Navigate to the project root directory:
   ```
   <project-root>/
   ```
4. Double-click the file [START_TARIS.bat](../../START_TARIS.bat).

> [!NOTE]
> You can also start the system from PowerShell by executing:
> ```powershell
> python start_platform.py
> ```

5. Observe the startup console. The launcher executes these operations:
   - Verifies Python 3.12+ and system PATH.
   - Verifies Docker Engine and starts the `pilss-postgres` container.
   - Starts the FastAPI backend service on port `8000`.
   - Starts the Next.js frontend dashboard on port `3000`.
6. Open your web browser and go to:
   ```
   http://localhost:3000
   ```

---

## 2. User Roles and Dashboard Navigation

The top navigation bar displays the active user role. Click the role selector in the top-right header to switch roles:

```
[ TARIS Platform ]   [ Live Target ]  [ Unit Analytics ]  [ Admin ]   [ Role: Instructor ▼ ]
```

### Available Roles
- **Shooter**: Displays the simplified live target canvas, personal shot count, and shot score table.
- **Instructor**: Adds session creation controls, lane management tools, shooter assignment panels, and score review buttons.
- **Technician**: Adds camera stream diagnostics, optical calibration controls, baseline capture buttons, and registration debug overlays.
- **Developer / Admin**: Adds raw database inspection tools, user management panels, and system logs.

---

## 3. Pre-Firing Setup Procedure

Complete the following steps before shooting begins:

### Step 3.1: Configure Personnel and Rosters
1. Switch your role to **Instructor**.
2. Click the **Unit Analytics** tab on the navigation bar.
3. Click **Add Shooter** to register new personnel, or click **Seed Demo Data** if you operate a test environment.
4. Verify that each shooter has a valid `Shooter ID`, `Name`, `Rank`, and assigned `Weapon`.

### Step 3.2: Assign Camera to Shooting Lane
1. Switch your role to **Technician**.
2. Click the **Camera Settings** panel.
3. Select your shooting lane number (for example: `Lane 1`).
4. Select the video capture source:
   - For USB cameras: Enter `0`, `1`, or `2` (the device index).
   - For RTSP surveillance cameras: Enter the RTSP stream URL:
     ```
     rtsp://admin:password@192.168.1.100:554/stream1
     ```
5. Click **Test Camera Connection**.
6. Verify that a clear live video stream appears in the preview window.

### Step 3.3: Create a Live Shooting Session
1. Switch your role to **Instructor**.
2. Click **New Session** on the dashboard header.
3. Complete the session parameters in the modal dialog:
   - **Session Name**: Enter an identifier (for example: `Alpha_Squad_Qualification`).
   - **Target Profile**: Select the target type (`Figure 11`, `ISSF 10m Air Rifle`, or `Fig11 47mm Tags`).
   - **Bullet Caliber**: Enter the projectile diameter in millimeters (for example: `5.56` or `7.62` or `4.5`).
   - **Drill Type**: Select `Grouping`, `Application`, or `Snap`.
   - **Target Count / Rounds**: Enter the maximum shots for this session.
4. Click **Create Session**.
5. Assign a registered shooter to the active lane.

---

## 4. Optical Calibration ("Before Fire")

Before any shooter fires at the target, you must capture a baseline image.

```mermaid
sequenceDiagram
    autonumber
    actor Tech as Technician / Instructor
    participant UI as Next.js Dashboard
    participant API as FastAPI Backend
    participant Cam as Camera Service
    participant Tag as AprilTag Provider
    participant DB as Database

    Tech->>UI: Clicks "Before Fire"
    UI->>API: POST /api/v1/camera/before_fire?session_id=...
    API->>Cam: Flush camera buffer & capture pristine frame
    Cam->>Tag: Detect 4 corner AprilTags (or paper contour fallback)
    Tag-->>Cam: Returns pixel corner coordinates
    Cam->>Cam: Computes Homography Matrix (H)
    Cam->>API: Generates uploads/baseline_{session_id}.jpg
    API->>DB: Saves models.Image (image_type='baseline')
    API->>UI: Broadcasts BASELINE_UPLOADED via WebSocket
    UI-->>Tech: Displays green "CALIBRATED" status & baseline preview
```

### Calibration Execution Steps
1. Verify that the physical target sheet is clean and contains zero bullet holes.
2. Verify that all 4 corner AprilTags are fully visible in the camera preview without obstruction.
3. Click the blue **Before Fire** button on the dashboard.
4. Wait 2 to 3 seconds for optical processing.
5. Check the system status indicator:
   - **Green Badge ("Calibrated")**: The system detected all 4 AprilTags and calculated the homography matrix ($H$).
   - **Yellow Badge ("Paper Contour Fallback")**: The system did not find all AprilTags. The system calculated homography from the paper edges.
   - **Red Badge ("Calibration Failed")**: The system cannot detect target boundaries. Reposition the camera or adjust range lighting.

> [!WARNING]
> Do not move, bump, or touch the camera tripod after optical calibration. If the camera moves, click **Before Fire** again to recalculate the baseline.

---

## 5. Live Firing Procedure ("After Fire")

### Manual Trigger Mode
1. Instruct the shooter to fire their assigned rounds.
2. Click the orange **After Fire** (or **Fire**) button immediately after firing stops.
3. The platform executes the following automated pipeline:
   - Captures a fresh optical frame from the camera.
   - Aligns the post-shot frame against the pristine baseline frame using ORB feature matching.
   - Masks out printed graphic edges and AprilTag markers.
   - Detects new bullet hole punctures using dual-method differencing.
   - Calculates the exact sub-pixel centroid coordinates in millimeters.
   - Scores the impact against the target configuration rings or polygon zones.
   - Emits an audible voice callout of the score through the dashboard audio synthesizer.
4. Verify that the new shot impact displays as a numbered circle on the interactive target canvas.

### Round Management Mode
1. Click **Start Round** before the shooter begins a timed drill.
2. The system tracks shots continuously during the firing drill.
3. Click **End Round** when the drill concludes to freeze the score log and calculate final group analytics.

---

## 6. Analyzing Results and Grouping Analytics

The dashboard calculates ballistic telemetry automatically after every detected shot:

```
+-----------------------------------------------------------------------------------+
|  Total Shots: 10   |  Total Score: 94 / 100  |  Mean Score: 9.4  |  Group: 28.4 mm |
+-----------------------------------------------------------------------------------+
|  Mean Point of Impact (MPI):  X = +2.4 mm   |   Y = -1.8 mm                       |
|  Extreme Spread: 32.1 mm                    |   Radial Standard Deviation: 4.2 mm |
+-----------------------------------------------------------------------------------+
```

### Telemetry Definitions
- **MPI (Mean Point of Impact)**: The average center of the shot group relative to the target bullseye ($0, 0$). A non-zero MPI indicates sight misplacement or windage drift.
- **Extreme Spread**: The maximum distance between the two furthest bullet centers in the shot group. Lower values indicate superior weapon accuracy.
- **Score (Integer & Decimal)**: The official ISSF value (e.g., `10`, `9`) and continuous fractional value (e.g., `10.4`) based on radial proximity.

---

## 7. Reviewing Line-Break Boundary Shots

When a bullet hole touches or overlaps the boundary between two scoring zones:

1. The system applies the **Tangential Caliber Gauge Rule**:
   $$\text{Distance to Edge} = \text{Distance to Center} - \text{Bullet Radius} - \text{Ring Radius}$$
2. If the bullet edge touches or crosses the line ($\text{Distance to Edge} \le 0$), the system awards the higher point value.
3. If the localization uncertainty exceeds the confidence threshold, the shot displays an amber review flag in the **Shot Table**.
4. To confirm or override an amber flag:
   - Click the shot row in the table.
   - Inspect the high-resolution zoomed impact preview.
   - Click **Confirm Score** to accept the machine score, or enter a manual value and click **Override**.

---

## 8. Exporting Session Reports

1. Switch role to **Instructor**.
2. Click **Export Session** in the upper action bar.
3. Select the export format:
   - **CSV Export**: Downloads raw shot coordinates ($X_{\text{mm}}, Y_{\text{mm}}$), timestamps, scores, and shooter metadata.
   - **Target Report (Print / PDF)**: Generates a printable qualification sheet showing the rendered target canvas, MPI crosshairs, grouping statistics, and shooter sign-off fields.
4. Click **Download**.

---

## 9. Mobile App Operation

Shooters and field instructors can connect Android mobile devices to the workstation:

1. Ensure the Android device connects to the same local Wi-Fi or LAN as the host workstation.
2. Open the **TARIS Mobile** application on Android.
3. On the web dashboard, open the **Pair Mobile Device** modal to display the one-time pairing QR code.
4. In the mobile app, scan the QR code.
5. The mobile app pairs immediately and provides:
   - Real-time shot canvas rendering.
   - Live score stream and shot table.
   - Audio feedback for impacts.
   - Shooter profile history.
