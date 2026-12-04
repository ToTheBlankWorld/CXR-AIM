"""End-to-end tests for the PILSS auth + admin (developer) subsystem.

Covers: signup -> pending account request, developer approval workflow,
login/logout/me, session invalidation, inactive-account enforcement,
rate limiting, CSRF origin blocking, security headers, developer-only admin
CRUD, last-active-developer protection, and audit-log capture.

Run: cd backend && python -m pytest tests/test_auth_endpoints.py -q
"""

import os
import sys
import uuid

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from contextlib import asynccontextmanager

import pytest
from httpx import ASGITransport, AsyncClient

from app.main import app
from app.cli import create_developer
from app.security.session import SESSION_COOKIE_NAME
from app.security.ratelimit import SlidingWindowRateLimiter

TEST_DEV = "test_dev_admin"
TEST_DEV_PASS = "DevPass123!"


def _unique(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


@pytest.fixture(scope="session", autouse=True)
def ensure_developer():
    """Guarantee a known active developer exists for admin endpoints."""
    create_developer(TEST_DEV, TEST_DEV_PASS)


@asynccontextmanager
async def _client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


async def _login(ac: AsyncClient, username: str, password: str):
    return await ac.post("/auth/login", json={"username": username, "password": password})


@asynccontextmanager
async def _dev_client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        res = await _login(ac, TEST_DEV, TEST_DEV_PASS)
        assert res.status_code == 200
        assert SESSION_COOKIE_NAME in ac.cookies
        yield ac


async def _register_shooter(ac: AsyncClient) -> str:
    """Registers an active shooter through the developer endpoint; returns username."""
    username = _unique("shooter")
    res = await ac.post(
        "/admin/users/register",
        json={"username": username, "password": "Shooter123!", "role": "shooter"},
    )
    assert res.status_code == 201
    return username


@pytest.mark.asyncio
async def test_me_requires_authentication():
    async with _client() as ac:
        res = await ac.get("/auth/me")
        assert res.status_code == 401


@pytest.mark.asyncio
async def test_admin_endpoints_require_authentication():
    async with _client() as ac:
        res = await ac.get("/admin/users")
        assert res.status_code == 401

        res = await ac.get("/admin/audit-logs")
        assert res.status_code == 401

        res = await ac.post("/admin/account-requests/1/approve")
        assert res.status_code == 401

        res = await ac.post("/admin/account-requests/1/reject")
        assert res.status_code == 401

        res = await ac.post("/admin/users/00000000-0000-0000-0000-000000000000/activate")
        assert res.status_code == 401

        res = await ac.post("/admin/users/00000000-0000-0000-0000-000000000000/deactivate")
        assert res.status_code == 401

        res = await ac.delete("/admin/users/00000000-0000-0000-0000-000000000000")
        assert res.status_code == 401


@pytest.mark.asyncio
async def test_non_developer_is_forbidden_from_admin():
    u = _unique("blocked")
    async with _dev_client() as dev:
        assert (await dev.post(
            "/admin/users/register",
            json={"username": u, "password": "Shooter123!", "role": "shooter"},
        )).status_code == 201

    async with _client() as ac:
        assert (await _login(ac, u, "Shooter123!")).status_code == 200
        res = await ac.get("/admin/users")
        assert res.status_code == 403


@pytest.mark.asyncio
async def test_signup_creates_pending_request_and_limits_duplicates():
    username = _unique("pending")
    async with _client() as ac:
        res = await ac.post("/auth/signup", json={
            "username": username,
            "password": "Applicant1!",
            "full_name": "Test Applicant",
            "requested_role": "instructor",
        })
        assert res.status_code == 201

        # Duplicate while still pending is refused silently (no username enumeration)
        dup = await ac.post("/auth/signup", json={
            "username": username,
            "password": "Applicant1!",
            "requested_role": "instructor",
        })
        assert dup.status_code == 409
        assert "processed" in dup.json()["detail"]

    async with _dev_client() as dev:
        pending = await dev.get("/admin/account-requests?status=pending")
        assert pending.status_code == 200
        match = [r for r in pending.json() if r["username"] == username]
        assert len(match) == 1
        assert match[0]["requested_role"] == "instructor"
        assert match[0]["status"] == "pending"


@pytest.mark.asyncio
async def test_signup_rejects_developer_role_and_weak_password():
    async with _client() as ac:
        bad_role = await ac.post("/auth/signup", json={
            "username": _unique("dev"), "password": "Applicant1!", "requested_role": "developer",
        })
        assert bad_role.status_code == 422

        weak = await ac.post("/auth/signup", json={
            "username": _unique("weak"), "password": "alllowercase", "requested_role": "shooter",
        })
        assert weak.status_code == 422


@pytest.mark.asyncio
async def test_approve_account_request_creates_loginable_user():
    username = _unique("approved")
    async with _client() as ac:
        assert (await ac.post("/auth/signup", json={
            "username": username, "password": "Applicant1!", "requested_role": "shooter",
        })).status_code == 201

    async with _dev_client() as dev:
        pending = await dev.get("/admin/account-requests?status=pending")
        request_id = next(
            r["id"] for r in pending.json() if r["username"] == username
        )
        approve = await dev.post(
            f"/admin/account-requests/{request_id}/approve",
            json={"new_password": "Approved123!"},
        )
        assert approve.status_code == 200
        body = approve.json()
        assert body["username"] == username
        assert body["is_active"] is True
        assert body["role"] == "shooter"

        # Approving again must conflict
        reapprove = await dev.post(
            f"/admin/account-requests/{request_id}/approve",
            json={"new_password": "Approved123!"},
        )
        assert reapprove.status_code == 409

        # Not pending anymore
        pending = await dev.get("/admin/account-requests?status=pending")
        assert username not in [r["username"] for r in pending.json()]

    async with _client() as ac:
        login = await _login(ac, username, "Approved123!")
        assert login.status_code == 200
        me = await ac.get("/auth/me")
        assert me.status_code == 200
        assert me.json()["username"] == username


@pytest.mark.asyncio
async def test_reject_account_request():
    username = _unique("rejected")
    async with _client() as ac:
        assert (await ac.post("/auth/signup", json={
            "username": username, "password": "Applicant1!", "requested_role": "technician",
        })).status_code == 201

    async with _dev_client() as dev:
        pending = await dev.get("/admin/account-requests?status=pending")
        request_id = next(r["id"] for r in pending.json() if r["username"] == username)
        reject = await dev.post(
            f"/admin/account-requests/{request_id}/reject",
            json={"reason": "Not authorized"},
        )
        assert reject.status_code == 200

        rejected = await dev.get("/admin/account-requests?status=rejected")
        entry = next(r for r in rejected.json() if r["username"] == username)
        assert entry["status"] == "rejected"
        assert entry["reason"] == "Not authorized"


@pytest.mark.asyncio
async def test_login_failure_wrong_password():
    async with _dev_client() as dev:
        username = await _register_shooter(dev)

    async with _client() as ac:
        res = await _login(ac, username, "WrongPass123!")
        assert res.status_code == 401
        assert "Invalid username or password" in res.json()["detail"]


@pytest.mark.asyncio
async def test_logout_invalidates_session():
    async with _dev_client() as dev:
        username = await _register_shooter(dev)

    async with _client() as ac:
        assert (await _login(ac, username, "Shooter123!")).status_code == 200
        assert (await ac.get("/auth/me")).status_code == 200

        logout = await ac.post("/auth/logout")
        assert logout.status_code == 200
        assert (await ac.get("/auth/me")).status_code == 401


@pytest.mark.asyncio
async def test_deactivated_user_cannot_login():
    async with _dev_client() as dev:
        username = await _register_shooter(dev)
        users = (await dev.get("/admin/users")).json()
        user_id = next(u["id"] for u in users if u["username"] == username)

        deact = await dev.post(f"/admin/users/{user_id}/deactivate")
        assert deact.status_code == 200
        assert deact.json()["is_active"] is False

    async with _client() as ac:
        assert (await _login(ac, username, "Shooter123!")).status_code == 401

    async with _dev_client() as dev:
        users = (await dev.get("/admin/users")).json()
        user_id = next(u["id"] for u in users if u["username"] == username)
        act = await dev.post(f"/admin/users/{user_id}/activate")
        assert act.status_code == 200
        assert act.json()["is_active"] is True

    async with _client() as ac:
        assert (await _login(ac, username, "Shooter123!")).status_code == 200


@pytest.mark.asyncio
async def test_admin_role_change_and_set_password():
    async with _dev_client() as dev:
        username = await _register_shooter(dev)
        users = (await dev.get("/admin/users")).json()
        user_id = next(u["id"] for u in users if u["username"] == username)

        patch = await dev.patch(f"/admin/users/{user_id}", json={"role": "instructor"})
        assert patch.status_code == 200
        assert patch.json()["role"] == "instructor"

        pw = await dev.post(f"/admin/users/{user_id}/password", json={"new_password": "Reset12345!"})
        assert pw.status_code == 200

    async with _client() as ac:
        assert (await _login(ac, username, "Shooter123!")).status_code == 401
        assert (await _login(ac, username, "Reset12345!")).status_code == 200


@pytest.mark.asyncio
async def test_last_active_developer_protection():
    """Deactivating the remaining active developer must be blocked with 409."""
    async with _dev_client() as dev:
        users = (await dev.get("/admin/users")).json()
        me_id = next(u["id"] for u in users if u["username"] == TEST_DEV)

        # Deactivate every other active developer so TEST_DEV is the only active one.
        for u in users:
            if u["id"] != me_id and u["role"] == "developer" and u["is_active"]:
                r = await dev.post(f"/admin/users/{u['id']}/deactivate")
                assert r.status_code == 200

        users = (await dev.get("/admin/users")).json()
        active_devs = [u for u in users if u["role"] == "developer" and u["is_active"]]
        assert len(active_devs) == 1
        assert active_devs[0]["username"] == TEST_DEV

        # Attempt to deactivate the last active developer -> blocked
        blocked = await dev.post(f"/admin/users/{me_id}/deactivate")
        assert blocked.status_code == 409
        assert "last active developer" in blocked.json()["detail"]


@pytest.mark.asyncio
async def test_admin_delete_user_and_missing_user_404():
    async with _dev_client() as dev:
        username = await _register_shooter(dev)
        users = (await dev.get("/admin/users")).json()
        user_id = next(u["id"] for u in users if u["username"] == username)

        delete = await dev.delete(f"/admin/users/{user_id}")
        assert delete.status_code == 204

        users_after = (await dev.get("/admin/users")).json()
        assert username not in [u["username"] for u in users_after]

        missing = await dev.delete(f"/admin/users/{user_id}")
        assert missing.status_code == 404


@pytest.mark.asyncio
async def test_audit_logs_recorded():
    async with _dev_client() as dev:
        await _register_shooter(dev)

        for action in ("LOGIN_SUCCESS", "USER_CREATED"):
            res = await dev.get(f"/admin/audit-logs?action={action}&limit=50")
            assert res.status_code == 200
            entries = res.json()
            assert any(e["action"] == action for e in entries)
            assert all("created_at" in e for e in entries)


@pytest.mark.asyncio
async def test_csrf_blocks_untrusted_origin():
    async with _client() as ac:
        res = await ac.post(
            "/auth/login",
            headers={"Origin": "http://evil.example.com"},
            json={"username": TEST_DEV, "password": TEST_DEV_PASS},
        )
        assert res.status_code == 403
        assert "blocked" in res.json()["detail"]


@pytest.mark.asyncio
async def test_security_headers_present():
    async with _client() as ac:
        res = await ac.get("/auth/me")
        assert res.headers.get("x-content-type-options") == "nosniff"
        assert res.headers.get("x-frame-options") == "DENY"


@pytest.mark.asyncio
async def test_cors_header_reflected_for_trusted_origin():
    async with _client() as ac:
        res = await ac.get("/auth/me", headers={"Origin": "http://localhost:3000"})
        assert res.status_code == 401
        assert res.headers.get("access-control-allow-origin") == "http://localhost:3000"
        assert res.headers.get("access-control-allow-credentials") == "true"


class TestRateLimitUnit:
    def test_sliding_window_blocks_after_threshold(self):
        limiter = SlidingWindowRateLimiter(max_attempts=2, window_seconds=60)
        key = "12.34.56.78|user"
        assert limiter.is_allowed(key) is True
        limiter.record_failure(key)
        limiter.record_failure(key)
        assert limiter.is_allowed(key) is False
        assert limiter.retry_after(key) > 0

    def test_keys_are_isolated_with_clear(self):
        limiter = SlidingWindowRateLimiter(max_attempts=1, window_seconds=60)
        limiter.record_failure("a|user")
        assert limiter.is_allowed("a|user") is False
        assert limiter.is_allowed("b|user") is True
        limiter.clear("a|user")
        assert limiter.is_allowed("a|user") is True


if __name__ == "__main__":
    pytest.main([__file__, "-v"])
