# REST API and WebSocket Specification

This document defines the REST API endpoints and the real-time WebSocket messaging protocol for the TARIS platform.

---

## 1. Protocol Overview and Conventions

- **Base URL**: `http://localhost:8000/api/v1`
- **WebSocket URL**: `ws://localhost:8000/ws/session/{session_id}`
- **Data Format**: All request and response bodies use JSON (`Content-Type: application/json`).
- **Date Format**: ISO 8601 extended format (`YYYY-MM-DDTHH:MM:SSZ` or `YYYY-MM-DD`).
- **Error Format**: Standard RFC 7807 problem details:
  ```json
  {
    "detail": "Descriptive error message"
  }
  ```

---

## 2. Session Management Endpoints

### Create Session
- **Route**: `POST /api/v1/sessions`
- **Summary**: Creates a new shooting session record.
- **Request Body**:
  ```json
  {
    "name": "Alpha Squad Grouping Test",
    "description": "Standard 5-shot grouping verification",
    "target_type": "figure_eleven",
    "bullet_caliber": 5.56,
    "session_range": "25m",
    "drill_type": "Grouping",
    "bullets_per_drill": 5,
    "unit_number": "1st Battalion",
    "target_count": 20
  }
  ```
- **Response**: `200 OK` (`SessionResponse` object)

### List Sessions
- **Route**: `GET /api/v1/sessions`
- **Summary**: Returns an array of session records.
- **Query Parameters**:
  - `status` (optional, string): Filter by `active`, `completed`, or `paused`.
  - `skip` (optional, integer): Offset for pagination (default: `0`).
  - `limit` (optional, integer): Maximum records to return (default: `50`).
- **Response**: `200 OK` (Array of `SessionResponse`)

### Get Session by ID
- **Route**: `GET /api/v1/sessions/{session_id}`
- **Summary**: Retrieves complete session metadata, attached images, and points.
- **Response**: `200 OK` (`SessionResponse`) or `404 Not Found`

### Get Session Statistics
- **Route**: `GET /api/v1/sessions/{session_id}/statistics`
- **Summary**: Returns aggregated score statistics, group size, and MPI coordinates.
- **Response**: `200 OK`
  ```json
  {
    "total_shots": 10,
    "mean_score": 9.4,
    "total_score": 94,
    "group_size_mm": 28.45,
    "mean_point_of_impact": {
      "x_mm": 1.25,
      "y_mm": -0.80
    },
    "extreme_spread_mm": 32.10
  }
  ```

---

## 3. Optical Ingestion and Camera Endpoints

### Capture Baseline Reference ("Before Fire")
- **Route**: `POST /api/v1/camera/before_fire`
- **Summary**: Captures a pristine frame, detects AprilTags, and saves the calibrated baseline image.
- **Query Parameters**:
  - `session_id` (required, string): UUID of the active session.
  - `target_type` (optional, string): Target profile identifier (default: `figure_eleven`).
- **Response**: `200 OK`
  ```json
  {
    "status": "success",
    "calibration_method": "apriltag",
    "baseline_image_url": "/uploads/baseline_f47ac10b.jpg",
    "matrix_h_available": true
  }
  ```

### Detect Shots Post-Fire ("After Fire")
- **Route**: `POST /api/v1/camera/fire`
- **Summary**: Captures a post-shot frame, aligns to baseline, detects holes, scores impacts, and broadcasts telemetry.
- **Query Parameters**:
  - `session_id` (required, string): Active session UUID.
  - `shooter_id` (optional, string): Assigned shooter identifier.
  - `lane` (optional, integer): Shooting lane number.
- **Response**: `200 OK` (`DetectionPipelineResponse`)
  ```json
  {
    "success": true,
    "shots_detected": 1,
    "shots": [
      {
        "shot_number": 1,
        "x_calibrated": 12.45,
        "y_calibrated": -4.20,
        "distance_to_center_mm": 13.14,
        "score": 10,
        "decimal_score": 10.6,
        "zone_name": "Inner Bullseye",
        "is_valid": true
      }
    ],
    "capture_image_url": "/uploads/capture_fire_f47ac10b_1718000000.jpg"
  }
  ```

### Lane Camera Mappings
- **Route**: `GET /api/v1/camera/mappings`
- **Summary**: Lists all lane-to-camera bindings.
- **Route**: `POST /api/v1/camera/mappings`
- **Summary**: Binds a specific camera source (index or RTSP URI) to a lane number.
- **Request Body**:
  ```json
  {
    "lane_id": 1,
    "camera_source": "0"
  }
  ```

---

## 4. Personnel and Unit Roster Endpoints

### List Shooters
- **Route**: `GET /api/v1/units/shooters`
- **Summary**: Returns all registered shooters in the database.

### Register Shooter
- **Route**: `POST /api/v1/units/shooters`
- **Request Body**:
  ```json
  {
    "unit_number": "Alpha Coy",
    "shooter_id": "SN-84920",
    "shooter_name": "John Doe",
    "rank": "Corporal",
    "badge_number": "B-104",
    "current_weapon": "INSAS 5.56mm"
  }
  ```

### Seed Demo Data
- **Route**: `POST /api/v1/units/seed`
- **Summary**: Seeds test units and shooters if the database is unpopulated. Idempotent.

---

## 5. Real-Time WebSocket Protocol

### Connection URL
```
ws://localhost:8000/ws/session/{session_id}
```

### Handshake and Lifecycle
1. The client establishes a standard WebSocket handshake.
2. The server registers the client connection in [`ConnectionManager`](../../backend/src/visualization/ws_manager.py).
3. The server pushes real-time events to all connected clients in the session.
4. Clients send `{ "type": "PING" }` every 30 seconds to maintain heartbeat; server replies `{ "type": "PONG" }`.

### Event Types and Message Formats

#### 1. Impact Detected (`SHOT_DETECTED`)
Broadcast immediately after the vision engine localizes a new bullet hole:
```json
{
  "type": "SHOT_DETECTED",
  "data": {
    "session_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    "shooter_id": "SN-84920",
    "lane": 1,
    "shot_number": 4,
    "x_calibrated": -15.42,
    "y_calibrated": 22.18,
    "distance_to_center_mm": 27.01,
    "score": 9,
    "decimal_score": 9.3,
    "zone_name": "Ring 9",
    "is_valid": true,
    "uncertainty_sigma_mm": 0.18,
    "created_at": "2026-10-16T10:30:00Z"
  }
}
```

#### 2. Baseline Image Ready (`BASELINE_UPLOADED`)
Broadcast when a new pristine reference is calibrated:
```json
{
  "type": "BASELINE_UPLOADED",
  "data": {
    "session_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    "image_url": "/uploads/baseline_f47ac10b.jpg",
    "calibration_status": "calibrated",
    "method": "apriltag"
  }
}
```

#### 3. Round State Events (`ROUND_STARTED` / `ROUND_ENDED`)
Broadcast when an instructor starts or stops a timed drill:
```json
{
  "type": "ROUND_STARTED",
  "data": {
    "session_id": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
    "timestamp": "2026-10-16T10:32:00Z"
  }
}
```
