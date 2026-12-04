"""Stage 9 verification: cross-role privilege escalation + diagnostics
endpoints.

Locks in the authorization contract the role experiences rely on:
- /admin/audit-logs is developer-only (used by the mobile AUDIT tab)
- /api/v1/camera/ping and /api/v1/config/ai-verifier are honest,
  secret-free diagnostics reads that require any valid session
  (Stage 4-T: they were open before; the unauthenticated case now
  asserts 401)
- the existing mobile auth/session behavior is unchanged

Run: cd backend && python -m pytest tests/test_role_escalation.py -q
"""

import asyncio
import os
import sys
import uuid

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from contextlib import asynccontextmanager

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from app.core.database import AsyncSessionLocal
from app.main import app
from app.models.models import User
from app.security.password import hash_password

ADMIN = "esc_admin"
ADMIN_PASS = "EscAdmin123!"
SHOOTER = "esc_shooter"
SHOOTER_PASS = "EscShooter123!"
INSTRUCTOR = "esc_instructor"
INSTRUCTOR_PASS = "EscInstr123!"
TECHNICIAN = "esc_tech"
TECHNICIAN_PASS = "EscTech123!"


@pytest.fixture(scope="module", autouse=True)
def ensure_users():
    from app.cli import create_developer

    create_developer(ADMIN, ADMIN_PASS)

    async def _mk(username: str, password: str, role: str) -> None:
        async with AsyncSessionLocal() as db:
            existing = (
                await db.execute(select(User).where(User.username == username))
            ).scalar_one_or_none()
            if existing is None:
                db.add(
                    User(username=username, password_hash=hash_password(password), role=role, is_active=True)
                )
                await db.commit()

    asyncio.run(_mk(SHOOTER, SHOOTER_PASS, "shooter"))
    asyncio.run(_mk(INSTRUCTOR, INSTRUCTOR_PASS, "instructor"))
    asyncio.run(_mk(TECHNICIAN, TECHNICIAN_PASS, "technician"))


@asynccontextmanager
async def _client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


async def _login(ac: AsyncClient, username: str, password: str):
    return await ac.post("/auth/login", json={"username": username, "password": password})


# --- privilege escalation matrix on the developer audit endpoint ---------

@pytest.mark.asyncio
@pytest.mark.parametrize("username,password", [
    (SHOOTER, SHOOTER_PASS),
    (INSTRUCTOR, INSTRUCTOR_PASS),
    (TECHNICIAN, TECHNICIAN_PASS),
])
async def test_non_developer_roles_cannot_read_audit_log(username: str, password: str):
    async with _client() as ac:
        await _login(ac, username, password)
        response = await ac.get("/admin/audit-logs?limit=10")
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_developer_can_read_audit_log():
    async with _client() as ac:
        await _login(ac, ADMIN, ADMIN_PASS)
        response = await ac.get("/admin/audit-logs?limit=10")
    assert response.status_code == 200
    assert isinstance(response.json(), list)


@pytest.mark.asyncio
async def test_audit_log_requires_authentication():
    async with _client() as ac:
        response = await ac.get("/admin/audit-logs?limit=10")
    assert response.status_code == 401


# --- technician diagnostics endpoints ------------------------------------

@pytest.mark.asyncio
async def test_camera_ping_requires_authentication():
    async with _client() as ac:
        response = await ac.get("/api/v1/camera/ping")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_camera_ping_returns_honest_status():
    """With a valid session the ping still honestly reports online=false —
    no fabricated health data when no camera is running."""
    async with _client() as ac:
        assert (await _login(ac, SHOOTER, SHOOTER_PASS)).status_code == 200
        response = await ac.get("/api/v1/camera/ping")
    assert response.status_code == 200
    body = response.json()
    assert body["online"] is False  # no camera started in the test process
    assert "width" not in body or body.get("width") is None


@pytest.mark.asyncio
async def test_ai_verifier_config_read_requires_authentication():
    async with _client() as ac:
        response = await ac.get("/api/v1/config/ai-verifier")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_ai_verifier_config_is_readable_with_session():
    """The status read is secret-free and shared with every signed-in role;
    only the toggle is technician-guarded (Stage 4-T policy)."""
    async with _client() as ac:
        assert (await _login(ac, SHOOTER, SHOOTER_PASS)).status_code == 200
        response = await ac.get("/api/v1/config/ai-verifier")
    assert response.status_code == 200
    assert set(response.json().keys()) == {"enabled"}
    assert isinstance(response.json()["enabled"], bool)


# --- cross-role: every role reaches shared session reads ------------------

@pytest.mark.asyncio
@pytest.mark.parametrize("username,password", [
    (SHOOTER, SHOOTER_PASS),
    (INSTRUCTOR, INSTRUCTOR_PASS),
    (TECHNICIAN, TECHNICIAN_PASS),
    (ADMIN, ADMIN_PASS),
])
async def test_all_roles_reach_shared_session_reads(username: str, password: str):
    """Live-session reads are shared across roles (matches the web app);
    per-session ownership does not exist in the backend (documented)."""
    async with _client() as ac:
        await _login(ac, username, password)
        active = await ac.get("/api/v1/sessions/active/all")
        history = await ac.get("/api/v1/sessions?limit=5")
        health = await ac.get("/api/v1/mobile/health")
    assert active.status_code == 200
    assert history.status_code == 200
    assert health.status_code == 200
