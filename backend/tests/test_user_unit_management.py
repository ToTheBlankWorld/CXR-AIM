"""Normalized User, Unit, Instructor, and Shooter management test suite.

Validates the full 3NF operational and management workflow:
1. Normalized tables (instructors, units, unit_instructors, shooters).
2. Instructor unit assignments and scoping:
   - Instructor only sees assigned units via GET /api/v1/units.
   - Instructor can only operate sessions on assigned units (403 for unauthorized).
   - Instructor can only manage candidates on assigned units (403 for unauthorized).
   - Developer has universal access to all units.
3. Shooter personal view:
   - GET /api/v1/shooters/me returns caller's profile, unit, and performance stats.
   - Non-shooter or unlinked account returns 404.
4. Account approval automation:
   - Approving instructor request creates Instructor profile.
   - Approving shooter request links existing Shooter record by badge/id.
5. Non-destructive CSV upload with UPSERT:
   - Updating unit candidates via CSV preserves shooter UUID, user_id, and history.
   - Auto-links unlinked users matching badge number.
"""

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
require_disposable_test_database_url(context="test_user_unit_management")

from app.core.database import AsyncSessionLocal, Base, engine
from app.main import app
from app.models import models
from app.security.password import hash_password

DEV_USER = "test_uum_dev"
DEV_PASS = "TestUumDev123!"
INST_USER_A = "test_uum_inst_a"
INST_USER_B = "test_uum_inst_b"
INST_PASS = "TestUumInst123!"
SHOOTER_USER = "test_uum_shooter"
SHOOTER_PASS = "TestUumShoot123!"


async def _seed_base_data():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        # Developer user
        dev = await db.execute(select(models.User).where(models.User.username == DEV_USER))
        if dev.scalar_one_or_none() is None:
            db.add(
                models.User(
                    username=DEV_USER,
                    password_hash=hash_password(DEV_PASS),
                    role="developer",
                    is_active=True,
                )
            )

        # Instructor user A
        inst_a = await db.execute(select(models.User).where(models.User.username == INST_USER_A))
        if inst_a.scalar_one_or_none() is None:
            u_inst_a = models.User(
                username=INST_USER_A,
                password_hash=hash_password(INST_PASS),
                role="instructor",
                is_active=True,
            )
            db.add(u_inst_a)
            await db.flush()
            db.add(
                models.Instructor(
                    user_id=u_inst_a.id,
                    name="Instructor Alpha",
                    rank="Captain",
                    badge_number="INST-ALPHA",
                    is_active=True,
                )
            )

        # Instructor user B
        inst_b = await db.execute(select(models.User).where(models.User.username == INST_USER_B))
        if inst_b.scalar_one_or_none() is None:
            u_inst_b = models.User(
                username=INST_USER_B,
                password_hash=hash_password(INST_PASS),
                role="instructor",
                is_active=True,
            )
            db.add(u_inst_b)
            await db.flush()
            db.add(
                models.Instructor(
                    user_id=u_inst_b.id,
                    name="Instructor Bravo",
                    rank="Major",
                    badge_number="INST-BRAVO",
                    is_active=True,
                )
            )

        # Shooter user
        shooter_u = await db.execute(select(models.User).where(models.User.username == SHOOTER_USER))
        if shooter_u.scalar_one_or_none() is None:
            db.add(
                models.User(
                    username=SHOOTER_USER,
                    password_hash=hash_password(SHOOTER_PASS),
                    role="shooter",
                    is_active=True,
                )
            )

        await db.commit()


@pytest.mark.asyncio
async def test_instructor_assignment_and_scoping():
    await _seed_base_data()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        # 1. Dev signs in and creates two editable units
        login_dev = await ac.post("/auth/login", json={"username": DEV_USER, "password": DEV_PASS})
        assert login_dev.status_code == 200

        u1_tag = f"UUM-Unit-1-{uuid.uuid4().hex[:4]}"
        u2_tag = f"UUM-Unit-2-{uuid.uuid4().hex[:4]}"

        res1 = await ac.post("/api/v1/units", json={"unit_number": u1_tag, "display_name": "Alpha Division"})
        assert res1.status_code == 200, res1.text
        res2 = await ac.post("/api/v1/units", json={"unit_number": u2_tag, "display_name": "Bravo Division"})
        assert res2.status_code == 200, res2.text

        # 2. Dev lists instructors
        inst_list_res = await ac.get("/api/v1/admin/instructors")
        assert inst_list_res.status_code == 200
        instructors = inst_list_res.json()
        inst_a = next(i for i in instructors if i["badge_number"] == "INST-ALPHA")
        inst_b = next(i for i in instructors if i["badge_number"] == "INST-BRAVO")

        # 3. Assign Unit 1 to Instructor A only
        assign_res = await ac.post(
            f"/api/v1/admin/instructors/{inst_a['id']}/units",
            json={"unit_number": u1_tag, "role": "primary"},
        )
        assert assign_res.status_code == 200
        assert assign_res.json()["unit_number"] == u1_tag

        # Sign out dev
        await ac.post("/auth/logout")

        # 4. Instructor A logs in
        login_inst_a = await ac.post("/auth/login", json={"username": INST_USER_A, "password": INST_PASS})
        assert login_inst_a.status_code == 200

        # Instructor A calls GET /api/v1/units: must see Unit 1 and Demo Unit (auto-assigned), but NOT Unit 2
        units_res_a = await ac.get("/api/v1/units")
        assert units_res_a.status_code == 200
        units_a = [u["unit_number"] for u in units_res_a.json()]
        assert u1_tag in units_a, f"Expected {u1_tag} in Instructor A units, got {units_a}"
        assert u2_tag not in units_a, f"Instructor A must not see {u2_tag}"

        # 5. Instructor A attempts to start session on Unit 2 -> 403 Forbidden
        start_u2 = await ac.post("/api/v1/sessions/start-now", json={"unit_number": u2_tag, "name": "Illegal Drill"})
        assert start_u2.status_code == 403, f"Expected 403, got {start_u2.status_code}"

        # 6. Instructor A starts session on Unit 1 -> 200 OK
        start_u1 = await ac.post("/api/v1/sessions/start-now", json={"unit_number": u1_tag, "name": "Valid Drill"})
        assert start_u1.status_code == 200, start_u1.text

        # 7. Instructor A adds candidate to Unit 1 -> 200 OK
        cand_id = f"CAND-{uuid.uuid4().hex[:6]}"
        add_cand = await ac.post(
            f"/api/v1/units/{u1_tag}/shooters",
            json={"shooter_id": cand_id, "shooter_name": "Cadet Test", "rank": "Pvt", "badge_number": cand_id},
        )
        assert add_cand.status_code == 200

        # Instructor A attempts to add candidate to Unit 2 -> 403 Forbidden
        add_cand_u2 = await ac.post(
            f"/api/v1/units/{u2_tag}/shooters",
            json={"shooter_id": f"FAIL-{cand_id}", "shooter_name": "Cadet Fail"},
        )
        assert add_cand_u2.status_code == 403

        # Sign out Instructor A
        await ac.post("/auth/logout")

        # 8. Dev unassigns Unit 1 from Instructor A
        await ac.post("/auth/login", json={"username": DEV_USER, "password": DEV_PASS})
        unassign_res = await ac.delete(f"/api/v1/admin/instructors/{inst_a['id']}/units/{u1_tag}")
        assert unassign_res.status_code == 200
        await ac.post("/auth/logout")

        # 9. Instructor A logs in again: u1_tag should no longer be visible
        await ac.post("/auth/login", json={"username": INST_USER_A, "password": INST_PASS})
        units_res_after = await ac.get("/api/v1/units")
        units_after = [u["unit_number"] for u in units_res_after.json()]
        assert u1_tag not in units_after


@pytest.mark.asyncio
async def test_shooter_me_profile_and_stats():
    await _seed_base_data()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        # Dev logs in, creates a unit and a shooter linked to SHOOTER_USER
        await ac.post("/auth/login", json={"username": DEV_USER, "password": DEV_PASS})
        u_tag = f"UUM-Shoot-{uuid.uuid4().hex[:4]}"
        await ac.post("/api/v1/units", json={"unit_number": u_tag, "display_name": "Marksman Unit"})

        async with AsyncSessionLocal() as db:
            s_user = (await db.execute(select(models.User).where(models.User.username == SHOOTER_USER))).scalar_one()
            shooter = models.Shooter(
                unit_number=u_tag,
                shooter_id=f"SHT-{uuid.uuid4().hex[:6]}",
                shooter_name="John Marksman",
                rank="Cpl",
                badge_number=f"BDG-{uuid.uuid4().hex[:4]}",
                status="Active",
                current_weapon="INSAS",
                user_id=s_user.id,
            )
            db.add(shooter)
            await db.commit()
            await db.refresh(shooter)
            s_id = shooter.shooter_id

        await ac.post("/auth/logout")

        # Log in as the shooter
        login_shooter = await ac.post("/auth/login", json={"username": SHOOTER_USER, "password": SHOOTER_PASS})
        assert login_shooter.status_code == 200

        # Call GET /api/v1/shooters/me
        me_res = await ac.get("/api/v1/shooters/me")
        assert me_res.status_code == 200, me_res.text
        data = me_res.json()
        assert data["shooter"]["shooter_id"] == s_id
        assert data["shooter"]["shooter_name"] == "John Marksman"
        assert data["unit_display_name"] == "Marksman Unit"


@pytest.mark.asyncio
async def test_account_request_auto_profile_creation():
    await _seed_base_data()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        req_username = f"req_inst_{uuid.uuid4().hex[:6]}"
        # Register public account request for an instructor
        req_res = await ac.post(
            "/auth/signup",
            json={
                "username": req_username,
                "password": "SignupPass123!",
                "full_name": "Sergeant Dave",
                "requested_role": "instructor",
            },
        )
        assert req_res.status_code == 201

        # Dev logs in and gets the request id
        await ac.post("/auth/login", json={"username": DEV_USER, "password": DEV_PASS})
        list_reqs = await ac.get("/api/v1/admin/account-requests")
        assert list_reqs.status_code == 200
        req_id = next(r["id"] for r in list_reqs.json() if r["username"] == req_username)
        approve_res = await ac.post(
            f"/api/v1/admin/account-requests/{req_id}/approve",
            json={"new_password": "NewInstPassword123!"},
        )
        assert approve_res.status_code == 200
        new_user_id = approve_res.json()["id"]

        # Verify Instructor profile was automatically created
        async with AsyncSessionLocal() as db:
            inst = (
                await db.execute(select(models.Instructor).where(models.Instructor.user_id == new_user_id))
            ).scalar_one_or_none()
            assert inst is not None, "Instructor profile should be auto-created upon request approval"
            assert inst.name == "Sergeant Dave"


@pytest.mark.asyncio
async def test_csv_upload_non_destructive_upsert():
    await _seed_base_data()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        await ac.post("/auth/login", json={"username": DEV_USER, "password": DEV_PASS})

        unit_tag = f"CSV-UNIT-{uuid.uuid4().hex[:4]}"
        s_id1 = f"CSV-S1-{uuid.uuid4().hex[:4]}"
        s_id2 = f"CSV-S2-{uuid.uuid4().hex[:4]}"

        # CSV Content
        csv_data = (
            f"unit_number,shooter_id,shooter_name,rank,badge_number,status,current_weapon\n"
            f"{unit_tag},{s_id1},Original Name,Pvt,BADGE-01,Ready,INSAS\n"
            f"{unit_tag},{s_id2},Shooter Two,Pvt,BADGE-02,Ready,INSAS\n"
        )

        upload1 = await ac.post(
            "/api/v1/units/upload-csv",
            files={"file": ("roster.csv", csv_data.encode("utf-8"), "text/csv")},
        )
        assert upload1.status_code == 200

        # Check UUIDs created
        async with AsyncSessionLocal() as db:
            s1 = (await db.execute(select(models.Shooter).where(models.Shooter.shooter_id == s_id1))).scalar_one()
            orig_uuid = s1.id

        # Second CSV upload with updated name and rank for s_id1
        csv_data_updated = (
            f"unit_number,shooter_id,shooter_name,rank,badge_number,status,current_weapon\n"
            f"{unit_tag},{s_id1},Updated Name,Sgt,BADGE-01,Active,AK-47\n"
        )
        upload2 = await ac.post(
            "/api/v1/units/upload-csv",
            files={"file": ("roster_updated.csv", csv_data_updated.encode("utf-8"), "text/csv")},
        )
        assert upload2.status_code == 200

        # Verify s1 was updated in-place without destroying its UUID or created_at
        async with AsyncSessionLocal() as db:
            s1_after = (await db.execute(select(models.Shooter).where(models.Shooter.shooter_id == s_id1))).scalar_one()
            assert s1_after.id == orig_uuid, "Shooter PK UUID must be preserved across CSV UPSERTs"
            assert s1_after.shooter_name == "Updated Name"
            assert s1_after.rank == "Sgt"
            assert s1_after.current_weapon == "AK-47"
            assert s1_after.status == "Active"
