"""Mobile QR pairing (Stage 3).

Flow:
  1. POST /mobile/pairing/create   (authenticated web session — the laptop)
     -> short-lived pairing session; the raw token is returned ONCE here so
        the web App Configuration page can render the QR.
  2. POST /mobile/pairing/complete (unauthenticated by design — the phone)
     -> the pairing token IS the bootstrap authorization. Validates id,
        token hash, expiry, one-time status and protocol version atomically,
        then creates/updates the MobileDevice. No credentials are issued.

Security invariants enforced here:
  - tokens are cryptographically random (secrets.token_urlsafe)
  - only the SHA-256 hash of a token is persisted
  - raw tokens are never logged and never appear in audit entries
  - consumption is a single atomic UPDATE ... WHERE status='pending'
    (concurrent completers: exactly one wins)
  - failure responses are generic; specific reasons go to audit only
"""

import asyncio
import hashlib
import json
import secrets
import socket
from datetime import datetime, timedelta
from typing import Optional

from pydantic import BaseModel, Field

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.models import AuthSession, MobileDevice, MobilePairingSession, User
from app.schemas.schemas import (
    MobileDeviceDetailResponse,
    MobileDeviceListResponse,
    MobileDeviceResponse,
    MobileHeartbeatRequest,
    MobileHeartbeatResponse,
    MobileLoginRequest,
    MobileLoginResponse,
    MobilePairingCompleteRequest,
    MobilePairingCompleteResponse,
    MobilePairingCreateResponse,
    UserResponse,
)
from app.security.audit import write_audit
from app.security.dependencies import (
    get_client_ip,
    get_current_user,
    get_db,
    require_developer,
    _extract_bearer_token,
)
from app.security.password import verify_password
from app.security.ratelimit import (
    SlidingWindowRateLimiter,
    login_key,
    login_limiter,
    rate_limited as login_rate_limited,
)
from app.security.session import generate_session_token, hash_token, session_expiry

router = APIRouter(prefix=f"{settings.API_V1_STR}/mobile", tags=["mobile"])

MOBILE_PAIRING_PROTOCOL_VERSION = 1
QR_PAYLOAD_TYPE = "TARIS_PAIRING"
LEGACY_QR_PAYLOAD_TYPE = "PILSS_PAIRING"

_pairing_limiter = SlidingWindowRateLimiter(
    max_attempts=settings.MOBILE_PAIRING_RATE_LIMIT_MAX_ATTEMPTS,
    window_seconds=settings.MOBILE_PAIRING_RATE_LIMIT_WINDOW_SECONDS,
)

# Serializes the consume-critical section within this process (the backend
# runs as a single uvicorn worker — see docs/mobile/AUDIT.md §6). The
# database-level status='pending' CAS below remains the authoritative
# one-time guard.
_consume_lock = asyncio.Lock()


async def _device_limit_reached(db: AsyncSession) -> bool:
    """True when a configured active-device limit (MOBILE_MAX_ACTIVE_DEVICES,
    0 = unlimited) is reached. Only ACTIVE devices count — revoked devices
    never consume capacity."""
    limit = settings.MOBILE_MAX_ACTIVE_DEVICES
    if limit <= 0:
        return False
    from sqlalchemy import func

    active = await db.execute(
        select(func.count()).select_from(MobileDevice).where(MobileDevice.status == "active")
    )
    return active.scalar_one() >= limit


def _is_testing() -> bool:
    import sys

    return "pytest" in sys.modules or any("pytest" in x.lower() for x in sys.argv)


def _rate_limited() -> bool:
    return settings.MOBILE_PAIRING_RATE_LIMIT_ENABLED and not _is_testing()


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _detect_lan_host() -> str:
    """Best-effort deterministic LAN address for the QR payload.

    Mirrors start_platform.py's discovery (UDP connect trick), restricted to
    private ranges, preferring 192.168.x then 10.x then 172.16-31.x. Never
    advertises loopback — if only loopback exists the caller gets an error.
    """
    candidates: list[str] = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(("10.255.255.255", 1))  # no packet is sent; routing table only
            candidates.append(s.getsockname()[0])
        finally:
            s.close()
    except OSError:
        pass

    def _rank(ip: str) -> int:
        if ip.startswith("192.168."):
            return 0
        if ip.startswith("10."):
            return 1
        if ip.startswith("172."):
            second = int(ip.split(".")[1])
            if 16 <= second <= 31:
                return 2
        return 99

    private = sorted((ip for ip in candidates if _rank(ip) < 99), key=_rank)
    if private:
        return private[0]

    # Explicitly configured concrete host (e.g. BACKEND_HOST=192.168.1.105).
    if settings.BACKEND_HOST not in ("", "0.0.0.0", "::") and not settings.BACKEND_HOST.startswith("127."):
        return settings.BACKEND_HOST

    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="No LAN address available for pairing. Connect the workstation to the range network.",
    )


@router.post("/pairing/create", response_model=MobilePairingCreateResponse)
async def create_pairing_session(
    request: Request,
    current_user=Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Creates a one-time pairing session. Authenticated (existing web
    session) so random LAN clients cannot spawn pairing QRs."""
    host = _detect_lan_host()
    port = settings.BACKEND_PORT

    token = secrets.token_urlsafe(32)
    pairing_id = secrets.token_urlsafe(16)
    ttl_minutes = max(1, settings.MOBILE_PAIRING_TTL_MINUTES)
    expires_at = datetime.utcnow() + timedelta(minutes=ttl_minutes)

    session = MobilePairingSession(
        pairing_id=pairing_id,
        token_hash=_hash_token(token),
        expires_at=expires_at,
        status="pending",
    )
    db.add(session)
    await write_audit(
        db, "PAIRING_CREATED", username=current_user.username,
        detail=f"pairing_id={pairing_id}, ttl_minutes={ttl_minutes}",
        ip_address=get_client_ip(request), user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    payload = {
        "type": QR_PAYLOAD_TYPE,
        "protocol_version": MOBILE_PAIRING_PROTOCOL_VERSION,
        "host": host,
        "port": port,
        "pairing_id": pairing_id,
        "pairing_token": token,
        "expires_at": expires_at.replace(microsecond=0).isoformat() + "Z",
    }
    return MobilePairingCreateResponse(
        pairing_id=pairing_id,
        host=host,
        port=port,
        token=token,
        expires_at=payload["expires_at"],
        expires_in=ttl_minutes * 60,
        protocol_version=MOBILE_PAIRING_PROTOCOL_VERSION,
        qr_payload=json.dumps(payload, separators=(",", ":")),
    )


@router.post("/pairing/complete", response_model=MobilePairingCompleteResponse)
async def complete_pairing(
    payload: MobilePairingCompleteRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """Consumes a pairing session and registers the device.

    Intentionally unauthenticated: the short-lived one-time pairing token
    is the bootstrap authorization. Rate limited per client IP to blunt
    token guessing. No authentication credentials are issued here (Stage 4).
    """
    ip = get_client_ip(request)
    if _rate_limited() and not _pairing_limiter.is_allowed(f"pairing|{ip}"):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many pairing attempts. Try again later.",
        )

    if payload.protocol_version != MOBILE_PAIRING_PROTOCOL_VERSION:
        await _fail(db, None, None, payload, ip, "unsupported_protocol_version")
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported pairing protocol version.",
        )

    result = await db.execute(
        select(MobilePairingSession).where(
            MobilePairingSession.pairing_id == payload.pairing_id
        )
    )
    session = result.scalar_one_or_none()

    now = datetime.utcnow()
    if session is None:
        await _fail(db, None, None, payload, ip, "invalid_pairing")
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pairing rejected.")
    # Capture plain values up front: after a rollback the ORM object must
    # not be touched (expired attributes would attempt sync IO).
    session_id = session.id
    session_status = session.status

    if session_status == "revoked":
        await _fail(db, session_id, "failed", payload, ip, "revoked_pairing")
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pairing rejected.")
    if session.token_hash != _hash_token(payload.pairing_token):
        await _fail(db, session_id, "failed", payload, ip, "invalid_pairing")
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pairing rejected.")
    if session_status != "pending":
        await _fail(db, session_id, None, payload, ip, f"session_{session_status}")
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pairing rejected.")
    if session.expires_at.replace(tzinfo=None) <= now:
        await _fail(db, session_id, "expired", payload, ip, "expired_pairing")
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pairing rejected.")

    # Refuse known-revoked devices before consuming the session. Policy
    # (Stage 5): a revoked device_id can NEVER re-pair — the installation
    # must produce a fresh identity and an operator must issue a new QR.
    device_result = await db.execute(
        select(MobileDevice).where(MobileDevice.device_id == payload.device_id)
    )
    existing_device = device_result.scalar_one_or_none()
    if existing_device is not None and existing_device.status == "revoked":
        await _fail(db, session_id, "failed", payload, ip, "device_revoked")
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pairing rejected.")
    if existing_device is None and await _device_limit_reached(db):
        await _fail(db, session_id, "failed", payload, ip, "device_limit_reached")
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Device limit reached. Contact the workstation administrator.",
        )

    async with _consume_lock:
        # ATOMIC one-time consumption: the status='pending' guard makes the
        # UPDATE a compare-and-set; concurrent completers cannot both win.
        consume = await db.execute(
            update(MobilePairingSession)
            .where(
                MobilePairingSession.id == session_id,
                MobilePairingSession.status == "pending",
            )
            .values(
                status="used",
                consumed_at=now,
                consumed_by_device_id=payload.device_id,
            )
        )
        if consume.rowcount != 1:
            await db.rollback()
            await _fail(db, session_id, None, payload, ip, "concurrent_consumption")
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Pairing rejected.")

        if existing_device is None:
            db.add(
                MobileDevice(
                    device_id=payload.device_id,
                    platform=payload.platform,
                    app_version=payload.app_version,
                    status="active",
                    paired_at=now,
                    last_seen_at=now,
                    last_ip=ip,
                )
            )
        else:
            existing_device.platform = payload.platform
            existing_device.app_version = payload.app_version
            existing_device.paired_at = now
            existing_device.last_seen_at = now
            existing_device.last_ip = ip

        await write_audit(
            db, "DEVICE_PAIRED", username=None,
            detail=f"device_id={payload.device_id}, platform={payload.platform}, pairing_id={payload.pairing_id}",
            ip_address=ip, user_agent=request.headers.get("user-agent"),
        )
        await db.commit()

    return MobilePairingCompleteResponse(
        status="paired",
        device_id=payload.device_id,
        server={"host": _qr_host_fallback(), "port": settings.BACKEND_PORT},
        protocol_version=MOBILE_PAIRING_PROTOCOL_VERSION,
    )


def _qr_host_fallback() -> str:
    try:
        return _detect_lan_host()
    except HTTPException:
        return settings.BACKEND_HOST


# ---------------------------------------------------------------------------
# Mobile authentication (Stage 4)
#
# PAIRING != AUTHENTICATION. The device must already be paired (Stage 3);
# credentials are verified through the ONE authoritative path
# (app.security.password.verify_password) and sessions live in the SAME
# auth_sessions table used by the web — only associated with the paired
# device via AuthSession.device_id. The opaque token is returned in the
# response body for the mobile client (the web keeps cookie-only responses
# untouched) and only its SHA-256 hash is stored server-side.
# ---------------------------------------------------------------------------


@router.post("/auth/login", response_model=MobileLoginResponse)
async def mobile_login(
    payload: MobileLoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Login for an already-paired device. Shares the web login's rate
    limiter (5 failures / 60 s per IP+username — never weakened for
    mobile) and its password verification. Credentials are checked BEFORE
    the device requirement so unauthenticated clients cannot probe device
    pairing state."""
    username = payload.username.strip()
    ip = get_client_ip(request)
    key = login_key(ip, username)

    if login_rate_limited() and not login_limiter.is_allowed(key):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many login attempts. Try again later.",
            headers={"Retry-After": str(login_limiter.retry_after(key))},
        )

    result = await db.execute(select(User).where(User.username == username))
    user = result.scalar_one_or_none()
    password_ok = bool(user) and user.is_active and verify_password(payload.password, user.password_hash)

    if not password_ok:
        if login_rate_limited():
            login_limiter.record_failure(key)
        await write_audit(
            db, "MOBILE_LOGIN_FAILED", username=username,
            detail=f"device_id={payload.device_id}, reason=invalid_credentials",
            ip_address=ip, user_agent=request.headers.get("user-agent"),
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
        )

    if login_rate_limited():
        login_limiter.clear(key)

    # Credentials valid: the device MUST be a paired, active MobileDevice.
    device_result = await db.execute(
        select(MobileDevice).where(MobileDevice.device_id == payload.device_id)
    )
    device = device_result.scalar_one_or_none()
    if device is None or device.status != "active":
        await write_audit(
            db, "MOBILE_LOGIN_FAILED", username=username,
            detail=f"device_id={payload.device_id}, reason=device_not_paired",
            ip_address=ip, user_agent=request.headers.get("user-agent"),
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Device is not paired with this workstation.",
        )

    token = generate_session_token()
    expires_at = session_expiry()
    db.add(
        AuthSession(
            user_id=user.id,
            token_hash=hash_token(token),
            expires_at=expires_at,
            user_agent=request.headers.get("user-agent"),
            ip_address=ip,
            device_id=payload.device_id,
        )
    )
    user.last_active_at = datetime.utcnow()
    await write_audit(
        db, "MOBILE_LOGIN_SUCCESS", username=username,
        detail=f"device_id={payload.device_id}, role={user.role}",
        ip_address=ip, user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    return MobileLoginResponse(
        authenticated=True,
        access_token=token,
        token_type="Bearer",
        expires_at=expires_at.replace(microsecond=0).isoformat() + "Z",
        user=UserResponse.model_validate(user),
    )


class MobileManualLoginRequest(BaseModel):
    """Body of `POST /api/v1/mobile/auth/manual-login` (Stage 4-R).

    Device-unbound by design: credentials only, no `device_id`. The exact
    client contract is documented in
    `docs/frontend-modernization/STAGE-4P-HANDOFF.md` §4.1 and mirrors
    `Mobile-App/.../data/dto/AuthDtos.kt::MobileManualLoginRequest`.
    Defined here (not in `app/schemas/schemas.py`) because that module is a
    protected detection/scoring data contract — see PROTECTED-CORE.md §1.2.
    """

    username: str = Field(min_length=1, max_length=128)
    password: str = Field(min_length=1, max_length=128)
    platform: str = Field(default="android", max_length=32)
    app_version: Optional[str] = Field(default=None, max_length=32)


@router.post("/auth/manual-login", response_model=MobileLoginResponse)
async def mobile_manual_login(
    payload: MobileManualLoginRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Manual (unpaired) login — the device-unbound counterpart of
    `/auth/login`, required by the Android client's manual workstation flow
    (STAGE-4P-HANDOFF §4.1). Strength is identical to the paired flow:
    Argon2 verification, the shared web rate limiter, SHA-256-only token
    storage, 24 h TTL, audit. It deliberately does NOT require or create a
    MobileDevice row — pairing and authentication stay separate."""
    username = payload.username.strip()
    ip = get_client_ip(request)
    key = login_key(ip, username)

    if login_rate_limited() and not login_limiter.is_allowed(key):
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many login attempts. Try again later.",
            headers={"Retry-After": str(login_limiter.retry_after(key))},
        )

    result = await db.execute(select(User).where(User.username == username))
    user = result.scalar_one_or_none()
    password_ok = bool(user) and user.is_active and verify_password(payload.password, user.password_hash)

    if not password_ok:
        if login_rate_limited():
            login_limiter.record_failure(key)
        await write_audit(
            db, "MOBILE_MANUAL_LOGIN_FAILED", username=username,
            detail=f"platform={payload.platform}, reason=invalid_credentials",
            ip_address=ip, user_agent=request.headers.get("user-agent"),
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password",
        )

    if login_rate_limited():
        login_limiter.clear(key)

    token = generate_session_token()
    expires_at = session_expiry()
    db.add(
        AuthSession(
            user_id=user.id,
            token_hash=hash_token(token),
            expires_at=expires_at,
            user_agent=request.headers.get("user-agent"),
            ip_address=ip,
            device_id=None,  # device-unbound: manual login never binds a device
        )
    )
    user.last_active_at = datetime.utcnow()
    await write_audit(
        db, "MOBILE_MANUAL_LOGIN_SUCCESS", username=username,
        detail=f"platform={payload.platform}, app_version={payload.app_version}, role={user.role}",
        ip_address=ip, user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    return MobileLoginResponse(
        authenticated=True,
        access_token=token,
        token_type="Bearer",
        expires_at=expires_at.replace(microsecond=0).isoformat() + "Z",
        user=UserResponse.model_validate(user),
    )


@router.post("/auth/logout")
async def mobile_logout(
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Revokes the caller's bearer session. The device stays paired."""
    token = _extract_bearer_token(request)
    device_id = None
    if token is not None:
        result = await db.execute(
            select(AuthSession).where(AuthSession.token_hash == hash_token(token))
        )
        auth_session = result.scalar_one_or_none()
        if auth_session is not None:
            device_id = auth_session.device_id
            await db.delete(auth_session)

    await write_audit(
        db, "MOBILE_LOGOUT", username=current_user.username,
        detail=f"device_id={device_id}" if device_id else None,
        ip_address=get_client_ip(request), user_agent=request.headers.get("user-agent"),
    )
    await db.commit()
    return {"detail": "Logged out"}


async def _fail(
    db: AsyncSession,
    session_id: str | None,
    fail_status: str | None,
    payload: MobilePairingCompleteRequest,
    ip: str,
    reason: str,
) -> None:
    """Records PAIRING_FAILED with safe metadata; optionally moves a still-
    pending session to `fail_status` ('failed'|'expired'). Takes plain ids —
    never touches ORM objects (rollback-safe). Never logs the raw token."""
    if session_id is not None and fail_status is not None:
        await db.execute(
            update(MobilePairingSession)
            .where(
                MobilePairingSession.id == session_id,
                MobilePairingSession.status == "pending",
            )
            .values(status=fail_status, failure_reason=reason)
        )
    await write_audit(
        db, "PAIRING_FAILED", username=None,
        detail=(
            f"pairing_id={payload.pairing_id}, device_id={payload.device_id}, reason={reason}"
        ),
        ip_address=ip,
    )
    await db.commit()


# ---------------------------------------------------------------------------
# Device management (Stage 5) — server-authoritative, developer-only.
# Heartbeat is authenticated for the DEVICE's own session; list/detail/
# revoke require the existing developer authorization (require_developer).
# ---------------------------------------------------------------------------


@router.get("/devices", response_model=MobileDeviceListResponse)
async def list_devices(
    limit: int = 100,
    offset: int = 0,
    current_user: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    """Lists registered mobile devices (safe fields only). Designed to grow
    past 20 devices: pagination + single indexed query, no secrets."""
    limit = max(1, min(limit, 500))
    offset = max(0, offset)
    devices = (
        await db.execute(
            select(MobileDevice)
            .order_by(MobileDevice.paired_at.desc())
            .offset(offset)
            .limit(limit)
        )
    ).scalars().all()
    total = (
        await db.execute(select(func.count()).select_from(MobileDevice))
    ).scalar_one()
    return MobileDeviceListResponse(
        devices=[MobileDeviceResponse.model_validate(d) for d in devices],
        total=total,
        limit=limit,
        offset=offset,
        stale_after_minutes=settings.MOBILE_DEVICE_STALE_MINUTES,
        max_active_devices=settings.MOBILE_MAX_ACTIVE_DEVICES,
    )


@router.get("/devices/{device_id}", response_model=MobileDeviceDetailResponse)
async def device_detail(
    device_id: str,
    current_user: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    device = (
        await db.execute(
            select(MobileDevice).where(MobileDevice.device_id == device_id)
        )
    ).scalar_one_or_none()
    if device is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found")
    active_users = (
        await db.execute(
            select(User.username)
            .join(AuthSession, AuthSession.user_id == User.id)
            .where(AuthSession.device_id == device_id)
            .distinct()
        )
    ).scalars().all()
    return MobileDeviceDetailResponse(
        device=MobileDeviceResponse.model_validate(device),
        active_session_users=list(active_users),
    )


@router.post("/devices/{device_id}/revoke", response_model=MobileDeviceResponse)
async def revoke_device(
    device_id: str,
    request: Request,
    current_user: User = Depends(require_developer),
    db: AsyncSession = Depends(get_db),
):
    """Revokes a device: status -> revoked, all its auth sessions are
    invalidated immediately (server-side enforcement — the Android token
    stops working on its next request). Revocation is NOT unpairing: the
    client must explicitly re-pair with a NEW QR and a fresh installation
    identity; a revoked device_id can never pair again."""
    device = (
        await db.execute(
            select(MobileDevice).where(MobileDevice.device_id == device_id)
        )
    ).scalar_one_or_none()
    if device is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Device not found")
    if device.status == "revoked":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="Device already revoked"
        )

    now = datetime.utcnow()
    await db.execute(
        update(MobileDevice)
        .where(MobileDevice.device_id == device_id, MobileDevice.status == "active")
        .values(status="revoked", revoked_at=now, revoked_by=current_user.username)
    )
    # Invalidate every active session bound to this device, and close any
    # live realtime connections it holds (server-side enforcement).
    await db.execute(
        delete(AuthSession).where(AuthSession.device_id == device_id)
    )
    from src.visualization.ws_manager import ws_manager

    await ws_manager.close_device_connections(device_id)
    await write_audit(
        db, "DEVICE_REVOKED", username=current_user.username,
        detail=f"device_id={device_id}, platform={device.platform}",
        ip_address=get_client_ip(request), user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    device = (
        await db.execute(select(MobileDevice).where(MobileDevice.device_id == device_id))
    ).scalar_one()
    return MobileDeviceResponse.model_validate(device)


@router.post("/devices/heartbeat", response_model=MobileHeartbeatResponse)
async def device_heartbeat(
    payload: MobileHeartbeatRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Lightweight authenticated heartbeat.

    The device is identified from the SESSION (auth_sessions.device_id) —
    a client-supplied device id is never trusted. get_current_user already
    rejects sessions bound to revoked devices (403) before this handler
    runs, so a revoked device can never refresh last_seen_at. Updates
    last_seen_at (+ last_ip, optional app_version); writes NO audit row —
    last_seen_at itself is the record, and per-heartbeat audit rows would
    flood the log."""
    token = _extract_bearer_token(request)
    if token is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Device revoked"
        )
    auth_session = (
        await db.execute(
            select(AuthSession).where(AuthSession.token_hash == hash_token(token))
        )
    ).scalar_one_or_none()
    device_id = auth_session.device_id if auth_session else None
    if device_id is None:
        # Web-cookie sessions have no device binding.
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Session is not bound to a mobile device",
        )

    now = datetime.utcnow()
    updated = await db.execute(
        update(MobileDevice)
        .where(MobileDevice.device_id == device_id, MobileDevice.status == "active")
        .values(last_seen_at=now, last_ip=get_client_ip(request), app_version=payload.app_version)
    )
    if updated.rowcount != 1:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Device revoked")
    await db.commit()

    return MobileHeartbeatResponse(
        status="ok",
        last_seen_at=now,
        stale_after_minutes=settings.MOBILE_DEVICE_STALE_MINUTES,
    )
