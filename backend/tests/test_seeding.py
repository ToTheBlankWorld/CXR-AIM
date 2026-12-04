import os
import sys

backend_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_root not in sys.path:
    sys.path.insert(0, backend_root)

tests_root = os.path.dirname(os.path.abspath(__file__))
if tests_root not in sys.path:
    sys.path.insert(0, tests_root)

from pilss_test_db_safety import (  # noqa: E402
    assert_disposable_test_database_url,
    require_disposable_test_database_url,
)

# Stage 4-X safety: the pytest harness provides an isolated disposable DB.
# Fail closed before importing the application if DATABASE_URL is missing or
# does not positively identify a disposable test database. Broad unittest
# discovery is unsupported because it bypasses conftest.py.
require_disposable_test_database_url(context="test_seeding drop_all/create_all")

import pytest  # noqa: E402
from httpx import AsyncClient, ASGITransport  # noqa: E402
from sqlalchemy import select  # noqa: E402

from app.main import app  # noqa: E402
from app.core.database import AsyncSessionLocal, engine, Base  # noqa: E402
from app.models.models import UnitShooter, ShooterSessionRecord, User  # noqa: E402
from app.security.password import hash_password  # noqa: E402

USER = "s4t_seed_dev"
USER_PASS = "S4tSeed123!"

@pytest.mark.asyncio
async def test_seed_unit_data():
    assert_disposable_test_database_url(
        engine.url, context="test_seeding drop_all/create_all"
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)

    # Stage 4-T: /api/v1/units/seed is technician-guarded; sign in first.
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
        response = await ac.post("/api/v1/units/seed")
    
    assert response.status_code == 200, f"Expected 200 OK, got {response.status_code}: {response.text}"
    res_data = response.json()
    assert res_data.get("count") == 11, f"Expected 11 total shooters seeded, got {res_data.get('count')}"

    async with AsyncSessionLocal() as db:
        # 1. Total shooters check
        shooters_res = await db.execute(select(UnitShooter))
        shooters = shooters_res.scalars().all()
        assert len(shooters) == 11, f"Expected 11 shooters in database, found {len(shooters)}"

        # 2. Canonical demo shooters check (10 shooters)
        canonical_ids = {"4471", "4472", "4473", "4474", "4475", "P001", "P002", "P003", "P004", "P006"}
        seeded_ids = {s.shooter_id for s in shooters}
        assert canonical_ids.issubset(seeded_ids), f"Missing canonical demo shooter IDs: {canonical_ids - seeded_ids}"

        for s_id in canonical_ids:
            records_res = await db.execute(select(ShooterSessionRecord).where(ShooterSessionRecord.shooter_id == s_id))
            recs = records_res.scalars().all()
            assert 20 <= len(recs) <= 25, f"Expected ~22 historical records for shooter {s_id}, found {len(recs)}"

        # 3. Real-time test user check (LIVE_TEST_01)
        live_res = await db.execute(select(UnitShooter).where(UnitShooter.shooter_id == "LIVE_TEST_01"))
        live_user = live_res.scalars().first()
        assert live_user is not None, "Real-time test user LIVE_TEST_01 not found"
        assert live_user.unit_number == "Demo Unit", f"Expected unit 'Demo Unit', got '{live_user.unit_number}'"
        assert live_user.rank == "Cadet", f"Expected rank 'Cadet', got '{live_user.rank}'"
        assert live_user.current_weapon == "INSAS", f"Expected weapon 'INSAS', got '{live_user.current_weapon}'"
        assert live_user.shooter_name == "Cadet Live Tester", f"Expected name 'Cadet Live Tester', got '{live_user.shooter_name}'"

        live_recs_res = await db.execute(select(ShooterSessionRecord).where(ShooterSessionRecord.shooter_id == "LIVE_TEST_01"))
        live_recs = live_recs_res.scalars().all()
        assert len(live_recs) == 0, f"Expected 0 historical records for LIVE_TEST_01, found {len(live_recs)}"

        # 4. Avatar offline check
        avatar_dir = os.path.join(backend_root, "uploads", "avatars")
        for s_id in seeded_ids:
            avatar_path = os.path.join(avatar_dir, f"{s_id}.png")
            assert os.path.exists(avatar_path), f"Avatar image missing for shooter {s_id} at {avatar_path}"
            assert os.path.getsize(avatar_path) > 0, f"Avatar image for {s_id} is empty (0 bytes)"
