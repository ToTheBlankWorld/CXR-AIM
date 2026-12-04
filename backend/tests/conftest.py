import os
import pathlib
import sys
import tempfile
import uuid

import pytest

# Ensure backend root directory is on sys.path
backend_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_root not in sys.path:
    sys.path.insert(0, backend_root)

# Ensure the tests directory is importable for the shared DB safety guard.
tests_root = os.path.dirname(os.path.abspath(__file__))
if tests_root not in sys.path:
    sys.path.insert(0, tests_root)

from pilss_test_db_safety import assert_disposable_test_database_url  # noqa: E402

# ---------------------------------------------------------------------------
# Test database isolation contract (Stage 4-X)
#
# Parts of this suite are destructive by design: test_seeding.py and
# test_postgresql_migration.py call Base.metadata.drop_all()/create_all() on
# the engine bound to DATABASE_URL. The suite must therefore never run against
# a real database.
#
# Unless the caller explicitly provides DATABASE_URL, every test session gets
# a unique disposable SQLite file that is deleted again at the end of the
# session (only files created by this run are removed). A non-SQLite
# DATABASE_URL is refused outright: pointing the destructive suite at
# PostgreSQL - production or otherwise - is never supported. A SQLite URL is
# also checked by pilss_test_db_safety.py: it must be in-memory or a file
# outside the repository with a test/scratch/tmp path marker. This rejects the
# personal dev database and any other unidentified SQLite file.
# ---------------------------------------------------------------------------


def _to_async_sqlite_url(path: pathlib.Path) -> str:
    return "sqlite+aiosqlite:///" + str(path).replace(os.sep, "/")


def _to_sync_sqlite_url(url: str) -> str:
    return url.replace("sqlite+aiosqlite:///", "sqlite:///", 1)


_temp_db_path: "pathlib.Path | None" = None


def _configure_database_url() -> str:
    global _temp_db_path

    url = os.environ.get("DATABASE_URL")
    if not url:
        temp_dir = pathlib.Path(tempfile.gettempdir()) / "taris_backend_tests"
        temp_dir.mkdir(parents=True, exist_ok=True)
        _temp_db_path = temp_dir / f"taris_tests_{uuid.uuid4().hex}.db"
        url = _to_async_sqlite_url(_temp_db_path)
        os.environ["DATABASE_URL"] = url

    if "sqlite" not in url.lower():
        scheme = url.split("://", 1)[0]
        raise RuntimeError(
            "Refusing to run the PILSS backend test suite against a non-SQLite "
            f"DATABASE_URL (scheme '{scheme}'): this suite drops and recreates all "
            "tables. Unset DATABASE_URL to use an isolated temporary SQLite database."
        )

    # Even a SQLite URL must positively identify a disposable test database.
    assert_disposable_test_database_url(url, context="TARIS backend test suite")

    # The app's SQLite fallback switch (app/core/database.py) must never
    # resurrect the personal dev database while tests run; pin it to the same
    # disposable database unless the operator configured it explicitly.
    os.environ.setdefault("SQLITE_FALLBACK_URL", url)
    return url


_effective_db_url = _configure_database_url()


def _bootstrap_schema_sync(url: str) -> None:
    """Create the schema using a synchronous SQLite engine.

    A sync engine avoids binding pooled async connections to a throwaway event
    loop, which would then leak into pytest-asyncio's per-test loops.
    """
    from sqlalchemy import create_engine

    from app.core.database import Base
    import app.models.models  # noqa: F401  (register all tables on Base.metadata)

    sync_engine = create_engine(_to_sync_sqlite_url(url))
    try:
        Base.metadata.create_all(sync_engine)
    finally:
        sync_engine.dispose()


_bootstrap_schema_sync(_effective_db_url)

from app.core import database as _database  # noqa: E402  (after env is configured)

_original_engine = _database.engine


@pytest.fixture(scope="session", autouse=True)
def _dispose_and_remove_temp_test_database():
    """Dispose pooled connections and delete the session's disposable DB.

    Only the file created by this run is removed; an externally supplied
    DATABASE_URL (e.g. the scratch-DB harness) is left untouched.
    """
    yield

    if _temp_db_path is None:
        return

    try:
        import asyncio

        async def _dispose() -> None:
            seen = set()
            for eng in (_database.engine, _original_engine):
                if id(eng) in seen:
                    continue
                seen.add(id(eng))
                try:
                    await eng.dispose()
                except Exception:
                    pass

        asyncio.run(_dispose())
    except Exception:
        pass

    for suffix in ("", "-wal", "-shm", "-journal"):
        candidate = pathlib.Path(str(_temp_db_path) + suffix)
        try:
            candidate.unlink(missing_ok=True)
        except OSError:
            pass
