"""Regression tests for the fail-closed destructive-test database guard."""

from __future__ import annotations

import os
import pathlib
import sys
import tempfile
import uuid

import pytest

_TESTS_ROOT = os.path.dirname(os.path.abspath(__file__))
if _TESTS_ROOT not in sys.path:
    sys.path.insert(0, _TESTS_ROOT)

from pilss_test_db_safety import (  # noqa: E402
    UnsafeTestDatabaseError,
    assert_disposable_test_database_url,
    require_disposable_test_database_url,
)


def test_missing_configuration_fails_closed(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)

    with pytest.raises(UnsafeTestDatabaseError) as excinfo:
        require_disposable_test_database_url(context="unit test")

    message = str(excinfo.value)
    assert "DATABASE_URL" in message
    assert "disposable test database" in message
    assert "unit test" in message


def test_require_returns_explicit_disposable_url(monkeypatch):
    url = "sqlite+aiosqlite:///:memory:"
    monkeypatch.setenv("DATABASE_URL", url)

    assert require_disposable_test_database_url(context="unit test") == url


@pytest.mark.parametrize(
    "url",
    [
        "postgresql+asyncpg://testuser@prod.example.invalid/pilss_db",
        "postgresql+asyncpg://testuser@localhost:5434/pilss_db",
        "postgresql+asyncpg://testuser@localhost:5432/postgres",
        "postgresql+asyncpg://testuser@localhost:5432/template1",
        "mysql+aiomysql://testuser@localhost/pilss_test",
    ],
)
def test_rejects_production_or_unsupported_urls(url):
    with pytest.raises(UnsafeTestDatabaseError):
        assert_disposable_test_database_url(url, context="unit test")


def test_rejects_repository_sqlite_database():
    with pytest.raises(UnsafeTestDatabaseError):
        assert_disposable_test_database_url(
            "sqlite+aiosqlite:///./data/target_analysis.db",
            context="unit test",
        )


def test_accepts_in_memory_sqlite():
    assert_disposable_test_database_url(
        "sqlite+aiosqlite:///:memory:", context="unit test"
    )


def test_accepts_conftest_style_temporary_sqlite():
    path = (
        pathlib.Path(tempfile.gettempdir())
        / "pilss_backend_tests"
        / f"pilss_tests_{uuid.uuid4().hex}.db"
    )
    url = "sqlite+aiosqlite:///" + path.as_posix()

    assert_disposable_test_database_url(url, context="unit test")


def test_accepts_test_marked_postgresql_database():
    assert_disposable_test_database_url(
        "postgresql+asyncpg://testuser@localhost:5432/pilss_admin_test",
        context="unit test",
    )


def test_errors_do_not_echo_credentials():
    sentinel_user = "sentinel-user-not-real"
    sentinel_password = "sentinel-password-not-real"
    url = (
        f"postgresql+asyncpg://{sentinel_user}:{sentinel_password}"
        "@prod.example.invalid/pilss_db"
    )

    with pytest.raises(UnsafeTestDatabaseError) as excinfo:
        assert_disposable_test_database_url(url, context="unit test")

    message = str(excinfo.value)
    assert sentinel_user not in message
    assert sentinel_password not in message
    assert "prod.example.invalid" not in message
