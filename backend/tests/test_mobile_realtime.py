"""Stage 6 realtime tests: authenticated WebSocket + hardened manager.

Two layers:
1. Integration tests via TestClient — handshake authentication (cookie or
   bearer), close-code semantics (4401/4404/4407), echo keepalive, and
   real event delivery to multiple clients.
2. Manager unit tests (pure asyncio, fake sockets) — concurrent broadcast,
   slow/failed client cleanup, 25-client scale, per-device revocation close.

Run: cd backend && python -m pytest tests/test_mobile_realtime.py -q
"""

import asyncio
import os
import secrets
import sys
import uuid
from datetime import datetime, timedelta

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import pytest
from fastapi import WebSocketDisconnect
from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.database import AsyncSessionLocal
from app.main import app
from app.models.models import AuthSession, MobileDevice, Session as PilssSession, User
from app.security.password import hash_password
from app.security.session import hash_token
from src.visualization.ws_manager import WebSocketManager, ws_manager

WS_DEV = "realtime_dev"
WS_DEV_PASS = "RealtimePass123!"


@pytest.fixture(scope="module", autouse=True)
def ensure_schema_and_users():
    """ASGITransport/TestClient do not run the lifespan: apply the same
    idempotent migrations the server startup performs, then seed users."""
    from app.core.database import Base, engine
    from app.core.database import ensure_auth_sessions_device_id, ensure_mobile_device_columns

    from app.models import models  # noqa: F401

    async def _migrate():
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        await ensure_auth_sessions_device_id(engine)
        await ensure_mobile_device_columns(engine)

    asyncio.run(_migrate())
    from app.cli import create_developer

    create_developer(WS_DEV, WS_DEV_PASS)


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------


def _mk_session() -> str:
    session_id = str(uuid.uuid4())

    async def _insert():
        async with AsyncSessionLocal() as db:
            db.add(PilssSession(id=session_id, name="Realtime Test Session"))
            await db.commit()

    asyncio.run(_insert())
    return session_id


def _mk_token(device_id: str | None = None, expired: bool = False, revoke_device: bool = False) -> str:
    """Creates a real AuthSession row (hashed storage) and returns the raw
    token. Optionally binds it to a (possibly revoked) device."""
    token = secrets.token_urlsafe(32)

    async def _insert():
        async with AsyncSessionLocal() as db:
            username = f"ws_user_{uuid.uuid4().hex[:8]}"
            user = User(username=username, password_hash=hash_password("IrrelevantPass123!"), role="shooter", is_active=True)
            db.add(user)
            await db.flush()
            device_row_id = None
            if device_id is not None:
                existing = (
                    await db.execute(select(MobileDevice).where(MobileDevice.device_id == device_id))
                ).scalar_one_or_none()
                if existing is None:
                    db.add(
                        MobileDevice(
                            device_id=device_id,
                            platform="android",
                            status="revoked" if revoke_device else "active",
                        )
                    )
                    await db.flush()
                if revoke_device:
                    await db.execute(
                        __import__("sqlalchemy").update(MobileDevice)
                        .where(MobileDevice.device_id == device_id)
                        .values(status="revoked", revoked_at=datetime.utcnow())
                    )
                device_row_id = device_id
            db.add(
                AuthSession(
                    user_id=user.id,
                    token_hash=hash_token(token),
                    expires_at=datetime.utcnow() - timedelta(minutes=1) if expired else datetime.utcnow() + timedelta(hours=1),
                    device_id=device_row_id,
                )
            )
            await db.commit()

    asyncio.run(_insert())
    return token


def _ws_connect_headers(token: str | None) -> dict:
    return {"Authorization": f"Bearer {token}"} if token else {}


# ---------------------------------------------------------------------------
# Handshake authentication + authorization (integration)
# ---------------------------------------------------------------------------


def test_ws_without_authentication_rejected():
    session_id = _mk_session()
    client = TestClient(app)
    with pytest.raises(WebSocketDisconnect) as exc_info:
        with client.websocket_connect(f"/ws/session/{session_id}") as ws:
            ws.receive_text()
    assert exc_info.value.code == 4401


def test_ws_invalid_token_rejected():
    session_id = _mk_session()
    client = TestClient(app)
    with pytest.raises(WebSocketDisconnect) as exc_info:
        with client.websocket_connect(
            f"/ws/session/{session_id}", headers=_ws_connect_headers("bogus-token-value-000")
        ) as ws:
            ws.receive_text()
    assert exc_info.value.code == 4401


def test_ws_expired_session_rejected():
    session_id = _mk_session()
    token = _mk_token(expired=True)
    client = TestClient(app)
    with pytest.raises(WebSocketDisconnect) as exc_info:
        with client.websocket_connect(f"/ws/session/{session_id}", headers=_ws_connect_headers(token)) as ws:
            ws.receive_text()
    assert exc_info.value.code == 4401


def test_ws_revoked_device_rejected():
    session_id = _mk_session()
    device = f"dev-{uuid.uuid4().hex[:12]}"
    token = _mk_token(device_id=device, revoke_device=True)
    client = TestClient(app)
    with pytest.raises(WebSocketDisconnect) as exc_info:
        with client.websocket_connect(f"/ws/session/{session_id}", headers=_ws_connect_headers(token)) as ws:
            ws.receive_text()
    assert exc_info.value.code == 4407


def test_ws_unknown_session_rejected():
    token = _mk_token()
    client = TestClient(app)
    with pytest.raises(WebSocketDisconnect) as exc_info:
        with client.websocket_connect(
            f"/ws/session/{uuid.uuid4()}", headers=_ws_connect_headers(token)
        ) as ws:
            ws.receive_text()
    assert exc_info.value.code == 4404


def test_ws_authenticated_connect_and_echo():
    session_id = _mk_session()
    token = _mk_token()
    client = TestClient(app)
    with client.websocket_connect(f"/ws/session/{session_id}", headers=_ws_connect_headers(token)) as ws:
        ws.send_text("ping")
        echo = ws.receive_text()
    assert echo == "heartbeat: ping"


def test_ws_event_delivery_to_multiple_clients():
    session_id = _mk_session()
    token_a = _mk_token()
    token_b = _mk_token()
    with TestClient(app) as client:
      with client.websocket_connect(f"/ws/session/{session_id}", headers=_ws_connect_headers(token_a)) as ws_a:
        with client.websocket_connect(f"/ws/session/{session_id}", headers=_ws_connect_headers(token_b)) as ws_b:
            client.portal.call(
                ws_manager.broadcast_to_session,
                session_id,
                {"event": "SHOT_DETECTED", "data": {"id": "shot-1", "score": 9}},
            )
            received_a = ws_a.receive_json()
            received_b = ws_b.receive_json()
    assert received_a["event"] == "SHOT_DETECTED"
    assert received_b["event"] == "SHOT_DETECTED"
    assert received_b["data"]["id"] == "shot-1"


# ---------------------------------------------------------------------------
# Manager behavior (pure asyncio, fake sockets)
# ---------------------------------------------------------------------------


class FakeWebSocket:
    def __init__(self, behavior: str = "ok", delay: float = 0.0):
        self.behavior = behavior
        self.delay = delay
        self.sent: list[dict] = []
        self.closed_with: int | None = None

    async def accept(self):
        return None

    async def send_json(self, payload):
        if self.behavior == "fail":
            raise ConnectionError("broken pipe")
        if self.behavior == "slow":
            await asyncio.sleep(self.delay)
        self.sent.append(payload)

    async def close(self, code: int = 1000):
        self.closed_with = code


def _manager(timeout: float = 0.05) -> WebSocketManager:
    return WebSocketManager(send_timeout_seconds=timeout)


@pytest.mark.asyncio
async def test_broadcast_reaches_all_25_clients():
    manager = _manager()
    session_id = "s-scale"
    sockets = []
    for _ in range(25):
        ws = FakeWebSocket()
        sockets.append(ws)
        await manager.connect(ws, session_id, "u", "shooter", None)

    await manager.broadcast_to_session(session_id, {"event": "SHOT_DETECTED", "data": {"n": 1}})

    for ws in sockets:
        assert ws.sent and ws.sent[0]["data"]["n"] == 1
    assert len(manager.active_connections[session_id]) == 25


@pytest.mark.asyncio
async def test_slow_client_does_not_block_others_and_is_removed():
    manager = _manager(timeout=0.05)
    session_id = "s-slow"
    healthy = [FakeWebSocket() for _ in range(3)]
    slow = FakeWebSocket(behavior="slow", delay=5.0)
    for ws in [*healthy, slow]:
        await manager.connect(ws, session_id, "u", "shooter", None)

    started = datetime.utcnow()
    await manager.broadcast_to_session(session_id, {"event": "SHOT_UPDATED", "data": {}})
    elapsed = (datetime.utcnow() - started).total_seconds()

    assert elapsed < 2.0, "broadcast must not wait for the slow client's full send"
    for ws in healthy:
        assert ws.sent, "healthy client must still receive the broadcast"
    assert slow.sent == []
    assert all(info.websocket is not slow for info in manager.active_connections[session_id])


@pytest.mark.asyncio
async def test_failed_client_is_cleaned_up():
    manager = _manager()
    session_id = "s-fail"
    broken = FakeWebSocket(behavior="fail")
    healthy = FakeWebSocket()
    await manager.connect(broken, session_id, "u", "shooter", None)
    await manager.connect(healthy, session_id, "u", "shooter", None)

    await manager.broadcast_to_session(session_id, {"event": "SHOTS_CLEARED", "data": {}})

    assert healthy.sent
    assert len(manager.active_connections[session_id]) == 1
    assert broken not in [i.websocket for i in manager.active_connections[session_id]]


@pytest.mark.asyncio
async def test_close_device_connections_is_scoped_to_device():
    manager = _manager()
    ws_victim = FakeWebSocket()
    ws_other = FakeWebSocket()
    info_victim = await manager.connect(ws_victim, "s", "u1", "victim", device_id="dev-revoked")
    info_other = await manager.connect(ws_other, "s", "u2", "other", device_id="dev-other")

    closed = await manager.close_device_connections("dev-revoked")

    assert closed == 1
    assert ws_victim.closed_with == 4407
    assert ws_other.closed_with is None
    assert ws_other in [i.websocket for i in manager.active_connections["s"]]
    assert info_victim.connection_id not in manager.connections_by_id
    assert info_other.connection_id in manager.connections_by_id


@pytest.mark.asyncio
async def test_manager_never_stores_tokens():
    manager = _manager()
    info = await manager.connect(FakeWebSocket(), "s", "u", "shooter", device_id="d")
    assert "token" not in str(info.__dict__).lower()
    assert not any("token" in k for k in vars(info).keys())
