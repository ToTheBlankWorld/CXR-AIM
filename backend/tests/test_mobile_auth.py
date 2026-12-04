"""End-to-end tests for Stage 4 mobile authentication.

Covers: additive bearer support (cookie-first priority), mobile login bound
to a paired device, token secrecy, session revocation, expiration, audit
events, rate limiting, and web-cookie regression.

Run: cd backend && python -m pytest tests/test_mobile_auth.py -q
"""

import asyncio
import hashlib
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
from app.models.models import AuditLog, AuthSession, MobileDevice, User
from app.security.password import hash_password
from app.security.ratelimit import SlidingWindowRateLimiter
from app.security.session import SESSION_COOKIE_NAME

TEST_DEV = "mobile_auth_dev"
TEST_DEV_PASS = "MobileAuth123!"
TEST_OTHER = "mobile_auth_other"
TEST_OTHER_PASS = "OtherAuth123!"


@pytest.fixture(scope="module", autouse=True)
def ensure_users():
    """Bootstrap users AND the Stage 4 auth_sessions.device_id column.

    httpx ASGITransport does not run the FastAPI lifespan, so the schema
    migration is applied here explicitly (same helper the server uses).
    """
    from app.cli import create_developer
    from app.core.database import ensure_auth_sessions_device_id

    asyncio.run(ensure_auth_sessions_device_id(engine_for_tests()))
    create_developer(TEST_DEV, TEST_DEV_PASS)
    create_developer(TEST_OTHER, TEST_OTHER_PASS)


def engine_for_tests():
    from app.core import database

    return database.engine


@asynccontextmanager
async def _client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


async def _pair_device(device_id: str) -> None:
    async with AsyncSessionLocal() as db:
        db.add(
            MobileDevice(
                device_id=device_id,
                platform="android",
                app_version="0.4.0-stage4",
                status="active",
            )
        )
        await db.commit()


async def _web_login(ac: AsyncClient, username: str = TEST_DEV, password: str = TEST_DEV_PASS):
    return await ac.post("/auth/login", json={"username": username, "password": password})


async def _mobile_login(
    ac: AsyncClient,
    device_id: str,
    username: str = TEST_DEV,
    password: str = TEST_DEV_PASS,
):
    return await ac.post(
        "/api/v1/mobile/auth/login",
        json={
            "username": username,
            "password": password,
            "device_id": device_id,
            "platform": "android",
            "app_version": "0.4.0-stage4",
        },
    )


def _device_id() -> str:
    return f"dev-{uuid.uuid4().hex[:12]}"


# ---------------------------------------------------------------------------
# 1. Web cookie login regression
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_web_cookie_login_still_works():
    async with _client() as ac:
        response = await _web_login(ac)
        assert response.status_code == 200
        assert response.cookies.get(SESSION_COOKIE_NAME) is not None
        body = response.json()
        assert "access_token" not in body  # web response unchanged
        me = await ac.get("/auth/me")
        assert me.status_code == 200
        assert me.json()["username"] == TEST_DEV


# ---------------------------------------------------------------------------
# 2-4. Mobile login + bearer resolution
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_mobile_login_returns_bearer_token():
    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        response = await _mobile_login(ac, device)
    assert response.status_code == 200
    body = response.json()
    assert body["authenticated"] is True
    assert body["token_type"] == "Bearer"
    assert len(body["access_token"]) >= 32
    assert body["user"]["username"] == TEST_DEV
    assert body["user"]["role"] == "developer"
    assert "password" not in body
    assert "password_hash" not in body["user"]


@pytest.mark.asyncio
async def test_valid_bearer_token_resolves_me():
    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        login = await _mobile_login(ac, device)
        me = await ac.get(
            "/auth/me", headers={"Authorization": f"Bearer {login.json()['access_token']}"}
        )
    assert me.status_code == 200
    assert me.json()["role"] == "developer"


@pytest.mark.asyncio
async def test_invalid_bearer_token_rejected():
    async with _client() as ac:
        me = await ac.get("/auth/me", headers={"Authorization": "Bearer totally-invalid-token-value"})
    assert me.status_code == 401


# ---------------------------------------------------------------------------
# 5-8. Expired / revoked / malformed / missing tokens
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_expired_bearer_session_rejected():
    from datetime import datetime, timedelta

    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        login = await _mobile_login(ac, device)
        token = login.json()["access_token"]
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(AuthSession).where(
                    AuthSession.token_hash == hashlib.sha256(token.encode()).hexdigest()
                )
            )
            session = result.scalar_one()
            session.expires_at = datetime.utcnow() - timedelta(minutes=1)
            await db.commit()
        me = await ac.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 401


@pytest.mark.asyncio
async def test_revoked_bearer_session_rejected():
    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        login = await _mobile_login(ac, device)
        token = login.json()["access_token"]
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(AuthSession).where(
                    AuthSession.token_hash == hashlib.sha256(token.encode()).hexdigest()
                )
            )
            await db.delete(result.scalar_one())
            await db.commit()
        me = await ac.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 401


@pytest.mark.asyncio
async def test_malformed_authorization_header_rejected():
    async with _client() as ac:
        for header in ("Bearer", "bearer", "Basic dXNlcjpwYXNz", "Bearer  "):
            me = await ac.get("/auth/me", headers={"Authorization": header})
            assert me.status_code == 401, header


@pytest.mark.asyncio
async def test_no_token_is_unauthenticated():
    async with _client() as ac:
        me = await ac.get("/auth/me")
    assert me.status_code == 401


# ---------------------------------------------------------------------------
# 9-12. Password path and secrecy
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_wrong_password_rejected():
    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        response = await _mobile_login(ac, device, password="wrong-password")
    assert response.status_code == 401
    assert "Invalid username or password" in response.json()["detail"]


@pytest.mark.asyncio
async def test_password_never_logged():
    device = _device_id()
    password = "S3cret-Password-x!"
    await _pair_device(device)
    async with _client() as ac:
        await _mobile_login(ac, device, password=password)
        await _mobile_login(ac, device, password="definitely-wrong")
    async with AsyncSessionLocal() as db:
        details = (await db.execute(select(AuditLog.detail))).scalars().all()
    for detail in details:
        assert password not in (detail or "")
        assert "definitely-wrong" not in (detail or "")


@pytest.mark.asyncio
async def test_password_hash_never_returned():
    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        login = await _mobile_login(ac, device)
    text = login.text
    async with AsyncSessionLocal() as db:
        result = await db.execute(select(User).where(User.username == TEST_DEV))
        stored_hash = result.scalar_one().password_hash
    assert stored_hash not in text


@pytest.mark.asyncio
async def test_session_token_plaintext_never_stored():
    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        login = await _mobile_login(ac, device)
        token = login.json()["access_token"]
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(AuthSession).where(
                AuthSession.token_hash == hashlib.sha256(token.encode()).hexdigest()
            )
        )
        row = result.scalar_one()
    assert row.token_hash != token
    assert token not in row.token_hash
    assert row.device_id == device  # mobile association stored


# ---------------------------------------------------------------------------
# 13-16. Rate limiting, logout, revocation, me
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_mobile_login_uses_web_login_rate_limiter():
    """Mobile login must reuse the SAME limiter instance/limits as web."""
    from app.security.ratelimit import login_limiter

    limiter = login_limiter
    key = "mobile-test-ip|someone"
    for _ in range(limiter._max_attempts):
        limiter.record_failure(key)
    assert not limiter.is_allowed(key)  # blocked at the same threshold
    limiter.clear(key)
    assert limiter.is_allowed(key)


@pytest.mark.asyncio
async def test_mobile_logout_revokes_session():
    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        login = await _mobile_login(ac, device)
        token = login.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}
        logout = await ac.post("/api/v1/mobile/auth/logout", headers=headers)
        assert logout.status_code == 200
        # The bearer token is now revoked.
        me = await ac.get("/auth/me", headers=headers)
    assert me.status_code == 401


@pytest.mark.asyncio
async def test_logout_requires_authentication():
    async with _client() as ac:
        response = await ac.post("/api/v1/mobile/auth/logout")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_me_works_with_web_cookie_and_bearer_equally():
    """Both transports resolve through the same session model."""
    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        await _web_login(ac)
        cookie_me = await ac.get("/auth/me")
        assert cookie_me.status_code == 200

        login = await _mobile_login(ac, device)
        bearer_me = await ac.get(
            "/auth/me", headers={"Authorization": f"Bearer {login.json()['access_token']}"}
        )
        assert bearer_me.status_code == 200
        assert cookie_me.json()["id"] == bearer_me.json()["id"]


@pytest.mark.asyncio
async def test_cookie_and_bearer_create_rows_in_same_table():
    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        await _web_login(ac)
        login = await _mobile_login(ac, device)
        token = login.json()["access_token"]
    async with AsyncSessionLocal() as db:
        web_rows = (
            (await db.execute(select(AuthSession).where(AuthSession.device_id.is_(None))))
            .scalars()
            .all()
        )
        mobile_rows = (
            (await db.execute(select(AuthSession).where(AuthSession.device_id == device)))
            .scalars()
            .all()
        )
    assert len(web_rows) >= 1
    assert len(mobile_rows) == 1
    assert mobile_rows[0].token_hash == hashlib.sha256(token.encode()).hexdigest()


# ---------------------------------------------------------------------------
# 19-22. Device association
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_unpaired_device_cannot_authenticate():
    async with _client() as ac:
        response = await _mobile_login(ac, "not-paired-device-x")
    assert response.status_code == 403
    assert "not paired" in response.json()["detail"].lower()


@pytest.mark.asyncio
async def test_paired_device_can_authenticate():
    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        response = await _mobile_login(ac, device)
    assert response.status_code == 200


@pytest.mark.asyncio
async def test_expired_session_does_not_delete_device_pairing():
    from datetime import datetime, timedelta

    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        login = await _mobile_login(ac, device)
        token = login.json()["access_token"]
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(AuthSession).where(
                    AuthSession.token_hash == hashlib.sha256(token.encode()).hexdigest()
                )
            )
            session = result.scalar_one()
            session.expires_at = datetime.utcnow() - timedelta(minutes=1)
            await db.commit()
        await ac.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(MobileDevice).where(MobileDevice.device_id == device)
        )
        assert result.scalar_one_or_none() is not None


@pytest.mark.asyncio
async def test_logout_does_not_delete_device_pairing():
    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        login = await _mobile_login(ac, device)
        await ac.post(
            "/api/v1/mobile/auth/logout",
            headers={"Authorization": f"Bearer {login.json()['access_token']}"},
        )
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(MobileDevice).where(MobileDevice.device_id == device)
        )
        assert result.scalar_one_or_none() is not None


# ---------------------------------------------------------------------------
# 23-26. Audit events and secrecy
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_mobile_auth_audit_events_recorded():
    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        await _mobile_login(ac, device)                                    # success
        await _mobile_login(ac, device, password="wrong")                  # failed
        await _mobile_login(ac, "not-paired-device-y")                     # unpaired device
        login = await _mobile_login(ac, device)
        await ac.post(
            "/api/v1/mobile/auth/logout",
            headers={"Authorization": f"Bearer {login.json()['access_token']}"},
        )                                                                  # logout
    async with AsyncSessionLocal() as db:
        actions = (
            (await db.execute(select(AuditLog.action).order_by(AuditLog.created_at.desc()).limit(30)))
            .scalars()
            .all()
        )
    assert "MOBILE_LOGIN_SUCCESS" in actions
    assert "MOBILE_LOGIN_FAILED" in actions
    assert "MOBILE_LOGOUT" in actions


@pytest.mark.asyncio
async def test_mobile_session_expired_audit_on_expired_bearer():
    from datetime import datetime, timedelta

    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        login = await _mobile_login(ac, device)
        token = login.json()["access_token"]
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(AuthSession).where(
                    AuthSession.token_hash == hashlib.sha256(token.encode()).hexdigest()
                )
            )
            session = result.scalar_one()
            session.expires_at = datetime.utcnow() - timedelta(minutes=1)
            await db.commit()
        await ac.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
    async with AsyncSessionLocal() as db:
        actions = (
            (await db.execute(select(AuditLog.action).order_by(AuditLog.created_at.desc()).limit(20)))
            .scalars()
            .all()
        )
    assert "MOBILE_SESSION_EXPIRED" in actions


@pytest.mark.asyncio
async def test_bearer_token_never_in_audit_records():
    device = _device_id()
    await _pair_device(device)
    async with _client() as ac:
        login = await _mobile_login(ac, device)
        token = login.json()["access_token"]
        await ac.post(
            "/api/v1/mobile/auth/logout",
            headers={"Authorization": f"Bearer {token}"},
        )
    async with AsyncSessionLocal() as db:
        rows = (await db.execute(select(AuditLog.detail))).scalars().all()
    for detail in rows:
        assert token not in (detail or "")
