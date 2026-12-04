import unittest
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.database import AsyncSessionLocal, engine, Base
from app.main import get_all_units_summary, get_shooter_profile_analytics, seed_unit_data_endpoint
from sqlalchemy import text

class TestUnitAnalyticsEndpoints(unittest.TestCase):

    async def async_test_endpoints(self):
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with engine.connect() as conn:
            try:
                res = await conn.execute(text("PRAGMA table_info(unit_shooters)"))
                cols = {r[1] for r in res.fetchall()}
            except Exception:
                cols = set()
            for col, coltype in [("rank", "VARCHAR(50)"), ("badge_number", "VARCHAR(50)"), ("current_weapon", "VARCHAR(100)"), ("joined_date", "VARCHAR(50)"), ("avatar_url", "VARCHAR(512)"), ("created_at", "DATETIME")]:
                if col not in cols:
                    try:
                        await conn.execute(text(f"ALTER TABLE unit_shooters ADD COLUMN {col} {coltype}"))
                        await conn.commit()
                    except Exception:
                        pass
        async with AsyncSessionLocal() as db:
            # Seed data
            await seed_unit_data_endpoint(db)

            # Test GET /units
            units = await get_all_units_summary(db)
            self.assertGreater(len(units), 0)

            # Test GET /shooters/4471/profile
            profile = await get_shooter_profile_analytics("4471", db)
            self.assertIn("profile", profile)
            self.assertIn("radar", profile)
            self.assertIn("session_log", profile)

    def test_endpoints(self):
        import anyio
        anyio.run(self.async_test_endpoints)

if __name__ == '__main__':
    unittest.main()
