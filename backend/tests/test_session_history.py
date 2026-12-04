"""Stage 8 verification: session history list endpoint (additive, read-only).

The shooter experience consumes this for session history; everything else
reuses Stage 6 endpoints (session detail, shots pagination, statistics).

Run: cd backend && python -m pytest tests/test_session_history.py -q
"""

import asyncio
import os
import sys
import uuid

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest
from httpx import ASGITransport, AsyncClient

from sqlalchemy import select

from app.core.database import AsyncSessionLocal
from app.main import app
from app.models.models import Session as PilssSession, User
from app.security.password import hash_password

USER = "s4t_hist_dev"
USER_PASS = "S4tHist123!"


async def _mk_session(name: str) -> str:
    session_id = str(uuid.uuid4())
    async with AsyncSessionLocal() as db:
        db.add(PilssSession(id=session_id, name=name, status="completed"))
        await db.commit()
    return session_id


@pytest.fixture(scope="module", autouse=True)
def ensure_schema():
    from app.core.database import Base, engine

    from app.models import models  # noqa: F401

    async def _migrate():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        # Stage 4-T: session history reads require a signed-in session.
        async with AsyncSessionLocal() as db:
            existing = (
                await db.execute(select(User).where(User.username == USER))
            ).scalar_one_or_none()
            if existing is None:
                db.add(
                    User(
                        username=USER,
                        password_hash=hash_password(USER_PASS),
                        role="developer",
                        is_active=True,
                    )
                )
                await db.commit()

    asyncio.run(_migrate())


async def _login(ac):
    return await ac.post("/auth/login", json={"username": USER, "password": USER_PASS})


@pytest.mark.asyncio
async def test_history_lists_sessions_newest_first():
    older = await _mk_session("history-old")
    newer = await _mk_session("history-new")
    # ensure distinct ordering granularity
    await asyncio.sleep(0.01)
    newest = await _mk_session("history-newest")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        assert (await _login(ac)).status_code == 200
        response = await ac.get("/api/v1/sessions?limit=10")
    assert response.status_code == 200
    names = [s["name"] for s in response.json()]
    assert names.index("history-newest") < names.index("history-new")
    assert names.index("history-new") < names.index("history-old")
    assert older and newer and newest


@pytest.mark.asyncio
async def test_history_pagination_is_bounded():
    for i in range(3):
        await _mk_session(f"history-page-{i}")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        assert (await _login(ac)).status_code == 200
        page = await ac.get("/api/v1/sessions?limit=2&offset=0")
    assert page.status_code == 200
    assert len(page.json()) <= 2


@pytest.mark.asyncio
async def test_history_read_only_does_not_mutate():
    session_id = await _mk_session("history-readonly")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        assert (await _login(ac)).status_code == 200
        await ac.get("/api/v1/sessions?limit=5")
        detail = await ac.get(f"/api/v1/sessions/{session_id}")
    assert detail.status_code == 200
    assert detail.json()["name"] == "history-readonly"
