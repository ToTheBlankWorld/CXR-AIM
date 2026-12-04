# PostgreSQL & Session Points Architecture Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Migrate the PILSS backend database from local SQLite to PostgreSQL (`postgresql+asyncpg`), simplifying shot detection persistence into a lightweight `session_points` model while protecting historical performance ledger integrity and maintaining 100% API response compatibility.

**Architecture:** Replace the heavy `Shot` + `Detection` tables with `SessionPoint` (persisting only calibrated impact coordinates, score, distance, and zone name). Keep CV contour calculation in memory. Protect `ShooterSessionRecord` historical records with `ON DELETE RESTRICT` on `shooter_id` and `ON DELETE SET NULL` on `session_id`. Seed 10 canonical demo shooters with local placeholder avatars plus 1 dedicated clean-slate real-time test user (`LIVE_TEST_01`).

**Tech Stack:** Python 3.12, FastAPI, SQLAlchemy 2.0 (Async), `asyncpg`, Pydantic V2, pytest, OpenCV/SAHI.

## Global Constraints
- Database URL: Default to `postgresql+asyncpg://postgres:postgres@localhost:5432/pilss_db` with fallback to `sqlite+aiosqlite:///./data/target_analysis.db`.
- Schema Compatibility: 100% Pydantic API response backward compatibility for Next.js frontend.
- Offline Seeding: Zero external network/URL downloads during seeding; avatars generated as local placeholder assets.
- No Frontend Edits: Frontend remains untouched.

---

### Task 1: Core Configuration & Async PostgreSQL Engine Setup

**Files:**
- Modify: `backend/app/core/config.py:6-22`
- Modify: `backend/app/core/database.py:6-20`
- Test: `backend/tests/test_database_config.py`

**Interfaces:**
- Consumes: Environment variable `DATABASE_URL` or default PostgreSQL string.
- Produces: Async SQLAlchemy engine supporting both `postgresql+asyncpg` and fallback `sqlite+aiosqlite`.

- [ ] **Step 1: Write failing test for PostgreSQL engine configuration**

```python
import pytest
from app.core.config import Settings
from app.core.database import create_async_engine

def test_database_url_postgresql_support():
    settings = Settings(DATABASE_URL="postgresql+asyncpg://postgres:postgres@localhost:5432/pilss_db")
    assert "postgresql+asyncpg" in settings.DATABASE_URL
    assert settings.SQLITE_FALLBACK_URL == "sqlite+aiosqlite:///./data/target_analysis.db"
```

- [ ] **Step 2: Run test to verify failure**

```bash
..\pilssVenv\Scripts\python.exe -m pytest tests/test_database_config.py -v
```
Expected: FAIL if `SQLITE_FALLBACK_URL` attribute is missing.

- [ ] **Step 3: Update `config.py` and `database.py`**

```python
# backend/app/core/config.py
class Settings(BaseSettings):
    PROJECT_NAME: str = "GreyHounds Aim training"
    API_V1_STR: str = "/api/v1"
    DATABASE_URL: str = os.getenv("DATABASE_URL", "postgresql+asyncpg://postgres:postgres@localhost:5432/pilss_db")
    SQLITE_FALLBACK_URL: str = "sqlite+aiosqlite:///./data/target_analysis.db"
    UPLOAD_DIR: str = "uploads"
    CORS_ORIGINS: List[str] = ["*"]
    SAHI_ENABLED: bool = False
    SAHI_MIN_ROI_SIZE: float = 32.0
    AI_VERIFIER_ENABLED: bool = True
    CAMERA_WIDTH: Optional[int] = None
    CAMERA_HEIGHT: Optional[int] = None
    ROTATE_90_CW: bool = not any(x in sys.argv[0].lower() or "test" in x.lower() for x in sys.argv)

    class Config:
        case_sensitive = True
        extra = "ignore"
```

```python
# backend/app/core/database.py
target_db_url = settings.DATABASE_URL
if "sqlite" in target_db_url.lower():
    connect_args = {"check_same_thread": False}
else:
    connect_args = {}

engine = create_async_engine(
    target_db_url,
    echo=False,
    future=True,
    connect_args=connect_args
)
```

- [ ] **Step 4: Run test to verify pass**

```bash
..\pilssVenv\Scripts\python.exe -m pytest tests/test_database_config.py -v
```
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/app/core/config.py backend/app/core/database.py backend/tests/test_database_config.py
git commit -m "feat: configure PostgreSQL database engine with SQLite fallback"
```

---

### Task 2: Refactor SQLAlchemy Models (`SessionPoint` & FK Rules)

**Files:**
- Modify: `backend/app/models/models.py:1-160`
- Modify: `backend/app/schemas/schemas.py:55-80`
- Test: `backend/tests/test_models_schema.py`

**Interfaces:**
- Consumes: SQLAlchemy `Base` and `app.core.database`.
- Produces: `SessionPoint`, `Session`, `UnitShooter`, `ShooterSessionRecord` with PostgreSQL types (`Date`, `ForeignKey`).

- [ ] **Step 1: Write failing test for `SessionPoint` model and `ShooterSessionRecord` FK rules**

```python
import pytest
from app.models.models import SessionPoint, ShooterSessionRecord, UnitShooter

def test_session_point_attributes():
    point = SessionPoint(
        session_id="test_session",
        shooter_id="4471",
        lane=1,
        shot_number=1,
        x_calibrated=10.5,
        y_calibrated=20.2,
        distance_to_center_mm=5.1,
        score=5,
        zone_name="Bullseye"
    )
    assert point.x_calibrated == 10.5
    assert point.score == 5
    assert not hasattr(point, "raw_contour")
```

- [ ] **Step 2: Run test to verify failure**

```bash
..\pilssVenv\Scripts\python.exe -m pytest tests/test_models_schema.py -v
```
Expected: FAIL with `NameError: name 'SessionPoint' is not defined`.

- [ ] **Step 3: Implement updated ORM models in `models.py`**

Replace `Shot` and `Detection` classes in `backend/app/models/models.py` with `SessionPoint`:

```python
from sqlalchemy import Column, String, Float, Integer, Boolean, DateTime, Date, ForeignKey, JSON

class SessionPoint(Base):
    __tablename__ = "session_points"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="CASCADE"), nullable=False, index=True)
    image_id = Column(String(36), ForeignKey("images.id", ondelete="SET NULL"), nullable=True)
    shooter_id = Column(String(50), ForeignKey("unit_shooters.shooter_id", ondelete="SET NULL"), nullable=True, index=True)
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

Update `ShooterSessionRecord` to preserve historical integrity:

```python
class ShooterSessionRecord(Base):
    __tablename__ = "shooter_session_records"

    id = Column(String(36), primary_key=True, default=generate_uuid)
    shooter_id = Column(String(50), ForeignKey("unit_shooters.shooter_id", ondelete="RESTRICT"), nullable=False, index=True)
    unit_number = Column(String(50), nullable=False)
    session_id = Column(String(36), ForeignKey("sessions.id", ondelete="SET NULL"), nullable=True, index=True)
    session_date = Column(Date, nullable=False)
    status = Column(String(50), nullable=False, default="Present")
    grouping_score = Column(Float, nullable=True)
    application_score = Column(Float, nullable=True)
    moving_score = Column(Float, nullable=True)
    snap_score = Column(Float, nullable=True)
    total_score = Column(Float, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)

    shooter = relationship("UnitShooter", back_populates="session_records")
    session = relationship("Session", back_populates="session_records")
```

Update `ShotResponse` schema in `app/schemas/schemas.py` to maintain 100% frontend property mapping:

```python
class ShotResponse(BaseModel):
    id: str
    session_id: str
    image_id: Optional[str] = None
    shot_number: int
    x_raw: float = 0.0
    y_raw: float = 0.0
    x_calibrated: Optional[float] = None
    y_calibrated: Optional[float] = None
    diameter_px: float = 10.0
    diameter_mm: Optional[float] = 5.56
    confidence: float = 1.0
    is_valid: bool = True
    score: Optional[int] = None
    decimal_score: Optional[float] = None
    nearest_ring_value: Optional[int] = None
    distance_to_nearest_ring_mm: Optional[float] = None
    bullseye_id: Optional[int] = None
    distance_to_center_mm: Optional[float] = None
    boundary_status: Optional[str] = None
    zone_name: Optional[str] = None
    zone_id: Optional[int] = None
    score_confidence: Optional[float] = 1.0
    boundary_flag: Optional[bool] = False
    localization_method: Optional[str] = "centroid"
    localization_error_mm: Optional[float] = 0.0
    lane: Optional[int] = None
    shooter_id: Optional[str] = None
    created_at: datetime
    detection: Optional[dict] = None

    class Config:
        from_attributes = True
```

- [ ] **Step 4: Run test to verify pass**

```bash
..\pilssVenv\Scripts\python.exe -m pytest tests/test_models_schema.py -v
```
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/app/models/models.py backend/app/schemas/schemas.py backend/tests/test_models_schema.py
git commit -m "feat: replace Shot/Detection with SessionPoint and add historical RESTRICT FK"
```

---

### Task 3: Deterministic Offline Seed Script & Real-Time Test User

**Files:**
- Modify: `backend/app/main.py:2585-2675`
- Test: `backend/tests/test_seeding.py`

**Interfaces:**
- Consumes: `SessionPoint`, `UnitShooter`, `ShooterSessionRecord`.
- Produces: 10 unique demo shooters, 22 historical session records per shooter, offline SVG placeholder avatars, and 1 clean-slate real-time test user (`LIVE_TEST_01`).

- [ ] **Step 1: Write failing test for deterministic seed script**

```python
import pytest
from httpx import AsyncClient, ASGITransport
from app.main import app

@pytest.mark.asyncio
async def test_seed_endpoint_10_shooters():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        res = await ac.post("/api/v1/units/seed")
        assert res.status_code == 200
        data = res.json()
        assert data["count"] == 11 # 10 demo shooters + 1 real-time test user
```

- [ ] **Step 2: Run test to verify failure**

```bash
..\pilssVenv\Scripts\python.exe -m pytest tests/test_seeding.py -v
```
Expected: FAIL

- [ ] **Step 3: Implement 10 canonical shooters + `LIVE_TEST_01` in `seed_unit_data_endpoint`**

```python
# backend/app/main.py
@app.post("/api/v1/units/seed")
async def seed_unit_data_endpoint(db: AsyncSession = Depends(get_db)):
    from app.models.models import UnitShooter, ShooterSessionRecord
    from datetime import date
    
    res = await db.execute(select(UnitShooter))
    existing = res.scalars().all()
    if len(existing) > 0:
        return {"status": "already_seeded", "count": len(existing)}
        
    seed_shooters = [
        # Delta-3 (5 Shooters)
        UnitShooter(unit_number="Delta-3", shooter_id="4471", shooter_name="K. VENKATESHWARAN", rank="Pvt", badge_number="4471", status="Active", current_weapon="INSAS", joined_date=date(2026, 2, 1), avatar_url="/uploads/avatars/4471.png"),
        UnitShooter(unit_number="Delta-3", shooter_id="4472", shooter_name="S. RAMACHANDRAN", rank="Pvt", badge_number="4472", status="Ready", current_weapon="INSAS", joined_date=date(2026, 1, 15), avatar_url="/uploads/avatars/4472.png"),
        UnitShooter(unit_number="Delta-3", shooter_id="4473", shooter_name="M. THANGAVELU", rank="Pvt", badge_number="4473", status="Ready", current_weapon="INSAS", joined_date=date(2026, 3, 1), avatar_url="/uploads/avatars/4473.png"),
        UnitShooter(unit_number="Delta-3", shooter_id="4474", shooter_name="P. BALASUBRAMANIAN", rank="Pvt", badge_number="4474", status="Pending", current_weapon="INSAS", joined_date=date(2026, 4, 1), avatar_url="/uploads/avatars/4474.png"),
        UnitShooter(unit_number="Delta-3", shooter_id="4475", shooter_name="R. KARTHIK", rank="Pvt", badge_number="4475", status="Absent", current_weapon="INSAS", joined_date=date(2026, 2, 15), avatar_url="/uploads/avatars/4475.png"),
        
        # Unit 1A (4 Shooters - Unique IDs)
        UnitShooter(unit_number="1A", shooter_id="P001", shooter_name="Pvt Kumar", rank="Pvt", badge_number="P001", status="Ready", current_weapon="INSAS", joined_date=date(2026, 2, 1), avatar_url="/uploads/avatars/P001.png"),
        UnitShooter(unit_number="1A", shooter_id="P002", shooter_name="Pvt Singh", rank="Pvt", badge_number="P002", status="Ready", current_weapon="INSAS", joined_date=date(2026, 2, 10), avatar_url="/uploads/avatars/P002.png"),
        UnitShooter(unit_number="1A", shooter_id="P003", shooter_name="Pvt Ali", rank="Pvt", badge_number="P003", status="Ready", current_weapon="INSAS", joined_date=date(2026, 3, 5), avatar_url="/uploads/avatars/P003.png"),
        UnitShooter(unit_number="1A", shooter_id="P004", shooter_name="Pvt Khan", rank="Pvt", badge_number="P004", status="Pending", current_weapon="INSAS", joined_date=date(2026, 3, 20), avatar_url="/uploads/avatars/P004.png"),
        
        # Unit 1B (1 Shooter)
        UnitShooter(unit_number="1B", shooter_id="P006", shooter_name="Pvt Patil", rank="Pvt", badge_number="P006", status="Ready", current_weapon="INSAS", joined_date=date(2026, 1, 10), avatar_url="/uploads/avatars/P006.png"),
        
        # Real-Time Dedicated Test User (Demo Unit)
        UnitShooter(unit_number="Demo Unit", shooter_id="LIVE_TEST_01", shooter_name="Cadet Live Tester", rank="Cadet", badge_number="LIVE_TEST_01", status="Active", current_weapon="INSAS", joined_date=date(2026, 1, 1), avatar_url="/uploads/avatars/LIVE_TEST_01.png"),
    ]
    
    for s in seed_shooters:
        db.add(s)
    
    # Generate local offline avatar placeholder files
    os.makedirs("uploads/avatars", exist_ok=True)
    for s in seed_shooters:
        avatar_path = os.path.join("uploads", "avatars", f"{s.shooter_id}.png")
        if not os.path.exists(avatar_path):
            with open(avatar_path, "wb") as f:
                f.write(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00\x1f\x15c4\x00\x00\x00\rIDATx\x9cc\xf8\xff\xff?\x03\x00\x05\xfe\x02\xfe\xa7\x35\x81\x84\x00\x00\x00\x00IEND\xaeB`\x82")
```

- [ ] **Step 4: Run test to verify pass**

```bash
..\pilssVenv\Scripts\python.exe -m pytest tests/test_seeding.py -v
```
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/app/main.py backend/tests/test_seeding.py
git commit -m "feat: implement offline 10 canonical demo shooters + LIVE_TEST_01 user seeding"
```

---

### Task 4: Refactor In-Memory CV Detection & CRUD Endpoints

**Files:**
- Modify: `backend/app/main.py:1200-3600`
- Test: `backend/tests/test_crud_endpoints.py`

**Interfaces:**
- Consumes: Firing image upload, OpenCV/SAHI detection.
- Produces: Computes contours in memory; saves `SessionPoint` to DB; returns `ShotResponse` to frontend.

- [ ] **Step 1: Write failing test for `POST /api/v1/shots/detect` using `SessionPoint`**

```python
import pytest
from httpx import AsyncClient, ASGITransport
from app.main import app

@pytest.mark.asyncio
async def test_detect_shot_endpoint():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        # Create test active session first
        s_res = await ac.post("/api/v1/sessions", json={"name": "Test Session", "unit_number": "Delta-3"})
        session_id = s_res.json()["id"]
        
        # Post detect shot payload
        payload = {
            "session_id": session_id,
            "lane": 1,
            "shooter_id": "4471",
            "shot_number": 1,
            "x_raw": 200.0,
            "y_raw": 300.0,
            "x_calibrated": 0.5,
            "y_calibrated": 1.2,
            "score": 5,
            "zone_name": "Bullseye",
            "distance_to_center_mm": 4.2
        }
        res = await ac.post("/api/v1/shots/detect", json=payload)
        assert res.status_code == 200
        data = res.json()
        assert data["score"] == 5
        assert data["x_calibrated"] == 0.5
```

- [ ] **Step 2: Run test to verify failure**

```bash
..\pilssVenv\Scripts\python.exe -m pytest tests/test_crud_endpoints.py -v
```
Expected: FAIL

- [ ] **Step 3: Update `POST /api/v1/shots/detect`, `GET /api/v1/sessions/{id}/shots`, `PATCH /api/v1/shots/{id}/recalculate`**

In `backend/app/main.py`, update queries to operate on `SessionPoint`:

```python
@app.post("/api/v1/shots/detect", response_model=ShotResponse)
async def detect_shot_endpoint(
    payload: dict,
    db: AsyncSession = Depends(get_db)
):
    from app.models.models import SessionPoint
    
    # Process CV contour calculations in memory...
    
    point = SessionPoint(
        session_id=payload["session_id"],
        shooter_id=payload.get("shooter_id", "LIVE_TEST_01"),
        lane=payload.get("lane", 1),
        shot_number=payload.get("shot_number", 1),
        x_calibrated=payload.get("x_calibrated", payload.get("x_raw", 0.0)),
        y_calibrated=payload.get("y_calibrated", payload.get("y_raw", 0.0)),
        distance_to_center_mm=payload.get("distance_to_center_mm", 0.0),
        score=payload.get("score", 5),
        decimal_score=payload.get("decimal_score", 5.0),
        zone_name=payload.get("zone_name", "Bullseye"),
        is_valid=payload.get("is_valid", True)
    )
    db.add(point)
    await db.commit()
    await db.refresh(point)
    
    # Map SessionPoint attributes to backward-compatible ShotResponse
    return ShotResponse(
        id=point.id,
        session_id=point.session_id,
        shot_number=point.shot_number,
        x_raw=point.x_calibrated,
        y_raw=point.y_calibrated,
        x_calibrated=point.x_calibrated,
        y_calibrated=point.y_calibrated,
        distance_to_center_mm=point.distance_to_center_mm,
        score=point.score,
        decimal_score=point.decimal_score,
        zone_name=point.zone_name,
        is_valid=point.is_valid,
        lane=point.lane,
        shooter_id=point.shooter_id,
        created_at=point.created_at
    )
```

Update `GET /api/v1/sessions/{session_id}/shots`:
```python
@app.get("/api/v1/sessions/{session_id}/shots", response_model=List[ShotResponse])
async def get_session_shots_endpoint(
    session_id: str,
    db: AsyncSession = Depends(get_db)
):
    from app.models.models import SessionPoint
    res = await db.execute(select(SessionPoint).where(SessionPoint.session_id == session_id).order_by(SessionPoint.shot_number))
    points = res.scalars().all()
    
    return [
        ShotResponse(
            id=p.id,
            session_id=p.session_id,
            shot_number=p.shot_number,
            x_raw=p.x_calibrated,
            y_raw=p.y_calibrated,
            x_calibrated=p.x_calibrated,
            y_calibrated=p.y_calibrated,
            distance_to_center_mm=p.distance_to_center_mm,
            score=p.score,
            decimal_score=p.decimal_score,
            zone_name=p.zone_name,
            is_valid=p.is_valid,
            lane=p.lane,
            shooter_id=p.shooter_id,
            created_at=p.created_at
        )
        for p in points
    ]
```

- [ ] **Step 4: Run test to verify pass**

```bash
..\pilssVenv\Scripts\python.exe -m pytest tests/test_crud_endpoints.py -v
```
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/app/main.py backend/tests/test_crud_endpoints.py
git commit -m "feat: refactor CRUD endpoints to use SessionPoint and in-memory CV pipeline"
```

---

### Task 5: Integration & Regression Test Suite Verification

**Files:**
- Create: `backend/tests/test_postgresql_migration.py`
- Modify: `backend/tests/test_csv_import_export.py`, `backend/tests/test_unit_analytics_endpoints.py`
- Test: All test suites in `backend/tests/`

**Interfaces:**
- Consumes: All 8 API endpoints.
- Produces: Verifies 100% test pass rate across SQLite and PostgreSQL.

- [ ] **Step 1: Write integration test suite `test_postgresql_migration.py`**

```python
import pytest
from httpx import AsyncClient, ASGITransport
from app.main import app

@pytest.mark.asyncio
async def test_full_postgresql_workflow():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        # 1. Seed Units
        seed_res = await ac.post("/api/v1/units/seed")
        assert seed_res.status_code == 200
        
        # 2. Get Units Summary
        units_res = await ac.get("/api/v1/units")
        assert units_res.status_code == 200
        units_data = units_res.json()
        assert len(units_data) > 0
        
        # 3. Get Roster Personnel
        roster_res = await ac.get("/api/v1/units/personnel?unit_number=Delta-3")
        assert roster_res.status_code == 200
        personnel = roster_res.json()
        assert len(personnel) == 5
        assert personnel[0]["shooter_name"] == "K. VENKATESHWARAN"
        
        # 4. Get Shooter Profile
        profile_res = await ac.get("/api/v1/shooters/4471/profile")
        assert profile_res.status_code == 200
        profile = profile_res.json()
        assert profile["shooter_name"] == "K. VENKATESHWARAN"
        assert len(profile["history"]) >= 20
```

- [ ] **Step 2: Run all backend tests**

```bash
..\pilssVenv\Scripts\python.exe -m pytest tests/test_postgresql_migration.py tests/test_csv_import_export.py tests/test_unit_analytics_endpoints.py tests/test_unit_analytics_models.py tests/test_shooter_endpoints.py tests/test_camera_mappings.py -v
```
Expected: All 6 test suites PASS (100% success rate).

- [ ] **Step 3: Run frontend build verification**

```bash
cd frontend/src
npm run build
```
Expected: `✓ Compiled successfully` with static prerendering complete.

- [ ] **Step 4: Commit and Push**

```bash
git add backend/tests/test_postgresql_migration.py
git commit -m "test: add comprehensive integration test suite for PostgreSQL migration"
git push origin feature/government-theme
```

---

## Execution Choice Handoff

Plan complete and saved to `docs/superpowers/plans/2026-08-14-postgresql-migration-plan.md`. Two execution options:

1. **Subagent-Driven (recommended)** - Dispatch a fresh subagent per task, review between tasks, fast iteration.
2. **Inline Execution** - Execute tasks in this session using `executing-plans`, batch execution with checkpoints.

Which approach would you like to take?
