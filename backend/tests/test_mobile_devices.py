"""End-to-end tests for Stage 5 multi-device management.

Covers: device registry authorization (developer-only), list/detail/revocation,
heartbeat (session-bound device identity), revocation-driven session
invalidation, 401-vs-403 distinction, device limits, stale semantics,
25-device scale check, and audit events.

Run: cd backend && python -m pytest tests/test_mobile_devices.py -q
"""

import asyncio
import hashlib
import os
import sys
import uuid

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from contextlib import asynccontextmanager
from datetime import datetime, timedelta

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from app.core.database import AsyncSessionLocal
from app.main import app
from app.models.models import AuditLog, AuthSession, MobileDevice
from app.security.session import SESSION_COOKIE_NAME

TEST_DEV = "devices_admin_dev"
TEST_DEV_PASS = "DevicesAdmin123!"
TEST_SHOOTER = "devices_shooter"
TEST_SHOOTER_PASS = "ShooterPass123!"
TEST_INSTRUCTOR = "devices_instructor"
TEST_INSTRUCTOR_PASS = "InstructorPass123!"
TEST_TECHNICIAN = "devices_technician"
TEST_TECHNICIAN_PASS = "TechnicianPass123!"


@pytest.fixture(scope="module", autouse=True)
def ensure_users_and_schema():
    """ASGITransport skips the FastAPI lifespan, so run the same idempotent
    schema migrations the server startup uses, then bootstrap users."""
    from app.cli import create_developer
    from app.core.database import ensure_auth_sessions_device_id, ensure_mobile_device_columns

    asyncio.run(_migrate())
    create_developer(TEST_DEV, TEST_DEV_PASS)
    _mk_user(TEST_SHOOTER, TEST_SHOOTER_PASS, "shooter")
    _mk_user(TEST_INSTRUCTOR, TEST_INSTRUCTOR_PASS, "instructor")
    _mk_user(TEST_TECHNICIAN, TEST_TECHNICIAN_PASS, "technician")


async def _migrate():
    from app.core.database import Base, engine, ensure_auth_sessions_device_id, ensure_mobile_device_columns

    from app.models import models  # noqa: F401

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await ensure_auth_sessions_device_id(engine)
    await ensure_mobile_device_columns(engine)
    await engine.dispose()


def _mk_user(username: str, password: str, role: str) -> None:
    asyncio.run(_mk_user_async(username, password, role))


async def _mk_user_async(username: str, password: str, role: str) -> None:
    from app.core.database import engine
    from app.core.database import Base

    from app.models import models  # noqa: F401
    from app.models.models import User
    from app.security.password import hash_password

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with AsyncSessionLocal() as db:
        existing = (
            await db.execute(select(User).where(User.username == username))
        ).scalar_one_or_none()
        if existing is None:
            db.add(
                User(username=username, password_hash=hash_password(password), role=role, is_active=True)
            )
            await db.commit()


@asynccontextmanager
async def _client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


async def _login(ac: AsyncClient, username: str, password: str):
    return await ac.post("/auth/login", json={"username": username, "password": password})


async def _pair_and_login(device_id: str, username: str = TEST_DEV, password: str = TEST_DEV_PASS):
    """Creates an active device row + a bound auth session; returns token.

    Uses a cookie-free client for the mobile login: get_current_user gives
    the web cookie PRIORITY over the bearer header (documented behavior),
    so a client carrying the developer cookie would resolve /auth/me as the
    developer regardless of the bearer token."""
    async with AsyncSessionLocal() as db:
        db.add(
            MobileDevice(
                device_id=device_id,
                platform="android",
                app_version="0.5.0-stage5",
                status="active",
                last_seen_at=datetime.utcnow(),
            )
        )
        await db.commit()
    async with _client() as mobile_client:
        login = await mobile_client.post(
            "/api/v1/mobile/auth/login",
            json={"username": username, "password": password, "device_id": device_id},
        )
    assert login.status_code == 200, login.text
    return login.json()["access_token"]


def _device_id() -> str:
    return f"dev-{uuid.uuid4().hex[:12]}"


# ---------------------------------------------------------------------------
# Authorization
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_device_list_requires_authentication():
    async with _client() as ac:
        response = await ac.get("/api/v1/mobile/devices")
    assert response.status_code == 401


@pytest.mark.asyncio
@pytest.mark.parametrize("username,password", [
    (TEST_SHOOTER, TEST_SHOOTER_PASS),
    (TEST_INSTRUCTOR, TEST_INSTRUCTOR_PASS),
    (TEST_TECHNICIAN, TEST_TECHNICIAN_PASS),
])
async def test_non_developer_roles_cannot_manage_devices(username: str, password: str):
    """Least privilege: inventory, per-device detail and revocation are all
    developer-only. Ordinary roles have no registry read surface, so device
    identifiers are not exposed merely to make a mobile screen work."""
    device = _device_id()
    async with _client() as ac:
        await _login(ac, username, password)
        response = await ac.get("/api/v1/mobile/devices")
        detail = await ac.get(f"/api/v1/mobile/devices/{device}")
        revoke = await ac.post(f"/api/v1/mobile/devices/{device}/revoke")
    assert response.status_code == 403
    assert detail.status_code == 403
    assert revoke.status_code == 403


@pytest.mark.asyncio
async def test_developer_can_list_devices():
    device = _device_id()
    async with AsyncSessionLocal() as db:
        db.add(MobileDevice(device_id=device, platform="android", status="active"))
        await db.commit()
    async with _client() as ac:
        await _login(ac, TEST_DEV, TEST_DEV_PASS)
        response = await ac.get("/api/v1/mobile/devices")
    assert response.status_code == 200
    body = response.json()
    ids = [d["device_id"] for d in body["devices"]]
    assert device in ids
    assert body["stale_after_minutes"] >= 1


@pytest.mark.asyncio
async def test_device_detail_returns_safe_fields():
    device = _device_id()
    async with AsyncSessionLocal() as db:
        db.add(MobileDevice(device_id=device, platform="android", status="active"))
        await db.commit()
    async with _client() as ac:
        await _login(ac, TEST_DEV, TEST_DEV_PASS)
        response = await ac.get(f"/api/v1/mobile/devices/{device}")
    assert response.status_code == 200
    body = response.json()
    assert body["device"]["device_id"] == device
    assert isinstance(body["active_session_users"], list)
    assert "token" not in body


@pytest.mark.asyncio
async def test_device_detail_404_for_unknown():
    async with _client() as ac:
        await _login(ac, TEST_DEV, TEST_DEV_PASS)
        response = await ac.get(f"/api/v1/mobile/devices/{_device_id()}")
    assert response.status_code == 404


# ---------------------------------------------------------------------------
# Heartbeat
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_heartbeat_requires_authentication():
    async with _client() as ac:
        response = await ac.post("/api/v1/mobile/devices/heartbeat", json={})
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_heartbeat_updates_last_seen_from_session():
    device = _device_id()
    async with _client() as ac:
        token = await _pair_and_login(device)
        async with AsyncSessionLocal() as db:
            old_seen = datetime.utcnow() - timedelta(minutes=30)
            row = (
                await db.execute(select(MobileDevice).where(MobileDevice.device_id == device))
            ).scalar_one()
            row.last_seen_at = old_seen
            await db.commit()
        response = await ac.post(
            "/api/v1/mobile/devices/heartbeat",
            json={"app_version": "0.5.0-stage5"},
            headers={"Authorization": f"Bearer {token}"},
        )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok"
    async with AsyncSessionLocal() as db:
        row = (
            await db.execute(select(MobileDevice).where(MobileDevice.device_id == device))
        ).scalar_one()
    assert row.last_seen_at > old_seen
    assert row.app_version == "0.5.0-stage5"


@pytest.mark.asyncio
async def test_heartbeat_device_identity_cannot_be_spoofed():
    """The heartbeat targets the SESSION's device — a body claiming another
    device id (or any body) can never update a different device."""
    device_a, device_b = _device_id(), _device_id()
    async with _client() as ac:
        token = await _pair_and_login(device_a)
        async with AsyncSessionLocal() as db:
            db.add(MobileDevice(device_id=device_b, platform="android", status="active"))
            await db.commit()
        await ac.post(
            "/api/v1/mobile/devices/heartbeat",
            json={"device_id": device_b},
            headers={"Authorization": f"Bearer {token}"},
        )
    async with AsyncSessionLocal() as db:
        row_b = (
            await db.execute(select(MobileDevice).where(MobileDevice.device_id == device_b))
        ).scalar_one()
    assert row_b.last_seen_at is None  # device B was never touched


@pytest.mark.asyncio
async def test_revoked_device_heartbeat_rejected_with_403():
    device = _device_id()
    async with _client() as ac:
        token = await _pair_and_login(device)
        async with AsyncSessionLocal() as db:
            row = (
                await db.execute(select(MobileDevice).where(MobileDevice.device_id == device))
            ).scalar_one()
            row.status = "revoked"
            row.revoked_at = datetime.utcnow()
            await db.commit()
        response = await ac.post(
            "/api/v1/mobile/devices/heartbeat",
            json={},
            headers={"Authorization": f"Bearer {token}"},
        )
    assert response.status_code == 403
    assert "revoked" in response.json()["detail"].lower()


# ---------------------------------------------------------------------------
# Revocation
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_developer_can_revoke_and_sessions_die():
    device = _device_id()
    token = await _pair_and_login(device)
    async with _client() as bearer_client:
        me_before = await bearer_client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert me_before.status_code == 200

    async with _client() as ac:
        await _login(ac, TEST_DEV, TEST_DEV_PASS)
        revoke = await ac.post(f"/api/v1/mobile/devices/{device}/revoke")
        assert revoke.status_code == 200
        body = revoke.json()
        assert body["status"] == "revoked"
        assert body["revoked_by"] == TEST_DEV
        assert body["revoked_at"] is not None

    # Previously valid bearer token must now fail (server-side enforcement).
    async with _client() as bearer_client:
        me_after = await bearer_client.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_after.status_code in (401, 403)  # session deleted (401)
    async with AsyncSessionLocal() as db:
        sessions = (
            await db.execute(select(AuthSession).where(AuthSession.device_id == device))
        ).scalars().all()
    assert sessions == []  # invalidated server-side


@pytest.mark.asyncio
async def test_revocation_is_developer_only():
    device = _device_id()
    async with AsyncSessionLocal() as db:
        db.add(MobileDevice(device_id=device, platform="android", status="active"))
        await db.commit()
    async with _client() as ac:
        await _login(ac, TEST_SHOOTER, TEST_SHOOTER_PASS)
        response = await ac.post(f"/api/v1/mobile/devices/{device}/revoke")
    assert response.status_code == 403


@pytest.mark.asyncio
async def test_revoking_already_revoked_device_conflicts():
    device = _device_id()
    async with AsyncSessionLocal() as db:
        db.add(MobileDevice(device_id=device, platform="android", status="active"))
        await db.commit()
    async with _client() as ac:
        await _login(ac, TEST_DEV, TEST_DEV_PASS)
        r1 = await ac.post(f"/api/v1/mobile/devices/{device}/revoke")
        second = await ac.post(f"/api/v1/mobile/devices/{device}/revoke")
    assert second.status_code == 409


@pytest.mark.asyncio
async def test_pairing_cannot_bypass_revocation():
    """A revoked device_id can never pair again — new QR or not."""
    device = _device_id()
    async with AsyncSessionLocal() as db:
        db.add(MobileDevice(device_id=device, platform="android", status="active"))
        await db.commit()
    async with _client() as ac:
        await _login(ac, TEST_DEV, TEST_DEV_PASS)
        revoke = await ac.post(f"/api/v1/mobile/devices/{device}/revoke")
        assert revoke.status_code == 200
        create = await ac.post("/api/v1/mobile/pairing/create")
        data = create.json()
        complete = await ac.post(
            "/api/v1/mobile/pairing/complete",
            json={
                "pairing_id": data["pairing_id"],
                "pairing_token": data["token"],
                "device_id": device,
            },
        )
    assert complete.status_code == 400


@pytest.mark.asyncio
async def test_revocation_audit_recorded_without_secrets():
    device = _device_id()
    token = await _pair_and_login(device)
    async with _client() as ac:
        await _login(ac, TEST_DEV, TEST_DEV_PASS)
        revoke = await ac.post(f"/api/v1/mobile/devices/{device}/revoke")
        assert revoke.status_code == 200
    async with AsyncSessionLocal() as db:
        rows = (
            await db.execute(
                select(AuditLog).where(AuditLog.action == "DEVICE_REVOKED").order_by(AuditLog.created_at.desc())
            )
        ).scalars().all()
    assert any(device in (r.detail or "") for r in rows)
    for r in rows:
        assert token not in (r.detail or "")
        assert "Bearer" not in (r.detail or "")


# ---------------------------------------------------------------------------
# Scale, isolation, stale semantics, limits
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_25_devices_coexist_and_revoke_is_isolated():
    devices = [_device_id() for _ in range(25)]
    tokens: dict[str, str] = {}
    async with _client() as ac:
        await _login(ac, TEST_DEV, TEST_DEV_PASS)
        for d in devices:
            tokens[d] = await _pair_and_login(d)
        listed = await ac.get("/api/v1/mobile/devices?limit=500")
        assert listed.status_code == 200
        listed_ids = [d["device_id"] for d in listed.json()["devices"]]
        assert set(devices).issubset(set(listed_ids))

        # Revoke exactly one device.
        victim = devices[7]
        revoke = await ac.post(f"/api/v1/mobile/devices/{victim}/revoke")
        assert revoke.status_code == 200

    # The victim's session is dead; every other session still works.
    # Bearer checks use cookie-free clients (cookie has priority by design).
    async with _client() as bearer_client:
        victim_me = await bearer_client.get("/auth/me", headers={"Authorization": f"Bearer {tokens[victim]}"})
        assert victim_me.status_code in (401, 403)
        for d in devices:
            if d == victim:
                continue
            other_me = await bearer_client.get("/auth/me", headers={"Authorization": f"Bearer {tokens[d]}"})
            assert other_me.status_code == 200, f"device {d} wrongly affected"


@pytest.mark.asyncio
async def test_stale_device_stays_active_but_is_reported():
    device = _device_id()
    async with AsyncSessionLocal() as db:
        db.add(
            MobileDevice(
                device_id=device,
                platform="android",
                status="active",
                last_seen_at=datetime.utcnow() - timedelta(hours=3),
            )
        )
        await db.commit()
    async with _client() as ac:
        await _login(ac, TEST_DEV, TEST_DEV_PASS)
        listed = await ac.get("/api/v1/mobile/devices")
        row = next(d for d in listed.json()["devices"] if d["device_id"] == device)
    assert row["status"] == "active"  # status NOT mutated by staleness
    assert row["last_seen_at"] is not None  # client derives ONLINE/STALE display


@pytest.mark.asyncio
async def test_device_limit_enforced_when_configured(monkeypatch):
    from app.core.config import settings

    monkeypatch.setattr(settings, "MOBILE_MAX_ACTIVE_DEVICES", 1)
    device_a, device_b = _device_id(), _device_id()
    async with _client() as ac:
        await _login(ac, TEST_DEV, TEST_DEV_PASS)
        # First device pairs fine.
        first = await ac.post(
            "/api/v1/mobile/auth/login",
            json={"username": TEST_DEV, "password": TEST_DEV_PASS, "device_id": device_a},
        )
        assert first.status_code == 403  # device_a was never paired — sanity
        # Pair device_a via registry insert, then attempt a NEW device.
        async with AsyncSessionLocal() as db:
            db.add(MobileDevice(device_id=device_a, platform="android", status="active"))
            await db.commit()
        create = await ac.post("/api/v1/mobile/pairing/create")
        data = create.json()
        second = await ac.post(
            "/api/v1/mobile/pairing/complete",
            json={
                "pairing_id": data["pairing_id"],
                "pairing_token": data["token"],
                "device_id": device_b,
            },
        )
    assert second.status_code == 403
    assert "limit" in second.json()["detail"].lower()
    monkeypatch.undo()


@pytest.mark.asyncio
async def test_existing_pairing_and_web_auth_regression():
    async with _client() as ac:
        await _login(ac, TEST_DEV, TEST_DEV_PASS)
        me = await ac.get("/auth/me")
        assert me.status_code == 200
        create = await ac.post("/api/v1/mobile/pairing/create")
        assert create.status_code == 200
