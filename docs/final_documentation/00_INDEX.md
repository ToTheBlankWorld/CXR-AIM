# Master Documentation Index

This directory contains the final technical and operational documentation for the **Target Alignment, Registration & Impact Scoring (TARIS)** platform.

This documentation serves two audiences:
1. **System Users**: Range officers, instructors, technicians, and shooters.
2. **Software Developers**: Backend engineers, computer vision developers, frontend engineers, mobile developers, and system administrators.

---

## Simplified Technical English (ASD-STE100) Compliance

This documentation set follows the principles of the **ASD-STE100 (Simplified Technical English)** standard at approximately 80 percent compliance.

### Applied Rules
- **Short Sentences**: Descriptive sentences contain 25 words or fewer. Procedural sentences contain 20 words or fewer.
- **Active Voice**: The subject performs the action. Passive voice is minimized.
- **Imperative Mood**: All procedural steps use direct imperative verbs (for example: *Click*, *Start*, *Select*, *Verify*).
- **Consistent Vocabulary**: Each technical term has one single meaning across all documents.
- **Clear Structure**: Information is organized into numbered procedural steps, condition lists, and descriptive tables.
- **Standardized Notices**: Critical information uses standard GitHub alert callouts (`NOTE`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`).

### Engineering Terminology Exception (20% Allowance)
The 20 percent non-STE allowance preserves standard software and mathematical terms. Terms such as *homography matrix*, *RANSAC*, *SSIM*, *FastAPI*, *Zustand*, *WebSocket*, and *Docker* remain in standard technical form.

---

## Document Map

| Document | Primary Audience | Description |
| :--- | :--- | :--- |
| [01_SYSTEM_DESCRIPTION.md](01_SYSTEM_DESCRIPTION.md) | All | System purpose, core capabilities, architecture overview, and technology stack. |
| [02_USER_OPERATING_MANUAL.md](02_USER_OPERATING_MANUAL.md) | Users / Operators | Complete operational workflows for shooters, instructors, and technicians. |
| [03_HARDWARE_AND_CAMERA_GUIDE.md](03_HARDWARE_AND_CAMERA_GUIDE.md) | Technicians / Engineers | Camera selection, optical alignment, lens distortion audit, and AprilTag mounting. |
| [04_SOFTWARE_ARCHITECTURE_REFERENCE.md](04_SOFTWARE_ARCHITECTURE_REFERENCE.md) | Developers | Full-stack software architecture across backend, web dashboard, and Android app. |
| [05_COMPUTER_VISION_PIPELINE_REFERENCE.md](05_COMPUTER_VISION_PIPELINE_REFERENCE.md) | CV Developers | Method C mathematical reference (scale-space Hessian curvature, Jacobian scale field, sub-pixel localization). |
| [06_API_AND_WEBSOCKET_SPECIFICATION.md](06_API_AND_WEBSOCKET_SPECIFICATION.md) | Developers / Integrators | REST API routes, Pydantic schemas, and real-time WebSocket protocol. |
| [07_DATABASE_AND_STORAGE_SPECIFICATION.md](07_DATABASE_AND_STORAGE_SPECIFICATION.md) | Developers / DBA | PostgreSQL/SQLite data models, ER diagrams, persistence rules, and file layout. |
| [08_TARGET_CONFIGURATION_MANUAL.md](08_TARGET_CONFIGURATION_MANUAL.md) | Technicians / Developers | JSON target profile schema, geometry definitions, and custom target creation. |
| [09_DEPLOYMENT_AND_MAINTENANCE_RUNBOOK.md](09_DEPLOYMENT_AND_MAINTENANCE_RUNBOOK.md) | DevOps / Developers | Setup instructions, startup scripts, Docker configuration, and logs. |
| [10_TESTING_AND_VERIFICATION_GUIDE.md](10_TESTING_AND_VERIFICATION_GUIDE.md) | QA / Developers | Unit testing, synthetic localization benchmark, and validation procedures. |
| [11_TROUBLESHOOTING_AND_MAINTENANCE.md](11_TROUBLESHOOTING_AND_MAINTENANCE.md) | All | Fault isolation flowcharts, common errors, root causes, and corrective actions. |
| [12_MODERN_BACKEND_PIPELINE.md](12_MODERN_BACKEND_PIPELINE.md) ([PDF](12_MODERN_BACKEND_PIPELINE.pdf)) | Developers / CV Engineers | Unified 12-stage modern pipeline reference (Tier A calibration, Tier B real-time scoring <50ms, DAG architecture). |

---

## Glossary of Approved Terms

| Term | Approved Definition | Disapproved Synonyms |
| :--- | :--- | :--- |
| **Baseline Image** | The clean image of the target before shots are fired. | Reference frame, pristine frame, zero frame |
| **Fire Frame** | The image captured immediately after a shot or burst. | After frame, post-shot frame, current image |
| **Homography ($H$)** | The 3x3 projective transformation matrix from pixel coordinates to physical millimeters. | Perspective matrix, warp mapping |
| **Detect-then-Transform** | Localizing impacts in raw sensor pixels and projecting coordinate centroids through homography $H$. | Warp-then-detect, resampled detection |
| **Method C** | The primary differencing method based on scale-space Determinant of Hessian curvature and Jacobian scale fields. | Hessian method, DoH differencing |
| **Impact / Hole** | The physical bullet puncture in the target paper. | Shot hole, strike, bullet penetration |
| **Session** | A timed shooting activity linked to a shooter, lane, target, and weapon. | Match, drill run, round |
| **Line-Break** | A shot condition where the bullet edge touches or breaks a scoring ring boundary. | Gauge touch, ring tangent |
| **MPI** | Mean Point of Impact: the geometric center of all shot coordinates in a session. | Group center, average point |
| **Extreme Spread** | The maximum distance between any two shot centers in a shot group. | Group size, maximum dispersion |
| **Start** | To make a system, service, or process begin operation. | Spin up, launch, kick off, fire up |
| **Stop** | To make a system, service, or process end operation. | Kill, terminate, halt |
