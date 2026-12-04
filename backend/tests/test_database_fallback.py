import pytest
import os
from app.core.config import settings
from app.core import database

@pytest.mark.asyncio
async def test_database_fallback_functionality():
    # Verify switch_to_sqlite_fallback function exists and switches engine
    engine, sessionmaker = database.switch_to_sqlite_fallback()
    assert "sqlite" in database.get_current_db_url().lower()
    assert database.engine is engine
    assert database.AsyncSessionLocal is sessionmaker

    # Verify that engine can begin and create tables
    async with database.engine.begin() as conn:
        await conn.run_sync(database.Base.metadata.create_all)
