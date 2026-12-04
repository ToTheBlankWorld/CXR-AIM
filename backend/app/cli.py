import asyncio
import sys

from sqlalchemy import select

from app.core.config import settings
from app.core.database import get_current_db_url, switch_to_sqlite_fallback
from app.core.roles import DEVELOPER_ROLE
from app.models.models import User
from app.security.password import hash_password


async def _create_developer(username: str, password: str) -> bool:
    from app.core.database import AsyncSessionLocal

    async with AsyncSessionLocal() as db:
        result = await db.execute(select(User).where(User.username == username))
        if result.scalar_one_or_none() is not None:
            return False
        user = User(
            username=username,
            password_hash=hash_password(password),
            role=DEVELOPER_ROLE,
            is_active=True,
        )
        db.add(user)
        await db.commit()
        return True


def create_developer(username: str | None = None, password: str | None = None) -> None:
    username = (username or settings.INITIAL_DEVELOPER_USERNAME or "").strip()
    password = password or settings.INITIAL_DEVELOPER_PASSWORD

    if not username or not password:
        print("Error: provide --username/--password or set INITIAL_DEVELOPER_USERNAME/_PASSWORD.")
        sys.exit(2)

    import app.models  # noqa: F401  (register all tables before create_all)

    async def _ensure_schema():
        from app.core import database
        from app.core.database import Base

        try:
            async with database.engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)
        except Exception as exc:
            if "sqlite" in get_current_db_url().lower():
                raise exc
            print(f"PostgreSQL unavailable ({exc}); falling back to SQLite.")
            switch_to_sqlite_fallback()
            async with database.engine.begin() as conn:
                await conn.run_sync(Base.metadata.create_all)

    asyncio.run(_ensure_schema())

    created = asyncio.run(_create_developer(username, password))
    if created:
        print(f"Developer account '{username}' created.")
    else:
        print(f"Developer account '{username}' already exists; nothing to do.")


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser(description="PILSS admin/developer CLI")
    sub = parser.add_subparsers(dest="command")

    dev = sub.add_parser("create-developer", help="Create the initial developer account")
    dev.add_argument("--username", default=None)
    dev.add_argument("--password", default=None)

    args = parser.parse_args()

    if args.command == "create-developer":
        create_developer(args.username, args.password)
    else:
        parser.print_help()
        sys.exit(1)