"""Stage 4-R regression (finding F3): `GET /api/v1/sessions/active` was
shadowed by `GET /api/v1/sessions/{session_id}`. FastAPI matched the dynamic
route with session_id="active" and answered 404 "Session not found" even
when an active session existed (the literal route was registered after the
dynamic one).

The fix registers `/sessions/active` and `/sessions/active/all` before
`/sessions/{session_id}`. This test creates no session rows: it asserts the
literal route resolves (200) and, if a session is returned, that it is
genuinely active.

Stage 4-T: both routes now require a valid authenticated session (they were
open before) — the requests carry a signed-in developer cookie and the
no-session case asserts 401.

Run: cd backend && python -m pytest tests/test_sessions_active_route.py -q
"""

import asyncio
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from contextlib import asynccontextmanager

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from app.core.database import AsyncSessionLocal
from app.main import app
from app.models.models import User
from app.security.password import hash_password

USER = "s4t_active_dev"
USER_PASS = "S4tActive123!"


@pytest.fixture(scope="module", autouse=True)
def ensure_user():
    async def _mk():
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

    asyncio.run(_mk())


@asynccontextmanager
async def _client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


async def _login(ac: AsyncClient):
    return await ac.post("/auth/login", json={"username": USER, "password": USER_PASS})


@pytest.mark.asyncio
async def test_active_session_routes_require_authentication():
    async with _client() as ac:
        response = await ac.get("/api/v1/sessions/active")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_active_session_literal_route_is_reachable():
    async with _client() as ac:
        assert (await _login(ac)).status_code == 200
        response = await ac.get("/api/v1/sessions/active")
    assert response.status_code == 200, response.text
    body = response.json()
    if body is not None:
        assert body["status"] == "active"


@pytest.mark.asyncio
async def test_active_session_filter_by_unit_is_reachable():
    async with _client() as ac:
        assert (await _login(ac)).status_code == 200
        response = await ac.get("/api/v1/sessions/active?unit_number=no-such-unit")
    assert response.status_code == 200, response.text
    assert response.json() is None  # filter excludes everything


@pytest.mark.asyncio
async def test_all_active_sessions_route_still_reachable():
    async with _client() as ac:
        assert (await _login(ac)).status_code == 200
        response = await ac.get("/api/v1/sessions/active/all")
    assert response.status_code == 200
    assert isinstance(response.json(), list)
