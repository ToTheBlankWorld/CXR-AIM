"""
One-time SQLite -> PostgreSQL migration tool for PILSS (target_analysis).

Transfers the AUTHORITATIVE SQLite database (`backend/data/target_analysis.db`)
into a fresh PostgreSQL database using the CURRENT SQLAlchemy models.

Guarantees / invariants this script enforces:
  * The SQLite source is opened READ-ONLY and is never written to.
  * No `drop_all()` is ever issued.
  * `test_postgresql_migration.py` is deliberately NOT invoked (it is
    destructive); schema only ever comes from current models + create_all.
  * The existing Argon2id `password_hash` for cxrjhaan is copied verbatim.
    It is NEVER re-hashed and no new password is generated.
  * `auth_sessions` are NEVER migrated.
  * No old Shot/Detection data is migrated (guard rejects non-empty old
    `shots` / `detections` tables in the source).
  * All IDs, FK values and timestamps are preserved verbatim (id columns are
    UUID strings, not sequences, so explicit wholesale copy is safe).

Usage:
    python -m scripts.migrate_sqlite_to_pg --sync --source backend/data/target_analysis.db
    python -m scripts.migrate_sqlite_to_pg --source backend/data/target_analysis.db --force --target-url <POSTGRES_URL>

Rollback documentation:
    1. Nothing is ever deleted or modified on the SQLite side (read-only),
       so the pre-migration state is always intact.
    2. Before the first live run, print the pg_dump backup command (the script
       prints it automatically). Running it immediately after migration gives a
       point-in-time restore point:
           pg_dump -h localhost -p 5434 -U postgres -d taris_db -F c \
               -f taris_backup_<timestamp>.dump
    3. To roll back, drop the PostgreSQL schema and restart the app without
       setting DATABASE_URL; the app falls back to SQLite automatically
       (app.core.database.switch_to_sqlite_fallback), restoring the previous
       behavior with zero data loss.
           psql -h localhost -p 5434 -U postgres -d taris_db -c \
               "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import os
import pathlib
import sqlite3
import sys
from datetime import date, datetime, timezone
from typing import Any, Dict, Iterable, List, Optional

# Allow running as `python backend/scripts/migrate_sqlite_to_pg.py` AND as
# `python -m scripts.migrate_sqlite_to_pg` from the backend dir.
BACKEND_ROOT = pathlib.Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.config import settings
from app.core.database import Base
from app.models import models as models_module  # noqa: F401  (registers all tables on Base.metadata)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
DEFAULT_SOURCE = BACKEND_ROOT / "data" / "target_analysis.db"
EXPECTED_UNIT_SHOOTERS = 12
EXPECTED_SHOOTER_SESSION_RECORDS = 221
EXPECTED_REQUIRED_USERNAME = "cxrjhaan"

UNIT_SHOOTER_COLUMNS = [
    "id", "unit_number", "shooter_id", "shooter_name", "rank", "badge_number",
    "status", "current_weapon", "joined_date", "avatar_url", "created_at",
]
USER_COLUMNS = [
    "id", "username", "password_hash", "role", "is_active",
    "last_active_at", "created_at", "updated_at",
]
SSR_COLUMNS = [
    "id", "shooter_id", "unit_number", "session_id", "session_date", "status",
    "grouping_score", "application_score", "moving_score", "snap_score",
    "total_score", "created_at",
]

# Operational tables that must be empty both in source and target.
EMPTY_OPERATIONAL_TABLES = [
    "sessions", "images", "session_points", "lane_assignments",
    "lane_camera_mappings", "account_requests", "audit_logs",
]
# Old-schema tables that must NOT contain any rows in the source.
OLD_SCHEMA_TABLES = ["shots", "detections"]


class MigrationGuardError(RuntimeError):
    """Raised when a fail-fast guard fails; safe to bubble up and exit nonzero."""


# ---------------------------------------------------------------------------
# SQLite read-only access
# ---------------------------------------------------------------------------
def open_source_readonly(source_path: pathlib.Path) -> sqlite3.Connection:
    """Open the SQLite source strictly read-only."""
    if not source_path.exists():
        raise MigrationGuardError(f"Source database not found: {source_path}")
    source_path = source_path.resolve()
    # ?mode=ro guarantees no writes are possible via this connection.
    uri = f"file:{source_path.as_posix()}?mode=ro"
    conn = sqlite3.connect(uri, uri=True, timeout=10.0)
    conn.row_factory = sqlite3.Row
    # Belt-and-braces: refuse any write attempt on this connection.
    conn.execute("PRAGMA query_only = ON")
    return conn


def fetch_rows(conn: sqlite3.Connection, table: str, columns: List[str]) -> List[Dict[str, Any]]:
    cols = ", ".join(columns)
    cur = conn.execute(f'SELECT {cols} FROM {table}')
    return [dict(row) for row in cur.fetchall()]


def table_row_count(conn: sqlite3.Connection, table: str) -> int:
    cur = conn.execute(f'SELECT COUNT(*) FROM {table}')
    return int(cur.fetchone()[0])


def list_tables(conn: sqlite3.Connection) -> List[str]:
    cur = conn.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
    )
    return [r["name"] for r in cur.fetchall()]


# ---------------------------------------------------------------------------
# Checksums / validation helpers
# ---------------------------------------------------------------------------
def canonicalize(value: Any) -> str:
    """Canonicalize any SQLite/SQLAlchemy value for stable checksumming."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "1" if value else "0"
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    if isinstance(value, float):
        return f"{value:.10f}".rstrip("0").rstrip(".")
    if isinstance(value, int):
        return str(value)
    if isinstance(value, str):
        # SQLite stores DATE as "YYYY-MM-DD" and DATETIME as
        # "YYYY-MM-DD HH:MM:SS[.ffffff]". Normalize both to the same isoformat that
        # PG `date`/`datetime` objects produce (dates -> "YYYY-MM-DD", datetimes ->
        # "YYYY-MM-DDTHH:MM:SS[.ffffff]").
        stripped = value.strip()
        try:
            return date.fromisoformat(stripped).isoformat()
        except ValueError:
            pass
        try:
            return datetime.fromisoformat(stripped.replace(" ", "T", 1)).isoformat()
        except ValueError:
            return value
    return str(value)


def row_digest(row: Dict[str, Any]) -> str:
    h = hashlib.sha256()
    for col in sorted(row.keys()):
        h.update(canonicalize(row[col]).encode("utf-8"))
        h.update(b"\x00")
    return h.hexdigest()


def table_checksum(rows: Iterable[Dict[str, Any]]) -> str:
    """Order-independent checksum over the whole table (rows sorted by key)."""
    h = hashlib.sha256()
    for digest in sorted(row_digest(r) for r in rows):
        h.update(digest.encode("utf-8"))
        h.update(b"\n")
    return h.hexdigest()


def file_sha256(path: pathlib.Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def db_file_sha256(path: pathlib.Path) -> str:
    return file_sha256(path)


# ---------------------------------------------------------------------------
# Guards (fail fast)
# ---------------------------------------------------------------------------
def guard_source_identity(source_path: pathlib.Path) -> None:
    if str(source_path.resolve()).lower() != str(DEFAULT_SOURCE.resolve()).lower():
        raise MigrationGuardError(
            f"Source must be the authoritative database {DEFAULT_SOURCE}. "
            f"Refusing non-authoritative source: {source_path}"
        )


def guard_no_old_schema_rows(conn: sqlite3.Connection) -> None:
    tables = list_tables(conn)
    for tbl in OLD_SCHEMA_TABLES:
        if tbl in tables:
            count = table_row_count(conn, tbl)
            if count:
                raise MigrationGuardError(
                    f"Refusing migration: old-schema table '{tbl}' contains {count} rows. "
                    "No old Shot/Detection data may be migrated; remove the old-schema "
                    "database from your source."
                )


def guard_no_auth_sessions(conn: sqlite3.Connection) -> None:
    if "auth_sessions" not in list_tables(conn):
        return
    count = table_row_count(conn, "auth_sessions")
    if count:
        raise MigrationGuardError(
            f"Refusing migration: source auth_sessions contains {count} rows. "
            "Session tokens are never migrated by design."
        )


def guard_expected_counts(conn: sqlite3.Connection) -> Dict[str, int]:
    counts = {
        "unit_shooters": table_row_count(conn, "unit_shooters"),
        "shooter_session_records": table_row_count(conn, "shooter_session_records"),
        "users": table_row_count(conn, "users"),
    }
    if counts["unit_shooters"] != EXPECTED_UNIT_SHOOTERS:
        raise MigrationGuardError(
            f"Source contains {counts['unit_shooters']} unit_shooters, expected "
            f"{EXPECTED_UNIT_SHOOTERS}. Refusing to migrate an unexpected dataset."
        )
    if counts["shooter_session_records"] != EXPECTED_SHOOTER_SESSION_RECORDS:
        raise MigrationGuardError(
            f"Source contains {counts['shooter_session_records']} "
            f"shooter_session_records, expected {EXPECTED_SHOOTER_SESSION_RECORDS}. "
            "Refusing to migrate an unexpected dataset."
        )
    return counts


def guard_required_user(users: List[Dict[str, Any]]) -> None:
    usernames = {u["username"] for u in users}
    if EXPECTED_REQUIRED_USERNAME not in usernames:
        raise MigrationGuardError(
            f"Source must contain the required '{EXPECTED_REQUIRED_USERNAME}' developer "
            "user. Refusing migration without it."
        )
    for user in users:
        if user["username"] == EXPECTED_REQUIRED_USERNAME:
            if not str(user.get("password_hash") or "").startswith("$argon2id$"):
                raise MigrationGuardError(
                    "Required developer user's password_hash does not look like an "
                    "Argon2id hash; refusing to migrate it."
                )
            if not user.get("role") == "developer":
                raise MigrationGuardError(
                    "Required developer user must have role 'developer'."
                )


def guard_empty_operational_tables(conn: sqlite3.Connection) -> Dict[str, int]:
    tables = set(list_tables(conn))
    counts: Dict[str, int] = {}
    for tbl in EMPTY_OPERATIONAL_TABLES:
        if tbl in tables:
            counts[tbl] = table_row_count(conn, tbl)
            if counts[tbl]:
                raise MigrationGuardError(
                    f"Source operational table '{tbl}' contains {counts[tbl]} rows but "
                    "the migration plan only expects empty operational tables. Refusing."
                )
    return counts


async def guard_target_is_empty(engine, force: bool) -> None:
    """Refuse to write into a non-empty PostgreSQL database unless --force."""
    if force:
        return
    try:
        async with engine.connect() as conn:
            # Determine which model tables already exist (missing = empty).
            exists_rows = await conn.execute(
                text(
                    "SELECT table_name FROM information_schema.tables "
                    "WHERE table_schema = 'public'"
                )
            )
            existing = {row[0] for row in exists_rows.all()}
            for table in sorted(Base.metadata.tables.keys()):
                count = 0
                if table in existing:
                    result = await conn.execute(text(f'SELECT COUNT(*) FROM "{table}"'))
                    count = int(result.scalar())
                if count:
                    raise MigrationGuardError(
                        f"Target table '{table}' already contains {count} rows. "
                        "Refusing to run without --force (target must be fresh)."
                    )
    except MigrationGuardError:
        raise
    except Exception as exc:  # connectivity error is a fail-fast too
        raise MigrationGuardError(
            f"Could not verify target database is empty "
            f"({exc.__class__.__name__}: {exc}). Aborting."
        ) from exc


# ---------------------------------------------------------------------------
# Validation report (post / dry-run)
# ---------------------------------------------------------------------------
def build_status_validation(records: List[Dict[str, Any]]) -> Dict[str, Any]:
    status_counts: Dict[str, int] = {}
    present_missing_score = 0
    absent_with_score = 0
    for rec in records:
        status = rec.get("status")
        status_counts[status] = status_counts.get(status, 0) + 1
        total = rec.get("total_score")
        if status == "Present" and total is None:
            present_missing_score += 1
        if status == "Absent" and total is not None:
            absent_with_score += 1
    return {
        "status_counts": status_counts,
        "count": len(records),
        "present_missing_score": present_missing_score,
        "absent_with_score": absent_with_score,
        "score_null_consistency_ok": (
            present_missing_score == 0 and absent_with_score == 0
        ),
    }


def build_source_validation(conn: sqlite3.Connection) -> Dict[str, Any]:
    shooters = fetch_rows(conn, "unit_shooters", UNIT_SHOOTER_COLUMNS)
    records = fetch_rows(conn, "shooter_session_records", SSR_COLUMNS)
    users = fetch_rows(conn, "users", USER_COLUMNS)

    return {
        "users_count": len(users),
        "users": [
            {"username": u["username"], "role": u["role"], "is_active": u["is_active"],
             "password_hash_prefix": (u.get("password_hash") or "")[:10],
             "id": u["id"], "created_at": u["created_at"]}
            for u in users
        ],
        "unit_shooters_count": len(shooters),
        "unit_shooters_checksum": table_checksum(shooters),
        "shooter_session_records_count": len(records),
        "shooter_session_records_checksum": table_checksum(records),
        "ssr_status": build_status_validation(records),
        "unit_shooter_ids": sorted({s["shooter_id"] for s in shooters}),
        "nullable_avatar_shooters": [
            s["shooter_id"] for s in shooters if s.get("avatar_url") is None
        ],
    }


# ---------------------------------------------------------------------------
# Uploads manifest utility (verification only - no copying)
# ---------------------------------------------------------------------------
def build_uploads_manifest(uploads_dir: pathlib.Path) -> Dict[str, Any]:
    if not uploads_dir.is_dir():
        raise MigrationGuardError(f"Uploads directory not found: {uploads_dir}")
    files: List[Dict[str, str]] = []
    total_bytes = 0
    for root, _dirs, names in os.walk(uploads_dir):
        for name in sorted(names):
            path = pathlib.Path(root) / name
            if path.is_file():
                rel = str(path.relative_to(uploads_dir)).replace("\\", "/")
                files.append(
                    {"path": rel, "sha256": file_sha256(path), "size": path.stat().st_size}
                )
                total_bytes += path.stat().st_size
    return {
        "root": str(uploads_dir),
        "file_count": len(files),
        "total_bytes": total_bytes,
        "files": files,
    }


def diff_uploads_manifest(before: Dict[str, Any], after: Dict[str, Any]) -> Dict[str, Any]:
    before_map = {f["path"]: f["sha256"] for f in before["files"]}
    after_map = {f["path"]: f["sha256"] for f in after["files"]}
    only_before = sorted(set(before_map) - set(after_map))
    only_after = sorted(set(after_map) - set(before_map))
    changed = sorted(
        p for p in set(before_map) & set(after_map) if before_map[p] != after_map[p]
    )
    return {
        "identical": not (only_before or only_after or changed),
        "only_before": only_before,
        "only_after": only_after,
        "changed": changed,
        "before_count": len(before_map),
        "after_count": len(after_map),
    }


# ---------------------------------------------------------------------------
# Migration execution
# ---------------------------------------------------------------------------
def xto_date(value: Any) -> Optional[date]:
    if value is None:
        return None
    if isinstance(value, date) and not isinstance(value, datetime):
        return value
    if isinstance(value, datetime):
        return value.date()
    return date.fromisoformat(str(value)[:10])


def xto_datetime(value: Any) -> Optional[datetime]:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return datetime.combine(value, datetime.min.time())
    text_val = str(value).replace("Z", "")
    if "." not in text_val:
        text_val += ".000000"
    return datetime.fromisoformat(text_val)


def xto_bool(value: Any) -> bool:
    if value is None:
        return False
    if isinstance(value, bool):
        return value
    return bool(int(value))


async def create_schema(engine) -> None:
    # Only ever create; never drop. Matches the current models (no Alembic).
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


async def migrate_shooters(engine, rows: List[Dict[str, Any]]) -> None:
    from app.models.models import UnitShooter

    async with engine.begin() as conn:
        for row in rows:
            await conn.execute(
                UnitShooter.__table__.insert().values(
                    id=row["id"],
                    unit_number=row["unit_number"],
                    shooter_id=row["shooter_id"],
                    shooter_name=row["shooter_name"],
                    rank=row["rank"],
                    badge_number=row["badge_number"],
                    status=row["status"],
                    current_weapon=row["current_weapon"],
                    joined_date=xto_date(row["joined_date"]),
                    avatar_url=row["avatar_url"],
                    created_at=xto_datetime(row["created_at"]),
                )
            )


async def migrate_users(engine, rows: List[Dict[str, Any]]) -> None:
    from app.models.models import User

    async with engine.begin() as conn:
        for row in rows:
            if row["username"] == EXPECTED_REQUIRED_USERNAME:
                await conn.execute(
                    User.__table__.insert().values(
                        id=row["id"],
                        username=row["username"],
                        # Argon2id hash preserved verbatim. NEVER re-hashed.
                        password_hash=row["password_hash"],
                        role=row["role"],
                        is_active=xto_bool(row["is_active"]),
                        last_active_at=xto_datetime(row["last_active_at"]),
                        created_at=xto_datetime(row["created_at"]),
                        updated_at=xto_datetime(row["updated_at"]),
                    )
                )


async def migrate_ssr(
    engine,
    rows: List[Dict[str, Any]],
    shooter_ids: set,
    session_ids: set,
) -> None:
    from app.models.models import ShooterSessionRecord

    async with engine.begin() as conn:
        for row in rows:
            if row["shooter_id"] not in shooter_ids:
                raise MigrationGuardError(
                    f"shooter_session_record {row['id']} references unknown shooter "
                    f"{row['shooter_id']}; foreign-key integrity would be violated."
                )
            if row["session_id"] is not None and row["session_id"] not in session_ids:
                raise MigrationGuardError(
                    f"shooter_session_record {row['id']} references unknown session "
                    f"{row['session_id']}; refusing to migrate."
                )
            await conn.execute(
                ShooterSessionRecord.__table__.insert().values(
                    id=row["id"],
                    shooter_id=row["shooter_id"],
                    unit_number=row["unit_number"],
                    session_id=row["session_id"],
                    session_date=xto_date(row["session_date"]),
                    status=row["status"],
                    grouping_score=row["grouping_score"],
                    application_score=row["application_score"],
                    moving_score=row["moving_score"],
                    snap_score=row["snap_score"],
                    total_score=row["total_score"],
                    created_at=xto_datetime(row["created_at"]),
                )
            )


def mask_target_url(url: str) -> str:
    """Redact the password component of a URL so it never reaches logs/reports."""
    from urllib.parse import urlsplit, urlunsplit
    parts = urlsplit(url)
    if parts.netloc and "@" in parts.netloc:
        userinfo, host = parts.netloc.rsplit("@", 1)
        if ":" in userinfo:
            user = userinfo.split(":", 1)[0]
            netloc = f"{user}:***@{host}"
        else:
            netloc = f"{userinfo}@{host}"
        return urlunsplit((parts.scheme, netloc, parts.path, parts.query, parts.fragment))
    return url


def print_pg_dump_command() -> str:
    cmd = (
        "pg_dump -h localhost -p 5434 -U postgres -d taris_db -F c "
        "-f taris_backup_$(date +%Y%m%d_%H%M%S).dump"
    )
    print("=" * 70)
    print("BACKUP COMMAND (run immediately after migration):")
    print("  " + cmd)
    print("=" * 70)
    return cmd


# ---------------------------------------------------------------------------
# Orchestration
# ---------------------------------------------------------------------------
async def run_migration(
    source_path: pathlib.Path,
    target_url: str,
    sync: bool = False,
    force: bool = False,
    uploads_dir: Optional[pathlib.Path] = None,
    report_out: Optional[pathlib.Path] = None,
    manifest_out: Optional[pathlib.Path] = None,
) -> Dict[str, Any]:
    report: Dict[str, Any] = {
        "mode": "sync" if sync else "live",
        "source": str(source_path),
        # NEVER expose credentials in reports/logs (password is redacted).
        "target_url": mask_target_url(target_url),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }

    # --- Guards (source-side, checked in every mode) ---
    guard_source_identity(source_path)
    source_sha256 = db_file_sha256(source_path)
    report["source_sha256"] = source_sha256

    conn = open_source_readonly(source_path)
    try:
        guard_no_old_schema_rows(conn)
        guard_no_auth_sessions(conn)
        counts = guard_expected_counts(conn)
        shield_counts = guard_empty_operational_tables(conn)
        users = fetch_rows(conn, "users", USER_COLUMNS)
        guard_required_user(users)
    finally:
        conn.close()
    report["source_counts"] = counts
    report["source_empty_operational"] = shield_counts

    # --- Source validation (read-only, computed in both modes) ---
    conn = open_source_readonly(source_path)
    try:
        validation = build_source_validation(conn)
    finally:
        conn.close()
    report["source_validation"] = validation

    # --- Uploads manifest (verification only) ---
    uploads_dir = uploads_dir or (BACKEND_ROOT / "uploads")
    if uploads_dir.is_dir():
        manifest = build_uploads_manifest(uploads_dir)
        report["uploads_manifest"] = {
            "root": manifest["root"],
            "file_count": manifest["file_count"],
            "total_bytes": manifest["total_bytes"],
        }
        if manifest_out:
            write_json(manifest, manifest_out)
            report["uploads_manifest_file"] = str(manifest_out)
    else:
        report["uploads_manifest"] = {"file_count": 0, "total_bytes": 0}

    if sync:
        report["dry_run"] = True
        report["plan"] = {
            "create_schema": True,
            "insert_unit_shooters": counts["unit_shooters"],
            "insert_users": 1,
            "insert_shooter_session_records": counts["shooter_session_records"],
            "no_op_tables": {
                tbl: 0 for tbl in EMPTY_OPERATIONAL_TABLES
            },
            "auth_sessions_skipped": True,
        }
        if report_out:
            write_json(report, report_out)
        return report

    # --- Live mode: schema, data, checks ---
    print_pg_dump_command()

    engine = create_async_engine(target_url, echo=False, future=True)
    try:
        await guard_target_is_empty(engine, force)
        await create_schema(engine)

        conn = open_source_readonly(source_path)
        try:
            shooters = fetch_rows(conn, "unit_shooters", UNIT_SHOOTER_COLUMNS)
            records = fetch_rows(conn, "shooter_session_records", SSR_COLUMNS)
            users = fetch_rows(conn, "users", USER_COLUMNS)
        finally:
            conn.close()

        await migrate_users(engine, users)

        # Seed units into the normalized units table before migrating shooters
        from app.models.models import Unit
        unique_units = {s["unit_number"] for s in shooters if s.get("unit_number")}
        async with engine.begin() as conn_target:
            for u in unique_units:
                await conn_target.execute(
                    Unit.__table__.insert().values(
                        unit_number=u,
                        display_name=u,
                        is_display_only=True,
                        created_at=datetime.utcnow(),
                    )
                )

        await migrate_shooters(engine, shooters)

        # session_ids: sessions table is guaranteed empty, so no valid session refs.
        await migrate_ssr(engine, records, {s["shooter_id"] for s in shooters}, set())
    finally:
        await engine.dispose()

    # --- Post-migration validation against the target ---
    target_validation = await validate_target(
        target_url, shooters, records
    )
    report["target_validation"] = target_validation

    # source-vs-target checksums
    report["checksums"] = {
        "source_unit_shooters": validation["unit_shooters_checksum"],
        "source_shooter_session_records": validation["shooter_session_records_checksum"],
        "target_unit_shooters": target_validation["unit_shooters_checksum"],
        "target_shooter_session_records": target_validation["shooter_session_records_checksum"],
        "unit_shooters_match": target_validation["unit_shooters_match"],
        "shooter_session_records_match": target_validation["shooter_session_records_match"],
    }
    if report_out:
        write_json(report, report_out)
    return report


async def validate_target(
    target_url: str,
    source_shooters: List[Dict[str, Any]],
    source_records: List[Dict[str, Any]],
) -> Dict[str, Any]:
    """Read-only validation of the freshly migrated target tables, including
    source-vs-target checksum comparison."""
    from app.models.models import ShooterSessionRecord, UnitShooter, User

    engine = create_async_engine(target_url, echo=False, future=True)
    try:
        async with engine.connect() as conn:
            user_count = int(
                (await conn.execute(select(func.count(User.id)))).scalar()
            )
            shooter_count = int(
                (await conn.execute(select(func.count(UnitShooter.id)))).scalar()
            )
            record_count = int(
                (await conn.execute(select(func.count(ShooterSessionRecord.id)))).scalar()
            )

            status_rows = (
                await conn.execute(
                    select(
                        ShooterSessionRecord.status,
                        func.count(ShooterSessionRecord.id),
                    ).group_by(ShooterSessionRecord.status)
                )
            ).all()
            status_counts = {status: count for status, count in status_rows}

            present_null = int(
                (
                    await conn.execute(
                        select(func.count(ShooterSessionRecord.id)).where(
                            ShooterSessionRecord.status == "Present",
                            ShooterSessionRecord.total_score.is_(None),
                        )
                    )
                ).scalar()
            )
            absent_not_null = int(
                (
                    await conn.execute(
                        select(func.count(ShooterSessionRecord.id)).where(
                            ShooterSessionRecord.status == "Absent",
                            ShooterSessionRecord.total_score.is_not(None),
                        )
                    )
                ).scalar()
            )
            orphans = int(
                (
                    await conn.execute(
                        select(func.count(ShooterSessionRecord.id))
                        .outerjoin(
                            UnitShooter,
                            ShooterSessionRecord.shooter_id == UnitShooter.shooter_id,
                        )
                        .where(UnitShooter.shooter_id.is_(None))
                    )
                ).scalar()
            )

            target_shooters = [
                dict(row._mapping)
                for row in (
                    await conn.execute(
                        select(
                            UnitShooter.id,
                            UnitShooter.unit_number,
                            UnitShooter.shooter_id,
                            UnitShooter.shooter_name,
                            UnitShooter.rank,
                            UnitShooter.badge_number,
                            UnitShooter.status,
                            UnitShooter.current_weapon,
                            UnitShooter.joined_date,
                            UnitShooter.avatar_url,
                            UnitShooter.created_at,
                        )
                    )
                ).all()
            ]
            target_records = [
                dict(row._mapping)
                for row in (
                    await conn.execute(
                        select(
                            ShooterSessionRecord.id,
                            ShooterSessionRecord.shooter_id,
                            ShooterSessionRecord.unit_number,
                            ShooterSessionRecord.session_id,
                            ShooterSessionRecord.session_date,
                            ShooterSessionRecord.status,
                            ShooterSessionRecord.grouping_score,
                            ShooterSessionRecord.application_score,
                            ShooterSessionRecord.moving_score,
                            ShooterSessionRecord.snap_score,
                            ShooterSessionRecord.total_score,
                            ShooterSessionRecord.created_at,
                        )
                    )
                ).all()
            ]
    finally:
        await engine.dispose()

    return {
        "users_count": user_count,
        "unit_shooters_count": shooter_count,
        "shooter_session_records_count": record_count,
        "status_counts": status_counts,
        "present_with_null_score": present_null,
        "absent_with_score": absent_not_null,
        "orphan_shooter_fks": orphans,
        "fk_integrity_ok": orphans == 0,
        "unit_shooters_checksum": table_checksum(target_shooters),
        "shooter_session_records_checksum": table_checksum(target_records),
        "unit_shooters_match": table_checksum(target_shooters)
        == table_checksum(source_shooters),
        "shooter_session_records_match": table_checksum(target_records)
        == table_checksum(source_records),
    }


def write_json(payload: Any, path: pathlib.Path) -> None:
    path = pathlib.Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, indent=2, sort_keys=True, default=str)


def parse_args(argv=None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Migrate the authoritative PILSS SQLite database to PostgreSQL."
    )
    parser.add_argument(
        "--source",
        type=pathlib.Path,
        default=DEFAULT_SOURCE,
        help=f"Authoritative SQLite source (default: {DEFAULT_SOURCE})",
    )
    parser.add_argument(
        "--target-url",
        default=settings.DATABASE_URL,
        help="Target PostgreSQL URL (default: settings.DATABASE_URL)",
    )
    parser.add_argument(
        "--sync",
        action="store_true",
        help="Dry run: validate source and report planned actions without any writes.",
    )
    parser.add_argument(
        "--force",
        action="store_true",
        help="Allow migration into a target that already contains rows.",
    )
    parser.add_argument(
        "--uploads-dir",
        type=pathlib.Path,
        default=None,
        help="Path to uploads dir for the SHA-256 manifest (default: backend/uploads).",
    )
    parser.add_argument(
        "--report-out",
        type=pathlib.Path,
        default=None,
        help="Write the JSON migration report to this path.",
    )
    parser.add_argument(
        "--manifest-out",
        type=pathlib.Path,
        default=None,
        help="Write the uploads SHA-256 manifest to this path.",
    )
    return parser.parse_args(argv)


def main(argv=None) -> int:
    args = parse_args(argv)
    try:
        result = asyncio.run(
            run_migration(
                source_path=args.source,
                target_url=args.target_url,
                sync=args.sync,
                force=args.force,
                uploads_dir=args.uploads_dir,
                report_out=args.report_out,
                manifest_out=args.manifest_out,
            )
        )
    except MigrationGuardError as exc:
        print(f"GUARD FAILED: {exc}", file=sys.stderr)
        return 2
    print(json.dumps(result, indent=2, sort_keys=True, default=str))
    return 0


if __name__ == "__main__":
    sys.exit(main())