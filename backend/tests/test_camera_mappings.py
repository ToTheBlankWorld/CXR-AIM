import unittest
import os
import sys
from unittest.mock import MagicMock, patch

# Add backend directory to path
sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app.core.database import AsyncSessionLocal
from app.main import get_camera_mappings, create_or_update_camera_mapping, get_camera_mapping
from app.schemas import schemas
from sqlalchemy import delete
from app.models import models

class TestCameraMappings(unittest.TestCase):

    async def async_test_mappings_flow(self):
        # Ensure tables are created first
        from app.core.database import engine, Base
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)

        async with AsyncSessionLocal() as db:
            # 1. Clean up any existing mapping for lane 99 to ensure clean test
            await db.execute(delete(models.LaneCameraMapping).where(models.LaneCameraMapping.lane_id == 99))
            await db.commit()

            # 2. Test create or update mapping with a mocked successful camera connection
            mock_cap = MagicMock()
            mock_cap.isOpened.return_value = True

            with patch('cv2.VideoCapture', return_value=mock_cap):
                mapping_in = schemas.LaneCameraMappingCreate(lane_id=99, camera_source="0")
                saved_mapping = await create_or_update_camera_mapping(mapping_in, db)
                self.assertEqual(saved_mapping.lane_id, 99)
                self.assertEqual(saved_mapping.camera_source, "0")

                # 3. Retrieve mappings list
                mappings = await get_camera_mappings(db)
                self.assertTrue(any(m.lane_id == 99 for m in mappings))

                # 4. Retrieve single mapping
                single = await get_camera_mapping(99, db)
                self.assertEqual(single.camera_source, "0")

                # 5. Clean up
                await db.execute(delete(models.LaneCameraMapping).where(models.LaneCameraMapping.lane_id == 99))
                await db.commit()

    def test_mappings_flow(self):
        import anyio
        anyio.run(self.async_test_mappings_flow)

if __name__ == '__main__':
    unittest.main()
