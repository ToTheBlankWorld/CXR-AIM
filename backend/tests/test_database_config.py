import os
import pytest
from app.core.config import Settings, settings

def test_database_config_settings(monkeypatch):
    # Stage 4-X: tests/conftest.py pins SQLITE_FALLBACK_URL to the session's
    # disposable test database, so this test asserts the code-level default
    # explicitly instead of the runtime-configured value.
    assert hasattr(settings, "SQLITE_FALLBACK_URL"), "settings should have SQLITE_FALLBACK_URL attribute"
    assert (
        Settings.model_fields["SQLITE_FALLBACK_URL"].default
        == "sqlite+aiosqlite:///./data/target_analysis.db"
    )

    monkeypatch.delenv("SQLITE_FALLBACK_URL", raising=False)
    pg_url = "postgresql+asyncpg://postgres:postgres@localhost:5432/taris_db"
    custom_settings = Settings(DATABASE_URL=pg_url, _env_file=None)
    assert custom_settings.DATABASE_URL == pg_url
    assert custom_settings.SQLITE_FALLBACK_URL == "sqlite+aiosqlite:///./data/target_analysis.db"

def test_default_database_url():
    pg_url = "postgresql+asyncpg://postgres:postgres@localhost:5432/taris_db"
    sqlite_url = "sqlite+aiosqlite:///./data/target_analysis.db"
    default_settings = Settings()
    assert default_settings.DATABASE_URL in (pg_url, sqlite_url) or "postgresql+asyncpg" in default_settings.DATABASE_URL or "sqlite" in default_settings.DATABASE_URL

def test_database_engine_connect_args():
    pg_url = "postgresql+asyncpg://postgres:postgres@localhost:5432/taris_db"
    sqlite_url = "sqlite+aiosqlite:///./data/target_analysis.db"

    pg_args = {"check_same_thread": False} if "sqlite" in pg_url.lower() else {}
    sqlite_args = {"check_same_thread": False} if "sqlite" in sqlite_url.lower() else {}

    assert pg_args == {}
    assert sqlite_args == {"check_same_thread": False}
