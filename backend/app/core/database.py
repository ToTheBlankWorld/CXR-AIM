import logging
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
from sqlalchemy.orm import declarative_base
from typing import AsyncGenerator
from app.core.config import settings

logger = logging.getLogger(__name__)

Base = declarative_base()

def _create_engine_and_sessionmaker(db_url: str):
    if "sqlite" in db_url.lower():
        connect_args = {"check_same_thread": False}
    else:
        connect_args = {}
    
    eng = create_async_engine(
        db_url,
        echo=False,
        future=True,
        connect_args=connect_args
    )
    session_factory = async_sessionmaker(
        bind=eng,
        class_=AsyncSession,
        expire_on_commit=False,
        autocommit=False,
        autoflush=False
    )
    return eng, session_factory

current_db_url = settings.DATABASE_URL
engine, AsyncSessionLocal = _create_engine_and_sessionmaker(current_db_url)

def switch_to_sqlite_fallback():
    global engine, AsyncSessionLocal, current_db_url
    fallback_url = settings.SQLITE_FALLBACK_URL
    logger.warning(
        f"PostgreSQL connection refused or unavailable. "
        f"Automatically falling back to local SQLite database: {fallback_url}"
    )
    current_db_url = fallback_url
    engine, AsyncSessionLocal = _create_engine_and_sessionmaker(fallback_url)
    return engine, AsyncSessionLocal

def get_current_db_url() -> str:
    return current_db_url

def mask_db_url(db_url: str) -> str:
    """Return a copy of a database URL with any userinfo password masked.

    e.g. postgresql+asyncpg://postgres:SECRET@localhost:5434/taris_db
         -> postgresql+asyncpg://postgres:***@localhost:5434/taris_db
    Used only for logs / reports so credentials are never printed.
    """
    if not db_url:
        return db_url
    scheme_sep = "://"
    if scheme_sep not in db_url:
        return db_url
    head, _, rest = db_url.partition(scheme_sep)
    if "@" not in rest:
        return db_url
    userinfo, _, hostpart = rest.rpartition("@")
    user, _, _pw = userinfo.partition(":")
    return f"{head}{scheme_sep}{user}:***@{hostpart}"

async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


async def _pg_columns(engine, table: str) -> set[str] | None:
    """Column names of an existing PostgreSQL table, or None if the table
    itself is missing (fresh database — create_all handles it)."""
    from sqlalchemy import text

    try:
        async with engine.connect() as conn:
            probe = await conn.execute(
                text(
                    "SELECT column_name FROM information_schema.columns "
                    "WHERE table_name = :table"
                ),
                {"table": table},
            )
            return {row[0] for row in probe.fetchall()}
    except Exception:
        return None


async def ensure_auth_sessions_device_id(engine) -> None:
    """Adds auth_sessions.device_id (mobile session association, Stage 4).

    create_all only creates NEW tables, so existing databases need the
    column added explicitly. The column is added ONLY when actually
    missing: blindly issuing ALTER TABLE on every startup can block
    behind open transactions (AccessExclusiveLock) and hang the whole
    boot — and every request behind it. SQLite is probed via PRAGMA;
    PostgreSQL via information_schema. Used by app startup AND by tests
    (ASGITransport does not run the FastAPI lifespan).
    """
    from sqlalchemy import text

    async with engine.connect() as conn:
        if "sqlite" in str(engine.url).lower():
            try:
                probe = await conn.execute(text("PRAGMA table_info(auth_sessions)"))
                existing = {row[1] for row in probe.fetchall()}
            except Exception:
                existing = set()
            if existing and "device_id" not in existing:
                await conn.execute(text("ALTER TABLE auth_sessions ADD COLUMN device_id VARCHAR(64)"))
                await conn.commit()
        else:
            existing = await _pg_columns(engine, "auth_sessions")
            if existing is not None and "device_id" not in existing:
                try:
                    await conn.execute(text("ALTER TABLE auth_sessions ADD COLUMN device_id VARCHAR(64)"))
                    await conn.commit()
                except Exception:
                    # Raced with another migrator — safe to ignore.
                    await conn.rollback()


# Stage 5 additive columns on the existing mobile_devices table, plus the
# device ↔ user ↔ role association (refreshed on paired login/heartbeat).
_MOBILE_DEVICE_COLUMNS: list[tuple[str, str]] = [
    ("display_name", "VARCHAR(64)"),
    ("last_ip", "VARCHAR(64)"),
    ("revoked_by", "VARCHAR(64)"),
    ("updated_at", "DATETIME"),
    ("last_user_id", "VARCHAR(36)"),
    ("last_username", "VARCHAR(64)"),
    ("last_role", "VARCHAR(20)"),
]


async def ensure_mobile_device_columns(engine) -> None:
    """Idempotently adds Stage 5 columns to mobile_devices (same pattern as
    ensure_auth_sessions_device_id: existence-checked, never blind DDL)."""
    from sqlalchemy import text

    async with engine.connect() as conn:
        if "sqlite" in str(engine.url).lower():
            try:
                probe = await conn.execute(text("PRAGMA table_info(mobile_devices)"))
                existing = {row[1] for row in probe.fetchall()}
            except Exception:
                existing = set()
            for column, col_type in _MOBILE_DEVICE_COLUMNS:
                if existing and column not in existing:
                    await conn.execute(
                        text(f"ALTER TABLE mobile_devices ADD COLUMN {column} {col_type}")
                    )
                    await conn.commit()
        else:
            existing = await _pg_columns(engine, "mobile_devices")
            if existing is None:
                return
            for column, col_type in _MOBILE_DEVICE_COLUMNS:
                if column in existing:
                    continue
                try:
                    await conn.execute(
                        text(f"ALTER TABLE mobile_devices ADD COLUMN {column} {col_type}")
                    )
                    await conn.commit()
                except Exception:
                    await conn.rollback()


# Workspace-bootstrap (multi-device QR) columns on mobile_pairing_sessions.
_MOBILE_PAIRING_REUSABLE_COLUMNS: list[tuple[str, str, str]] = [
    # (column, sqlite type, postgres type)
    ("is_reusable", "BOOLEAN DEFAULT 1", "BOOLEAN DEFAULT TRUE"),
    ("use_count", "INTEGER DEFAULT 0", "INTEGER DEFAULT 0"),
]


async def ensure_mobile_pairing_reusable_columns(engine) -> None:
    """Idempotently adds workspace-bootstrap columns to
    mobile_pairing_sessions. Existing rows are backfilled as reusable with
    zero counted consumptions (retired one-time rows keep status='used'
    and stay rejected by the complete endpoint). Existence-checked like
    the other helpers — never blind DDL on startup."""
    from sqlalchemy import text

    async with engine.connect() as conn:
        if "sqlite" in str(engine.url).lower():
            try:
                probe = await conn.execute(text("PRAGMA table_info(mobile_pairing_sessions)"))
                existing = {row[1] for row in probe.fetchall()}
            except Exception:
                existing = set()
            for column, sqlite_type, _ in _MOBILE_PAIRING_REUSABLE_COLUMNS:
                if existing and column not in existing:
                    await conn.execute(
                        text(f"ALTER TABLE mobile_pairing_sessions ADD COLUMN {column} {sqlite_type}")
                    )
                    await conn.commit()
        else:
            existing = await _pg_columns(engine, "mobile_pairing_sessions")
            if existing is None:
                return
            for column, _, pg_type in _MOBILE_PAIRING_REUSABLE_COLUMNS:
                if column in existing:
                    continue
                try:
                    await conn.execute(
                        text(f"ALTER TABLE mobile_pairing_sessions ADD COLUMN IF NOT EXISTS {column} {pg_type}")
                    )
                    await conn.commit()
                except Exception:
                    await conn.rollback()


_SESSION_POINTS_COLUMNS: list[tuple[str, str, str]] = [
    # (column, sqlite type, postgres type)
    ("x_raw", "FLOAT", "DOUBLE PRECISION"),
    ("y_raw", "FLOAT", "DOUBLE PRECISION"),
]


async def ensure_session_points_columns(engine) -> None:
    """Idempotently adds x_raw and y_raw columns to session_points table
    in both SQLite and PostgreSQL without breaking existing data."""
    from sqlalchemy import text

    async with engine.connect() as conn:
        if "sqlite" in str(engine.url).lower():
            try:
                probe = await conn.execute(text("PRAGMA table_info(session_points)"))
                existing = {row[1] for row in probe.fetchall()}
            except Exception:
                existing = set()
            for column, sqlite_type, _ in _SESSION_POINTS_COLUMNS:
                if existing and column not in existing:
                    await conn.execute(
                        text(f"ALTER TABLE session_points ADD COLUMN {column} {sqlite_type}")
                    )
                    await conn.commit()
        else:
            existing = await _pg_columns(engine, "session_points")
            if existing is None:
                return
            for column, _, pg_type in _SESSION_POINTS_COLUMNS:
                if column in existing:
                    continue
                try:
                    await conn.execute(
                        text(f"ALTER TABLE session_points ADD COLUMN IF NOT EXISTS {column} {pg_type}")
                    )
                    await conn.commit()
                except Exception:
                    await conn.rollback()


