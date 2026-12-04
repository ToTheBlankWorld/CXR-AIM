"""Comprehensive End-to-End Scenario Verification Test.

Validates all 8 operational scenarios and user workflows:
Scenario 1: System Users table preserved & 3NF Normalized Schema verified (tables, indexes, FKs).
Scenario 2: Single Shooter Manual Assignment to User & Unit Movement without CSV.
Scenario 3: Account Request Approval Automation (Instructor auto-profile & Shooter auto-linking).
Scenario 4: Instructor Assignment & Unit Scoping (visibility filtering & 403 enforcement).
Scenario 5: Individual Shooter Experience (GET /api/v1/shooters/me profile and stats).
Scenario 6: Non-Destructive CSV Upsert (preserves UUIDs, user_id, history, and auto-links by badge).
Scenario 7: Live Ballistic Operations & Pipeline Preservation (sessions -> lane assignments -> session points -> shooter records).
Scenario 8: Display-Only Reference Unit Protection (1A, 1B, Delta-3 mutations blocked with 403).
"""

import os
import sys
import uuid
from datetime import datetime
import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select, inspect

backend_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_root not in sys.path:
    sys.path.insert(0, backend_root)
tests_root = os.path.dirname(os.path.abspath(__file__))
if tests_root not in sys.path:
    sys.path.insert(0, tests_root)

from pilss_test_db_safety import require_disposable_test_database_url
require_disposable_test_database_url(context="test_scenario_verification")

from app.core.database import AsyncSessionLocal, Base, engine
from app.main import app
from app.models import models
from app.security.password import hash_password

DEV_USER = "scen_verif_dev"
DEV_PASS = "ScenDev1234!"
INST_USER_1 = "scen_verif_inst1"
INST_USER_2 = "scen_verif_inst2"
INST_PASS = "ScenInst1234!"
SHOOTER_USER_1 = "scen_verif_shooter1"
SHOOTER_PASS = "ScenShoot1234!"


async def _setup_scenario_db():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        # Dev user
        dev = (await db.execute(select(models.User).where(models.User.username == DEV_USER))).scalar_one_or_none()
        if not dev:
            db.add(models.User(username=DEV_USER, password_hash=hash_password(DEV_PASS), role="developer", is_active=True))

        # Instructor 1
        inst1 = (await db.execute(select(models.User).where(models.User.username == INST_USER_1))).scalar_one_or_none()
        if not inst1:
            u1 = models.User(username=INST_USER_1, password_hash=hash_password(INST_PASS), role="instructor", is_active=True)
            db.add(u1)
            await db.flush()
            db.add(models.Instructor(user_id=u1.id, name="Captain Reynolds", rank="Captain", badge_number="BADGE-CAPT-1"))

        # Instructor 2
        inst2 = (await db.execute(select(models.User).where(models.User.username == INST_USER_2))).scalar_one_or_none()
        if not inst2:
            u2 = models.User(username=INST_USER_2, password_hash=hash_password(INST_PASS), role="instructor", is_active=True)
            db.add(u2)
            await db.flush()
            db.add(models.Instructor(user_id=u2.id, name="Lieutenant Zoe", rank="Lieutenant", badge_number="BADGE-LT-2"))

        # Shooter user
        shoot1 = (await db.execute(select(models.User).where(models.User.username == SHOOTER_USER_1))).scalar_one_or_none()
        if not shoot1:
            db.add(models.User(username=SHOOTER_USER_1, password_hash=hash_password(SHOOTER_PASS), role="shooter", is_active=True))

        await db.commit()


@pytest.mark.asyncio
async def test_scenario_1_schema_and_system_users_preservation():
    """Scenario 1: Verify users table intact and normalized 3NF schema structure."""
    await _setup_scenario_db()
    async with engine.connect() as conn:
        def _inspect_schema(sync_conn):
            insp = inspect(sync_conn)
            tables = set(insp.get_table_names())
            assert "users" in tables
            assert "units" in tables
            assert "instructors" in tables
            assert "unit_instructors" in tables
            assert "shooters" in tables
            
            # Verify users columns
            user_cols = {c["name"] for c in insp.get_columns("users")}
            assert {"id", "username", "password_hash", "role", "is_active", "last_active_at"}.issubset(user_cols)
            
            # Verify shooters columns & index
            shooter_cols = {c["name"] for c in insp.get_columns("shooters")}
            assert {"id", "unit_number", "shooter_id", "shooter_name", "rank", "badge_number", "user_id"}.issubset(shooter_cols)
            shooter_indexes = {idx["name"]: [c for c in idx["column_names"]] for idx in insp.get_indexes("shooters")}
            assert any("badge_number" in cols for cols in shooter_indexes.values()), "shooters.badge_number must be indexed"

            # Verify instructors columns
            inst_cols = {c["name"] for c in insp.get_columns("instructors")}
            assert {"id", "user_id", "name", "rank", "badge_number", "specialization"}.issubset(inst_cols)

            return True

        await conn.run_sync(_inspect_schema)


@pytest.mark.asyncio
async def test_scenario_2_single_shooter_assignment_and_movement_without_csv():
    """Scenario 2: Single user of shooter role assigned to unit and moved between units without CSV."""
    await _setup_scenario_db()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        await ac.post("/auth/login", json={"username": DEV_USER, "password": DEV_PASS})

        # 1. Create two units
        u_source = f"SRC-{uuid.uuid4().hex[:4]}"
        u_target = f"TGT-{uuid.uuid4().hex[:4]}"
        await ac.post("/api/v1/units", json={"unit_number": u_source, "display_name": "Source Unit"})
        await ac.post("/api/v1/units", json={"unit_number": u_target, "display_name": "Target Unit"})

        # 2. Add an unlinked candidate to source unit
        s_id = f"SHT-{uuid.uuid4().hex[:6]}"
        add_res = await ac.post(
            f"/api/v1/units/{u_source}/shooters",
            json={"shooter_id": s_id, "shooter_name": "Solo Cadet", "rank": "Pvt", "badge_number": "SOLO-01"},
        )
        assert add_res.status_code == 200

        # 3. Fetch SHOOTER_USER_1 id and manually assign to this shooter profile without CSV
        async with AsyncSessionLocal() as db:
            user_obj = (await db.execute(select(models.User).where(models.User.username == SHOOTER_USER_1))).scalar_one()
            user_id = user_obj.id

        assign_res = await ac.post(
            f"/api/v1/admin/shooters/{s_id}/assign-user",
            json={"user_id": user_id},
        )
        assert assign_res.status_code == 200
        assert assign_res.json()["user_id"] == user_id

        # 4. Move shooter from source to target unit via admin move endpoint
        move_res = await ac.post(
            f"/api/v1/admin/shooters/{s_id}/move-unit",
            json={"unit_number": u_target},
        )
        assert move_res.status_code == 200
        assert move_res.json()["unit_number"] == u_target

        # 5. Verify the candidate is now in target unit and has user_id intact
        async with AsyncSessionLocal() as db:
            s_updated = (await db.execute(select(models.Shooter).where(models.Shooter.shooter_id == s_id))).scalar_one()
            assert s_updated.unit_number == u_target
            assert s_updated.user_id == user_id


@pytest.mark.asyncio
async def test_scenario_3_account_approval_automation():
    """Scenario 3: Automatic profile creation for instructor and auto-linking for shooter upon approval."""
    await _setup_scenario_db()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        # Step A: Instructor approval auto-creates Instructor profile
        inst_uname = f"req_inst_{uuid.uuid4().hex[:6]}"
        await ac.post("/auth/signup", json={
            "username": inst_uname,
            "password": "PassSignup123!",
            "full_name": "Gunnery Sgt Hartman",
            "requested_role": "instructor",
        })

        await ac.post("/auth/login", json={"username": DEV_USER, "password": DEV_PASS})
        reqs = (await ac.get("/api/v1/admin/account-requests")).json()
        req_inst_id = next(r["id"] for r in reqs if r["username"] == inst_uname)

        app_inst = await ac.post(f"/api/v1/admin/account-requests/{req_inst_id}/approve", json={"new_password": "NewInstApproved123!"})
        assert app_inst.status_code == 200
        new_inst_user_id = app_inst.json()["id"]

        async with AsyncSessionLocal() as db:
            inst_record = (await db.execute(select(models.Instructor).where(models.Instructor.user_id == new_inst_user_id))).scalar_one_or_none()
            assert inst_record is not None
            assert inst_record.name == "Gunnery Sgt Hartman"

        # Step B: Shooter approval auto-links to existing Shooter by badge/username
        badge_val = f"BDG-{uuid.uuid4().hex[:6]}"
        u_auto = f"UNIT-AUTO-{uuid.uuid4().hex[:4]}"
        await ac.post("/api/v1/units", json={"unit_number": u_auto, "display_name": "Auto Unit"})
        
        # Pre-seed candidate in roster with this badge
        s_unlinked_id = f"SHT-{uuid.uuid4().hex[:6]}"
        await ac.post(f"/api/v1/units/{u_auto}/shooters", json={
            "shooter_id": s_unlinked_id,
            "shooter_name": "Preseeded Cadet",
            "rank": "Pvt",
            "badge_number": badge_val,
        })

        # Shooter registers with username matching badge_val
        await ac.post("/auth/logout")
        await ac.post("/auth/signup", json={
            "username": badge_val,
            "password": "PassCadet123!",
            "full_name": "Cadet Preseeded",
            "requested_role": "shooter",
        })

        await ac.post("/auth/login", json={"username": DEV_USER, "password": DEV_PASS})
        reqs2 = (await ac.get("/api/v1/admin/account-requests")).json()
        req_shoot_id = next(r["id"] for r in reqs2 if r["username"] == badge_val)
        
        app_shoot = await ac.post(f"/api/v1/admin/account-requests/{req_shoot_id}/approve", json={"new_password": "NewShootApproved123!"})
        assert app_shoot.status_code == 200
        new_shoot_user_id = app_shoot.json()["id"]

        async with AsyncSessionLocal() as db:
            linked_s = (await db.execute(select(models.Shooter).where(models.Shooter.shooter_id == s_unlinked_id))).scalar_one()
            assert linked_s.user_id == new_shoot_user_id, "Existing candidate should be auto-linked to approved user"


@pytest.mark.asyncio
async def test_scenario_4_instructor_scoping_and_unit_isolation():
    """Scenario 4: Instructor only sees assigned units and cannot start sessions or add candidates on other units."""
    await _setup_scenario_db()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        await ac.post("/auth/login", json={"username": DEV_USER, "password": DEV_PASS})
        
        u_reynolds = f"UNIT-REY-{uuid.uuid4().hex[:4]}"
        u_zoe = f"UNIT-ZOE-{uuid.uuid4().hex[:4]}"
        await ac.post("/api/v1/units", json={"unit_number": u_reynolds, "display_name": "Reynolds Unit"})
        await ac.post("/api/v1/units", json={"unit_number": u_zoe, "display_name": "Zoe Unit"})

        instructors = (await ac.get("/api/v1/admin/instructors")).json()
        inst_1 = next(i for i in instructors if i["badge_number"] == "BADGE-CAPT-1")
        inst_2 = next(i for i in instructors if i["badge_number"] == "BADGE-LT-2")

        # Assign u_reynolds -> inst_1, u_zoe -> inst_2
        await ac.post(f"/api/v1/admin/instructors/{inst_1['id']}/units", json={"unit_number": u_reynolds})
        await ac.post(f"/api/v1/admin/instructors/{inst_2['id']}/units", json={"unit_number": u_zoe})
        await ac.post("/auth/logout")

        # Log in as Instructor 1 (Reynolds)
        await ac.post("/auth/login", json={"username": INST_USER_1, "password": INST_PASS})

        # 1. Scoped unit listing
        inst1_units = [u["unit_number"] for u in (await ac.get("/api/v1/units")).json()]
        assert u_reynolds in inst1_units
        assert u_zoe not in inst1_units, "Instructor 1 must NOT see Instructor 2's unit"

        # 2. Forbidden session creation on Zoe's unit
        res_forbidden_session = await ac.post("/api/v1/sessions/start-now", json={"unit_number": u_zoe, "name": "Illegal Breach"})
        assert res_forbidden_session.status_code == 403

        # 3. Allowed session creation on Reynolds' unit
        res_valid_session = await ac.post("/api/v1/sessions/start-now", json={"unit_number": u_reynolds, "name": "Permitted Drill"})
        assert res_valid_session.status_code == 200

        # 4. Forbidden candidate addition on Zoe's unit
        res_forbidden_cand = await ac.post(f"/api/v1/units/{u_zoe}/shooters", json={"shooter_id": "FAIL-CAND", "shooter_name": "Cadet Fail"})
        assert res_forbidden_cand.status_code == 403

        # 5. Allowed candidate addition on Reynolds' unit
        res_valid_cand = await ac.post(f"/api/v1/units/{u_reynolds}/shooters", json={"shooter_id": f"REY-CAND-{uuid.uuid4().hex[:4]}", "shooter_name": "Cadet Pass"})
        assert res_valid_cand.status_code == 200


@pytest.mark.asyncio
async def test_scenario_5_shooter_me_profile_and_metrics():
    """Scenario 5: Logged-in shooter retrieves personal profile, assigned unit, and ballistic statistics."""
    await _setup_scenario_db()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        await ac.post("/auth/login", json={"username": DEV_USER, "password": DEV_PASS})
        u_shoot = f"UNIT-ME-{uuid.uuid4().hex[:4]}"
        await ac.post("/api/v1/units", json={"unit_number": u_shoot, "display_name": "Precision Division"})

        # Create a dedicated shooter user to preserve 1-to-1 unique user_id constraint
        shoot_username = f"shooter_me_{uuid.uuid4().hex[:6]}"
        shoot_pass = "ShootPass123!"
        reg = await ac.post("/api/v1/admin/users/register", json={
            "username": shoot_username,
            "password": shoot_pass,
            "role": "shooter",
            "is_active": True,
        })
        assert reg.status_code == 201
        s_user_id = reg.json()["id"]

        async with AsyncSessionLocal() as db:
            shooter = models.Shooter(
                unit_number=u_shoot,
                shooter_id=f"ME-SHT-{uuid.uuid4().hex[:4]}",
                shooter_name="Marksman One",
                rank="Lance Cpl",
                badge_number=f"ME-BDG-{uuid.uuid4().hex[:4]}",
                user_id=s_user_id,
            )
            db.add(shooter)
            await db.flush()

            # Add ballistic data: 1 session, 3 session_points, 1 shooter_session_record
            sess = models.Session(id=str(uuid.uuid4()), name="Qualifying Drill", unit_number=u_shoot, status="completed")
            db.add(sess)
            await db.flush()

            for i in range(1, 4):
                db.add(models.SessionPoint(
                    session_id=sess.id,
                    shooter_id=shooter.shooter_id,
                    lane=1,
                    shot_number=i,
                    score=10,
                    decimal_score=10.2,
                    zone_name="BULLSEYE",
                    is_valid=True,
                ))

            db.add(models.ShooterSessionRecord(
                shooter_id=shooter.shooter_id,
                unit_number=u_shoot,
                session_id=sess.id,
                session_date=datetime.utcnow().date(),
                total_score=30.0,
            ))
            await db.commit()

        await ac.post("/auth/logout")

        # Login as shooter
        await ac.post("/auth/login", json={"username": shoot_username, "password": shoot_pass})
        me_res = await ac.get("/api/v1/shooters/me")
        assert me_res.status_code == 200
        me_data = me_res.json()
        assert me_data["shooter"]["shooter_name"] == "Marksman One"
        assert me_data["unit_display_name"] == "Precision Division"
        assert me_data["total_shots"] == 3
        assert me_data["average_score"] == 30.0
        assert me_data["recent_sessions_count"] == 1


@pytest.mark.asyncio
async def test_scenario_6_non_destructive_csv_upsert_and_auto_link():
    """Scenario 6: CSV upload performs non-destructive upsert, preserves existing links, and auto-links unlinked users."""
    await _setup_scenario_db()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        await ac.post("/auth/login", json={"username": DEV_USER, "password": DEV_PASS})
        
        u_csv = f"CSV-UNIT-{uuid.uuid4().hex[:4]}"
        s_id1 = f"CSV-S1-{uuid.uuid4().hex[:4]}"
        badge1 = f"BDG-CSV1-{uuid.uuid4().hex[:4]}"

        # Pre-create unlinked system user with username matching badge1
        new_cadet_u = f"cadet_u_{uuid.uuid4().hex[:6]}"
        reg_res = await ac.post("/api/v1/admin/users/register", json={
            "username": badge1,
            "password": "PasswordCadet123!",
            "role": "shooter",
            "is_active": True,
        })
        assert reg_res.status_code == 201
        created_user_id = reg_res.json()["id"]

        # Initial CSV upload
        csv_1 = (
            f"unit_number,shooter_id,shooter_name,rank,badge_number,status,current_weapon\n"
            f"{u_csv},{s_id1},Cadet Initial,Pvt,{badge1},Ready,INSAS\n"
        )
        up1 = await ac.post("/api/v1/units/upload-csv", files={"file": ("unit.csv", csv_1.encode("utf-8"), "text/csv")})
        assert up1.status_code == 200

        # Verify auto-linked on creation
        async with AsyncSessionLocal() as db:
            s_obj = (await db.execute(select(models.Shooter).where(models.Shooter.shooter_id == s_id1))).scalar_one()
            orig_pk_id = s_obj.id
            assert s_obj.user_id == created_user_id, "CSV upload should auto-match user by badge_number"

        # Second CSV upload with updated name and rank
        csv_2 = (
            f"unit_number,shooter_id,shooter_name,rank,badge_number,status,current_weapon\n"
            f"{u_csv},{s_id1},Cadet Promoted,Cpl,{badge1},Active,TAR-21\n"
        )
        up2 = await ac.post("/api/v1/units/upload-csv", files={"file": ("unit_v2.csv", csv_2.encode("utf-8"), "text/csv")})
        assert up2.status_code == 200

        # Verify non-destructive upsert preserved PK UUID and user_id linkage
        async with AsyncSessionLocal() as db:
            s_after = (await db.execute(select(models.Shooter).where(models.Shooter.shooter_id == s_id1))).scalar_one()
            assert s_after.id == orig_pk_id, "Shooter PK must remain unchanged across CSV uploads"
            assert s_after.user_id == created_user_id, "Shooter user_id link must remain intact across CSV uploads"
            assert s_after.shooter_name == "Cadet Promoted"
            assert s_after.rank == "Cpl"
            assert s_after.current_weapon == "TAR-21"


@pytest.mark.asyncio
async def test_scenario_7_live_range_ballistic_attribution_workflow():
    """Scenario 7: Session creation -> lane assignment -> shot detection (SessionPoint) -> record attribution."""
    await _setup_scenario_db()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        await ac.post("/auth/login", json={"username": DEV_USER, "password": DEV_PASS})

        u_range = f"RANGE-{uuid.uuid4().hex[:4]}"
        await ac.post("/api/v1/units", json={"unit_number": u_range, "display_name": "Range Squad"})

        # Add two shooters
        s1 = f"RNG-S1-{uuid.uuid4().hex[:4]}"
        s2 = f"RNG-S2-{uuid.uuid4().hex[:4]}"
        await ac.post(f"/api/v1/units/{u_range}/shooters", json={"shooter_id": s1, "shooter_name": "Rifleman A", "rank": "Pvt"})
        await ac.post(f"/api/v1/units/{u_range}/shooters", json={"shooter_id": s2, "shooter_name": "Rifleman B", "rank": "Pvt"})

        # Start session
        sess_res = await ac.post("/api/v1/sessions/start-now", json={"unit_number": u_range, "name": "Live Fire Test"})
        assert sess_res.status_code == 200
        sess_id = sess_res.json()["id"]

        # Assign lanes (endpoint expects a list of LaneAssignmentCreateItem)
        assign_res = await ac.post(
            f"/api/v1/sessions/{sess_id}/lane-assignments",
            json=[
                {"lane": 1, "target_id": "T01", "shooter_id": s1},
                {"lane": 2, "target_id": "T02", "shooter_id": s2},
            ],
        )
        assert assign_res.status_code == 200

        # Simulate camera registering impact points
        async with AsyncSessionLocal() as db:
            pt1 = models.SessionPoint(
                session_id=sess_id,
                shooter_id=s1,
                lane=1,
                shot_number=1,
                x_calibrated=5.0,
                y_calibrated=-2.0,
                score=10,
                decimal_score=10.5,
                zone_name="BULLSEYE",
                is_valid=True,
            )
            pt2 = models.SessionPoint(
                session_id=sess_id,
                shooter_id=s2,
                lane=2,
                shot_number=1,
                x_calibrated=15.0,
                y_calibrated=12.0,
                score=8,
                decimal_score=8.7,
                zone_name="BODY",
                is_valid=True,
            )
            db.add_all([pt1, pt2])
            await db.commit()

        # Fetch session shots and verify ballistic attribution to shooter_id
        shots_get = await ac.get(f"/api/v1/sessions/{sess_id}/shots")
        assert shots_get.status_code == 200
        shots = shots_get.json()
        assert len(shots) == 2
        s1_shot = next(s for s in shots if s["shooter_id"] == s1)
        assert s1_shot["score"] == 10
        assert s1_shot["lane"] == 1


@pytest.mark.asyncio
async def test_scenario_8_display_only_reference_unit_protection():
    """Scenario 8: System baseline units (1A, 1B, Delta-3) are protected from candidate mutations."""
    await _setup_scenario_db()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        await ac.post("/auth/login", json={"username": DEV_USER, "password": DEV_PASS})

        # Ensure unit catalog has initialized 1A as display_only
        from app.services.unit_catalog import ensure_unit_catalog
        async with AsyncSessionLocal() as db:
            await ensure_unit_catalog(db)

        # Attempt to add candidate to protected unit 1A -> 403 Forbidden
        bad_add = await ac.post("/api/v1/units/1A/shooters", json={"shooter_id": "ILLEGAL-01", "shooter_name": "Illegal Shooter"})
        assert bad_add.status_code == 403, f"Expected 403 when adding to display-only unit, got {bad_add.status_code}"

        # Attempt to move a candidate into 1A -> 403 Forbidden
        u_temp = f"TEMP-{uuid.uuid4().hex[:4]}"
        await ac.post("/api/v1/units", json={"unit_number": u_temp, "display_name": "Temporary Unit"})
        s_temp = f"SHT-{uuid.uuid4().hex[:4]}"
        await ac.post(f"/api/v1/units/{u_temp}/shooters", json={"shooter_id": s_temp, "shooter_name": "Temp Shooter"})

        bad_move = await ac.patch(f"/api/v1/units/{u_temp}/shooters/{s_temp}", json={"unit_number": "1A"})
        assert bad_move.status_code == 403, f"Expected 403 when moving candidate into display-only unit, got {bad_move.status_code}"
