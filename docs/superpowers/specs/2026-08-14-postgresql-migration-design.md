# Design Specification: PILSS PostgreSQL Database & Session Points Migration

**Date**: 2026-08-14  
**Status**: Approved with User Corrections  
**Scope**: Backend Database Migration from SQLite (`target_analysis.db`) to PostgreSQL (`postgresql+asyncpg`), Schema Simplification (`session_points`), Seed Dataset Normalization, Historical Ledger Protection, and API Compatibility Layer.

---

## 1. System Architecture & Database Design

The PILSS backend is migrating from local SQLite to PostgreSQL using **SQLAlchemy 2.0 (Async)** driven by **`asyncpg`**.

### Database Connection Strategy
- Primary Connection: `DATABASE_URL` environment variable (default: `postgresql+asyncpg://postgres:postgres@localhost:5432/pilss_db`).
- Engine Initialization: Configured in `app/core/database.py` with async connection pool settings.
- Fallback: Graceful local SQLite fallback when `DATABASE_URL` contains `sqlite`.

---

## 2. Final SQLAlchemy Data Models

```
                              ┌────────────────────────┐
                              │        Session         │
                              └───────────┬────────────┘
                                          │
            ┌─────────────────────────────┼─────────────────────────────┐
            │                             │                             │
┌───────────▼────────────┐   ┌────────────▼───────────┐   ┌─────────────▼──────────┐
│         Image          │   │      SessionPoint      │   │     LaneAssignment     │
│  (baseline & capture)  │   │  (lightweight impacts) │   │ (shooter lane mapping) │
└────────────────────────┘   └────────────┬───────────┘   └────────────────────────┘
                                          │
                                          │ (FK: shooter_id, SET NULL)
                                          ▼
                             ┌────────────────────────┐
                             │       UnitShooter      │
                             │    (unit rosters)      │
                             └────────────┬───────────┘
                                          │
                                          │ (FK: shooter_id, RESTRICT)
                                          ▼
                             ┌────────────────────────┐
                             │  ShooterSessionRecord  │
                             │   (historical ledger)  │
                             └────────────────────────┘
```

### Table Specifications

#### A. `Session` (`sessions`)
```python
class Session(Base):
    __tablename__ = "sessions"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    name = Column(String(255), nullable=False)
    description = Column(String(1024), nullable=True)
    status = Column(String(50), nullable=False, default="active") # active, completed, paused
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    target_type = Column(String(50), nullable=False, default="figure_eleven")
    bullet_caliber = Column(Float, nullable=False, default=5.56)
    session_range = Column(String(50), nullable=True)
    drill_type = Column(String(50), nullable=True)
    bullets_per_drill = Column(Integer, nullable=True)
    session_date = Column(Date, nullable=True)
    unit_number = Column(String(50), nullable=True)
    target_count = Column(Integer, nullable=False, default=20)

    images = relationship("Image", back_populates="session", cascade="all, delete-orphan")
    points = relationship("SessionPoint", back_populates="session", cascade="all, delete-orphan")
    lane_assignments = relationship("LaneAssignment", back_populates="session", cascade="all, delete-orphan")
    session_records = relationship("ShooterSessionRecord", back_populates="session")
```

#### B. `SessionPoint` (`session_points`) — *Replaces heavy `shots` + `detections`*
```python
class SessionPoint(Base):
    __tablename__ = "session_points"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    image_id = Column(String(36), ForeignKey("images.id", ondelete="SET NULL"), nullable=True)
    shooter_id = Column(String(50), ForeignKey("unit_shooters.shooter_id", ondelete="SET NULL"), nullable=True, index=True) # Nullable for unassigned/anonymous range testing
    lane = Column(Integer, nullable=True)
    shot_number = Column(Integer, nullable=False)
    x_calibrated = Column(Float, nullable=False)
    y_calibrated = Column(Float, nullable=False)
    distance_to_center_mm = Column(Float, nullable=True)
    score = Column(Integer, nullable=True)
    decimal_score = Column(Float, nullable=True)
    zone_name = Column(String(50), nullable=True)
    is_valid = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    session = relationship("Session", back_populates="points")
    image = relationship("Image")
    shooter = relationship("UnitShooter")
```

#### C. `UnitShooter` (`unit_shooters`)
```python
class UnitShooter(Base):
    __tablename__ = "unit_shooters"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    unit_number = Column(String(50), nullable=False, index=True)
    shooter_id = Column(String(50), unique=True, nullable=False, index=True) # Unique canonical ID
    shooter_name = Column(String(255), nullable=False)
    rank = Column(String(50), nullable=True, default="Pvt")
    badge_number = Column(String(50), nullable=True)
    status = Column(String(50), nullable=False, default="Ready") # Active, Ready, Pending, Absent
    current_weapon = Column(String(100), nullable=True, default="INSAS")
    joined_date = Column(Date, nullable=True)
    avatar_url = Column(String(512), nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    session_records = relationship("ShooterSessionRecord", back_populates="shooter")
```

#### D. `ShooterSessionRecord` (`shooter_session_records`) — *Historical Ledger Integrity Protected*
```python
class ShooterSessionRecord(Base):
    __tablename__ = "shooter_session_records"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    shooter_id = Column(String(50), ForeignKey("unit_shooters.shooter_id", ondelete="RESTRICT"), nullable=False, index=True)
    unit_number = Column(String(50), nullable=False)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="SET NULL"), nullable=True, index=True)
    session_date = Column(Date, nullable=False)
    status = Column(String(50), nullable=False, default="Present") # Present, Absent
    grouping_score = Column(Float, nullable=True)
    application_score = Column(Float, nullable=True)
    moving_score = Column(Float, nullable=True)
    snap_score = Column(Float, nullable=True)
    total_score = Column(Float, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    shooter = relationship("UnitShooter", back_populates="session_records")
    session = relationship("Session", back_populates="session_records")
```

#### E. `LaneAssignment` (`lane_assignments`)
```python
class LaneAssignment(Base):
    __tablename__ = "lane_assignments"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    lane = Column(Integer, nullable=False)
    target_id = Column(String(50), nullable=False)
    shooter_id = Column(String(50), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    session = relationship("Session", back_populates="lane_assignments")
```

#### F. `LaneCameraMapping` (`lane_camera_mappings`)
```python
class LaneCameraMapping(Base):
    __tablename__ = "lane_camera_mappings"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    lane_id = Column(Integer, unique=True, index=True, nullable=False)
    camera_source = Column(String(512), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
```

#### G. `Image` (`images`)
```python
class Image(Base):
    __tablename__ = "images"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    image_type = Column(String(50), nullable=False) # baseline, capture, key_frame
    file_path = Column(String(512), nullable=False)
    metadata_json = Column(JSON, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    session = relationship("Session", back_populates="images")
```

---

## 3. Database Indexes

To maintain instant query response times for multi-lane live tracking and dashboard analytics, the following indexes are declared:

1. `session_points`: `idx_session_points_session_id`, `idx_session_points_shooter_id`
2. `shooter_session_records`: `idx_shooter_records_shooter_id`, `idx_shooter_records_session_id`
3. `unit_shooters`: `idx_unit_shooters_unit_number`, `idx_unit_shooters_shooter_id` (Unique)
4. `lane_camera_mappings`: `idx_camera_mappings_lane_id` (Unique)

---

## 4. Deterministic Seed Dataset & Real-Time Test User

### 10 Canonical Demo Shooters
Resolved all duplicate IDs (`DEMO001` replaced with distinct canonical IDs):

| Shooter ID | Name | Unit | Rank | Weapon | Joined Date |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`4471`** | K. VENKATESHWARAN | Delta-3 | Pvt | INSAS | 2026-02-01 |
| **`4472`** | S. RAMACHANDRAN | Delta-3 | Pvt | INSAS | 2026-01-15 |
| **`4473`** | M. THANGAVELU | Delta-3 | Pvt | INSAS | 2026-03-01 |
| **`4474`** | P. BALASUBRAMANIAN | Delta-3 | Pvt | INSAS | 2026-04-01 |
| **`4475`** | R. KARTHIK | Delta-3 | Pvt | INSAS | 2026-02-15 |
| **`P001`** | Pvt Kumar | Unit 1A | Pvt | INSAS | 2026-02-01 |
| **`P002`** | Pvt Singh | Unit 1A | Pvt | INSAS | 2026-02-10 |
| **`P003`** | Pvt Ali | Unit 1A | Pvt | INSAS | 2026-03-05 |
| **`P004`** | Pvt Khan | Unit 1A | Pvt | INSAS | 2026-03-20 |
| **`P006`** | Pvt Patil | Unit 1B | Pvt | INSAS | 2026-01-10 |

- Each of the 10 demo shooters will have **~22 historical records** (Feb–Jul 2026) with realistic score variations (Grouping, Application, Moving, Snap, Total).

### 1 Dedicated Real-Time Test User
- **Shooter ID**: `LIVE_TEST_01`
- **Name**: `Cadet Live Tester`
- **Unit**: `Demo Unit`
- **Rank**: `Cadet`
- **Weapon**: `INSAS`
- **Initial State**: Clean slate (0 historical fake records). Used exclusively for live CV camera detection → `session_points` → PostgreSQL → WebSocket real-time testing.

---

## 5. Local Reproducible Image Storage Strategy

1. **Offline & Reproducible Profile Avatars**:
   - Avatars are generated locally as high-contrast SVG / PNG placeholder assets inside `backend/uploads/avatars/<shooter_id>.png`. Zero external network calls or web downloads during seeding!
2. **Filesystem Structure**:
   ```
   backend/uploads/
   ├── avatars/
   │   ├── 4471.png
   │   ├── 4472.png
   │   └── LIVE_TEST_01.png
   └── sessions/
       └── <session_id>/
           ├── before_baseline.jpg
           └── after_session.jpg
   ```
3. **Metadata & URL Handling**:
   - `avatar_url`: `/uploads/avatars/<shooter_id>.png`
   - `file_path`: Relative disk path stored in `images` table and served via `FastAPI StaticFiles`.

---

## 6. API Endpoint Compatibility & Testing Layer

All 8 database endpoints maintain 100% backward-compatible Pydantic request/response interfaces:

1. **`POST /api/v1/shots/detect`**: Performs in-memory CV contour calculation; writes `SessionPoint` to PostgreSQL; returns standard `ShotResponse` mapping `x` -> `x_calibrated` and `y` -> `y_calibrated`.
2. **`GET /api/v1/sessions/{id}/shots`**: Queries `SessionPoint` list and serializes as `List[ShotResponse]`.
3. **`GET /api/v1/shots/review`**: Queries `SessionPoint` where `is_valid == False`.
4. **`PATCH /api/v1/shots/{id}/recalculate`**: Updates `x_calibrated`, `y_calibrated`, `distance_to_center_mm`, and `score` on `SessionPoint`.
5. **`DELETE /api/v1/shots/{id}`**: Deletes target `SessionPoint`.
6. **`GET /api/v1/sessions/{id}/export-telemetry`**: Generates CSV/JSON telemetry from `SessionPoint`.
7. **`POST /api/v1/sessions/import-csv`**: Imports historical data into `SessionPoint` and `ShooterSessionRecord`.
8. **`POST /api/v1/units/seed`**: Seeds the 10 canonical demo shooters, 22 session records per shooter, local avatars, and the real-time test user.

---

## 7. Migration Sequence & Testing Strategy

1. **Phase 1: Environment & Engine Config**: Add PostgreSQL settings & initialize connection in `app/core/config.py` and `app/core/database.py`.
2. **Phase 2: ORM Model Updates**: Replace `Shot` and `Detection` in `app/models/models.py` with `SessionPoint`; update FKs and Date types on `Session`, `UnitShooter`, and `ShooterSessionRecord`.
3. **Phase 3: Schemas & Compatibility**: Update Pydantic schemas in `app/schemas/schemas.py`.
4. **Phase 4: Endpoint Queries & In-Memory Pipeline**: Update CRUD operations in `app/main.py`.
5. **Phase 5: Offline Seeding Script & Real-Time Test User**: Implement `seed_unit_data_endpoint` with 10 canonical shooters + local avatars + `LIVE_TEST_01`.
6. **Phase 6: Integration & Regression Testing**: Run automated pytest suite to verify 100% schema response compatibility against PostgreSQL.
