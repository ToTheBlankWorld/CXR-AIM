import ipaddress
from datetime import datetime, timezone
from typing import AsyncGenerator

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import database
from app.core.config import settings
from app.core.roles import DEVELOPER_ROLE, INSTRUCTOR_ROLE, TECHNICIAN_ROLE
from app.models.models import AuthSession, User
from app.security.session import SESSION_COOKIE_NAME, hash_token


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with database.AsyncSessionLocal() as session:
        yield session


def _normalise_ip(value: str) -> str | None:
    """Return a canonical IP string, or None when the value is malformed."""
    token = (value or "").strip()
    if not token or token.lower() == "unknown":
        return None
    # A bracketed IPv6 address may carry a port (e.g. "[::1]:4567").
    if token.startswith("["):
        end = token.find("]")
        if end != -1:
            token = token[1:end]
    try:
        return str(ipaddress.ip_address(token))
    except ValueError:
        return None


def _is_trusted_proxy(host: str) -> bool:
    candidate = _normalise_ip(host)
    if candidate is None:
        return False
    try:
        address = ipaddress.ip_address(candidate)
    except ValueError:
        return False
    for entry in settings.TRUSTED_PROXY_IPS or []:
        try:
            network = ipaddress.ip_network(entry.strip(), strict=False)
        except (ValueError, AttributeError):
            # Invalid entries are ignored (fail closed); startup warns.
            continue
        if address in network:
            return True
    return False


def get_client_ip(request: Request) -> str:
    """Resolve the client IP for audit and rate-limit keys.

    Direct-client default: return the immediate peer and IGNORE forwarding
    headers. ``X-Forwarded-For`` is consulted only when the immediate peer
    matches ``TRUSTED_PROXY_IPS``. The chain is walked right-to-left so a
    client cannot prepend a fake address; the first non-trusted hop is the
    client address reported by the nearest trusted proxy.

    The standard ``Forwarded`` header (RFC 7239) is intentionally not
    consumed: the deployment contract, tests and audit evidence are defined
    around ``X-Forwarded-For``. A proxy that only emits ``Forwarded`` will
    be audited by its own peer address (safe, less specific).
    """
    client = request.client
    peer = client.host if client and client.host else "unknown"
    forwarded = request.headers.get("x-forwarded-for")
    if not forwarded or not _is_trusted_proxy(peer):
        return peer

    parts = [part.strip() for part in forwarded.split(",")]
    if not parts or len(parts) > 32:
        return peer
    chain = [_normalise_ip(part) for part in parts]
    if any(ip is None for ip in chain):
        # A malformed chain is not partially trusted.
        return peer
    for candidate in reversed(chain):
        if not _is_trusted_proxy(candidate):
            return candidate
    return chain[0] or peer


def _extract_bearer_token(request: Request) -> str | None:
    """Returns the bearer token, or None when no Authorization header is
    present. A MALFORMED header raises (it is never silently accepted)."""
    header = request.headers.get("authorization")
    if header is None:
        return None
    parts = header.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid Authorization header",
        )
    return parts[1].strip()


async def _resolve_auth_session(
    db: AsyncSession, token: str
) -> AuthSession:
    result = await db.execute(
        select(AuthSession).where(AuthSession.token_hash == hash_token(token))
    )
    auth_session = result.scalar_one_or_none()

    if auth_session is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")

    now = datetime.utcnow()
    if auth_session.expires_at.replace(tzinfo=None) < now:
        # Capture plain values BEFORE delete/commit — the ORM object must
        # not be touched afterwards (rollback/expiry safety).
        device_id = auth_session.device_id
        await db.delete(auth_session)
        await db.commit()
        if device_id is not None:
            from app.security.audit import write_audit

            await write_audit(
                db, "MOBILE_SESSION_EXPIRED", username=None,
                detail=f"device_id={device_id}",
            )
            await db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired")

    return auth_session


async def get_current_user(request: Request, db: AsyncSession = Depends(get_db)) -> User:
    """Resolves the authenticated user from the authoritative AuthSession.

    Token priority (deterministic, documented in docs/mobile/API_CONTRACT.md):
      1. the existing `pilss_session` HttpOnly cookie (web, unchanged)
      2. `Authorization: Bearer <opaque-token>` (mobile)
    Both resolve to the SAME auth_sessions row / user model. A malformed
    Authorization header is rejected, never silently accepted.
    """
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if token is None:
        token = _extract_bearer_token(request)
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Not authenticated")

    auth_session = await _resolve_auth_session(db, token)

    user = await db.get(User, auth_session.user_id)
    if user is None or not user.is_active:
        await db.delete(auth_session)
        await db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account disabled")

    # Device revocation is enforced HERE (authoritative, per request): a
    # session bound to a revoked MobileDevice is terminated immediately.
    # 403 (device revoked) is deliberately distinct from 401 (session
    # expired/unknown) so clients can tell the situations apart.
    if auth_session.device_id is not None:
        from sqlalchemy import select as _select

        from app.models.models import MobileDevice

        device_result = await db.execute(
            _select(MobileDevice.status).where(
                MobileDevice.device_id == auth_session.device_id
            )
        )
        device_status = device_result.scalar_one_or_none()
        if device_status is None or device_status == "revoked":
            await db.delete(auth_session)
            await db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Device revoked",
            )

    auth_session.last_used_at = datetime.utcnow()
    user.last_active_at = datetime.now(timezone.utc).replace(tzinfo=None)
    await db.commit()
    return user


def require_developer(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != DEVELOPER_ROLE:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Developer role required")
    return current_user


def require_technician(current_user: User = Depends(get_current_user)) -> User:
    """Technician-or-developer gate for workstation configuration writes
    (Stage 4-R, finding F2 — the AI-verifier toggle): the technician
    workspace owns these controls (ROLE-CAPABILITY-MATRIX.md) and
    developers may act in any workspace. Stage 4-T extended this gate to
    the technician-owned domain surface (targets, unit CSV/seed, camera
    mapping writes, shot-cleanup) and to the pipeline router; read-only
    diagnostics that used to be open now require a valid session
    (`get_current_user`) — STAGE-4T-AUTHORIZATION-HARDENING-REPORT.md."""
    if current_user.role not in (TECHNICIAN_ROLE, DEVELOPER_ROLE):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Technician role required")
    return current_user


def require_instructor(current_user: User = Depends(get_current_user)) -> User:
    """Instructor-or-developer gate for instructor-owned review operations
    (Stage 4-T): persisting a shot's review transition
    (`PATCH /api/v1/shots/{shot_id}` — the review queue's approve/exclude
    contract, ROLE-CAPABILITY-MATRIX.md section 2) is an instructor action;
    the shooter workspace renders the control disabled and no technician
    surface calls it. Developers may act in any workspace."""
    if current_user.role not in (INSTRUCTOR_ROLE, DEVELOPER_ROLE):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Instructor role required")
    return current_user


def require_session_operator(current_user: User = Depends(get_current_user)) -> User:
    """Instructor/technician/developer gate for session-lifecycle and
    session-setup mutations (Stage 4-T): create / setup / start / close /
    delete, lane assignments, baseline and detection uploads, unit
    shooter-status changes and session CSV import are workstation-operator
    actions in the UI (ROLE-CAPABILITY-MATRIX.md sections 2-3 — the
    shooter workspace never starts, closes or configures a session).
    Developers may act in any workspace."""
    if current_user.role not in (INSTRUCTOR_ROLE, TECHNICIAN_ROLE, DEVELOPER_ROLE):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Session operator role required")
    return current_user


# --- WebSocket authentication (Stage 6) ---

class WsAuthError(Exception):
    """Handshake failure carrying the WebSocket close code to deliver."""

    def __init__(self, close_code: int, reason: str):
        self.close_code = close_code
        self.reason = reason
        super().__init__(reason)


async def resolve_ws_identity(websocket, db: AsyncSession) -> tuple[User, AuthSession]:
    """Authenticates a WebSocket handshake using the SAME session model as
    REST (priority: `pilss_session` cookie — the browser frontend — then
    `Authorization: Bearer`). Raises WsAuthError with the documented close
    code on any failure (4401 auth, 4407 device revoked). Authorization for
    the specific session is checked by the endpoint afterwards."""
    token = websocket.cookies.get(SESSION_COOKIE_NAME)
    if token is None:
        header = websocket.headers.get("authorization")
        if header is None:
            raise WsAuthError(4401, "Not authenticated")
        parts = header.split(" ", 1)
        if len(parts) != 2 or parts[0].lower() != "bearer" or not parts[1].strip():
            raise WsAuthError(4401, "Invalid Authorization header")
        token = parts[1].strip()

    result = await db.execute(
        select(AuthSession).where(AuthSession.token_hash == hash_token(token))
    )
    auth_session = result.scalar_one_or_none()
    if auth_session is None:
        raise WsAuthError(4401, "Not authenticated")

    now = datetime.utcnow()
    if auth_session.expires_at.replace(tzinfo=None) < now:
        device_id = auth_session.device_id
        await db.delete(auth_session)
        await db.commit()
        if device_id is not None:
            from app.security.audit import write_audit

            await write_audit(db, "MOBILE_SESSION_EXPIRED", username=None, detail=f"device_id={device_id}")
            await db.commit()
        raise WsAuthError(4401, "Session expired")

    user = await db.get(User, auth_session.user_id)
    if user is None or not user.is_active:
        await db.delete(auth_session)
        await db.commit()
        raise WsAuthError(4401, "Account disabled")

    # Device revocation is enforced on the handshake as well: a session
    # bound to a revoked device can never establish a realtime connection.
    if auth_session.device_id is not None:
        from app.models.models import MobileDevice

        device_status = (
            await db.execute(
                select(MobileDevice.status).where(MobileDevice.device_id == auth_session.device_id)
            )
        ).scalar_one_or_none()
        if device_status is None or device_status == "revoked":
            await db.delete(auth_session)
            await db.commit()
            raise WsAuthError(4407, "Device revoked")

    return user, auth_session


# --- Unit Scoping & Instructor Authorization ---

async def get_authorized_unit_numbers(user: User, db: AsyncSession) -> set[str] | None:
    """Return the set of unit_number strings the user is authorized to access.

    * developer and technician: None (unrestricted access to all units)
    * instructor: set of unit_numbers where instructor is assigned (via unit_instructors or lead_instructor_id)
    * shooter: set containing the shooter's assigned unit_number, or empty set
    """
    if not isinstance(user, User):
        return None

    if user.role in (DEVELOPER_ROLE, TECHNICIAN_ROLE):
        return None

    if user.role == INSTRUCTOR_ROLE:
        from app.models.models import Instructor, Unit, UnitInstructor

        instructor = (
            await db.execute(select(Instructor).where(Instructor.user_id == user.id))
        ).scalar_one_or_none()
        if instructor is None:
            return set()

        assigned_query = await db.execute(
            select(UnitInstructor.unit_number).where(UnitInstructor.instructor_id == instructor.id)
        )
        assigned_units = {r[0] for r in assigned_query.all()}

        lead_query = await db.execute(
            select(Unit.unit_number).where(Unit.lead_instructor_id == instructor.id)
        )
        lead_units = {r[0] for r in lead_query.all()}
        return assigned_units | lead_units

    if user.role == "shooter":
        from app.models.models import Shooter

        shooter = (
            await db.execute(select(Shooter).where(Shooter.user_id == user.id))
        ).scalar_one_or_none()
        if shooter is not None and shooter.unit_number:
            return {shooter.unit_number}
        return set()

    return set()


async def check_unit_access(user: User, unit_number: str, db: AsyncSession) -> bool:
    """Validate that the user is authorized for the given unit_number.

    Raises HTTP 403 Forbidden if the user is scoped and does not have access.
    """
    if not isinstance(user, User):
        return True
    authorized = await get_authorized_unit_numbers(user, db)
    if authorized is None:
        return True
    if unit_number not in authorized:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"You are not assigned to unit '{unit_number}'",
        )
    return True

