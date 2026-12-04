"""End-to-end tests for the Stage 3 mobile QR pairing subsystem.

Covers: authenticated QR/session creation, token randomness, expiration,
one-time atomic consumption, device identity + upsert behavior, concurrent
completion races, generic failure responses, protocol version checks,
audit events (DEVICE_PAIRED / PAIRING_FAILED), and the guarantee that the
raw pairing token never leaks into later responses or audit logs.

Run: cd backend && python -m pytest tests/test_mobile_pairing.py -q
"""

import asyncio
import os
import sys
import uuid
from datetime import datetime, timedelta

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from contextlib import asynccontextmanager

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select

from app.core.database import AsyncSessionLocal
from app.main import app
from app.models.models import AuditLog, MobileDevice, MobilePairingSession

TEST_DEV = "pairing_test_dev"
TEST_DEV_PASS = "PairTest123!"


@pytest.fixture(scope="module", autouse=True)
def ensure_developer():
    """Mirror the auth test suite: bootstrap a known active developer.

    The auth suite's "last active developer protection" test deactivates
    every other developer and never restores them, so a shared run would
    otherwise turn every pairing login here into a 401. Re-assert the
    account state this fixture promises before any test logs in.
    """
    import asyncio

    from app.cli import create_developer
    from app.core.database import AsyncSessionLocal
    from app.core.roles import DEVELOPER_ROLE
    from app.models.models import User
    from app.security.password import hash_password

    create_developer(f"{TEST_DEV}", TEST_DEV_PASS)

    async def _restore():
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(User).where(User.username == TEST_DEV)
            )
            user = result.scalar_one_or_none()
            if user is None:
                return
            user.is_active = True
            user.role = DEVELOPER_ROLE
            user.password_hash = hash_password(TEST_DEV_PASS)
            await db.commit()

    asyncio.run(_restore())


@asynccontextmanager
async def _client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


async def _login(ac: AsyncClient):
    await ac.post("/auth/login", json={"username": TEST_DEV, "password": TEST_DEV_PASS})


async def _create_pairing(ac: AsyncClient) -> dict:
    response = await ac.post("/api/v1/mobile/pairing/create")
    assert response.status_code == 200, response.text
    return response.json()


async def _complete(ac: AsyncClient, data: dict, device_id: str = "probe-device-0001") -> object:
    return await ac.post(
        "/api/v1/mobile/pairing/complete",
        json={
            "pairing_id": data["pairing_id"],
            "pairing_token": data["token"],
            "device_id": device_id,
            "platform": "android",
            "app_version": "0.3.0-stage3",
            "protocol_version": 1,
        },
    )


def _device_id() -> str:
    return f"dev-{uuid.uuid4().hex[:12]}"


# ---------------------------------------------------------------------------
# 1-2. Creation requires an authenticated session and returns the QR data
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_create_requires_authenticated_session():
    async with _client() as ac:
        response = await ac.post("/api/v1/mobile/pairing/create")
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_create_returns_complete_qr_payload():
    async with _client() as ac:
        await _login(ac)
        data = await _create_pairing(ac)
    assert set(data.keys()) == {
        "pairing_id", "host", "port", "token", "expires_at",
        "expires_in", "protocol_version", "qr_payload",
    }
    assert data["protocol_version"] == 1
    assert data["port"] > 0
    assert data["host"] not in ("127.0.0.1", "localhost")
    for secret in ("username", "password", "postgres", "sqlite", "secret"):
        assert secret not in data["qr_payload"].lower()


# ---------------------------------------------------------------------------
# 3-4. Token randomness and expiration
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_pairing_tokens_are_random_and_long():
    async with _client() as ac:
        await _login(ac)
        first = await _create_pairing(ac)
        second = await _create_pairing(ac)
    assert first["token"] != second["token"]
    assert first["pairing_id"] != second["pairing_id"]
    assert len(first["token"]) >= 32  # token_urlsafe(32) -> 43 chars
    assert len(first["pairing_id"]) >= 16


@pytest.mark.asyncio
async def test_pairing_session_expires_within_ttl():
    from datetime import datetime, timedelta

    async with _client() as ac:
        await _login(ac)
        data = await _create_pairing(ac)
    expires = datetime.fromisoformat(data["expires_at"].replace("Z", "+00:00"))
    now = datetime.utcnow().replace(tzinfo=expires.tzinfo)
    assert expires > now
    assert expires - now <= timedelta(minutes=6)


# ---------------------------------------------------------------------------
# 5-8. Rejection cases (all with generic responses)
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_invalid_pairing_id_rejected():
    async with _client() as ac:
        response = await ac.post(
            "/api/v1/mobile/pairing/complete",
            json={
                "pairing_id": "does-not-exist-0001",
                "pairing_token": "whatever-token-value-1234",
                "device_id": _device_id(),
            },
        )
    assert response.status_code == 400
    assert response.json()["detail"] == "Pairing rejected."


@pytest.mark.asyncio
async def test_invalid_token_rejected():
    async with _client() as ac:
        await _login(ac)
        data = await _create_pairing(ac)
        response = await _complete(ac, data | {"token": "wrong-token-wrong-token-123"}, _device_id())
    assert response.status_code == 400


@pytest.mark.asyncio
async def test_expired_token_rejected():
    async with _client() as ac:
        await _login(ac)
        data = await _create_pairing(ac)
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(MobilePairingSession).where(
                    MobilePairingSession.pairing_id == data["pairing_id"]
                )
            )
            session = result.scalar_one()
            from datetime import datetime, timedelta

            session.expires_at = datetime.utcnow() - timedelta(minutes=1)
            await db.commit()
        response = await _complete(ac, data, _device_id())
    assert response.status_code == 400


@pytest.mark.asyncio
async def test_already_used_session_rejected():
    async with _client() as ac:
        await _login(ac)
        data = await _create_pairing(ac)
        first = await _complete(ac, data, _device_id())
        second = await _complete(ac, data, _device_id())
    assert first.status_code == 200
    assert second.status_code == 400


# ---------------------------------------------------------------------------
# 9-12. Successful pairing and device lifecycle
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_successful_pairing_response():
    async with _client() as ac:
        await _login(ac)
        data = await _create_pairing(ac)
        device = _device_id()
        response = await _complete(ac, data, device)
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "paired"
    assert body["device_id"] == device
    assert body["protocol_version"] == 1
    assert "host" in body["server"] and "port" in body["server"]
    assert "token" not in body


@pytest.mark.asyncio
async def test_device_persisted_in_database():
    device = _device_id()
    async with _client() as ac:
        await _login(ac)
        data = await _create_pairing(ac)
        response = await _complete(ac, data, device)
    assert response.status_code == 200
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(MobileDevice).where(MobileDevice.device_id == device)
        )
        row = result.scalar_one_or_none()
    assert row is not None
    assert row.platform == "android"
    assert row.status == "active"


@pytest.mark.asyncio
async def test_duplicate_same_device_pairing_is_idempotent():
    device = _device_id()
    async with _client() as ac:
        await _login(ac)
        first = await _complete(ac, await _create_pairing(ac), device)
        second = await _complete(ac, await _create_pairing(ac), device)
    assert first.status_code == 200
    assert second.status_code == 200
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(MobileDevice).where(MobileDevice.device_id == device)
        )
        assert len(result.scalars().all()) == 1


@pytest.mark.asyncio
async def test_two_devices_pair_independently():
    device_a, device_b = _device_id(), _device_id()
    async with _client() as ac:
        await _login(ac)
        response_a = await _complete(ac, await _create_pairing(ac), device_a)
        response_b = await _complete(ac, await _create_pairing(ac), device_b)
    assert response_a.status_code == response_b.status_code == 200
    async with AsyncSessionLocal() as db:
        rows = (
            (await db.execute(select(MobileDevice.device_id).where(MobileDevice.device_id.in_([device_a, device_b]))))
            .scalars()
            .all()
        )
    assert set(rows) == {device_a, device_b}


# ---------------------------------------------------------------------------
# 13. Concurrent consumption: exactly one winner
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_concurrent_completion_allows_exactly_one_winner():
    async with _client() as ac:
        await _login(ac)
        data = await _create_pairing(ac)

        async def attempt(device: str):
            return await _complete(ac, data, device)

        results = await asyncio.gather(
            attempt(_device_id()), attempt(_device_id()), attempt(_device_id())
        )
    statuses = [r.status_code for r in results]
    assert statuses.count(200) == 1
    assert statuses.count(400) == len(statuses) - 1


# ---------------------------------------------------------------------------
# 14-16. Malformed input, protocol version, secret leakage
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_malformed_payload_fails_request_validation():
    async with _client() as ac:
        response = await ac.post("/api/v1/mobile/pairing/complete", json={"pairing_id": "x"})
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_unsupported_protocol_version_rejected():
    async with _client() as ac:
        await _login(ac)
        data = await _create_pairing(ac)
        response = await ac.post(
            "/api/v1/mobile/pairing/complete",
            json={
                "pairing_id": data["pairing_id"],
                "pairing_token": data["token"],
                "device_id": _device_id(),
                "protocol_version": 2,
            },
        )
    assert response.status_code == 400
    assert "protocol" in response.json()["detail"].lower()


@pytest.mark.asyncio
async def test_completed_response_and_session_status_leak_no_token():
    async with _client() as ac:
        await _login(ac)
        data = await _create_pairing(ac)
        response = await _complete(ac, data, _device_id())
    body = response.text
    assert data["token"] not in body
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(MobilePairingSession).where(
                MobilePairingSession.pairing_id == data["pairing_id"]
            )
        )
        session = result.scalar_one()
    assert session.token_hash != data["token"]
    assert len(session.token_hash) == 64  # sha256 hex digest only


# ---------------------------------------------------------------------------
# 17-20. Audit events and token secrecy in logs
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_audit_records_device_paired_and_pairing_failed():
    async with _client() as ac:
        await _login(ac)
        data = await _create_pairing(ac)
        good_device = _device_id()
        await _complete(ac, data, good_device)
        bad = await _complete(ac, await _create_pairing(ac), _device_id())  # wrong token below
        bad_data = await _create_pairing(ac)
        bad = await _complete(ac, bad_data | {"token": "bad-token-bad-token-xyz"}, _device_id())
    assert bad.status_code == 400

    async with AsyncSessionLocal() as db:
        actions = (
            (await db.execute(select(AuditLog.action).order_by(AuditLog.created_at.desc()).limit(50)))
            .scalars()
            .all()
        )
    assert "DEVICE_PAIRED" in actions
    assert "PAIRING_FAILED" in actions


@pytest.mark.asyncio
async def test_raw_pairing_token_never_reaches_audit_logs():
    async with _client() as ac:
        await _login(ac)
        data = await _create_pairing(ac)
        await _complete(ac, data, _device_id())
        # a failure path as well
        await _complete(ac, data | {"token": "bad-token-bad-token-xyz"}, _device_id())

    async with AsyncSessionLocal() as db:
        rows = (
            (await db.execute(select(AuditLog.detail).where(AuditLog.action.in_(["DEVICE_PAIRED", "PAIRING_FAILED", "PAIRING_CREATED"]))))
            .scalars()
            .all()
        )
    for detail in rows:
        assert data["token"] not in (detail or "")


@pytest.mark.asyncio
async def test_pairing_session_lifecycle_statuses_recorded():
    async with _client() as ac:
        await _login(ac)
        data = await _create_pairing(ac)
        await _complete(ac, data, _device_id())
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(MobilePairingSession).where(
                MobilePairingSession.pairing_id == data["pairing_id"]
            )
        )
        session = result.scalar_one()
    assert session.status == "used"
    assert session.consumed_at is not None
    assert session.consumed_by_device_id is not None


@pytest.mark.asyncio
async def test_failed_attempt_marks_session_failed_but_rejects_generic():
    async with _client() as ac:
        await _login(ac)
        data = await _create_pairing(ac)
        response = await _complete(ac, data | {"token": "nope-nope-nope-nope-x"}, _device_id())
    assert response.status_code == 400
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(MobilePairingSession).where(
                MobilePairingSession.pairing_id == data["pairing_id"]
            )
        )
        session = result.scalar_one()
    assert session.status == "failed"


# ---------------------------------------------------------------------------
# Repeated multi-device pairing (A10).
#
# A pairing session and a registered device are DIFFERENT things: a session
# that is used / expired / canceled / abandoned is permanently inert and can
# never block the developer from generating the NEXT QR. Every attempt gets
# a brand-new short-lived credential; already-registered devices survive.
# ---------------------------------------------------------------------------


async def _device_status(device_id: str) -> str | None:
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(MobileDevice.status).where(MobileDevice.device_id == device_id)
        )
        return result.scalar_one_or_none()


async def _session_status(pairing_id: str) -> str | None:
    async with AsyncSessionLocal() as db:
        result = await db.execute(
            select(MobilePairingSession.status).where(
                MobilePairingSession.pairing_id == pairing_id
            )
        )
        return result.scalar_one_or_none()


@pytest.mark.asyncio
async def test_three_devices_pair_sequentially_with_fresh_credentials():
    """A10.1-6: first QR -> device A, second QR -> device B, third QR ->
    device C. Every session gets a distinct credential, the first device
    stays registered, and all three coexist."""
    dev1, dev2, dev3 = _device_id(), _device_id(), _device_id()
    async with _client() as ac:
        await _login(ac)
        session1 = await _create_pairing(ac)
        result1 = await _complete(ac, session1, dev1)
        session2 = await _create_pairing(ac)
        result2 = await _complete(ac, session2, dev2)
        session3 = await _create_pairing(ac)
        result3 = await _complete(ac, session3, dev3)

    assert result1.status_code == result2.status_code == result3.status_code == 200
    # A10.4 � a NEW pairing credential for every attempt.
    assert len({s["pairing_id"] for s in (session1, session2, session3)}) == 3
    assert len({s["token"] for s in (session1, session2, session3)}) == 3
    # A10.5-6 � device 1 preserved, devices 2 and 3 newly registered.
    for device in (dev1, dev2, dev3):
        assert await _device_status(device) == "active"
    for session in (session1, session2, session3):
        assert await _session_status(session["pairing_id"]) == "used"


@pytest.mark.asyncio
async def test_consumed_qr_cannot_pair_a_second_device_but_the_next_qr_can():
    """A10.10-11: an already-consumed QR is dead for any other device; a
    freshly generated QR works immediately afterwards and the first device
    is untouched."""
    dev_a, dev_b = _device_id(), _device_id()
    async with _client() as ac:
        await _login(ac)
        first = await _create_pairing(ac)
        assert (await _complete(ac, first, dev_a)).status_code == 200

        # Old QR + second device -> rejected, and NO device is registered.
        replay = await _complete(ac, first, dev_b)
        assert replay.status_code == 400
        assert await _device_status(dev_b) is None

        # New QR + second device -> accepted.
        second = await _create_pairing(ac)
        assert second["token"] != first["token"]
        fresh = await _complete(ac, second, dev_b)

    assert fresh.status_code == 200
    assert await _device_status(dev_a) == "active"  # A10.5
    assert await _device_status(dev_b) == "active"  # A10.6
    assert await _session_status(first["pairing_id"]) == "used"
    assert await _session_status(second["pairing_id"]) == "used"


@pytest.mark.asyncio
async def test_expired_session_can_be_replaced_by_a_new_session():
    """A10.7: an expired session can never be consumed, and it can always
    be replaced by a freshly generated one."""
    async with _client() as ac:
        await _login(ac)
        stale = await _create_pairing(ac)
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(MobilePairingSession).where(
                    MobilePairingSession.pairing_id == stale["pairing_id"]
                )
            )
            row = result.scalar_one()
            row.expires_at = datetime.utcnow() - timedelta(minutes=1)
            await db.commit()

        rejected = await _complete(ac, stale, _device_id())
        replacement = await _create_pairing(ac)
        accepted = await _complete(ac, replacement, _device_id())

    assert rejected.status_code == 400
    assert await _session_status(stale["pairing_id"]) == "expired"
    assert replacement["pairing_id"] != stale["pairing_id"]
    assert replacement["token"] != stale["token"]
    assert accepted.status_code == 200


@pytest.mark.asyncio
async def test_canceled_session_can_be_replaced_by_a_new_session():
    """A10.8: a revoked/canceled session is rejected but must never block
    the next pairing attempt."""
    async with _client() as ac:
        await _login(ac)
        canceled = await _create_pairing(ac)
        async with AsyncSessionLocal() as db:
            result = await db.execute(
                select(MobilePairingSession).where(
                    MobilePairingSession.pairing_id == canceled["pairing_id"]
                )
            )
            row = result.scalar_one()
            row.status = "revoked"
            await db.commit()

        rejected = await _complete(ac, canceled, _device_id())
        replacement = await _create_pairing(ac)
        accepted = await _complete(ac, replacement, _device_id())

    assert rejected.status_code == 400
    assert replacement["pairing_id"] != canceled["pairing_id"]
    assert accepted.status_code == 200


@pytest.mark.asyncio
async def test_abandoned_session_does_not_block_the_next_qr():
    """Closing the QR dialog abandons the session to natural expiry; the
    developer can generate another one immediately (no 'one pairing
    session ever' constraint exists)."""
    async with _client() as ac:
        await _login(ac)
        abandoned = await _create_pairing(ac)
        fresh = await _create_pairing(ac)
        accepted = await _complete(ac, fresh, _device_id())

    assert fresh["pairing_id"] != abandoned["pairing_id"]
    assert fresh["token"] != abandoned["token"]
    assert accepted.status_code == 200
    # The abandoned session is still untouched (pending) � nothing was
    # silently consumed or reset to make room for the new one.
    assert await _session_status(abandoned["pairing_id"]) == "pending"


@pytest.mark.asyncio
async def test_device_limit_is_respected_and_freed_by_revocation(monkeypatch):
    """A10.9: the configured active-device limit is enforced on completion
    (403 + explicit detail, no partial registration) and frees capacity as
    soon as a device is revoked."""
    from app.core.config import settings

    async with AsyncSessionLocal() as db:
        active_before = (
            await db.execute(
                select(func.count())
                .select_from(MobileDevice)
                .where(MobileDevice.status == "active")
            )
        ).scalar_one()
    # One slot of headroom above the devices other tests already registered.
    monkeypatch.setattr(settings, "MOBILE_MAX_ACTIVE_DEVICES", active_before + 1)

    dev_a, dev_b = _device_id(), _device_id()
    async with _client() as ac:
        await _login(ac)
        assert (await _complete(ac, await _create_pairing(ac), dev_a)).status_code == 200

        # Capacity consumed: the next NEW device is refused at completion.
        at_limit = await _complete(ac, await _create_pairing(ac), dev_b)
        assert at_limit.status_code == 403
        assert "limit" in at_limit.json()["detail"].lower()
        assert await _device_status(dev_b) is None  # nothing half-registered

        # Revoking device A frees the slot; device B can now pair.
        assert (await ac.post(f"/api/v1/mobile/devices/{dev_a}/revoke")).status_code == 200
        retried = await _complete(ac, await _create_pairing(ac), dev_b)

    assert retried.status_code == 200
    assert await _device_status(dev_a) == "revoked"
    assert await _device_status(dev_b) == "active"
