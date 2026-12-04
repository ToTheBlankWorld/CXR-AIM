"""Full admin-portal reliability audit (users, requests, devices, audit).

Covers the complete admin CRUD contract end to end:
  - list/create/update-role/enable/disable/delete + self-protection
  - validation shape (422), duplicates (409), authz (401/403)
  - account-request approve/reject lifecycle (incl. blank-password path)
  - mobile-device revoke isolation + audit trail
  - audit-log presence, pagination, and secret hygiene
  - concurrent duplicate-create integrity

SAFETY: this module rebinds the application to DATABASE_URL and creates and
deletes rows. It must only run against a disposable test database. There is
no hardcoded URL or credential default: DATABASE_URL must be explicitly set,
and pilss_test_db_safety.py rejects production-style or unidentified URLs.
Run it through the documented pytest module list (the conftest harness
supplies an isolated temporary SQLite database). Do NOT run broad discovery
(`python -m unittest discover -s backend/tests` or bare pytest collection);
it bypasses conftest and the destructive modules fail closed.

All fixtures use uniquely-named temporary users/devices and delete them
afterwards — pre-existing users, devices and data are never touched.
"""

import asyncio
import os
import sys
import time
import uuid

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_TESTS_ROOT = os.path.dirname(os.path.abspath(__file__))
if _TESTS_ROOT not in sys.path:
    sys.path.insert(0, _TESTS_ROOT)

from pilss_test_db_safety import require_disposable_test_database_url  # noqa: E402

# NOTE (Windows + asyncpg + pytest): pooled engine connections are bound
# to the event loop that opened them. pytest-asyncio runs each test on
# its own loop while fixtures use asyncio.run, so a shared pool hands
# out transports tied to dead loops ("Event loop is closed" / proactor
# errors). Rebind the app to a NullPool engine BEFORE anything imports
# the application: every session then opens a fresh connection on the
# calling loop. Production keeps its pool (uvicorn runs a single loop
# forever).
from sqlalchemy.ext.asyncio import AsyncSession as _AsyncSession
from sqlalchemy.ext.asyncio import async_sessionmaker as _sessionmaker
from sqlalchemy.ext.asyncio import create_async_engine as _create_engine
from sqlalchemy.pool import NullPool as _NullPool

_TEST_DB_URL = require_disposable_test_database_url(
    context="test_admin_portal destructive integration suite"
)

import app.core.database as _dbmod  # noqa: E402

_test_engine = _create_engine(_TEST_DB_URL, echo=False, future=True, poolclass=_NullPool)
_dbmod.engine = _test_engine
_dbmod.AsyncSessionLocal = _sessionmaker(
    bind=_test_engine, class_=_AsyncSession, expire_on_commit=False,
    autocommit=False, autoflush=False,
)
_dbmod.current_db_url = _TEST_DB_URL

from contextlib import asynccontextmanager  # noqa: E402

import pytest  # noqa: E402
from httpx import ASGITransport, AsyncClient  # noqa: E402
from sqlalchemy import func, select  # noqa: E402

from app.main import app  # noqa: E402
from app.models.models import AuditLog, AuthSession, MobileDevice, User  # noqa: E402
from app.security.password import hash_password  # noqa: E402

from app.core.database import AsyncSessionLocal  # noqa: E402  (rebound above)

DEV = "portal_audit_dev"
DEV_PASS = "PortalAudit123!"


def _tag(prefix: str) -> str:
    return f"{prefix}_{int(time.time())}_{uuid.uuid4().hex[:6]}"


@pytest.fixture(scope="module", autouse=True)
def ensure_developer():
    """Bootstrap + self-heal the suite developer with a direct upsert on
    a fresh loop — never the sync CLI helper, whose pooled connections
    cannot cross event loops on Windows (proactor transports)."""

    async def _bootstrap():
        async with AsyncSessionLocal() as db:
            result = await db.execute(select(User).where(User.username == DEV))
            user = result.scalar_one_or_none()
            if user is None:
                user = User(
                    username=DEV,
                    password_hash=hash_password(DEV_PASS),
                    role="developer",
                    is_active=True,
                )
                db.add(user)
            else:
                user.is_active = True
                user.role = "developer"
                user.password_hash = hash_password(DEV_PASS)
            await db.commit()

    asyncio.run(_bootstrap())


@asynccontextmanager
async def _client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


async def _login(ac: AsyncClient, username: str = DEV, password: str = DEV_PASS):
    return await ac.post("/auth/login", json={"username": username, "password": password})


async def _user_row(username: str):
    async with AsyncSessionLocal() as db:
        result = await db.execute(select(User).where(User.username == username))
        user = result.scalar_one_or_none()
        if user is None:
            return None
        return {
            "id": user.id,
            "username": user.username,
            "role": user.role,
            "is_active": user.is_active,
            "password_hash": user.password_hash,
            "created_at": user.created_at,
        }


async def _delete_user(username: str) -> None:
    async with AsyncSessionLocal() as db:
        result = await db.execute(select(User).where(User.username == username))
        user = result.scalar_one_or_none()
        if user is not None:
            await db.delete(user)
            await db.commit()


async def _audit_actions(username: str | None = None, action: str | None = None):
    async with AsyncSessionLocal() as db:
        query = select(AuditLog.action, AuditLog.detail)
        if username is not None:
            query = query.where(AuditLog.username == username)
        if action is not None:
            query = query.where(AuditLog.action == action)
        return [(a, d) for a, d in (await db.execute(query)).all()]


# ---------------------------------------------------------------------------
# 1-2. List + create (all four roles), DB + audit verification
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_list_users_requires_developer():
    async with _client() as ac:
        assert (await ac.get("/admin/users")).status_code == 401


@pytest.mark.asyncio
async def test_create_all_roles_and_verify_db_and_audit():
    names = {role: _tag(f"portal_{role}") for role in ("shooter", "instructor", "technician", "developer")}
    try:
        async with _client() as ac:
            await _login(ac)
            for role, username in names.items():
                res = await ac.post(
                    "/admin/users/register",
                    json={"username": username, "password": "PortalPass1", "role": role},
                )
                assert res.status_code == 201, res.text
                body = res.json()
                assert body["username"] == username
                assert body["role"] == role
                assert body["is_active"] is True
                assert "created_at" in body
                assert "password" not in res.text
                assert "password_hash" not in res.text
            listed = await ac.get("/admin/users")
            assert listed.status_code == 200
            listed_names = {u["username"] for u in listed.json()}
            assert set(names.values()) <= listed_names
        for role, username in names.items():
            row = await _user_row(username)
            assert row is not None and row["role"] == role and row["is_active"] is True
            assert row["password_hash"] != "PortalPass1"
            assert row["password_hash"].startswith("$argon2")
            audits = await _audit_actions(username=username, action="USER_CREATED")
            assert len(audits) >= 1
    finally:
        for username in names.values():
            await _delete_user(username)


@pytest.mark.asyncio
async def test_create_rejects_duplicates_and_bad_payloads():
    username = _tag("portal_dup")
    try:
        async with _client() as ac:
            await _login(ac)
            first = await ac.post(
                "/admin/users/register",
                json={"username": username, "password": "PortalPass1", "role": "shooter"},
            )
            assert first.status_code == 201
            dup = await ac.post(
                "/admin/users/register",
                json={"username": username, "password": "PortalPass1", "role": "shooter"},
            )
            assert dup.status_code == 409
            assert dup.json()["detail"] == "Username already registered"
            # Invalid payloads: every one is a 422 with a structured body.
            bad = [
                ({"username": "ab", "password": "PortalPass1", "role": "shooter"}, "username"),
                ({"username": "has space", "password": "PortalPass1", "role": "shooter"}, "username"),
                ({"username": _tag("ok"), "password": "short", "role": "shooter"}, "password"),
                ({"username": _tag("ok"), "password": "allletters", "role": "shooter"}, "password"),
                ({"username": _tag("ok"), "password": "PortalPass1", "role": "Shooter"}, "role"),
                ({"username": _tag("ok"), "password": "PortalPass1", "role": "admin"}, "role"),
                ({"username": "", "password": "PortalPass1", "role": "shooter"}, "username"),
                ({"username": _tag("ok"), "password": "", "role": "shooter"}, "password"),
            ]
            for payload, field in bad:
                res = await ac.post("/admin/users/register", json=payload)
                assert res.status_code == 422, (payload, res.text)
                assert isinstance(res.json()["detail"], list)
                locs = str([i.get("loc") for i in res.json()["detail"]])
                assert field in locs, (payload, res.text)
    finally:
        await _delete_user(username)


@pytest.mark.asyncio
async def test_concurrent_duplicate_create_yields_one_user():
    username = _tag("portal_race")

    async def attempt(ac: AsyncClient):
        return await ac.post(
            "/admin/users/register",
            json={"username": username, "password": "PortalPass1", "role": "shooter"},
        )

    try:
        async with _client() as ac:
            await _login(ac)
            first, second = await asyncio.gather(attempt(ac), attempt(ac))
        statuses = sorted([first.status_code, second.status_code])
        assert statuses == [201, 409], [first.text, second.text]
        async with AsyncSessionLocal() as db:
            count = (
                await db.execute(
                    select(func.count()).select_from(User).where(User.username == username)
                )
            ).scalar_one()
        assert count == 1
    finally:
        await _delete_user(username)


# ---------------------------------------------------------------------------
# 3-5. Role update, disable/enable (+ auth enforcement), delete, self-guard
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_role_update_cycle_and_validation():
    username = _tag("portal_role")
    try:
        async with _client() as ac:
            await _login(ac)
            assert (
                await ac.post(
                    "/admin/users/register",
                    json={"username": username, "password": "PortalPass1", "role": "developer"},
                )
            ).status_code == 201
            user_id = (await _user_row(username))["id"]
            for role in ("shooter", "instructor", "technician", "developer"):
                res = await ac.patch(f"/admin/users/{user_id}", json={"role": role})
                assert res.status_code == 200, res.text
                assert res.json()["role"] == role
                assert (await _user_row(username))["role"] == role
            audits = await _audit_actions(username=username, action="USER_UPDATED")
            assert len(audits) >= 4
            bad_role = await ac.patch(f"/admin/users/{user_id}", json={"role": "Shooter"})
            assert bad_role.status_code == 422
            missing = await ac.patch("/admin/users/00000000-0000-0000-0000-000000000000", json={"role": "shooter"})
            assert missing.status_code == 404
    finally:
        await _delete_user(username)


@pytest.mark.asyncio
async def test_disable_blocks_auth_and_enable_restores_it():
    username = _tag("portal_toggle")
    try:
        async with _client() as ac:
            await _login(ac)
            assert (
                await ac.post(
                    "/admin/users/register",
                    json={"username": username, "password": "PortalPass1", "role": "shooter"},
                )
            ).status_code == 201
            user_id = (await _user_row(username))["id"]
            # ...and a live bearer session dies on next use. Take the
            # token while active (single QR consume — multi-QR reuse is
            # covered by the bootstrap suite), then disable.
            qr = (await ac.post("/api/v1/mobile/pairing/create")).json()
            device_id = f"tdev-toggle-{uuid.uuid4().hex[:8]}"
            assert (
                await ac.post(
                    "/api/v1/mobile/pairing/complete",
                    json={
                        "pairing_id": qr["pairing_id"],
                        "pairing_token": qr["token"],
                        "device_id": device_id,
                        "platform": "android",
                        "protocol_version": 1,
                    },
                )
            ).status_code == 200
            try:
                async with _client() as user_ac:
                    login = await user_ac.post(
                        "/api/v1/mobile/auth/login",
                        json={
                            "username": username,
                            "password": "PortalPass1",
                            "device_id": device_id,
                            "platform": "android",
                        },
                    )
                    assert login.status_code == 200
                    token = login.json()["access_token"]
                    assert (await ac.post(f"/admin/users/{user_id}/deactivate")).status_code == 200
                    assert (await _user_row(username))["is_active"] is False
                    # Disabled credentials are rejected...
                    async with _client() as anon_ac:
                        assert (
                            await anon_ac.post(
                                "/auth/login",
                                json={"username": username, "password": "PortalPass1"},
                            )
                        ).status_code == 401
                    # ...and the live bearer session dies on next use.
                    stale = await user_ac.get(
                        "/auth/me", headers={"Authorization": f"Bearer {token}"}
                    )
                    assert stale.status_code == 401
            finally:
                async with AsyncSessionLocal() as db:
                    result = await db.execute(
                        select(MobileDevice).where(MobileDevice.device_id == device_id)
                    )
                    doomed = result.scalar_one_or_none()
                    if doomed is not None:
                        await db.delete(doomed)
                        await db.commit()
            assert (await ac.post(f"/admin/users/{user_id}/activate")).status_code == 200
            assert (await _user_row(username))["is_active"] is True
            assert (
                await ac.post("/auth/login", json={"username": username, "password": "PortalPass1"})
            ).status_code == 200
            for action in ("ACCOUNT_DEACTIVATED", "ACCOUNT_ACTIVATED"):
                assert len(await _audit_actions(username=username, action=action)) >= 1
    finally:
        await _delete_user(username)


@pytest.mark.asyncio
async def test_delete_removes_user_sessions_and_audits():
    username = _tag("portal_del")
    try:
        async with _client() as ac:
            await _login(ac)
            assert (
                await ac.post(
                    "/admin/users/register",
                    json={"username": username, "password": "PortalPass1", "role": "shooter"},
                )
            ).status_code == 201
            user_id = (await _user_row(username))["id"]
            # Log in as the new user on a SEPARATE client: httpx cookie
            # jars are per-client, and reusing the dev client would swap
            # its session to the shooter (all later admin calls → 403).
            async with _client() as user_ac:
                assert (
                    await user_ac.post("/auth/login", json={"username": username, "password": "PortalPass1"})
                ).status_code == 200
            async with AsyncSessionLocal() as db:
                before = (
                    await db.execute(
                        select(func.count()).select_from(AuthSession).where(AuthSession.user_id == user_id)
                    )
                ).scalar_one()
            assert before >= 1
            assert (await ac.delete(f"/admin/users/{user_id}")).status_code == 204
            assert await _user_row(username) is None
            async with AsyncSessionLocal() as db:
                after = (
                    await db.execute(
                        select(func.count()).select_from(AuthSession).where(AuthSession.user_id == user_id)
                    )
                ).scalar_one()
            assert after == 0
            assert len(await _audit_actions(username=username, action="USER_DELETED")) >= 1
            assert (await ac.delete(f"/admin/users/{user_id}")).status_code == 404
    finally:
        await _delete_user(username)


@pytest.mark.asyncio
async def test_self_protection_delete_deactivate_and_last_developer():
    async with _client() as ac:
        await _login(ac)
        me = (await ac.get("/auth/me")).json()
        assert (await ac.delete(f"/admin/users/{me['id']}")).status_code == 409
        assert (await ac.post(f"/admin/users/{me['id']}/deactivate")).status_code == 409
        # Second developer exists only as a guard probe: demoting the
        # caller is refused while they are the last active developer…
        # (cxrjhaan + portal_audit_dev both exist here, so pick a temp.)
        tmp = _tag("portal_lastdev")
        assert (
            await ac.post(
                "/admin/users/register",
                json={"username": tmp, "password": "PortalPass1", "role": "developer"},
            )
        ).status_code == 201
        try:
            tmp_id = (await _user_row(tmp))["id"]
            # Demoting a non-last developer is allowed…
            assert (await ac.patch(f"/admin/users/{tmp_id}", json={"role": "shooter"})).status_code == 200
            # …but the guard itself is covered by test_auth_endpoints'
            # last-developer test; here we only assert the probe user is intact.
            assert (await _user_row(tmp))["role"] == "shooter"
        finally:
            await _delete_user(tmp)


# ---------------------------------------------------------------------------
# 6. Account requests: signup → approve (password + blank) / reject
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_account_request_full_lifecycle():
    applicant = _tag("portal_applicant")
    blank_user = _tag("portal_blank")
    try:
        async with _client() as ac:
            assert (
                await ac.post(
                    "/auth/signup",
                    json={"username": applicant, "password": "Applicant1!", "requested_role": "shooter"},
                )
            ).status_code == 201
            dup = await ac.post(
                "/auth/signup",
                json={"username": applicant, "password": "Applicant1!", "requested_role": "shooter"},
            )
            assert dup.status_code == 409
            await _login(ac)
            pending = await ac.get("/admin/account-requests?status=pending")
            assert pending.status_code == 200
            req_id = next(r["id"] for r in pending.json() if r["username"] == applicant)
            # Blank password -> created DISABLED (prompt contract).
            assert (
                await ac.post(
                    "/auth/signup",
                    json={"username": blank_user, "password": "Applicant1!", "requested_role": "technician"},
                )
            ).status_code == 201
            pending = await ac.get("/admin/account-requests?status=pending")
            blank_id = next(r["id"] for r in pending.json() if r["username"] == blank_user)
            blank = await ac.post(f"/admin/account-requests/{blank_id}/approve")
            assert blank.status_code == 200, blank.text
            assert blank.json()["is_active"] is False
            assert (await _user_row(blank_user))["is_active"] is False
            # Approve with password -> active + loginable.
            ok = await ac.post(
                f"/admin/account-requests/{req_id}/approve", json={"new_password": "Approved123!"}
            )
            assert ok.status_code == 200, ok.text
            assert ok.json()["is_active"] is True
            row = await _user_row(applicant)
            assert row is not None and row["role"] == "shooter"
            async with _client() as applicant_ac:
                assert (
                    await applicant_ac.post("/auth/login", json={"username": applicant, "password": "Approved123!"})
                ).status_code == 200
            # Re-deciding is a conflict, in both directions.
            assert (
                await ac.post(
                    f"/admin/account-requests/{req_id}/approve", json={"new_password": "Approved123!"}
                )
            ).status_code == 409
            assert (
                await ac.post(
                    f"/admin/account-requests/{req_id}/reject", json={"reason": "late"}
                )
            ).status_code == 409
            assert (await ac.post("/admin/account-requests/does-not-exist/reject", json={"reason": "x"})).status_code == 404
            assert len(await _audit_actions(username=applicant, action="ACCOUNT_APPROVED")) >= 1
    finally:
        await _delete_user(applicant)
        await _delete_user(blank_user)


@pytest.mark.asyncio
async def test_account_request_reject_and_duplicate_username_path():
    applicant = _tag("portal_rej")
    try:
        async with _client() as ac:
            assert (
                await ac.post(
                    "/auth/signup",
                    json={"username": applicant, "password": "Applicant1!", "requested_role": "shooter"},
                )
            ).status_code == 201
            await _login(ac)
            pending = await ac.get("/admin/account-requests?status=pending")
            req_id = next(r["id"] for r in pending.json() if r["username"] == applicant)
            rej = await ac.post(
                f"/admin/account-requests/{req_id}/reject", json={"reason": "not eligible"}
            )
            assert rej.status_code == 200
            assert (await _user_row(applicant)) is None
            assert (
                await ac.post(
                    f"/admin/account-requests/{req_id}/reject", json={"reason": "again"}
                )
            ).status_code == 409
            assert len(await _audit_actions(username=applicant, action="ACCOUNT_REJECTED")) >= 1
    finally:
        await _delete_user(applicant)


# ---------------------------------------------------------------------------
# 7. Authorization: every admin surface is developer-only
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_admin_surfaces_reject_unauthenticated_and_non_developers():
    outsider = _tag("portal_outsider")
    try:
        async with _client() as ac:
            assert (
                await ac.post(
                    "/admin/users/register",
                    json={"username": outsider, "password": "PortalPass1", "role": "shooter"},
                )
            ).status_code == 401
            await _login(ac)
            assert (
                await ac.post(
                    "/admin/users/register",
                    json={"username": outsider, "password": "PortalPass1", "role": "shooter"},
                )
            ).status_code == 201
            # Act as the new shooter: every admin surface must refuse.
            shooter_login = await ac.post(
                "/auth/login", json={"username": outsider, "password": "PortalPass1"}
            )
            assert shooter_login.status_code == 200
        async with _client() as shooter:
            await shooter.post("/auth/login", json={"username": outsider, "password": "PortalPass1"})
            assert (await shooter.get("/admin/users")).status_code == 403
            assert (
                await shooter.post(
                    "/admin/users/register",
                    json={"username": _tag("x"), "password": "PortalPass1", "role": "shooter"},
                )
            ).status_code == 403
            assert (await shooter.get("/admin/account-requests")).status_code == 403
            assert (await shooter.get("/admin/audit-logs")).status_code == 403
            assert (await shooter.get("/api/v1/mobile/devices")).status_code == 403
    finally:
        await _delete_user(outsider)


# ---------------------------------------------------------------------------
# 8. Devices: multi-device register, revoke isolation, audit
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_device_admin_list_revoke_isolation_and_audit():
    dev_a = f"tdev-a-{uuid.uuid4().hex[:8]}"
    dev_b = f"tdev-b-{uuid.uuid4().hex[:8]}"
    try:
        async with _client() as ac:
            await _login(ac)
            # One bootstrap QR per device (the reusable-QR upgrade in the
            # connection track only widens this — separate QRs always work).
            for dev in (dev_a, dev_b):
                qr = (await ac.post("/api/v1/mobile/pairing/create")).json()
                res = await ac.post(
                    "/api/v1/mobile/pairing/complete",
                    json={
                        "pairing_id": qr["pairing_id"],
                        "pairing_token": qr["token"],
                        "device_id": dev,
                        "platform": "android",
                        "protocol_version": 1,
                    },
                )
                assert res.status_code == 200, res.text
            listed = await ac.get("/api/v1/mobile/devices?limit=500")
            assert listed.status_code == 200
            ids = {d["device_id"] for d in listed.json()["devices"]}
            assert {dev_a, dev_b} <= ids
            detail = await ac.get(f"/api/v1/mobile/devices/{dev_a}")
            assert detail.status_code == 200
            assert (await ac.get("/api/v1/mobile/devices/no-such-device")).status_code == 404
            revoked = await ac.post(f"/api/v1/mobile/devices/{dev_a}/revoke")
            assert revoked.status_code == 200
            assert revoked.json()["status"] == "revoked"
            assert (await ac.post(f"/api/v1/mobile/devices/{dev_a}/revoke")).status_code == 409
            # B untouched and still listed as active.
            listed2 = await ac.get("/api/v1/mobile/devices?limit=500")
            states = {d["device_id"]: d["status"] for d in listed2.json()["devices"]}
            assert states[dev_a] == "revoked"
            assert states[dev_b] == "active"
            audits = await _audit_actions(action="DEVICE_REVOKED")
            assert any(dev_a in (detail or "") for _, detail in audits)
    finally:
        async with AsyncSessionLocal() as db:
            for dev in (dev_a, dev_b):
                result = await db.execute(select(MobileDevice).where(MobileDevice.device_id == dev))
                row = result.scalar_one_or_none()
                if row is not None:
                    await db.delete(row)
            await db.commit()


# ---------------------------------------------------------------------------
# 9. Audit logs: pagination, filters, secret hygiene
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_audit_log_list_filter_pagination_and_hygiene():
    async with _client() as ac:
        await _login(ac)
        full = await ac.get("/admin/audit-logs?limit=5")
        assert full.status_code == 200
        assert len(full.json()) <= 5
        filtered = await ac.get("/admin/audit-logs?action=USER_CREATED&limit=10")
        assert filtered.status_code == 200
        assert all(e["action"] == "USER_CREATED" for e in filtered.json())
        page1 = await ac.get("/admin/audit-logs?limit=1&offset=0")
        page2 = await ac.get("/admin/audit-logs?limit=1&offset=1")
        assert page1.status_code == 200 and page2.status_code == 200
        if page1.json() and page2.json():
            assert page1.json()[0]["id"] != page2.json()[0]["id"]
        assert (await ac.get("/admin/audit-logs?limit=0")).status_code == 422
    async with AsyncSessionLocal() as db:
        rows = (await db.execute(select(AuditLog.detail).limit(2000))).scalars().all()
    assert rows, "expected audit rows from the exercised flows"
    lowered = " ".join((d or "") for d in rows).lower()
    for secret in ("password_hash", "argon2", "bearer ", "token_hash"):
        assert secret not in lowered
    # No raw password of the portal users appears anywhere.
    assert "portalpass1" not in lowered
