# TARIS — Resource & Camera Matrix (Stage 4, discovery-only)

Date: 2026-10-17 · Branch `main` · HEAD `ade6f1ba98b4` · **Read-only audit — no code changed**

Ground truth for the resource/camera terminology used by requirements R1, R5, R6, R7, R9, R11. This document
records **only** entities, endpoints and behaviors that exist in the repository, with citations; anything the product
asked for that does not exist is labeled as such (and flagged for clarification in `PRODUCT-REQUIREMENTS.md`).

---

## 1. Actual domain resources (as modeled)

| Resource / entity | Definition | Has identity? | Control surface | Notes |
|---|---|---|---|---|
| Session | `backend/app/models/models.py` (`Session`; fields incl. `status`, `target_type`, `bullet_caliber`, `session_range`, `drill_type`, `bullets_per_drill`, `unit_number`, `session_date`, `target_count`) | `id` (UUID) | create: `main.py:442`, `main.py:2277`; start: `main.py:2517`; close: `main.py:2545` | `status` in {active, completed, setup, paused}; legacy create auto-completes other active sessions (`main.py:449-453`); wizard create uses `status="setup"` (`main.py:2313`) and start flips to active |
| Unit | **No entity.** A unit is a string (`UnitShooter.unit_number`; e.g. "Delta-3", "1A", "1B") | string only | CSV import `main.py:2054`; seed `main.py:2574`; bulk listing `main.py:2681` | No unit CRUD, no unit→instructor assignment (R3/R8 blocked on this) |
| Shooter (roster row) | `UnitShooter` (`unit_number`, `shooter_id` unique, name, rank, badge, status, current_weapon, joined_date, avatar_url) | `id` + `shooter_id` | roster read `main.py:2263-2272`; personnel `main.py:2333,2844`; status PATCH `main.py:2419-2438` (auto-creates rows for unknown ids, `main.py:2403-2411`) | Also a separate `Shooter` concept exists for the seeded device/roster demo; `UnitShooter` is the roster table |
| Lane | **No entity.** Integer lane numbers; UI offers 1–20 (`TechnicianDashboard.tsx:647`) | integer | implicit | Used by lane assignments and camera mappings |
| Lane assignment | `LaneAssignment` (`session_id`, `lane`, `target_id`, `shooter_id`) | per (session,lane) | save: `main.py:2441` (delete-all + insert), read: `main.py:2471` | **Written by the wizard at session creation only**; live reassignment is client-localStorage (defect R12-C) |
| Camera mapping | `LaneCameraMapping` (`lane_id` unique, `camera_source`) | per lane | upsert `main.py:1588`; read `main.py:1557,1563` | Global (not session-scoped); `camera_source` is a device index like "0" or a stream URL/IP |
| Camera (runtime) | **Single global `camera_service` instance** (not a DB entity) | no | start/stop/ping/test/calibrate/… `main.py:1523-2049` | One live camera at a time, globally; mappings do not create concurrent cameras |
| Target definition | JSON files `configs/targets/*.json` (`TargetDefinition`; width/height mm, rings, bullseyes, scoring regions) | file id | list/get/create/delete `main.py:474,659,500,674`; consumed by scoring & geometry (`load_target_definition`) | Created by the Target Designer (base64 preview + AprilTag calibration at `main.py:533-645`) |
| TBAS blueprint | External vector-blueprint directory (`settings.BLUEPRINTS_DIR = D:\Gitam\...\Target-Blueprint-Authoring-System\blueprints`, `config.py:74`; id `settings.BLUEPRINT_ID` `config.py:73`) | folder/JSON | legacy listing `/pipeline/blueprints` (`routers/pipeline.py:165-186`); selected per-detect via `blueprint_id` form field (`main.py:1142`) | Distinct from target definitions; used for silhouette masking in the modern pipeline; **no upload/package flow in the app** |
| Image | `Image` rows (`session_id`, `image_type` ∈ {baseline, capture}, `file_path`, `metadata_json`); files in `settings.UPLOAD_DIR` ("uploads", `config.py:22`) | `id` | written at baseline upload (`main.py:797-852`), detect upload (`main.py:1034-1041`), fire (`main.py:1919-1926`), calibrate/before-fire/rounds; served via `/static/uploads` (`main.py:426`) | Full frames only; **no crop entity and no shot↔image link**; no deletion/TTL (R5/R6) |
| Shot (impact) | `SessionPoint` (`session_id`, `shooter_id`, `lane`, `shot_number`, x/y calibrated, `distance_to_center_mm`, `score`, `decimal_score`, `zone_name`, `is_valid`) | `id` | detect `main.py:1131`, list `main.py:1235`, review `main.py:1240`, update `main.py:1270`, delete `main.py:1337` | `boundary_status` is **not a column** — scoring computes it (`src/scoring/zone_scoring.py:187`) but the persistence path drops it (`main.py:333-336`) and the serializer returns `None` (`main.py:291`) |
| Shooter history record | `ShooterSessionRecord` (seeded demo analytics per shooter) | `id` | only via profile endpoint `main.py:2982` | Source of the "Grouping/Application/Moving/Snap" history columns |
| Mobile device | `MobileDevice`, `MobilePairingSession` | `id` | pairing `mobile.py:153,204`; registry `mobile.py:504-614` | The only "capacity" in the product is the mobile **device limit** (`mobile.py:81`, `_device_limit_reached`) — a different domain than range resources |

## 2. Requested term → actual concept (R7/R9/R11)

| Requested term | Exists? | Actual concept | Consequence |
|---|---|---|---|
| "Cameras" (plural, selectable) | Partially | One global live camera + per-lane mapping rows | A camera *list* can be rendered from mappings; concurrent multi-camera is not supported |
| "Target stands" | **No** | — | Needs product definition before any model |
| "Boards" | **No** | — | Needs product definition before any model |
| "Holes" | As detections only | Bullet impacts = `SessionPoint` rows | Not an allocatable resource |
| "Max available resources" (capacity) | **No** | Nothing; only per-session `target_count` (default 20) and the mobile device limit | Capacity model is net-new |

## 3. Camera endpoint matrix (all verified against `backend/app/main.py`)

| Endpoint | Method | Parameters | Auth | Role gate | Actual behavior |
|---|---|---|---|---|---|
| `/api/v1/camera/start` | POST | `source="0"`, `session_id`, `width`, `height` | None | None | Starts the single global camera at the given source/resolution; optionally binds the active session (`main.py:1523-1535`) |
| `/api/v1/camera/stop` | POST | — | None | None | Stops the global camera (`main.py:1537-1540`) |
| `/api/v1/camera/ping` | GET | — | None | None | Returns `{online, width, height}` of the running service — it does **not** probe a given source, and returns no IP (`main.py:1542-1554`) |
| `/api/v1/camera/test-connection` | POST | `source` | None | None | Probes a source string (`main.py:1574-1575`) |
| `/api/v1/camera/mappings` (+ `/{lane_id}`) | GET | — | None | None | Returns stored lane→source rows; 404 when unmapped (`main.py:1557-1571`) |
| `/api/v1/camera/mappings` | POST | body `{lane_id, camera_source}` | None | None | Upserts a mapping (`main.py:1588`) |
| `/api/v1/camera/stream` | GET | — | **None** | None | MJPEG stream of the single global camera (`main.py:2047-2049`) |
| `/api/v1/camera/calibrate` | POST | session/contour flags | None | None | Calibrates the active session frame (`main.py:1621`) |
| `/api/v1/camera/before_fire` | POST | `session_id`, lane/shooter | None | None | Captures the baseline for a session (`main.py:1675`) |
| `/api/v1/camera/start-round`, `/end-round` | POST | lane/shooter | None | None | Rounds bookkeeping for lanes (`main.py:1734,1754`) |
| `/api/v1/camera/zoom`, `/measure-distance` | POST | — | None | None | Service-level operations (`main.py:1841,1848`) |
| `/api/v1/camera/fire` | POST | `session_id`, lane, shooter | None | None | Grabs a fresh frame from the live camera, persists it as `capture_fire_*` and runs detection (`main.py:1870-1926`) |

## 4. Camera / bandwidth facts relevant to R7 and R11

1. **Single-camera architecture.** `camera_service` is one global object; `is_running`, `current_frame`,
   `is_calibrated`, `active_session_id` describe *the* camera. Lane mappings are storage, not parallelism.
2. **Resolution control is real but capture-level.** The UI's resolution selector (native/3840×2160/1920×1080/1280×720/640×480,
   `TechnicianDashboard.tsx:656-667`) is passed as `width`/`height` query params on `/camera/start`
   (`page.tsx:1623-1625`). It changes the **capture** resolution of the single camera — i.e. what the detector sees —
   not a viewer-only stream. The MJPEG stream and `/camera/fire` both use that same capture.
3. **No per-role or per-viewer stream shaping.** `/camera/stream` has no parameters, no auth, no FPS control and no
   downscaling; if a low-res viewer exists in the future it must either capture lower (pipeline-affecting, protected)
   or add a separate encoding path (new backend work).
4. **No snapshot-only mode.** While the camera is started, the MJPEG generator runs for every connected consumer; a
   session-scoped "snapshots only" behavior does not exist.
5. **No camera IP inventory.** The only place an address exists is the typed `camera_source` (input field / mapping
   row). `ping` returns dimensions only; nothing enumerates discovered cameras.
6. **Frontend exposure:** camera controls are rendered by the technician, instructor and shooter dashboards
   (`TechnicianDashboard.tsx:117-229`, `InstructorDashboard.tsx:347-408`; `ShooterDashboard.tsx` receives the same
   handler props). Nothing in the backend distinguishes these callers.

## 5. Image storage & lifecycle facts relevant to R5 and R6

| Aspect | Current behavior | Evidence |
|---|---|---|
| Write location | `settings.UPLOAD_DIR` (`uploads/`), created on import (`config.py:85`) | `config.py:22,85` |
| Which files exist per shot | Full post-shot frame `capture_fire_{session_id}_{timestamp}.jpg` (JPEG q100) for camera fires; `capture_{session_id}_{timestamp}.jpg` for uploaded files; baseline image per session | `main.py:1912-1916`, `main.py:1024-1041`, `main.py:797-852` |
| DB record | `Image` row per file with `image_type` and small metadata | `main.py:1034-1040`, `main.py:1919-1926` |
| Shot→image association | **None.** `SessionPoint` has no image reference; serializer hardcodes `image_id=None` | `main.py:273` |
| Crops | **None persisted.** "crop" matches in the backend are detection-internal numpy slices only | repository search (all `crop` matches are in CV modules/tests) |
| Deletion / retention | **None** for images. The only file deletion is target preview/config removal | `main.py:704-711` |
| Admin storage setting | **None.** The only runtime setting endpoint is AI-verifier on/off | `main.py:1416-1447` |
| Serving | Unauthenticated static mount `/static/uploads` | `main.py:426` |

## 6. Conclusion for R9 capacity

No configured maxima, no allocation engine, no resource pool (range or otherwise) exists. The only counting
mechanisms in the product are: per-session `target_count`, per-session lane assignments, and the mobile device-limit
(`_device_limit_reached`, `mobile.py:81`). An admin capacity editor therefore requires net-new model + enforcement +
UI, and the resource list itself must be settled first (clarifications C5 in `PRODUCT-REQUIREMENTS.md`).
