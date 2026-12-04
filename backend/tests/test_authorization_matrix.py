"""Stage 4-T authorization matrix: endpoint-specific least-privilege contract.

One compact, end-to-end battery over representative routes of every domain
(sessions, shots, targets, units, camera, configuration, pipeline, mobile,
auth) covering the Stage 4-T verification categories:

1. no credentials                  -> 401
2. invalid / expired / revoked     -> 401
3. insufficient role               -> 403
4. sufficient role                 -> expected success
5. resource-level authorization    -> unknown resources answer 404 only
                                      after authentication
6. rejected mutations              -> zero state change
7. public endpoints                -> reachable exactly as documented
8. Android manual login            -> works (no pairing, no device row)
9. logout                          -> revokes the presented session only
10. static/dynamic route variants  -> both sides of each pair protected
11. WebSocket                      -> denied before any session data
    (full realtime coverage lives in test_mobile_realtime.py)
12. CSRF/CORS                      -> untrusted-origin writes are still
    blocked on newly protected routes (Stage 4-S regression preserved)

The route-level policy table itself is pinned in
test_authorization_coverage.py; this file proves the runtime behavior.

Run: cd backend && python -m pytest tests/test_authorization_matrix.py -q
"""

import asyncio
import io
import os
import sys
import uuid
from contextlib import asynccontextmanager
from datetime import datetime, timedelta

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest
from fastapi import WebSocketDisconnect
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select

from app.core.database import AsyncSessionLocal, Base, engine
from app.main import app
from app.models.models import (
    AuthSession,
    MobileDevice,
    Session as PilssSession,
    User,
)
from app.security.password import hash_password
from app.security.session import hash_token

BACKEND_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

SHOOTER = "s4t_mx_shooter"
SHOOTER_PASS = "S4tMxShooter123!"
INSTRUCTOR = "s4t_mx_instructor"
INSTRUCTOR_PASS = "S4tMxInstr123!"
TECH = "s4t_mx_tech"
TECH_PASS = "S4tMxTech123!"

EVIL_ORIGIN = "http://evil.example.com"
LAN_ORIGIN = "http://192.168.1.50:3000"


@pytest.fixture(scope="module", autouse=True)
def ensure_schema_and_users():
    async def _setup():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        async with AsyncSessionLocal() as db:
            for username, password, role in (
                (SHOOTER, SHOOTER_PASS, "shooter"),
                (INSTRUCTOR, INSTRUCTOR_PASS, "instructor"),
                (TECH, TECH_PASS, "technician"),
            ):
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

            # Ensure Alpha-1 exists and is assigned to INSTRUCTOR for matrix tests
            from app.models.models import Unit, Instructor, UnitInstructor
            unit_obj = await db.get(Unit, "Alpha-1")
            if not unit_obj:
                db.add(Unit(unit_number="Alpha-1", display_name="Alpha-1", is_display_only=False))
            await db.flush()
            u_inst = (await db.execute(select(User).where(User.username == INSTRUCTOR))).scalar_one_or_none()
            if u_inst:
                inst_prof = (await db.execute(select(Instructor).where(Instructor.user_id == u_inst.id))).scalar_one_or_none()
                if not inst_prof:
                    inst_prof = Instructor(user_id=u_inst.id, name="Matrix Instructor", rank="Captain", badge_number="MX-INST")
                    db.add(inst_prof)
                    await db.flush()
                assign = (await db.execute(select(UnitInstructor).where(UnitInstructor.unit_number == "Alpha-1", UnitInstructor.instructor_id == inst_prof.id))).scalar_one_or_none()
                if not assign:
                    db.add(UnitInstructor(unit_number="Alpha-1", instructor_id=inst_prof.id, role="primary"))
            await db.commit()

    asyncio.run(_setup())


@asynccontextmanager
async def _client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


async def _login(ac: AsyncClient, username: str, password: str):
    return await ac.post("/auth/login", json={"username": username, "password": password})


async def _manual_login(ac: AsyncClient, username: str, password: str):
    return await ac.post(
        "/api/v1/mobile/auth/manual-login",
        json={
            "username": username,
            "password": password,
            "platform": "android",
            "app_version": "1.0.0-stage12",
        },
    )


async def _session_count() -> int:
    async with AsyncSessionLocal() as db:
        return (
            await db.execute(select(func.count()).select_from(PilssSession))
        ).scalar_one()


async def _device_count() -> int:
    async with AsyncSessionLocal() as db:
        return (
            await db.execute(select(func.count()).select_from(MobileDevice))
        ).scalar_one()


def _target_files() -> set:
    targets_dir = os.path.join(BACKEND_ROOT, "configs", "targets")
    if not os.path.isdir(targets_dir):
        return set()
    return {f for f in os.listdir(targets_dir) if f.endswith(".json")}


# --- 1. missing credentials -------------------------------------------------

PROTECTED_SAMPLE = [
    ("GET", "/api/v1/sessions"),
    ("GET", "/api/v1/sessions/active"),
    ("GET", "/api/v1/sessions/active/all"),
    ("POST", "/api/v1/sessions"),
    ("POST", "/api/v1/sessions/setup"),
    ("POST", "/api/v1/sessions/import-csv"),
    ("GET", "/api/v1/shots/review"),
    ("POST", "/api/v1/shots/detect"),
    ("GET", "/api/v1/targets"),
    ("POST", "/api/v1/targets"),
    ("GET", "/api/v1/units"),
    ("GET", "/api/v1/units/shooters"),
    ("POST", "/api/v1/units/seed"),
    ("POST", "/api/v1/units/upload-csv"),
    ("GET", "/api/v1/camera/ping"),
    ("GET", "/api/v1/camera/mappings"),
    ("POST", "/api/v1/camera/mappings"),
    ("GET", "/api/v1/config/ai-verifier"),
    ("GET", "/pipeline/config"),
    ("GET", "/api/v1/pipeline/config"),
    ("GET", "/api/units/shooters"),
    ("PATCH", "/api/units/shooters/status"),
    ("POST", "/api/sessions"),
    ("POST", "/api/sessions/import-csv"),
    ("GET", "/api/shooters/4471/profile"),
    ("GET", "/api/sessions/00000000-0000-0000-0000-000000000000/export-csv"),
]


@pytest.mark.asyncio
@pytest.mark.parametrize("method,path", PROTECTED_SAMPLE)
async def test_missing_credentials_gets_401(method: str, path: str):
    async with _client() as ac:
        res = await ac.request(method, path)
    assert res.status_code == 401, f"{method} {path} -> {res.status_code} {res.text[:120]}"


# --- 2. invalid / expired / revoked credentials -----------------------------


@pytest.mark.asyncio
async def test_invalid_and_expired_tokens_get_401():
    async with _client() as ac:
        bad = await ac.get(
            "/api/v1/sessions", headers={"Authorization": "Bearer not-a-real-token"}
        )
        assert bad.status_code == 401
        malformed = await ac.get(
            "/api/v1/sessions", headers={"Authorization": "Basic dXNlcjpwdw=="}
        )
        assert malformed.status_code == 401

        token = (await _manual_login(ac, INSTRUCTOR, INSTRUCTOR_PASS)).json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}
        assert (await ac.get("/api/v1/sessions?limit=5", headers=headers)).status_code == 200

        async with AsyncSessionLocal() as db:
            row = (
                await db.execute(
                    select(AuthSession).where(AuthSession.token_hash == hash_token(token))
                )
            ).scalar_one()
            row.expires_at = datetime.utcnow() - timedelta(minutes=1)
            await db.commit()

        expired = await ac.get("/api/v1/sessions?limit=5", headers=headers)
        assert expired.status_code == 401
        async with AsyncSessionLocal() as db:
            gone = (
                await db.execute(
                    select(AuthSession).where(AuthSession.token_hash == hash_token(token))
                )
            ).scalar_one_or_none()
        assert gone is None  # expired row cleaned up, never left usable


# --- 3. + 6. insufficient role, rejected mutations change nothing -----------


@pytest.mark.asyncio
async def test_insufficient_roles_get_403_and_do_not_mutate_state():
    sessions_before = await _session_count()
    targets_before = _target_files()
    missing = str(uuid.uuid4())

    async with _client() as sclient, _client() as iclient, _client() as tclient:
        assert (await _login(sclient, SHOOTER, SHOOTER_PASS)).status_code == 200
        assert (await _login(iclient, INSTRUCTOR, INSTRUCTOR_PASS)).status_code == 200
        assert (await _login(tclient, TECH, TECH_PASS)).status_code == 200

        # shooter: session lifecycle and setup are operator-only
        for method, path in [
            ("POST", "/api/v1/sessions"),
            ("POST", "/api/v1/sessions/setup"),
            ("POST", f"/api/v1/sessions/{missing}/baseline"),
            ("POST", f"/api/v1/sessions/{missing}/detect"),
            ("POST", f"/api/v1/sessions/{missing}/close"),
            ("DELETE", f"/api/v1/sessions/{missing}"),
            ("POST", f"/api/v1/sessions/{missing}/lane-assignments"),
            ("POST", "/api/v1/sessions/import-csv"),
        ]:
            r = await sclient.request(method, path)
            assert r.status_code == 403, f"shooter {method} {path} -> {r.status_code}"

        # shooter: technician surfaces stay closed
        for method, path in [
            ("POST", "/api/v1/targets"),
            ("DELETE", f"/api/v1/targets/s4t-no-such-target"),
            ("POST", "/api/v1/units/upload-csv"),
            ("POST", "/api/v1/units/seed"),
            ("POST", "/api/v1/camera/mappings"),
            ("POST", "/api/v1/camera/test-connection"),
            ("DELETE", f"/api/v1/shots/{missing}"),
            ("DELETE", f"/api/v1/sessions/{missing}/shots"),
            ("GET", "/api/v1/pipeline/config"),
        ]:
            r = await sclient.request(method, path)
            assert r.status_code == 403, f"shooter {method} {path} -> {r.status_code}"

        # shooter: the instructor review transition stays closed
        r = await sclient.patch(f"/api/v1/shots/{missing}", json={"is_valid": True})
        assert r.status_code == 403

        # instructor: technician-owned creation stays closed
        r = await iclient.post("/api/v1/targets")
        assert r.status_code == 403

        # technician: instructor-owned review transition stays closed
        r = await tclient.patch(f"/api/v1/shots/{missing}", json={"is_valid": True})
        assert r.status_code == 403

    assert await _session_count() == sessions_before  # nothing was created
    assert _target_files() == targets_before  # no target file appeared


# --- 4. sufficient role reaches the expected success ------------------------


@pytest.mark.asyncio
async def test_sufficient_roles_reach_expected_success():
    async with _client() as ac:
        assert (await _login(ac, INSTRUCTOR, INSTRUCTOR_PASS)).status_code == 200

        created = await ac.post(
            "/api/v1/sessions",
            json={
                "name": "s4t-matrix-session",
                "target_type": "figure_eleven",
                "unit_number": "Alpha-1",
            },
        )
        assert created.status_code == 200, created.text
        session_id = created.json()["id"]
        try:
            files = {"file": ("baseline.jpg", io.BytesIO(b"fake baseline"), "image/jpeg")}
            baseline = await ac.post(f"/api/v1/sessions/{session_id}/baseline", files=files)
            assert baseline.status_code == 200, baseline.text

            capture = {"file": ("capture.jpg", io.BytesIO(b"fake capture"), "image/jpeg")}
            detect = await ac.post(
                "/api/v1/shots/detect",
                data={"session_id": session_id, "lane": 1, "shooter_id": "S4T-MX"},
                files=capture,
            )
            assert detect.status_code == 200, detect.text
            shot_id = detect.json()["id"]

            # instructor-owned review transition
            patched = await ac.patch(f"/api/v1/shots/{shot_id}", json={"is_valid": False})
            assert patched.status_code == 200, patched.text

            # operator-owned session close
            closed = await ac.post(f"/api/v1/sessions/{session_id}/close")
            assert closed.status_code == 200, closed.text
        finally:
            # operator-owned delete (cleanup)
            deleted = await ac.delete(f"/api/v1/sessions/{session_id}")
            assert deleted.status_code == 200, deleted.text

    async with _client() as tclient:
        assert (await _login(tclient, TECH, TECH_PASS)).status_code == 200
        # technician-owned target lifecycle (filesystem-backed, fully cleaned)
        name = f"s4t matrix temp target {uuid.uuid4().hex[:8]}"
        created_target = await tclient.post("/api/v1/targets", json={"name": name})
        assert created_target.status_code == 200, created_target.text
        target_id = created_target.json()["id"]
        deleted_target = await tclient.delete(f"/api/v1/targets/{target_id}")
        assert deleted_target.status_code == 200, deleted_target.text

    async with _client() as sclient:
        assert (await _login(sclient, SHOOTER, SHOOTER_PASS)).status_code == 200
        # shared reads and camera diagnostics remain open to every role
        assert (await sclient.get("/api/v1/sessions?limit=5")).status_code == 200
        assert (await sclient.get("/api/v1/sessions/active/all")).status_code == 200
        ping = await sclient.get("/api/v1/camera/ping")
        assert ping.status_code == 200
        assert ping.json()["online"] is False  # no camera in the test process


# --- 5. resource-level authorization ----------------------------------------


@pytest.mark.asyncio
async def test_unknown_resources_answer_after_authentication_only():
    unknown = str(uuid.uuid4())
    async with _client() as ac:
        assert (await ac.get(f"/api/v1/sessions/{unknown}")).status_code == 401
        assert (
            await ac.patch(f"/api/v1/shots/{unknown}", json={"is_valid": True})
        ).status_code == 401

        assert (await _login(ac, INSTRUCTOR, INSTRUCTOR_PASS)).status_code == 200
        assert (await ac.get(f"/api/v1/sessions/{unknown}")).status_code == 404
        assert (
            await ac.patch(f"/api/v1/shots/{unknown}", json={"is_valid": True})
        ).status_code == 404
        assert (await ac.delete(f"/api/v1/sessions/{unknown}")).status_code == 404
        assert (await ac.get(f"/api/v1/sessions/{unknown}/shots")).status_code == 200


# --- 7. + 8. public endpoints and the manual-login contract ------------------


@pytest.mark.asyncio
async def test_public_endpoints_and_manual_login_contract():
    devices_before = await _device_count()
    async with _client() as ac:
        health = await ac.get("/api/v1/mobile/health")
        assert health.status_code == 200
        assert health.json()["status"] == "online"

        wrong = await ac.post(
            "/auth/login", json={"username": "s4t-nobody", "password": "wrong"}
        )
        assert wrong.status_code == 401  # reachable: credentials were checked
        wrong_manual = await _manual_login(ac, SHOOTER, "definitely-wrong")
        assert wrong_manual.status_code == 401

        manual = await _manual_login(ac, SHOOTER, SHOOTER_PASS)
        assert manual.status_code == 200, manual.text
        body = manual.json()
        assert body["authenticated"] is True
        token = body["access_token"]
        assert len(token) >= 32

        me = await ac.get("/auth/me", headers={"Authorization": f"Bearer {token}"})
        assert me.status_code == 200
        assert me.json()["username"] == SHOOTER
        protected = await ac.get(
            "/api/v1/sessions?limit=5", headers={"Authorization": f"Bearer {token}"}
        )
        assert protected.status_code == 200

    assert await _device_count() == devices_before  # manual login creates no device row


# --- 9. logout revokes the presented session --------------------------------


@pytest.mark.asyncio
async def test_logout_revokes_the_presented_session():
    async with _client() as ac:
        manual = await _manual_login(ac, TECH, TECH_PASS)
        assert manual.status_code == 200
        headers = {"Authorization": f"Bearer {manual.json()['access_token']}"}
        assert (await ac.get("/api/v1/sessions?limit=5", headers=headers)).status_code == 200
        out = await ac.post("/api/v1/mobile/auth/logout", headers=headers)
        assert out.status_code == 200
        assert (await ac.get("/api/v1/sessions?limit=5", headers=headers)).status_code == 401

    async with _client() as ac:
        assert (await _login(ac, INSTRUCTOR, INSTRUCTOR_PASS)).status_code == 200
        assert (await ac.get("/api/v1/sessions?limit=5")).status_code == 200
        assert (await ac.post("/auth/logout")).status_code == 200
        assert (await ac.get("/api/v1/sessions?limit=5")).status_code == 401


# --- 10. static/dynamic and legacy/v1 route variants ------------------------


@pytest.mark.asyncio
async def test_static_dynamic_and_alias_variants_are_all_protected():
    unknown = str(uuid.uuid4())
    async with _client() as ac:
        for method, path in [
            ("GET", f"/api/v1/sessions/{unknown}"),
            ("GET", "/api/v1/sessions/active"),
            ("GET", "/api/v1/sessions/active/all"),
            ("POST", f"/api/v1/sessions/{unknown}/close"),
            ("POST", f"/api/v1/sessions/{unknown}/detect"),
            ("DELETE", f"/api/v1/sessions/{unknown}/shots"),
            ("POST", "/api/sessions"),
            ("POST", "/api/v1/sessions/setup"),
            ("POST", "/api/sessions/import-csv"),
            ("PATCH", "/api/units/shooters/status"),
            ("PATCH", f"/api/units/A-1/shooters/S-1/status"),
            ("GET", "/api/units/personnel"),
            ("GET", "/api/sessions/00000000-0000-0000-0000-000000000000/export-telemetry"),
        ]:
            res = await ac.request(method, path)
            assert res.status_code == 401, f"{method} {path} -> {res.status_code}"


# --- 11. WebSocket denies before any session data ---------------------------


def test_websocket_denied_before_session_data():
    """An unauthenticated upgrade is closed with 4401 before the handler may
    look at — let alone send — any session payload. Full handshake matrix
    (invalid/expired/revoked/unpaired) lives in test_mobile_realtime.py."""
    client = TestClient(app)
    with pytest.raises(WebSocketDisconnect) as exc_info:
        with client.websocket_connect(f"/ws/session/{uuid.uuid4()}") as ws:
            ws.receive_text()
    assert exc_info.value.code == 4401


# --- 12. CSRF/CORS regression on newly protected routes ---------------------


@pytest.mark.asyncio
async def test_csrf_still_blocks_untrusted_origin_on_protected_routes():
    async with _client() as ac:
        assert (await _login(ac, INSTRUCTOR, INSTRUCTOR_PASS)).status_code == 200

        blocked = await ac.post(
            "/api/v1/sessions",
            headers={"Origin": EVIL_ORIGIN},
            json={"name": "s4t-csrf-evil"},
        )
        assert blocked.status_code == 403
        assert "blocked" in blocked.json()["detail"]

        allowed = await ac.post(
            "/api/v1/sessions",
            headers={"Origin": LAN_ORIGIN},
            json={
                "name": "s4t-matrix-csrf-ok",
                "target_type": "figure_eleven",
                "unit_number": "Alpha-1",
            },
        )
        assert allowed.status_code == 200, allowed.text

        deleted = await ac.delete(f"/api/v1/sessions/{allowed.json()['id']}")
        assert deleted.status_code == 200
