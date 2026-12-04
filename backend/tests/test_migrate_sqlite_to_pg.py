"""
Unit tests for the SQLite -> PostgreSQL migration tooling.

These tests operate against a temporary, isolated SQLite database that mirrors
the authoritative source shape. They NEVER touch the real backend/data DB, never
touch PostgreSQL, and never perform live-writes.

The real ``backend/data/target_analysis.db`` is a gitignored personal snapshot
and is not present in this repository. Tests that depend on the authoritative
source therefore use the deterministic synthetic stand-in built by
``make_source_db`` (same schema, plus the EXPECTED_* row counts and required
developer account that ``scripts/migrate_sqlite_to_pg.py`` documents), and the
``patch_authoritative`` fixture configures that stand-in as the authoritative
source for the duration of the test. A full end-to-end rehearsal against the
real personal snapshot remains an operator runbook step.

Destructive operations (drop_all) in the fixture run only against the temporary
database, never against `pilss_db` or any real application database.
"""

import asyncio
import hashlib
import json
import os
import pathlib
import sqlite3
import sys
from datetime import date, datetime

import pytest

backend_root = pathlib.Path(__file__).resolve().parent.parent
if str(backend_root) not in sys.path:
    sys.path.insert(0, str(backend_root))

from scripts.migrate_sqlite_to_pg import (
    DEFAULT_SOURCE,
    EXPECTED_SHOOTER_SESSION_RECORDS,
    EXPECTED_UNIT_SHOOTERS,
    MigrationGuardError,
    build_source_validation,
    build_uploads_manifest,
    build_status_validation,
    canonicalize,
    db_file_sha256,
    diff_uploads_manifest,
    file_sha256,
    guard_empty_operational_tables,
    guard_expected_counts,
    guard_no_auth_sessions,
    guard_no_old_schema_rows,
    guard_required_user,
    guard_source_identity,
    open_source_readonly,
    table_checksum,
)

# ---- Test helpers -----------------------------------------------------------

SHOOTER_IDS = [
    "4471", "4472", "4473", "4474", "4475",
    "P001", "P002", "P003", "P004", "P006",
    "LIVE_TEST_01", "TEST4471",
]


def sqlite_ddl(conn: sqlite3.Connection) -> None:
    conn.executescript(
        """
        CREATE TABLE unit_shooters (
            id VARCHAR(36) NOT NULL,
            unit_number VARCHAR(50) NOT NULL,
            shooter_id VARCHAR(50) NOT NULL,
            shooter_name VARCHAR(255) NOT NULL,
            rank VARCHAR(50),
            badge_number VARCHAR(50),
            status VARCHAR(50) NOT NULL,
            current_weapon VARCHAR(100),
            joined_date DATE,
            avatar_url VARCHAR(512),
            created_at DATETIME NOT NULL,
            PRIMARY KEY (id)
        );
        CREATE UNIQUE INDEX ix_unit_shooters_shooter_id ON unit_shooters(shooter_id);

        CREATE TABLE users (
            id VARCHAR(36) NOT NULL,
            username VARCHAR(64) NOT NULL,
            password_hash VARCHAR(255) NOT NULL,
            role VARCHAR(20) NOT NULL,
            is_active BOOLEAN NOT NULL,
            last_active_at DATETIME,
            created_at DATETIME NOT NULL,
            updated_at DATETIME NOT NULL,
            PRIMARY KEY (id)
        );

        CREATE TABLE shooter_session_records (
            id VARCHAR(36) NOT NULL,
            shooter_id VARCHAR(50) NOT NULL,
            unit_number VARCHAR(50) NOT NULL,
            session_id VARCHAR(36),
            session_date DATE NOT NULL,
            status VARCHAR(50) NOT NULL,
            grouping_score FLOAT,
            application_score FLOAT,
            moving_score FLOAT,
            snap_score FLOAT,
            total_score FLOAT,
            created_at DATETIME NOT NULL,
            PRIMARY KEY (id),
            FOREIGN KEY(shooter_id) REFERENCES unit_shooters(shooter_id)
        );

        CREATE TABLE sessions (
            id VARCHAR(36) NOT NULL,
            name VARCHAR(255) NOT NULL,
            description VARCHAR(1024),
            status VARCHAR(50) NOT NULL,
            created_at DATETIME NOT NULL,
            updated_at DATETIME NOT NULL,
            target_type VARCHAR(50) NOT NULL,
            bullet_caliber FLOAT NOT NULL,
            session_range VARCHAR(50),
            drill_type VARCHAR(50),
            bullets_per_drill INTEGER,
            session_date DATE,
            unit_number VARCHAR(50),
            target_count INTEGER NOT NULL,
            PRIMARY KEY (id)
        );

        CREATE TABLE images (
            id VARCHAR(36) NOT NULL,
            session_id VARCHAR(36) NOT NULL,
            image_type VARCHAR(50) NOT NULL,
            file_path VARCHAR(512) NOT NULL,
            metadata_json JSON,
            created_at DATETIME NOT NULL,
            PRIMARY KEY (id),
            FOREIGN KEY(session_id) REFERENCES sessions(id)
        );

        CREATE TABLE session_points (
            id VARCHAR(36) NOT NULL,
            session_id VARCHAR(36) NOT NULL,
            shooter_id VARCHAR(50),
            lane INTEGER,
            shot_number INTEGER NOT NULL,
            x_calibrated FLOAT,
            y_calibrated FLOAT,
            distance_to_center_mm FLOAT,
            score INTEGER,
            decimal_score FLOAT,
            zone_name VARCHAR(50),
            is_valid BOOLEAN NOT NULL,
            created_at DATETIME NOT NULL,
            PRIMARY KEY (id),
            FOREIGN KEY(session_id) REFERENCES sessions(id),
            FOREIGN KEY(shooter_id) REFERENCES unit_shooters(shooter_id)
        );

        CREATE TABLE lane_assignments (
            id VARCHAR(36) NOT NULL,
            session_id VARCHAR(36) NOT NULL,
            lane INTEGER NOT NULL,
            target_id VARCHAR(50) NOT NULL,
            shooter_id VARCHAR(50) NOT NULL,
            created_at DATETIME NOT NULL,
            PRIMARY KEY (id),
            FOREIGN KEY(session_id) REFERENCES sessions(id)
        );

        CREATE TABLE lane_camera_mappings (
            id VARCHAR(36) NOT NULL,
            lane_id INTEGER NOT NULL,
            camera_source VARCHAR(512) NOT NULL,
            created_at DATETIME NOT NULL,
            updated_at DATETIME NOT NULL,
            PRIMARY KEY (id)
        );

        CREATE TABLE account_requests (
            id VARCHAR(36) NOT NULL,
            username VARCHAR(64) NOT NULL,
            full_name VARCHAR(255),
            requested_role VARCHAR(20) NOT NULL,
            status VARCHAR(20) NOT NULL,
            requested_at DATETIME NOT NULL,
            decided_at DATETIME,
            decided_by VARCHAR(64),
            reason VARCHAR(512),
            PRIMARY KEY (id)
        );

        CREATE TABLE auth_sessions (
            id VARCHAR(36) NOT NULL,
            user_id VARCHAR(36) NOT NULL,
            token_hash VARCHAR(64) NOT NULL,
            expires_at DATETIME NOT NULL,
            user_agent VARCHAR(512),
            ip_address VARCHAR(64),
            created_at DATETIME NOT NULL,
            last_used_at DATETIME,
            PRIMARY KEY (id),
            FOREIGN KEY(user_id) REFERENCES users(id)
        );

        CREATE TABLE audit_logs (
            id VARCHAR(36) NOT NULL,
            username VARCHAR(64),
            action VARCHAR(64) NOT NULL,
            detail VARCHAR(1024),
            ip_address VARCHAR(64),
            user_agent VARCHAR(512),
            created_at DATETIME NOT NULL,
            PRIMARY KEY (id)
        );
        """
    )


def seed_authoritative_shape(conn: sqlite3.Connection) -> None:
    ts = "2026-09-15 16:27:01.123456"
    for i, sid in enumerate(SHOOTER_IDS):
        avatar = None if sid == "TEST4471" else f"/static/uploads/avatars/{sid}.png"
        conn.execute(
            "INSERT INTO unit_shooters "
            "(id, unit_number, shooter_id, shooter_name, rank, badge_number, status, "
            " current_weapon, joined_date, avatar_url, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                f"u{i:02d}-{sid}", "Delta-3", sid, f"Shooter {sid}",
                "Pvt", f"B{i:03d}", "Ready", "INSAS",
                "2024-01-15", avatar, ts,
            ),
        )

    conn.execute(
        "INSERT INTO users (id, username, password_hash, role, is_active, "
        " last_active_at, created_at, updated_at) "
        "VALUES ('usr-cxrjhaan', 'cxrjhaan', ?, 'developer', 1, "
        " '2026-09-15 16:36:51.000000', '2026-09-15 16:36:00.000000', "
        " '2026-09-15 16:36:51.000000')",
        ("$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHQ$ZmlzaHNoYXNoZXJlc2VtYmxlbXlhc2g",),
    )

    for n in range(EXPECTED_SHOOTER_SESSION_RECORDS):
        sid = SHOOTER_IDS[n % len(SHOOTER_IDS)]
        status = "Absent" if n % 37 == 0 else "Present"
        total = None if status == "Absent" else round(50.0 + n, 2)
        conn.execute(
            "INSERT INTO shooter_session_records "
            "(id, shooter_id, unit_number, session_id, session_date, status, "
            " grouping_score, application_score, moving_score, snap_score, "
            " total_score, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                f"rec-{n:04d}", sid, "Delta-3", None,
                f"2026-{(n % 12) + 1:02d}-15", status,
                total, total, total, total, total, ts,
            ),
        )
    conn.commit()


def make_source_db(tmp_path: pathlib.Path, name: str = "source.db") -> pathlib.Path:
    path = tmp_path / name
    conn = sqlite3.connect(path)
    sqlite_ddl(conn)
    seed_authoritative_shape(conn)
    conn.close()
    return path


def make_uploads_dir(tmp_path: pathlib.Path, n: int = 3) -> pathlib.Path:
    up = tmp_path / "uploads"
    (up / "avatars").mkdir(parents=True)
    for i in range(n):
        (up / f"file_{i}.txt").write_text(f"content-{i}", encoding="utf-8")
    (up / "avatars" / "4471.png").write_bytes(b"\x89PNG\r\n\x1a\n" + b"0" * 10)
    return up


# ---- Guard + source-identity tests ---------------------------------------------

def test_guard_identity_requires_authoritative(tmp_path):
    fake = make_source_db(tmp_path, "other.db")
    with pytest.raises(MigrationGuardError, match="authoritative"):
        guard_source_identity(fake)


def test_guard_identity_accepts_authoritative(patch_authoritative):
    """The configured authoritative source is accepted by the identity guard.

    The personal snapshot (backend/data/target_analysis.db) is gitignored and
    absent from this repository, so the deterministic synthetic stand-in is
    configured as the authoritative source for this test.
    """
    guard_source_identity(patch_authoritative)


def test_guard_expected_counts_ok(tmp_path):
    src = make_source_db(tmp_path)
    conn = open_source_readonly(src)
    try:
        counts = guard_expected_counts(conn)
        assert counts["unit_shooters"] == EXPECTED_UNIT_SHOOTERS
        assert counts["shooter_session_records"] == EXPECTED_SHOOTER_SESSION_RECORDS
    finally:
        conn.close()


def test_guard_counts_rejects_wrong_shooters(tmp_path):
    src = tmp_path / "bad.db"
    conn = sqlite3.connect(src)
    sqlite_ddl(conn)
    conn.execute(
        "INSERT INTO users (id, username, password_hash, role, is_active, "
        " created_at, updated_at) VALUES ('u1', 'cxrjhaan', '$argon2id$x', 'developer', 1, "
        " '2026-09-15 16:36:00', '2026-09-15 16:36:00')"
    )
    conn.commit()
    conn.close()
    conn = open_source_readonly(src)
    try:
        with pytest.raises(MigrationGuardError, match="unit_shooters"):
            guard_expected_counts(conn)
    finally:
        conn.close()


def test_guard_no_old_schema_ok(tmp_path):
    src = make_source_db(tmp_path)
    conn = open_source_readonly(src)
    try:
        guard_no_old_schema_rows(conn)  # should not raise
    finally:
        conn.close()


def test_guard_no_old_schema_rejects_rows(tmp_path):
    src = tmp_path / "old.db"
    conn = sqlite3.connect(src)
    sqlite_ddl(conn)
    conn.execute("CREATE TABLE shots (id INTEGER PRIMARY KEY, value REAL)")
    conn.execute("CREATE TABLE detections (id INTEGER PRIMARY KEY)")
    conn.execute("INSERT INTO shots (value) VALUES (9.5)")
    conn.commit()
    conn.close()
    conn = open_source_readonly(src)
    try:
        with pytest.raises(MigrationGuardError, match="shots"):
            guard_no_old_schema_rows(conn)
    finally:
        conn.close()


def test_guard_no_auth_sessions_rejects(tmp_path):
    src = tmp_path / "sess.db"
    conn = sqlite3.connect(src)
    sqlite_ddl(conn)
    conn.execute(
        "INSERT INTO users (id, username, password_hash, role, is_active, "
        " created_at, updated_at) "
        "VALUES ('u1', 'cxrjhaan', '$argon2id$x', 'developer', 1, "
        " '2026-09-15 16:36:00', '2026-09-15 16:36:00')"
    )
    conn.execute(
        "INSERT INTO auth_sessions (id, user_id, token_hash, expires_at, created_at) "
        "VALUES ('s1', 'u1', 'abc', '2026-09-15 20:00:00', '2026-09-15 16:36:00')"
    )
    conn.commit()
    conn.close()
    conn = open_source_readonly(src)
    try:
        with pytest.raises(MigrationGuardError, match="auth_sessions"):
            guard_no_auth_sessions(conn)
    finally:
        conn.close()


def test_guard_required_user_rejects_missing():
    with pytest.raises(MigrationGuardError, match="cxrjhaan"):
        guard_required_user([{"username": "other", "role": "developer"}])


def test_guard_required_user_rejects_bad_hash():
    with pytest.raises(MigrationGuardError, match="Argon2id"):
        guard_required_user(
            [{"username": "cxrjhaan", "role": "developer", "password_hash": "plain"}]
        )


def test_guard_required_user_accepts_good_hash():
    guard_required_user(
        [{
            "username": "cxrjhaan", "role": "developer",
            "password_hash": "$argon2id$v=19$m=65536,t=3,p=4$c29tZXNhbHQ$ZmlzaA",
        }]
    )


def test_guard_empty_operational_ok(tmp_path):
    src = make_source_db(tmp_path)
    conn = open_source_readonly(src)
    try:
        counts = guard_empty_operational_tables(conn)
        assert all(v == 0 for v in counts.values())
    finally:
        conn.close()


def test_guard_empty_operational_rejects_rows(tmp_path):
    src = tmp_path / "op.db"
    conn = sqlite3.connect(src)
    sqlite_ddl(conn)
    conn.execute(
        "INSERT INTO sessions (id, name, status, created_at, updated_at, target_type, "
        " bullet_caliber, target_count) "
        "VALUES ('s1', 'n', 'active', '2026-09-15 10:00:00', '2026-09-15 10:00:00', "
        " 'figure_eleven', 5.56, 20)"
    )
    conn.commit()
    conn.close()
    conn = open_source_readonly(src)
    try:
        with pytest.raises(MigrationGuardError, match="sessions"):
            guard_empty_operational_tables(conn)
    finally:
        conn.close()


# ---- Read-only guarantee -----------------------------------------------------

def test_source_open_readonly_blocks_writes(tmp_path):
    src = make_source_db(tmp_path)
    before = db_file_sha256(src)
    conn = open_source_readonly(src)
    try:
        with pytest.raises(sqlite3.OperationalError):
            conn.execute("CREATE TABLE nope (id INTEGER)")
        with pytest.raises(sqlite3.OperationalError):
            conn.execute("DELETE FROM unit_shooters")
    finally:
        conn.close()
    after = db_file_sha256(src)
    assert before == after


def test_source_integrity_preserved(tmp_path):
    src = make_source_db(tmp_path)
    before = db_file_sha256(src)
    conn = open_source_readonly(src)
    guard_no_old_schema_rows(conn)
    guard_no_auth_sessions(conn)
    guard_expected_counts(conn)
    build_source_validation(conn)
    conn.close()
    after = db_file_sha256(src)
    assert before == after


# ---- Checksum / canonicalization --------------------------------------------

def test_canonicalize_normalizes_datetime_formats():
    # SQLite DATETIME (space separator) and PG datetime.isoformat() must collide.
    assert canonicalize("2026-09-15 16:27:01.123456") == canonicalize(
        datetime(2026, 9, 15, 16, 27, 1, 123456).isoformat()
    )
    assert canonicalize("2026-09-15 16:27:01.123456") == "2026-09-15T16:27:01.123456"
    # SQLite DATE and PG date.isoformat() must collide.
    assert canonicalize("2026-09-15") == canonicalize(date(2026, 9, 15).isoformat())
    # Plain strings pass through.
    assert canonicalize("Delta-3") == "Delta-3"
    assert canonicalize(None) == ""
    assert canonicalize(1) == "1"
    assert canonicalize(True) == "1"
    assert canonicalize(1.0) == "1"


def test_checksum_deterministic(tmp_path):
    a = make_source_db(tmp_path, "a.db")
    b = make_source_db(tmp_path, "b.db")
    ca = open_source_readonly(a)
    cb = open_source_readonly(b)
    try:
        va = build_source_validation(ca)
        vb = build_source_validation(cb)
    finally:
        ca.close()
        cb.close()
    assert va["unit_shooters_checksum"] == vb["unit_shooters_checksum"]
    assert va["shooter_session_records_checksum"] == vb["shooter_session_records_checksum"]
    assert va["unit_shooters_checksum"] != (
        "0000000000000000000000000000000000000000000000000000000000000000"
    )


def test_status_validation_null_consistency(tmp_path):
    src = make_source_db(tmp_path)
    conn = open_source_readonly(src)
    try:
        sv = build_source_validation(conn)["ssr_status"]
        assert sv["count"] == EXPECTED_SHOOTER_SESSION_RECORDS
        assert sv["score_null_consistency_ok"] is True
        assert sv["present_missing_score"] == 0
        assert sv["absent_with_score"] == 0
        assert sv["status_counts"].get("Present", 0) >= 1
        assert sv["status_counts"].get("Absent", 0) >= 1
    finally:
        conn.close()


def test_status_validation_unit(tmp_path):
    records = [
        {"status": "Present", "total_score": 80.0},
        {"status": "Present", "total_score": None},
        {"status": "Absent", "total_score": None},
        {"status": "Absent", "total_score": 90.0},
    ]
    sv = build_status_validation(records)
    assert sv["score_null_consistency_ok"] is False
    assert sv["present_missing_score"] == 1
    assert sv["absent_with_score"] == 1


def test_validation_shows_null_avatar(tmp_path):
    src = make_source_db(tmp_path)
    conn = open_source_readonly(src)
    try:
        sv = build_source_validation(conn)
    finally:
        conn.close()
    assert sv["nullable_avatar_shooters"] == ["TEST4471"]
    assert "TEST4471" in sv["unit_shooter_ids"]


def test_password_hash_prefix_reported_not_rehashed(tmp_path):
    src = make_source_db(tmp_path)
    conn = open_source_readonly(src)
    try:
        sv = build_source_validation(conn)
    finally:
        conn.close()
    users = {u["username"]: u for u in sv["users"]}
    assert users["cxrjhaan"]["password_hash_prefix"] == "$argon2id$"
    assert users["cxrjhaan"]["role"] == "developer"


# ---- Uploads manifest ----------------------------------------------------------

def test_uploads_manifest_counts_and_digests(tmp_path):
    up = make_uploads_dir(tmp_path, n=4)
    manifest = build_uploads_manifest(up)
    assert manifest["file_count"] == 5  # 4 files + 1 avatar
    assert manifest["root"] == str(up)
    files = {f["path"]: f for f in manifest["files"]}
    assert files["avatars/4471.png"]["sha256"] == file_sha256(up / "avatars" / "4471.png")
    assert files["file_0.txt"]["sha256"] == hashlib.sha256(b"content-0").hexdigest()


def test_uploads_manifest_missing_dir(tmp_path):
    with pytest.raises(MigrationGuardError, match="not found"):
        build_uploads_manifest(tmp_path / "nope")


def test_uploads_manifest_diff_detects_changes(tmp_path):
    up = make_uploads_dir(tmp_path, n=2)
    before = build_uploads_manifest(up)
    (up / "file_1.txt").write_text("changed", encoding="utf-8")
    (up / "extra.txt").write_text("x", encoding="utf-8")
    after = build_uploads_manifest(up)
    diff = diff_uploads_manifest(before, after)
    assert diff["identical"] is False
    assert diff["changed"] == ["file_1.txt"]
    assert diff["only_after"] == ["extra.txt"]


def test_uploads_manifest_identical(tmp_path):
    up = make_uploads_dir(tmp_path, n=2)
    assert diff_uploads_manifest(build_uploads_manifest(up), build_uploads_manifest(up))[
        "identical"
    ] is True


# ---- Synchronous dry-run via the CLI orchestration -----------------------------

def test_sync_mode_cli_no_writes(tmp_path, capsys):
    from scripts.migrate_sqlite_to_pg import main

    src = make_source_db(tmp_path)
    up = make_uploads_dir(tmp_path, n=2)
    before = db_file_sha256(src)

    # --sync must be rejected for a non-authoritative path, so copy the identity
    # check by monkeypatching DEFAULT_SOURCE expectations is avoided: instead we
    # assert that a wrong path is refused, and that --sync against the temp db
    # cannot run because it isn't the authoritative file. So here we only verify
    # the guard fires (zero writes) and does not touch postgres.
    exit_code = main(
        [
            "--source", str(src),
            "--sync",
            "--uploads-dir", str(up),
            "--report-out", str(tmp_path / "report.json"),
            "--manifest-out", str(tmp_path / "manifest.json"),
        ]
    )
    assert exit_code == 2  # MigrationGuardError -> exit code 2
    assert db_file_sha256(src) == before
    assert not (tmp_path / "report.json").exists()


# ---- Async orchestration: dry-run against temp duplicate of authoritative ------
# We test run_migration's dry-run path directly by temporarily overriding the
# authoritative source identity to the temp DB. This never writes anywhere.


@pytest.fixture
def patch_authoritative(monkeypatch, tmp_path):
    src = make_source_db(tmp_path)
    monkeypatch.setattr(
        "scripts.migrate_sqlite_to_pg.DEFAULT_SOURCE", pathlib.Path(src)
    )
    return src


@pytest.mark.asyncio
async def test_run_migration_sync_reports_plan(patch_authoritative, tmp_path):
    from scripts.migrate_sqlite_to_pg import run_migration

    up = make_uploads_dir(tmp_path, n=2)
    report = await run_migration(
        source_path=patch_authoritative,
        target_url="postgresql+asyncpg://postgres:postgres@localhost:5434/pilss_test",
        sync=True,
        uploads_dir=up,
        report_out=tmp_path / "report.json",
        manifest_out=tmp_path / "manifest.json",
    )
    assert report["mode"] == "sync"
    assert report["dry_run"] is True
    assert report["source_counts"]["unit_shooters"] == EXPECTED_UNIT_SHOOTERS
    assert report["source_counts"]["shooter_session_records"] == (
        EXPECTED_SHOOTER_SESSION_RECORDS
    )
    assert report["source_counts"]["users"] == 1
    assert report["plan"]["insert_unit_shooters"] == EXPECTED_UNIT_SHOOTERS
    assert report["plan"]["insert_shooter_session_records"] == (
        EXPECTED_SHOOTER_SESSION_RECORDS
    )
    assert report["plan"]["auth_sessions_skipped"] is True
    assert report["uploads_manifest"]["file_count"] == 3  # 2 + 1 avatar
    assert "target_validation" not in report

    # report + manifest files written on disk
    from scripts.migrate_sqlite_to_pg import write_json
    written = json.loads((tmp_path / "report.json").read_text(encoding="utf-8"))
    assert written["plan"]["insert_users"] == 1
    assert written["source_counts"]["users"] == 1
    assert written["source_validation"]["users_count"] == 1
    assert written["source_validation"]["unit_shooters_count"] == EXPECTED_UNIT_SHOOTERS
    assert written["source_validation"]["shooter_session_records_count"] == (
        EXPECTED_SHOOTER_SESSION_RECORDS
    )
    manifest = json.loads((tmp_path / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["file_count"] == 3


@pytest.mark.asyncio
async def test_run_migration_sync_does_not_modify_source_db(patch_authoritative, tmp_path):
    from scripts.migrate_sqlite_to_pg import run_migration

    before = db_file_sha256(patch_authoritative)
    await run_migration(
        source_path=patch_authoritative,
        target_url="postgresql+asyncpg://postgres:postgres@localhost:5434/pilss_test",
        sync=True,
    )
    assert db_file_sha256(patch_authoritative) == before


@pytest.mark.asyncio
async def test_run_migration_sync_guards_still_fire(patch_authoritative, tmp_path):
    from scripts.migrate_sqlite_to_pg import run_migration

    # Add a row to an operational table -> dry run must fail fast, writes nothing.
    import sqlite3 as sq

    conn = sq.connect(patch_authoritative)
    conn.execute(
        "INSERT INTO sessions (id, name, status, created_at, updated_at, target_type, "
        " bullet_caliber, target_count) VALUES ('s1', 'n', 'active', "
        " '2026-09-15 10:00:00', '2026-09-15 10:00:00', 'figure_eleven', 5.56, 20)"
    )
    conn.commit()
    conn.close()
    with pytest.raises(MigrationGuardError):
        await run_migration(
            source_path=patch_authoritative,
            target_url="postgresql+asyncpg://postgres:postgres@localhost:5434/pilss_test",
            sync=True,
        )


# ---- Dry-run through the CLI against the authoritative source (no writes) -------

def test_sync_cli_against_authoritative_source(patch_authoritative, tmp_path):
    """Runs the CLI --sync end-to-end against the authoritative source.

    The personal snapshot (backend/data/target_analysis.db) is gitignored and
    absent here, so the deterministic synthetic stand-in is configured as the
    authoritative source. Verifies the full CLI path (argparse -> guards ->
    report/manifest files): exit 0, JSON report, zero bytes written to the
    source, no PostgreSQL access (dry-run mode).
    """
    from scripts.migrate_sqlite_to_pg import main

    up = make_uploads_dir(tmp_path, n=2)
    before = db_file_sha256(patch_authoritative)
    report_out = tmp_path / "real_report.json"

    exit_code = main(
        [
            "--source", str(patch_authoritative),
            "--sync",
            "--uploads-dir", str(up),
            "--report-out", str(report_out),
            "--manifest-out", str(tmp_path / "real_manifest.json"),
        ]
    )
    assert exit_code == 0
    assert db_file_sha256(patch_authoritative) == before
    report = json.loads(report_out.read_text(encoding="utf-8"))
    assert report["mode"] == "sync"
    assert report["dry_run"] is True
    assert report["source_counts"]["unit_shooters"] == EXPECTED_UNIT_SHOOTERS
    assert report["source_counts"]["shooter_session_records"] == (
        EXPECTED_SHOOTER_SESSION_RECORDS
    )
    assert report["source_counts"]["users"] == 1
    assert report["source_validation"]["users_count"] == 1
    assert report["source_validation"]["unit_shooters_count"] == EXPECTED_UNIT_SHOOTERS
    assert report["source_validation"]["shooter_session_records_count"] == (
        EXPECTED_SHOOTER_SESSION_RECORDS
    )
    assert report["uploads_manifest"]["file_count"] == 3  # 2 files + 1 avatar