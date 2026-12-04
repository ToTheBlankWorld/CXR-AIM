"""Fail-closed guards for destructive test database configuration.

Parts of the backend suite create/delete rows and, in some modules, call
``Base.metadata.drop_all()`` / ``create_all()``. Those tests must only run
against a database that can be positively identified as disposable.

Policy
------
* The database URL must be supplied explicitly through ``DATABASE_URL``.
  There is no hardcoded default.
* SQLite in-memory databases are allowed. SQLite file databases must live
  outside this repository and carry a ``test`` / ``tests`` / ``scratch`` /
  ``tmp`` path token.
* PostgreSQL databases must have a database name containing a standalone
  ``test`` token (for example ``pilss_admin_test``). Production-style names
  such as ``pilss_db`` are rejected.
* Every other backend is rejected.

Errors never include the URL, username, or password.
"""

from __future__ import annotations

import os
import pathlib
import re
from typing import Any

from sqlalchemy.engine import URL, make_url

_REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
_TEST_PATH_TOKEN = re.compile(
    r"(?i)(?:^|[\\/_.-])(?:tests?|scratch|tmp)(?:[\\/_.-]|$)"
)
_TEST_DB_NAME_TOKEN = re.compile(r"(?i)(?:^|[_-])test(?:[_-]|$)")
_PRODUCTION_DB_NAMES = frozenset(
    {"taris_db", "pilss_db", "postgres", "template0", "template1"}
)


class UnsafeTestDatabaseError(RuntimeError):
    """Raised when a destructive test is pointed at a non-disposable database."""


def _as_url(value: Any) -> URL:
    if isinstance(value, URL):
        return value
    if hasattr(value, "url"):
        candidate = value.url
        if isinstance(candidate, URL):
            return candidate
    if isinstance(value, str):
        try:
            return make_url(value)
        except Exception:
            raise UnsafeTestDatabaseError(
                "Refusing destructive test operation: the configured database "
                "URL is not parseable."
            ) from None
    raise UnsafeTestDatabaseError(
        "Refusing destructive test operation: no database URL was supplied."
    )


def _is_sqlite_disposable(database: str | None, query: Any) -> bool:
    if database == ":memory:":
        return True
    if not database:
        return False
    if str(dict(query).get("mode", "")).lower() == "memory":
        return True
    if database.startswith("file:") and ":memory:" in database:
        return True

    resolved = pathlib.Path(database).resolve()
    if resolved == _REPO_ROOT or _REPO_ROOT in resolved.parents:
        return False
    return bool(_TEST_PATH_TOKEN.search(str(resolved)))


def _check(url: URL) -> str | None:
    backend = url.get_backend_name()
    if backend == "sqlite":
        if _is_sqlite_disposable(url.database, url.query):
            return None
        return (
            "SQLite test databases must be in-memory or a file outside the "
            "repository whose path contains a test/scratch/tmp marker."
        )
    if backend == "postgresql":
        name = (url.database or "").strip()
        if (
            name
            and name.lower() not in _PRODUCTION_DB_NAMES
            and _TEST_DB_NAME_TOKEN.search(name)
        ):
            return None
        return (
            "PostgreSQL test databases must have a database name containing a "
            "standalone 'test' token (for example 'pilss_admin_test'); "
            "production-style names such as 'pilss_db' are rejected."
        )
    return (
        f"Unsupported database backend '{backend}'. Destructive tests support "
        "only SQLite and PostgreSQL test databases."
    )


def assert_disposable_test_database_url(
    value: Any, *, context: str = "destructive test"
) -> None:
    """Fail closed unless *value* is a positively identified test database."""
    reason = _check(_as_url(value))
    if reason is not None:
        raise UnsafeTestDatabaseError(f"Refusing {context}: {reason}")


def require_disposable_test_database_url(
    env_var: str = "DATABASE_URL", *, context: str = "destructive test"
) -> str:
    """Return the explicitly configured test DB URL, or fail closed."""
    raw = os.environ.get(env_var, "").strip()
    if not raw:
        raise UnsafeTestDatabaseError(
            f"Refusing {context}: {env_var} must be explicitly set to a "
            "disposable test database. No default is provided."
        )
    assert_disposable_test_database_url(raw, context=context)
    return raw
