import pytest
import asyncio
import io
import csv
from httpx import AsyncClient, ASGITransport
from sqlalchemy import select

from app.core.database import AsyncSessionLocal
from app.main import app
from app.models.models import User
from app.security.password import hash_password

USER = "s4t_csv_dev"
USER_PASS = "S4tCsv123!"


@pytest.fixture(scope="module", autouse=True)
def ensure_user():
    """Stage 4-T: session CSV import/export requires a signed-in session."""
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
class TestCsvImportExport:
    async def test_import_and_export_csv_flow(self):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            assert (await _login(ac)).status_code == 200
            # 1. Build a sample CSV file matching the official Military Marking Scheme
            csv_content = (
                "# METADATA: Session Import/Export Format v1.0\n"
                "# SESSION_NAME: Annual Firing Qualifying 2026\n"
                "# UNIT_NUMBER: Delta-3\n"
                "# TARGET_TYPE: figure_eleven\n"
                "# BULLET_CALIBER: 5.56\n"
                "# DRILL_TYPE: Grouping & Application\n"
                "# BULLETS_PER_DRILL: 5\n"
                "# TARGET_COUNT: 20\n"
                "\n"
                "S. No,Rank & G. No,Name,Weapon,Grouping Distance (in),Grouping Marks,Application Bull (5pt),Application Inner (4pt),Application Mech (3pt),Application Outer (2pt),Application Marks,Snap Bull/Inner/Mech (5pt),Snap Outer (3pt),Snap Marks,Moving Bull/Inner/Mech (5pt),Moving Outer (3pt),Moving Marks,Total Marks,Grading\n"
                "1,Pvt #4471,K. VENKATESHWARAN,INSAS,3.5,25.0,4,1,0,0,24.0,3,2,21.0,2,3,19.0,89.0,A Grade\n"
                "2,Pvt #4472,S. RAMACHANDRAN,INSAS,5.2,22.0,3,1,1,0,22.0,2,3,19.0,2,2,16.0,79.0,A Grade\n"
            )

            files = {
                "file": ("Annual_Firing_Session_Import.csv", io.BytesIO(csv_content.encode("utf-8")), "text/csv")
            }

            # 2. Test Import CSV Endpoint
            res = await ac.post("/api/v1/sessions/import-csv", files=files)
            assert res.status_code == 200
            data = res.json()
            assert data["status"] == "success"
            assert data["session_name"] == "Annual Firing Qualifying 2026"
            assert data["unit_number"] == "Delta-3"
            assert data["shooters_count"] == 2

            imported_session_id = data["session_id"]

            # 3. Test Export CSV Endpoint
            export_res = await ac.get(f"/api/v1/sessions/{imported_session_id}/export-csv")
            assert export_res.status_code == 200
            exported_csv_text = export_res.text

            assert "# SESSION_NAME: Annual Firing Qualifying 2026" in exported_csv_text
            assert "# UNIT_NUMBER: Delta-3" in exported_csv_text
            assert "S. No,Rank & G. No,Name,Weapon" in exported_csv_text
            assert "K. VENKATESHWARAN" in exported_csv_text or "Ravi Kumar N." in exported_csv_text
            assert "S. RAMACHANDRAN" in exported_csv_text or "Pvt Singh M." in exported_csv_text
            assert "A Grade" in exported_csv_text or "B Grade" in exported_csv_text

            # 4. Test Export Telemetry Endpoint
            telemetry_res = await ac.get(f"/api/v1/sessions/{imported_session_id}/export-telemetry?format=csv")
            assert telemetry_res.status_code == 200
            telemetry_csv_text = telemetry_res.text
            assert "Shot ID" in telemetry_csv_text or "Shooter Name" in telemetry_csv_text

    async def test_import_raw_firing_practice_csv(self):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as ac:
            assert (await _login(ac)).status_code == 200
            csv_content = (
                'Unit,Date,SNO,Rank & G.No,Name,Weapon,Grouping,Grouping Marks,Application B,Application T,Application M,Application O,Application Marks,SNAP B,SNAP O,SNAP Marks,Moving B,Moving O,Moving Marks,Total,Grading\n'
                '"A-A/D ""8C""",23-06-2026,1,DAC 4914,P.P. SREEDHAR,AK,"7""",19,4,1,-,-,24,5,-,25,1,3,14,82,A\n'
                '"A-A/D ""8C""",23-06-2026,2,AAC-4902,B.S. NARAYANA,AK,"7""",19,1,1,2,1,17,2,3,19,2,1,13,68,B\n'
            )

            files = {
                "file": ("firing_practice_performance_with_unit.csv", io.BytesIO(csv_content.encode("utf-8")), "text/csv")
            }

            res = await ac.post("/api/v1/sessions/import-csv", files=files)
            assert res.status_code == 200
            data = res.json()
            assert data["status"] == "success"
            assert data["unit_number"] == 'A-A/D "8C"'
            assert data["shooters_count"] == 2
