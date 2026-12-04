"""Test suite validating that instructors can only start and manage sessions for units they own."""

import os
import sys
import uuid
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

backend_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_root not in sys.path:
    sys.path.insert(0, backend_root)
tests_root = os.path.dirname(os.path.abspath(__file__))
if tests_root not in sys.path:
    sys.path.insert(0, tests_root)

from pilss_test_db_safety import require_disposable_test_database_url
require_disposable_test_database_url(context="test_instructor_session_scoping")

from app.core.database import AsyncSessionLocal, Base, engine
from app.main import app
from app.models import models
from app.security.password import hash_password

DEV_USER = "inst_scope_dev"
DEV_PASS = "DevPass1234!"
INST_ALPHA = "inst_scope_alpha"
INST_BRAVO = "inst_scope_bravo"
INST_PASS = "InstPass1234!"


async def _seed_data():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        # Dev user
        dev = (await db.execute(select(models.User).where(models.User.username == DEV_USER))).scalar_one_or_none()
        if not dev:
            db.add(models.User(username=DEV_USER, password_hash=hash_password(DEV_PASS), role="developer", is_active=True))

        # Instructor Alpha
        ia = (await db.execute(select(models.User).where(models.User.username == INST_ALPHA))).scalar_one_or_none()
        if not ia:
            u_ia = models.User(username=INST_ALPHA, password_hash=hash_password(INST_PASS), role="instructor", is_active=True)
            db.add(u_ia)
            await db.flush()
            db.add(models.Instructor(user_id=u_ia.id, name="Instructor Alpha", rank="Captain", badge_number="BADGE-ALPHA"))

        # Instructor Bravo
        ib = (await db.execute(select(models.User).where(models.User.username == INST_BRAVO))).scalar_one_or_none()
        if not ib:
            u_ib = models.User(username=INST_BRAVO, password_hash=hash_password(INST_PASS), role="instructor", is_active=True)
            db.add(u_ib)
            await db.flush()
            db.add(models.Instructor(user_id=u_ib.id, name="Instructor Bravo", rank="Major", badge_number="BADGE-BRAVO"))

        await db.commit()


@pytest.mark.asyncio
async def test_instructor_can_only_create_and_start_sessions_for_owned_units():
    """Verify that an instructor is strictly blocked with 403 on unowned units and allowed on owned units."""
    await _seed_data()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        # 1. Dev logs in and creates Unit Alpha and Unit Bravo
        await ac.post("/auth/login", json={"username": DEV_USER, "password": DEV_PASS})
        unit_alpha = f"ALPHA-{uuid.uuid4().hex[:4]}"
        unit_bravo = f"BRAVO-{uuid.uuid4().hex[:4]}"
        await ac.post("/api/v1/units", json={"unit_number": unit_alpha, "display_name": "Alpha Squad"})
        await ac.post("/api/v1/units", json={"unit_number": unit_bravo, "display_name": "Bravo Squad"})

        # Pre-seed shooters in both units
        s_alpha = f"SHT-A-{uuid.uuid4().hex[:4]}"
        s_bravo = f"SHT-B-{uuid.uuid4().hex[:4]}"
        await ac.post(f"/api/v1/units/{unit_alpha}/shooters", json={"shooter_id": s_alpha, "shooter_name": "Alpha Cadet"})
        await ac.post(f"/api/v1/units/{unit_bravo}/shooters", json={"shooter_id": s_bravo, "shooter_name": "Bravo Cadet"})

        # Assign Unit Alpha to Instructor Alpha, and Unit Bravo to Instructor Bravo
        instructors = (await ac.get("/api/v1/admin/instructors")).json()
        inst_a = next(i for i in instructors if i["badge_number"] == "BADGE-ALPHA")
        inst_b = next(i for i in instructors if i["badge_number"] == "BADGE-BRAVO")

        await ac.post(f"/api/v1/admin/instructors/{inst_a['id']}/units", json={"unit_number": unit_alpha})
        await ac.post(f"/api/v1/admin/instructors/{inst_b['id']}/units", json={"unit_number": unit_bravo})

        # Pre-create a setup session for Bravo's unit
        res_setup_b = await ac.post("/api/v1/sessions/setup", json={
            "unitNumber": unit_bravo,
            "targetType": "Figure Eleven",
            "range": "25m",
            "drillType": "Grouping",
            "roundsPerShooter": 5,
            "caliber": "5.56",
        })
        assert res_setup_b.status_code == 200
        session_id_bravo = res_setup_b.json()["sessionId"]

        await ac.post("/auth/logout")

        # 2. Log in as Instructor Alpha
        login_a = await ac.post("/auth/login", json={"username": INST_ALPHA, "password": INST_PASS})
        assert login_a.status_code == 200

        # A. Attempt to create session on Bravo's unit via POST /api/v1/sessions -> 403 Forbidden
        bad_create = await ac.post("/api/v1/sessions", json={
            "name": "Intruder Session",
            "unit_number": unit_bravo,
            "target_type": "figure_eleven",
        })
        assert bad_create.status_code == 403, f"Expected 403, got {bad_create.status_code}"

        # B. Attempt to setup session on Bravo's unit via POST /api/v1/sessions/setup -> 403 Forbidden
        bad_setup = await ac.post("/api/v1/sessions/setup", json={
            "unitNumber": unit_bravo,
            "targetType": "Figure Eleven",
            "range": "25m",
            "drillType": "Grouping",
            "roundsPerShooter": 5,
            "caliber": "5.56",
        })
        assert bad_setup.status_code == 403, f"Expected 403, got {bad_setup.status_code}"

        # C. Attempt to assign lanes for Bravo's session -> 403 Forbidden
        bad_lanes = await ac.post(
            f"/api/v1/sessions/{session_id_bravo}/lane-assignments",
            json=[{"lane": 1, "targetId": "T01", "shooterId": s_bravo}],
        )
        assert bad_lanes.status_code == 403, f"Expected 403, got {bad_lanes.status_code}"

        # D. Attempt to start Bravo's session via POST /api/v1/sessions/{id}/start -> 403 Forbidden
        bad_start = await ac.post(f"/api/v1/sessions/{session_id_bravo}/start")
        assert bad_start.status_code == 403, f"Expected 403, got {bad_start.status_code}"

        # E. Attempt to close Bravo's session via POST /api/v1/sessions/{id}/close -> 403 Forbidden
        bad_close = await ac.post(f"/api/v1/sessions/{session_id_bravo}/close")
        assert bad_close.status_code == 403, f"Expected 403, got {bad_close.status_code}"

        # F. Attempt to delete Bravo's session via DELETE /api/v1/sessions/{id} -> 403 Forbidden
        bad_del = await ac.delete(f"/api/v1/sessions/{session_id_bravo}")
        assert bad_del.status_code == 403, f"Expected 403, got {bad_del.status_code}"

        # G. Attempt to fetch personnel for Bravo's unit -> 403 Forbidden
        bad_personnel = await ac.get(f"/api/v1/units/{unit_bravo}/personnel")
        assert bad_personnel.status_code == 403, f"Expected 403, got {bad_personnel.status_code}"

        # H. Attempt to start session for display-only unit 1A -> 403 Forbidden
        bad_display = await ac.post("/api/v1/sessions", json={
            "name": "Illegal Display Unit Drill",
            "unit_number": "1A",
            "target_type": "figure_eleven",
        })
        assert bad_display.status_code == 403, f"Expected 403, got {bad_display.status_code}"

        # I. VALID WORKFLOW: Instructor Alpha sets up, assigns lanes, and starts session on OWNED Unit Alpha
        good_setup = await ac.post("/api/v1/sessions/setup", json={
            "unitNumber": unit_alpha,
            "targetType": "Figure Eleven",
            "range": "25m",
            "drillType": "Grouping",
            "roundsPerShooter": 5,
            "caliber": "5.56",
        })
        assert good_setup.status_code == 200, good_setup.text
        sess_a_id = good_setup.json()["sessionId"]

        # Assign lanes for own session
        good_lanes = await ac.post(
            f"/api/v1/sessions/{sess_a_id}/lane-assignments",
            json=[{"lane": 1, "targetId": "T01", "shooterId": s_alpha}],
        )
        assert good_lanes.status_code == 200, good_lanes.text

        # Start own session
        good_start = await ac.post(f"/api/v1/sessions/{sess_a_id}/start")
        assert good_start.status_code == 200, good_start.text
        assert good_start.json()["status"] == "ACTIVE"

        # Active session queries only return Instructor Alpha's active session
        active_res = await ac.get("/api/v1/sessions/active")
        assert active_res.status_code == 200
        active_sess = active_res.json()
        assert active_sess is not None
        assert active_sess["unit_number"] == unit_alpha
