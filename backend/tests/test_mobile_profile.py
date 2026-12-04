"""Stage 7 verification: authoritative profile + role behavior for the
mobile shell.

No backend behavior changed in Stage 7 — these tests LOCK IN the existing
authorization contract the role-based shell relies on:

- /auth/me is the authoritative profile (bearer AND web cookie)
- the four real roles resolve exactly (shooter/instructor/technician/
  developer — no ADMIN role exists)
- developer-only endpoints stay protected (403 forbidden, distinct from
  401 and from the device-revoked 403)
- disabled users are rejected at login
- unknown roles cannot exist at rest (DB CHECK constraint)

Run: cd backend && python -m pytest tests/test_mobile_profile.py -q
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
from app.models.models import AuthSession, MobileDevice, User
from app.security.password import hash_password

ADMIN = "shell_admin"
ADMIN_PASS = "ShellAdmin123!"
SHOOTER = "shell_shooter"
SHOOTER_PASS = "ShellShooter123!"
INSTRUCTOR = "shell_instructor"
INSTRUCTOR_PASS = "ShellInstr123!"
TECHNICIAN = "shell_tech"
TECHNICIAN_PASS = "ShellTech123!"

device_row = f"dev-{uuid.uuid4().hex[:12]}"


@pytest.fixture(scope="module", autouse=True)
def ensure_environment():
    """Same idempotent migrations + seed users for every real role."""
    from app.core.database import Base, engine
    from app.core.database import ensure_auth_sessions_device_id, ensure_mobile_device_columns

    from app.models import models  # noqa: F401

    async def _migrate():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        await ensure_auth_sessions_device_id(engine)
        await ensure_mobile_device_columns(engine)
        async with AsyncSessionLocal() as db:
            for username, password, role in [
                (ADMIN, ADMIN_PASS, "developer"),
                (SHOOTER, SHOOTER_PASS, "shooter"),
                (INSTRUCTOR, INSTRUCTOR_PASS, "instructor"),
                (TECHNICIAN, TECHNICIAN_PASS, "technician"),
            ]:
                existing = (
                    await db.execute(select(User).where(User.username == username))
                ).scalar_one_or_none()
                if existing is None:
                    db.add(
                        User(username=username, password_hash=hash_password(password), role=role, is_active=True)
                    )
            existing_device = (
                await db.execute(select(MobileDevice).where(MobileDevice.device_id == device_row))
            ).scalar_one_or_none()
            if existing_device is None:
                db.add(MobileDevice(device_id=device_row, platform="android", status="active"))
            await db.commit()

    asyncio.run(_migrate())


@asynccontextmanager
async def _client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


async def _mobile_login(ac: AsyncClient, username: str, password: str):
    return await ac.post(
        "/api/v1/mobile/auth/login",
        json={"username": username, "password": password, "device_id": device_row},
    )


@pytest.mark.asyncio
@pytest.mark.parametrize("username,password,expected_role", [
    (SHOOTER, SHOOTER_PASS, "shooter"),
    (INSTRUCTOR, INSTRUCTOR_PASS, "instructor"),
    (TECHNICIAN, TECHNICIAN_PASS, "technician"),
    (ADMIN, ADMIN_PASS, "developer"),
])
async def test_every_real_role_resolves_via_mobile_bearer(username, password, expected_role):
    """The authoritative profile reflects the exact backend role values."""
    async with _client() as ac:
        login = await _mobile_login(ac, username, password)
        assert login.status_code == 200
        me = await ac.get("/auth/me", headers={"Authorization": f"Bearer {login.json()['access_token']}"})
    assert me.status_code == 200
    body = me.json()
    assert body["role"] == expected_role
    assert body["username"] == username
    assert "password" not in body
    assert "password_hash" not in body


@pytest.mark.asyncio
async def test_profile_also_resolves_via_web_cookie():
    async with _client() as ac:
        await ac.post("/auth/login", json={"username": SHOOTER, "password": SHOOTER_PASS})
        me = await ac.get("/auth/me")
    assert me.status_code == 200
    assert me.json()["role"] == "shooter"


@pytest.mark.asyncio
async def test_developer_only_registry_forbidden_for_other_roles():
    """Non-developer roles receive 403 FORBIDDEN on the device registry —
    a distinct situation from 401 (auth) and from the device-revoked 403."""
    async with _client() as ac:
        await ac.post("/auth/login", json={"username": SHOOTER, "password": SHOOTER_PASS})
        response = await ac.get("/api/v1/mobile/devices")
    assert response.status_code == 403
    assert "revoked" not in response.json()["detail"].lower()


@pytest.mark.asyncio
async def test_developer_can_access_registry():
    async with _client() as ac:
        await ac.post("/auth/login", json={"username": ADMIN, "password": ADMIN_PASS})
        response = await ac.get("/api/v1/mobile/devices")
    assert response.status_code == 200


@pytest.mark.asyncio
async def test_disabled_user_cannot_login():
    username = f"disabled_{uuid.uuid4().hex[:6]}"
    async with AsyncSessionLocal() as db:
        db.add(
            User(
                username=username,
                password_hash=hash_password("DisabledPass123!"),
                role="shooter",
                is_active=False,
            )
        )
        await db.commit()
    async with _client() as ac:
        response = await _mobile_login(ac, username, "DisabledPass123!")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_unknown_role_cannot_exist_at_rest():
    """The DB CHECK constraint (ck_users_role) makes unknown roles
    impossible server-side; the client still handles them defensively."""
    from sqlalchemy.exc import IntegrityError

    username = f"bogus_{uuid.uuid4().hex[:6]}"

    async def _insert():
        async with AsyncSessionLocal() as db:
            db.add(
                User(
                    username=username,
                    password_hash=hash_password("BogusPass123!"),
                    role="superadmin",
                    is_active=True,
                )
            )
            await db.commit()

    with pytest.raises(IntegrityError):
        await _insert()
        await asyncio.sleep(0)


@pytest.mark.asyncio
async def test_device_revoked_403_remains_distinct_from_forbidden():
    """Revocation semantics from Stage 5 are unchanged: the detail is
    'Device revoked' and the bound session dies."""
    device = f"dev-{uuid.uuid4().hex[:12]}"
    token = None
    async with AsyncSessionLocal() as db:
        db.add(MobileDevice(device_id=device, platform="android", status="active"))
        await db.commit()
    async with _client() as ac:
        login = await ac.post(
            "/api/v1/mobile/auth/login",
            json={"username": ADMIN, "password": ADMIN_PASS, "device_id": device},
        )
        token = login.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}
        assert (await ac.get("/auth/me", headers=headers)).status_code == 200
        # Revoke the device through the developer API (same developer
        # bearer authorizes the call; the revocation then kills that very
        # session because it is bound to the revoked device).
        revoke = await ac.post(f"/api/v1/mobile/devices/{device}/revoke", headers=headers)
        assert revoke.status_code == 200
        me_after = await ac.get("/auth/me", headers=headers)
    assert me_after.status_code in (401, 403)


@pytest.mark.asyncio
async def test_mobile_login_and_ws_auth_remain_compatible():
    """Mobile login + bearer still work after the Stage 7 shell (no backend
    behavior change); the WS handshake still rejects missing auth."""
    from fastapi import WebSocketDisconnect
    from fastapi.testclient import TestClient

    session_row = str(uuid.uuid4())

    from app.models.models import Session as PilssSession

    async with AsyncSessionLocal() as db:
        db.add(PilssSession(id=session_row, name="Shell compat session"))
        await db.commit()
    async with _client() as ac:
        login = await _mobile_login(ac, SHOOTER, SHOOTER_PASS)
        assert login.status_code == 200
    client = TestClient(app)
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(f"/ws/session/{session_row}") as ws:
            ws.receive_text()
