"""Realtime connection registry (Stage 6).

Improvements over the Stage 0 manager:
- authenticated connections with metadata (user, device, session)
- CONCURRENT broadcast: one slow/stalled client can never block delivery
  to other clients (per-connection send wrapped in a timeout, delivered
  concurrently via asyncio.gather)
- dead-connection cleanup after send failures/timeouts
- device-revocation support: all of a device's connections can be closed
  by device_id (server-side enforcement within this process)
- protocol-level keepalive is handled by uvicorn (ws_ping_interval /
  ws_ping_timeout — see backend/run.py); no application-level pings.

Single-process limitation (intentional): the registry is in-memory, so the
backend must run as ONE uvicorn worker; a horizontally scaled deployment
would need a shared broker (explicitly out of scope — docs/mobile).
Bearer tokens are never stored here, only identity metadata resolved once
at handshake time.
"""

import asyncio
import logging
import uuid
from dataclasses import dataclass
from typing import Dict, List, Optional

from fastapi import WebSocket

from app.core.config import settings

logger = logging.getLogger("app.websocket")

# WebSocket close codes used by the authenticated endpoint (documented in
# docs/mobile/API_CONTRACT.md):
WS_CLOSE_UNAUTHORIZED = 4401        # missing/invalid/expired session
WS_CLOSE_FORBIDDEN = 4403           # authenticated but not permitted
WS_CLOSE_SESSION_NOT_FOUND = 4404   # unknown session id
WS_CLOSE_DEVICE_REVOKED = 4407      # device revoked server-side


@dataclass
class ConnectionInfo:
    """Server-side metadata for one realtime connection. NEVER holds the
    bearer token — identity is resolved once at handshake time."""
    websocket: WebSocket
    session_id: str
    user_id: str
    username: str
    device_id: Optional[str]
    connection_id: str


class WebSocketManager:
    def __init__(self, send_timeout_seconds: Optional[float] = None):
        self._timeout = (
            send_timeout_seconds
            if send_timeout_seconds is not None
            else settings.WS_SEND_TIMEOUT_SECONDS
        )
        # session_id -> connections (insertion-ordered, stable broadcast)
        self.active_connections: Dict[str, List[ConnectionInfo]] = {}
        # connection_id -> ConnectionInfo (revocation / dispatch lookup)
        self.connections_by_id: Dict[str, ConnectionInfo] = {}

    async def connect(
        self,
        websocket: WebSocket,
        session_id: str,
        user_id: str,
        username: str,
        device_id: Optional[str] = None,
    ) -> ConnectionInfo:
        """Accepts the handshake and registers the authenticated connection."""
        await websocket.accept()
        info = ConnectionInfo(
            websocket=websocket,
            session_id=session_id,
            user_id=user_id,
            username=username,
            device_id=device_id,
            connection_id=str(uuid.uuid4()),
        )
        self.active_connections.setdefault(session_id, []).append(info)
        self.connections_by_id[info.connection_id] = info
        logger.info(
            "WS connected session=%s user=%s connections=%s",
            session_id, username, len(self.active_connections[session_id]),
        )
        return info

    def disconnect(self, info: ConnectionInfo) -> None:
        """Removes a connection from the registry (idempotent)."""
        conns = self.active_connections.get(info.session_id)
        if conns and info in conns:
            conns.remove(info)
            if not conns:
                self.active_connections.pop(info.session_id, None)
        self.connections_by_id.pop(info.connection_id, None)

    def find_by_websocket(self, websocket: WebSocket) -> Optional[ConnectionInfo]:
        for info in self.connections_by_id.values():
            if info.websocket is websocket:
                return info
        return None

    async def broadcast_to_session(self, session_id: str, message: dict) -> None:
        """Delivers a message to every connection subscribed to the session.

        Delivery is CONCURRENT with a per-connection timeout: a stalled
        client times out, is removed, and healthy clients are unaffected.
        """
        from fastapi.encoders import jsonable_encoder

        conns = list(self.active_connections.get(session_id, []))
        if not conns:
            return
        payload = jsonable_encoder(message)

        async def _send(info: ConnectionInfo) -> None:
            await asyncio.wait_for(
                info.websocket.send_json(payload), timeout=self._timeout
            )

        results = await asyncio.gather(
            *(_send(info) for info in conns), return_exceptions=True
        )
        for info, result in zip(conns, results):
            if isinstance(result, Exception):
                logger.warning(
                    "WS send failed (%s: %s); removing connection session=%s user=%s",
                    type(result).__name__, result, session_id, info.username,
                )
                self.disconnect(info)

    async def close_device_connections(
        self, device_id: str, code: int = WS_CLOSE_DEVICE_REVOKED
    ) -> int:
        """Closes every connection belonging to a revoked device (server-side
        enforcement within this process) and removes them from the registry."""
        victims = [
            info for info in list(self.connections_by_id.values())
            if info.device_id == device_id
        ]
        for info in victims:
            self.disconnect(info)
            try:
                await info.websocket.close(code=code)
            except Exception as e:
                logger.warning("WS close failed for revoked device: %s", e)
        if victims:
            logger.info("WS closed %d connection(s) of revoked device", len(victims))
        return len(victims)


ws_manager = WebSocketManager()
