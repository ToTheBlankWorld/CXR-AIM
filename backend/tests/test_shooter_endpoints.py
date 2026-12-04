import unittest
import os
import sys

# Add backend directory to path to load app and src
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.database import AsyncSessionLocal
from app.main import get_unit_personnel, update_shooter_status

class TestShooterEndpoints(unittest.TestCase):

    async def async_test_personnel_status_flow(self):
        async with AsyncSessionLocal() as db:
            # 0. Ensure initial status is Ready
            await update_shooter_status("1A", "P001", {"status": "Ready"}, db)

            # 1. Verify get_unit_personnel returns status
            personnel = await get_unit_personnel("1A", db)
            self.assertGreater(len(personnel), 0)
            self.assertIn("status", personnel[0])
            self.assertEqual(personnel[0]["status"], "Ready")

            # 2. Update status to Absent
            update_res = await update_shooter_status("1A", "P001", {"status": "Absent"}, db)
            self.assertEqual(update_res["status"], "Absent")

            # 3. Verify status changed in personnel retrieval
            personnel_updated = await get_unit_personnel("1A", db)
            p1 = next(p for p in personnel_updated if p["id"] == "P001")
            self.assertEqual(p1["status"], "Absent")

            # 4. Clean up status back to Ready
            cleanup_res = await update_shooter_status("1A", "P001", {"status": "Ready"}, db)
            self.assertEqual(cleanup_res["status"], "Ready")

    def test_personnel_status_flow(self):
        import anyio
        anyio.run(self.async_test_personnel_status_flow)

if __name__ == '__main__':
    unittest.main()
