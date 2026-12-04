"""Stage 4-R: `POST /api/v1/mobile/auth/manual-login` (device-unbound).

Contract: `docs/frontend-modernization/STAGE-4P-HANDOFF.md` §4.1 and
`docs/mobile/API_CONTRACT.md`. The manual flow must have the SAME strength
as the paired flow (Argon2 verification, shared web rate limiter,
SHA-256-only token storage, TTL, audit) while requiring/creating NO
MobileDevice row.

Run: cd backend && python -m pytest tests/test_mobile_manual_login.py -q
"""

import asyncio
import hashlib
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from contextlib import asynccontextmanager

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select

from app.core.database import AsyncSessionLocal
from app.main import app
from app.models.models import AuditLog, AuthSession, MobileDevice, User
from app.security.password import hash_password

MANUAL = "s4r_manual_tech"
MANUAL_PASS = "S4rManual123!"
INACTIVE = "s4r_manual_inactive"
INACTIVE_PASS = "S4rInactive123!"


@pytest.fixture(scope="module", autouse=True)
def ensure_users():
    async def _mk(username: str, password: str, role: str, is_active: bool) -> None:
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
                        is_active=is_active,
                    )
                )
                await db.commit()

    asyncio.run(_mk(MANUAL, MANUAL_PASS, "technician", True))
    asyncio.run(_mk(INACTIVE, INACTIVE_PASS, "technician", False))


@asynccontextmanager
async def _client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


def _body(username: str = MANUAL, password: str = MANUAL_PASS, **overrides):
    body = {
        "username": username,
        "password": password,
        "platform": "android",
        "app_version": "1.0.0-stage12",
    }
    body.update(overrides)
    return body


async def _manual_login(ac: AsyncClient, **kwargs):
    return await ac.post("/api/v1/mobile/auth/manual-login", json=_body(**kwargs))


async def _device_count() -> int:
    async with AsyncSessionLocal() as db:
        return (
            await db.execute(select(func.count()).select_from(MobileDevice))
        ).scalar_one()


@pytest.mark.asyncio
async def test_manual_login_returns_device_unbound_bearer_token():
    devices_before = await _device_count()
    async with _client() as ac:
        response = await _manual_login(ac)
    assert response.status_code == 200
    body = response.json()
    assert body["authenticated"] is True
    assert body["token_type"] == "Bearer"
    assert len(body["access_token"]) >= 32
    assert body["expires_at"].endswith("Z")
    assert body["user"]["username"] == MANUAL
    assert body["user"]["role"] == "technician"
    assert "password" not in body
    assert "password_hash" not in body["user"]
    # Device-unbound by design: the response carries no device id ...
    assert "device_id" not in body
    # ... and no MobileDevice row is created as a side effect.
    assert await _device_count() == devices_before


@pytest.mark.asyncio
async def test_manual_login_token_resolves_me():
    async with _client() as ac:
        login = await _manual_login(ac)
        me = await ac.get(
            "/auth/me",
            headers={"Authorization": f"Bearer {login.json()['access_token']}"},
        )
    assert me.status_code == 200
    assert me.json()["username"] == MANUAL
    assert me.json()["role"] == "technician"


@pytest.mark.asyncio
async def test_manual_login_stores_only_sha256_hash_and_no_device(): 
    async with _client() as ac:
        login = await _manual_login(ac)
        token = login.json()["access_token"]
    async with AsyncSessionLocal() as db:
        row = (
            await db.execute(
                select(AuthSession).where(
                    AuthSession.token_hash == hashlib.sha256(token.encode()).hexdigest()
                )
            )
        ).scalar_one()
    assert row.token_hash != token
    assert token not in row.token_hash
    assert len(row.token_hash) == 64
    assert row.device_id is None  # device-unbound session


@pytest.mark.asyncio
async def test_manual_login_wrong_password_rejected_and_audited():
    async with _client() as ac:
        response = await _manual_login(ac, password="definitely-wrong")
    assert response.status_code == 401
    assert "Invalid username or password" in response.json()["detail"]
    async with AsyncSessionLocal() as db:
        row = (
            await db.execute(
                select(AuditLog)
                .where(
                    AuditLog.action == "MOBILE_MANUAL_LOGIN_FAILED",
                    AuditLog.username == MANUAL,
                )
                .order_by(AuditLog.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        details = (await db.execute(select(AuditLog.detail))).scalars().all()
    assert row is not None
    assert "reason=invalid_credentials" in (row.detail or "")
    for detail in details:
        assert "definitely-wrong" not in (detail or "")


@pytest.mark.asyncio
async def test_manual_login_unknown_user_rejected():
    async with _client() as ac:
        response = await _manual_login(ac, username="s4r_no_such_user")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_manual_login_inactive_user_rejected():
    async with _client() as ac:
        response = await _manual_login(ac, username=INACTIVE, password=INACTIVE_PASS)
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_manual_login_success_audit_is_safe_and_attributed():
    async with _client() as ac:
        login = await _manual_login(ac)
    token = login.json()["access_token"]
    async with AsyncSessionLocal() as db:
        row = (
            await db.execute(
                select(AuditLog)
                .where(
                    AuditLog.action == "MOBILE_MANUAL_LOGIN_SUCCESS",
                    AuditLog.username == MANUAL,
                )
                .order_by(AuditLog.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
    assert row is not None
    detail = row.detail or ""
    assert "platform=android" in detail
    assert "role=technician" in detail
    assert token not in detail
    assert MANUAL_PASS not in detail


@pytest.mark.asyncio
async def test_manual_login_requires_credentials():
    async with _client() as ac:
        missing_password = await ac.post(
            "/api/v1/mobile/auth/manual-login",
            json={"username": MANUAL, "platform": "android"},
        )
        empty_username = await ac.post(
            "/api/v1/mobile/auth/manual-login",
            json={"username": "", "password": MANUAL_PASS},
        )
    assert missing_password.status_code == 422
    assert empty_username.status_code == 422


@pytest.mark.asyncio
async def test_manual_login_uses_web_login_rate_limiter():
    """Manual login must reuse the SAME limiter instance/limits as web."""
    from app.security.ratelimit import login_limiter

    limiter = login_limiter
    key = "manual-test-ip|someone"
    for _ in range(limiter._max_attempts):
        limiter.record_failure(key)
    assert not limiter.is_allowed(key)
    limiter.clear(key)
    assert limiter.is_allowed(key)


# ---------------------------------------------------------------------------
# Stage 4-S additions: device-unbound session lifecycle + endpoint-level
# rate limiting (regression pins for the manual-login security contract).
# ---------------------------------------------------------------------------


async def _session_row_for(token: str):
    async with AsyncSessionLocal() as db:
        return (
            await db.execute(
                select(AuthSession).where(
                    AuthSession.token_hash == hashlib.sha256(token.encode()).hexdigest()
                )
            )
        ).scalar_one_or_none()


@pytest.mark.asyncio
async def test_manual_session_expiry_is_enforced_server_side():
    """An expired device-unbound session is rejected AND cleaned up server-side.

    The client's displayed `expires_at` is informational; the authoritative
    check lives in `_resolve_auth_session` (dependencies.py). This pins the
    device_id=None branch specifically.
    """
    from datetime import datetime, timedelta

    async with _client() as ac:
        login = await _manual_login(ac)
        assert login.status_code == 200
        token = login.json()["access_token"]

        async with AsyncSessionLocal() as db:
            row = (
                await db.execute(
                    select(AuthSession).where(
                        AuthSession.token_hash == hashlib.sha256(token.encode()).hexdigest()
                    )
                )
            ).scalar_one()
            row.expires_at = datetime.utcnow() - timedelta(minutes=1)
            await db.commit()

        me = await ac.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert me.status_code == 401

    # Expired row must be deleted, not merely refused.
    assert await _session_row_for(token) is None


@pytest.mark.asyncio
async def test_manual_logout_revokes_device_unbound_session():
    """Mobile logout revokes the manual session; the bearer stops working."""
    async with _client() as ac:
        login = await _manual_login(ac)
        token = login.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        logout = await ac.post("/api/v1/mobile/auth/logout", headers=headers)
        assert logout.status_code == 200

        me = await ac.get("/auth/me", headers=headers)
        assert me.status_code == 401

    assert await _session_row_for(token) is None


@pytest.mark.asyncio
async def test_manual_login_ignores_device_id_and_never_binds_a_device():
    """The unpaired flow must not silently create/bind a MobileDevice even if
    a client smuggles a `device_id` into the body (extra fields are ignored)."""
    devices_before = await _device_count()
    async with _client() as ac:
        response = await _manual_login(ac, device_id="smuggled-device-123")
    assert response.status_code == 200
    token = response.json()["access_token"]
    row = await _session_row_for(token)
    assert row is not None
    assert row.device_id is None
    assert await _device_count() == devices_before


@pytest.mark.asyncio
async def test_manual_login_endpoint_returns_429_after_repeated_failures(monkeypatch):
    """Endpoint-level rate limiting: the 6th consecutive failure is a 429.

    `rate_limited()` is disabled under pytest by design (ratelimit.py), so the
    production gate is enabled here explicitly via monkeypatch on the mobile
    router's imported alias.
    """
    import app.routers.mobile as mobile_router
    from app.security.ratelimit import login_limiter, login_key

    monkeypatch.setattr(mobile_router, "login_rate_limited", lambda: True)
    key = login_key("127.0.0.1", MANUAL)
    login_limiter.clear(key)
    try:
        async with _client() as ac:
            for attempt in range(login_limiter._max_attempts):
                res = await _manual_login(ac, password="wrong-password")
                assert res.status_code == 401, f"attempt {attempt + 1}"
            blocked = await _manual_login(ac, password="wrong-password")
        assert blocked.status_code == 429
        assert int(blocked.headers.get("retry-after", "0")) >= 1
    finally:
        login_limiter.clear(key)


@pytest.mark.asyncio
async def test_manual_login_token_expiry_matches_configured_ttl():
    """Server-issued expires_at equals now + AUTH_SESSION_TTL_HOURS (bounded)."""
    from datetime import datetime, timedelta

    from app.core.config import settings

    before = datetime.utcnow()
    async with _client() as ac:
        login = await _manual_login(ac)
    assert login.status_code == 200
    expires_at = datetime.fromisoformat(login.json()["expires_at"].rstrip("Z"))
    expected = before + timedelta(hours=settings.AUTH_SESSION_TTL_HOURS)
    assert abs((expires_at - expected).total_seconds()) < 120

