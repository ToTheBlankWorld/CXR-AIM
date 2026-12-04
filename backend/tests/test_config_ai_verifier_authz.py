"""Stage 4-R regression (finding F2), updated by Stage 4-T: the AI-verifier
toggle is a state-changing configuration write. It must be authenticated,
restricted to technician/developer (ROLE-CAPABILITY-MATRIX.md) and audited.

Stage 4-T: the status read (GET) now also requires a valid session — an
honest, secret-free diagnostics read consumed by the web dashboard and the
mobile TOOLS tab, but no longer reachable anonymously (see
test_role_escalation.py::test_ai_verifier_config_is_readable_with_session).

Run: cd backend && python -m pytest tests/test_config_ai_verifier_authz.py -q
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
from app.models.models import AuditLog, User
from app.security.password import hash_password
from src.localization.cv_engine import cv_engine

TECH = "s4r_cfg_tech"
TECH_PASS = "S4rCfgTech123!"
SHOOTER = "s4r_cfg_shooter"
SHOOTER_PASS = "S4rCfgShoot123!"
DEVELOPER = "s4r_cfg_dev"
DEVELOPER_PASS = "S4rCfgDev123!"


@pytest.fixture(scope="module", autouse=True)
def ensure_users():
    async def _mk(username: str, password: str, role: str) -> None:
        async with AsyncSessionLocal() as db:
            existing = (
                await db.execute(select(User).where(User.username == username))
            ).scalar_one_or_none()
            if existing is None:
                db.add(
                    User(
                        username=username,
                        password_hash=hash_password(password),
                        role=role,
                        is_active=True,
                    )
                )
                await db.commit()

    asyncio.run(_mk(TECH, TECH_PASS, "technician"))
    asyncio.run(_mk(SHOOTER, SHOOTER_PASS, "shooter"))
    asyncio.run(_mk(DEVELOPER, DEVELOPER_PASS, "developer"))


@pytest.fixture(autouse=True)
def restore_verifier_state():
    """The flag is process-global; every test restores its entry state."""
    initial = cv_engine.ai_verifier_enabled
    yield
    cv_engine.ai_verifier_enabled = initial


@asynccontextmanager
async def _client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


async def _login(ac: AsyncClient, username: str, password: str):
    return await ac.post("/auth/login", json={"username": username, "password": password})


def _toggle_url(value: bool) -> str:
    return f"/api/v1/config/ai-verifier?enabled={str(value).lower()}"


@pytest.mark.asyncio
async def test_status_read_requires_authentication():
    async with _client() as ac:
        response = await ac.get("/api/v1/config/ai-verifier")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_status_read_allowed_for_any_authenticated_role():
    async with _client() as ac:
        assert (await _login(ac, SHOOTER, SHOOTER_PASS)).status_code == 200
        response = await ac.get("/api/v1/config/ai-verifier")
    assert response.status_code == 200
    assert set(response.json().keys()) == {"enabled"}
    assert isinstance(response.json()["enabled"], bool)


@pytest.mark.asyncio
async def test_toggle_requires_authentication():
    initial = cv_engine.ai_verifier_enabled
    async with _client() as ac:
        response = await ac.post(_toggle_url(not initial))
    assert response.status_code == 401
    assert cv_engine.ai_verifier_enabled == initial  # no state change


@pytest.mark.asyncio
async def test_toggle_rejects_shooter():
    initial = cv_engine.ai_verifier_enabled
    async with _client() as ac:
        assert (await _login(ac, SHOOTER, SHOOTER_PASS)).status_code == 200
        response = await ac.post(_toggle_url(not initial))
    assert response.status_code == 403
    assert cv_engine.ai_verifier_enabled == initial  # no state change


@pytest.mark.asyncio
async def test_technician_toggle_succeeds_and_is_audited():
    initial = cv_engine.ai_verifier_enabled
    target = not initial
    async with _client() as ac:
        assert (await _login(ac, TECH, TECH_PASS)).status_code == 200
        response = await ac.post(_toggle_url(target))
    assert response.status_code == 200
    assert response.json() == {"enabled": target}
    assert cv_engine.ai_verifier_enabled == target
    async with AsyncSessionLocal() as db:
        row = (
            await db.execute(
                select(AuditLog)
                .where(
                    AuditLog.action == "AI_VERIFIER_TOGGLED",
                    AuditLog.username == TECH,
                )
                .order_by(AuditLog.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
    assert row is not None
    assert f"{initial} -> {target}" in (row.detail or "")


@pytest.mark.asyncio
async def test_developer_toggle_is_allowed():
    initial = cv_engine.ai_verifier_enabled
    target = not initial
    async with _client() as ac:
        assert (await _login(ac, DEVELOPER, DEVELOPER_PASS)).status_code == 200
        response = await ac.post(_toggle_url(target))
    assert response.status_code == 200
    assert response.json() == {"enabled": target}
    assert cv_engine.ai_verifier_enabled == target
