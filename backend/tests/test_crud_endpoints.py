import pytest
import asyncio
import io
import json
from httpx import AsyncClient, ASGITransport
from app.main import app
from app.core.database import AsyncSessionLocal
from app.models import models
from app.models.models import User
from app.security.password import hash_password
from sqlalchemy import select

USER = "s4t_crud_dev"
USER_PASS = "S4tCrud123!"


@pytest.fixture(scope="module", autouse=True)
def ensure_user():
    """Stage 4-T: sessions/shots/baseline/review are authenticated domains;
    every request below carries a signed-in developer cookie."""
    async def _mk():
        async with AsyncSessionLocal() as db:
            existing = (
                await db.execute(select(User).where(User.username == USER))
            ).scalar_one_or_none()
            if existing is None:
                db.add(
                    User(
                        username=USER,
                        password_hash=hash_password(USER_PASS),
                        role="developer",
                        is_active=True,
                    )
                )
                await db.commit()

    asyncio.run(_mk())


async def _login(ac: AsyncClient):
    return await ac.post("/auth/login", json={"username": USER, "password": USER_PASS})


@pytest.mark.asyncio
class TestCrudEndpoints:
    async def test_shot_detection_creates_session_point(self):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            assert (await _login(ac)).status_code == 200
            # 1. Create a session
            sess_res = await ac.post("/api/v1/sessions", json={
                "name": "TDD Test Session",
                "target_type": "figure_eleven",
                "unit_number": "Alpha-1"
            })
            assert sess_res.status_code == 200
            session_id = sess_res.json()["id"]

            # Upload baseline
            baseline_bytes = b"fake image bytes"
            files = {"file": ("baseline.jpg", io.BytesIO(baseline_bytes), "image/jpeg")}
            base_res = await ac.post(f"/api/v1/sessions/{session_id}/baseline", files=files)
            assert base_res.status_code == 200

            # 2. POST /api/v1/shots/detect
            capture_files = {"file": ("capture.jpg", io.BytesIO(b"capture bytes"), "image/jpeg")}
            detect_res = await ac.post(
                "/api/v1/shots/detect",
                data={"session_id": session_id, "lane": 1, "shooter_id": "S101"},
                files=capture_files
            )
            assert detect_res.status_code == 200
            shot_data = detect_res.json()
            # Assert 100% backward-compatible ShotResponse payload
            assert "id" in shot_data
            assert shot_data["session_id"] == session_id
            assert "shot_number" in shot_data
            assert "is_valid" in shot_data

            shot_id = shot_data["id"]

            # Verify persisted in DB as SessionPoint
            async with AsyncSessionLocal() as db:
                sp = await db.get(models.SessionPoint, shot_id)
                assert sp is not None
                assert sp.session_id == session_id
                assert sp.shooter_id == "S101"
                assert sp.lane == 1

    async def test_get_session_shots(self):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            assert (await _login(ac)).status_code == 200
            # Create session
            sess_res = await ac.post("/api/v1/sessions", json={"name": "Get Shots Session"})
            session_id = sess_res.json()["id"]

            # Insert a SessionPoint in DB directly
            async with AsyncSessionLocal() as db:
                sp = models.SessionPoint(
                    session_id=session_id,
                    shot_number=1,
                    x_calibrated=10.0,
                    y_calibrated=20.0,
                    distance_to_center_mm=22.36,
                    score=10,
                    decimal_score=10.5,
                    zone_name="bullseye",
                    is_valid=True
                )
                db.add(sp)
                await db.commit()

            # GET /api/v1/sessions/{session_id}/shots
            res = await ac.get(f"/api/v1/sessions/{session_id}/shots")
            assert res.status_code == 200
            shots = res.json()
            assert isinstance(shots, list)
            assert len(shots) == 1
            assert shots[0]["session_id"] == session_id
            assert shots[0]["score"] == 10

    async def test_get_review_shots(self):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            assert (await _login(ac)).status_code == 200
            sess_res = await ac.post("/api/v1/sessions", json={"name": "Review Shots Session"})
            session_id = sess_res.json()["id"]

            async with AsyncSessionLocal() as db:
                sp = models.SessionPoint(
                    session_id=session_id,
                    shot_number=1,
                    x_calibrated=50.0,
                    y_calibrated=50.0,
                    distance_to_center_mm=70.0,
                    score=0,
                    decimal_score=0.0,
                    zone_name="review_required",
                    is_valid=False
                )
                db.add(sp)
                await db.commit()

            res = await ac.get("/api/v1/shots/review")
            assert res.status_code == 200
            review_shots = res.json()
            assert isinstance(review_shots, list)
            assert any(s["session_id"] == session_id for s in review_shots)

    async def test_recalculate_shot(self):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            assert (await _login(ac)).status_code == 200
            sess_res = await ac.post("/api/v1/sessions", json={"name": "Recalculate Session"})
            session_id = sess_res.json()["id"]

            async with AsyncSessionLocal() as db:
                sp = models.SessionPoint(
                    session_id=session_id,
                    shot_number=1,
                    x_calibrated=5.0,
                    y_calibrated=5.0,
                    score=5,
                    is_valid=True
                )
                db.add(sp)
                await db.commit()
                await db.refresh(sp)
                shot_id = sp.id

            patch_res = await ac.patch(f"/api/v1/shots/{shot_id}/recalculate", json={
                "x_calibrated": 0.0,
                "y_calibrated": 0.0,
                "score": 10
            })
            assert patch_res.status_code == 200
            updated_data = patch_res.json()
            assert updated_data["score"] == 10

            async with AsyncSessionLocal() as db:
                sp_updated = await db.get(models.SessionPoint, shot_id)
                assert sp_updated.score == 10
                assert sp_updated.x_calibrated == 0.0

    async def test_delete_shot(self):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            assert (await _login(ac)).status_code == 200
            sess_res = await ac.post("/api/v1/sessions", json={"name": "Delete Shot Session"})
            session_id = sess_res.json()["id"]

            async with AsyncSessionLocal() as db:
                sp = models.SessionPoint(
                    session_id=session_id,
                    shot_number=1,
                    x_calibrated=10.0,
                    y_calibrated=10.0,
                    score=8,
                    is_valid=True
                )
                db.add(sp)
                await db.commit()
                await db.refresh(sp)
                shot_id = sp.id

            del_res = await ac.delete(f"/api/v1/shots/{shot_id}")
            assert del_res.status_code == 200

            async with AsyncSessionLocal() as db:
                sp_check = await db.get(models.SessionPoint, shot_id)
                assert sp_check is None

    async def test_export_telemetry(self):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            assert (await _login(ac)).status_code == 200
            sess_res = await ac.post("/api/v1/sessions", json={"name": "Telemetry Session"})
            session_id = sess_res.json()["id"]

            async with AsyncSessionLocal() as db:
                sp = models.SessionPoint(
                    session_id=session_id,
                    shooter_id="S99",
                    lane=2,
                    shot_number=1,
                    x_calibrated=12.5,
                    y_calibrated=15.0,
                    distance_to_center_mm=19.5,
                    score=9,
                    decimal_score=9.8,
                    zone_name="bullseye",
                    is_valid=True
                )
                db.add(sp)
                await db.commit()

            # JSON export
            json_res = await ac.get(f"/api/v1/sessions/{session_id}/export-telemetry?format=json")
            assert json_res.status_code == 200
            json_data = json_res.json()
            assert json_data["session_id"] == session_id
            assert len(json_data["shots"]) == 1
            assert json_data["shots"][0]["score"] == 9

            # CSV export
            csv_res = await ac.get(f"/api/v1/sessions/{session_id}/export-telemetry?format=csv")
            assert csv_res.status_code == 200
            assert "12.5" in csv_res.text or "S99" in csv_res.text

    async def test_import_csv_creates_session_points(self):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            assert (await _login(ac)).status_code == 200
            csv_content = (
                "# SESSION_NAME: Import Test Session\n"
                "# UNIT_NUMBER: Bravo-2\n"
                "\n"
                "S. No,Rank & G. No,Name,Weapon,Grouping Distance (in),Grouping Marks,Application Bull (5pt),Application Inner (4pt),Application Mech (3pt),Application Outer (2pt),Application Marks,Snap Bull/Inner/Mech (5pt),Snap Outer (3pt),Snap Marks,Moving Bull/Inner/Mech (5pt),Moving Outer (3pt),Moving Marks,Total Marks,Grading\n"
                "1,Pvt #101,J. DOE,INSAS,2.0,25.0,5,0,0,0,25.0,5,0,25.0,5,0,25.0,100.0,A Grade\n"
            )
            files = {"file": ("test_import.csv", io.BytesIO(csv_content.encode("utf-8")), "text/csv")}
            res = await ac.post("/api/v1/sessions/import-csv", files=files)
            assert res.status_code == 200
            data = res.json()
            assert data["status"] == "success"
            imported_session_id = data["session_id"]

            async with AsyncSessionLocal() as db:
                stmt = select(models.SessionPoint).where(models.SessionPoint.session_id == imported_session_id)
                res = await db.execute(stmt)
                points = res.scalars().all()
                assert len(points) > 0
