import unittest
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.database import AsyncSessionLocal, engine, Base
from app.models.models import UnitShooter, ShooterSessionRecord
from sqlalchemy import select

class TestUnitAnalyticsModels(unittest.TestCase):

    async def async_test_models(self):
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with engine.connect() as conn:
            from sqlalchemy import text
            try:
                res = await conn.execute(text("PRAGMA table_info(unit_shooters)"))
                cols = {r[1] for r in res.fetchall()}
            except Exception:
                cols = set()
            for col, coltype in [("rank", "VARCHAR(50)"), ("badge_number", "VARCHAR(50)"), ("current_weapon", "VARCHAR(100)"), ("joined_date", "VARCHAR(50)"), ("avatar_url", "VARCHAR(512)"), ("created_at", "DATETIME")]:
                if col not in cols:
                    try:
                        await conn.execute(text(f"ALTER TABLE unit_shooters ADD COLUMN {col} {coltype}"))
                    except Exception:
                        pass
        async with AsyncSessionLocal() as db:

            from datetime import date

            shooter = UnitShooter(
                unit_number="Delta-3",
                shooter_id="TEST4471",
                shooter_name="K. VENKATESHWARAN",
                rank="Pvt",
                badge_number="TEST4471",
                status="Active",
                current_weapon="INSAS",
                joined_date=date(2026, 2, 1)
            )
            db.add(shooter)

            rec = ShooterSessionRecord(
                shooter_id="TEST4471",
                unit_number="Delta-3",
                session_date=date(2026, 7, 22),
                status="Present",
                grouping_score=24.0,
                application_score=23.0,
                moving_score=22.0,
                snap_score=23.0,
                total_score=92.0
            )
            db.add(rec)
            await db.commit()

            res = await db.execute(select(UnitShooter).where(UnitShooter.shooter_id == "TEST4471"))
            fetched_shooter = res.scalars().first()
            self.assertIsNotNone(fetched_shooter)
            self.assertEqual(fetched_shooter.shooter_name, "K. VENKATESHWARAN")

            res_rec = await db.execute(select(ShooterSessionRecord).where(ShooterSessionRecord.shooter_id == "TEST4471"))
            fetched_rec = res_rec.scalars().all()
            self.assertGreater(len(fetched_rec), 0)


    def test_models(self):
        import anyio
        anyio.run(self.async_test_models)

if __name__ == '__main__':
    unittest.main()
