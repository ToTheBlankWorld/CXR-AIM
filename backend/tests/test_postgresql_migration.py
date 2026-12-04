import io
import os
import sys

backend_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_root not in sys.path:
    sys.path.insert(0, backend_root)

tests_root = os.path.dirname(os.path.abspath(__file__))
if tests_root not in sys.path:
    sys.path.insert(0, tests_root)

from pilss_test_db_safety import assert_disposable_test_database_url  # noqa: E402

import pytest  # noqa: E402
from httpx import AsyncClient, ASGITransport  # noqa: E402
from sqlalchemy import select  # noqa: E402

from app.main import app  # noqa: E402
from app.core.database import engine, Base, AsyncSessionLocal  # noqa: E402
from app.models.models import UnitShooter, SessionPoint, User  # noqa: E402
from app.security.password import hash_password  # noqa: E402

USER = "s4t_pgmig_dev"
USER_PASS = "S4tPgmig123!"


@pytest.mark.asyncio
async def test_postgresql_migration_integration_flow():
    """
    End-to-end integration test verifying complete database operations:
    1. Seeding units & demo shooters via POST /api/v1/units/seed (11 total shooters).
    2. Fetching unit summary via GET /api/v1/units.
    3. Fetching unit personnel roster via GET /api/v1/units/personnel?unit_number=Delta-3.
    4. Fetching shooter profile analytics via GET /api/v1/shooters/4471/profile.
    5. Creating an active training session and performing real-time shot detection for LIVE_TEST_01.
    6. Exporting session telemetry via GET /api/v1/sessions/{id}/export-telemetry (JSON & CSV).
    """
    # 0. Initialize database schema only after proving the target is disposable.
    assert_disposable_test_database_url(
        engine.url, context="test_postgresql_migration drop_all/create_all"
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)

    # Stage 4-T: seed/units/sessions/shots are authenticated domains; create
    # a developer whose credentials survive the drop_all above, then sign in.
    async with AsyncSessionLocal() as db:
        db.add(
            User(
                username=USER,
                password_hash=hash_password(USER_PASS),
                role="developer",
                is_active=True,
            )
        )
        await db.commit()

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:

        assert (
            await ac.post("/auth/login", json={"username": USER, "password": USER_PASS})
        ).status_code == 200

        # 1. Seeding unit data
        seed_res = await ac.post("/api/v1/units/seed")
        assert seed_res.status_code == 200, f"Seed failed with status {seed_res.status_code}: {seed_res.text}"
        seed_data = seed_res.json()
        assert seed_data.get("count") == 11, f"Expected 11 total shooters seeded, got {seed_data.get('count')}"

        # Verify DB directly for 11 shooters including LIVE_TEST_01
        async with AsyncSessionLocal() as db:
            shooters_res = await db.execute(select(UnitShooter))
            shooters = shooters_res.scalars().all()
            assert len(shooters) == 11, f"Expected 11 shooters in DB, found {len(shooters)}"

        # 2. Get unit summary
        units_res = await ac.get("/api/v1/units")
        assert units_res.status_code == 200, f"Units summary failed: {units_res.status_code}"
        units_data = units_res.json()
        assert isinstance(units_data, list), "Expected list of units"
        assert len(units_data) > 0, "Units summary list should not be empty"

        # 3. Get unit personnel roster for Delta-3
        personnel_res = await ac.get("/api/v1/units/personnel?unit_number=Delta-3")
        assert personnel_res.status_code == 200, f"Personnel roster failed: {personnel_res.status_code}"
        personnel_data = personnel_res.json()
        assert isinstance(personnel_data, list), "Expected list of personnel"
        assert len(personnel_data) > 0, "Delta-3 personnel list should not be empty"
        delta3_ids = {p.get("shooter_id") or p.get("badge_number") for p in personnel_data}
        assert "4471" in delta3_ids, f"Expected shooter 4471 in Delta-3 personnel, got {delta3_ids}"

        # 4. Get shooter profile analytics for 4471
        profile_res = await ac.get("/api/v1/shooters/4471/profile")
        assert profile_res.status_code == 200, f"Shooter profile failed: {profile_res.status_code}"
        profile_data = profile_res.json()
        assert "profile" in profile_data or "shooter_id" in profile_data, "Shooter profile missing profile data"
        assert "radar" in profile_data or "stats" in profile_data, "Shooter profile missing radar/stats"

        # 5. Create active session & real-time shot detection for LIVE_TEST_01
        sess_payload = {
            "name": "PostgreSQL Migration Live Session",
            "target_type": "figure_eleven",
            "unit_number": "Demo Unit"
        }
        sess_res = await ac.post("/api/v1/sessions", json=sess_payload)
        assert sess_res.status_code == 200, f"Session creation failed: {sess_res.status_code}: {sess_res.text}"
        session_id = sess_res.json()["id"]

        # Upload baseline image
        baseline_bytes = b"fake baseline image content for postgresql migration test"
        base_files = {"file": ("baseline.jpg", io.BytesIO(baseline_bytes), "image/jpeg")}
        base_res = await ac.post(f"/api/v1/sessions/{session_id}/baseline", files=base_files)
        assert base_res.status_code == 200, f"Baseline upload failed: {base_res.status_code}"

        # Trigger real-time shot detection for LIVE_TEST_01
        capture_bytes = b"fake capture image content for live test"
        capture_files = {"file": ("capture.jpg", io.BytesIO(capture_bytes), "image/jpeg")}
        detect_res = await ac.post(
            "/api/v1/shots/detect",
            data={
                "session_id": session_id,
                "lane": 1,
                "shooter_id": "LIVE_TEST_01"
            },
            files=capture_files
        )
        assert detect_res.status_code == 200, f"Shot detection failed: {detect_res.status_code}: {detect_res.text}"
        shot_data = detect_res.json()
        assert "id" in shot_data, "Shot response missing id"
        assert shot_data.get("session_id") == session_id, f"Expected session_id {session_id}, got {shot_data.get('session_id')}"
        shot_id = shot_data["id"]

        # Verify shot persisted in DB as SessionPoint
        async with AsyncSessionLocal() as db:
            sp = await db.get(SessionPoint, shot_id)
            assert sp is not None, f"Shot point {shot_id} not found in database"
            assert sp.shooter_id == "LIVE_TEST_01", f"Expected shooter_id LIVE_TEST_01, got {sp.shooter_id}"

        # 6. Session telemetry export (JSON and CSV)
        json_telemetry = await ac.get(f"/api/v1/sessions/{session_id}/export-telemetry?format=json")
        assert json_telemetry.status_code == 200, f"JSON telemetry export failed: {json_telemetry.status_code}"
        telemetry_data = json_telemetry.json()
        assert telemetry_data.get("session_id") == session_id, "Telemetry JSON session_id mismatch"
        assert len(telemetry_data.get("shots", [])) >= 1, "Expected at least 1 shot in telemetry export"

        csv_telemetry = await ac.get(f"/api/v1/sessions/{session_id}/export-telemetry?format=csv")
        assert csv_telemetry.status_code == 200, f"CSV telemetry export failed: {csv_telemetry.status_code}"
        assert "LIVE_TEST_01" in csv_telemetry.text or session_id in csv_telemetry.text, "CSV telemetry missing expected identifiers"
