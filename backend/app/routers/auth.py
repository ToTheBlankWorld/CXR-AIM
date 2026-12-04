from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.roles import PUBLIC_SIGNUP_ROLES
from app.models.models import AccountRequest, AuthSession, User
from app.schemas.schemas import LoginRequest, SignupRequest, UserResponse
from app.security.audit import write_audit
from app.security.dependencies import get_client_ip, get_current_user, get_db
from app.security.password import hash_password, verify_password
from app.security.ratelimit import login_limiter, login_key, rate_limited
from app.security.session import (
    SESSION_COOKIE_NAME,
    cookie_attributes,
    generate_session_token,
    hash_token,
    session_expiry,
)

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/signup", status_code=status.HTTP_201_CREATED)
async def signup(payload: SignupRequest, request: Request, db: AsyncSession = Depends(get_db)):
    username = payload.username.strip()
    existing_user = await db.execute(select(User).where(User.username == username))
    if existing_user.scalar_one_or_none() is not None:
        await write_audit(
            db, "SIGNUP_REQUESTED", username=username,
            detail="Duplicate username refused silently", ip_address=get_client_ip(request),
            user_agent=request.headers.get("user-agent"),
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Account request could not be processed",
        )

    pending = await db.execute(
        select(AccountRequest).where(
            AccountRequest.username == username, AccountRequest.status == "pending"
        )
    )
    if pending.scalar_one_or_none() is not None:
        await write_audit(
            db, "SIGNUP_REQUESTED", username=username,
            detail="Duplicate pending request refused silently", ip_address=get_client_ip(request),
            user_agent=request.headers.get("user-agent"),
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Account request could not be processed",
        )

    db.add(
        AccountRequest(
            username=username,
            full_name=payload.full_name,
            requested_role=payload.requested_role,
        )
    )
    await write_audit(
        db, "SIGNUP_REQUESTED", username=username,
        detail=f"Requested role: {payload.requested_role}",
        ip_address=get_client_ip(request), user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    return {"detail": "Account request submitted", "role": payload.requested_role}


@router.post("/login")
async def login(payload: LoginRequest, request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    username = payload.username.strip()
    ip = get_client_ip(request)
    key = login_key(ip, username)
    rate_limit_active = rate_limited()

    if rate_limit_active and not login_limiter.is_allowed(key):
        retry_after = login_limiter.retry_after(key)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many login attempts. Try again later.",
            headers={"Retry-After": str(retry_after)},
        )

    result = await db.execute(select(User).where(User.username == username))
    user = result.scalar_one_or_none()

    password_ok = bool(user) and user.is_active and verify_password(payload.password, user.password_hash)

    if not password_ok:
        if rate_limit_active:
            login_limiter.record_failure(key)
        await write_audit(
            db, "LOGIN_FAILURE", username=username, detail="Invalid credentials",
            ip_address=ip, user_agent=request.headers.get("user-agent"),
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password"
        )

    if rate_limit_active:
        login_limiter.clear(key)

    token = generate_session_token()
    db.add(
        AuthSession(
            user_id=user.id,
            token_hash=hash_token(token),
            expires_at=session_expiry(),
            user_agent=request.headers.get("user-agent"),
            ip_address=ip,
        )
    )
    user.last_active_at = datetime.utcnow()
    await write_audit(
        db, "LOGIN_SUCCESS", username=username, detail=f"Role: {user.role}",
        ip_address=ip, user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    response.set_cookie(value=token, **cookie_attributes())
    return {
        "detail": "Logged in",
        "token": token,
        "expires_at": session_expiry().isoformat(),
        "user": UserResponse.model_validate(user),
    }


@router.post("/logout")
async def logout(request: Request, response: Response, db: AsyncSession = Depends(get_db)):
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        auth_header = request.headers.get("authorization")
        if auth_header and auth_header.lower().startswith("bearer "):
            token = auth_header[7:].strip()
    username = None
    if token:
        result = await db.execute(
            select(AuthSession).where(AuthSession.token_hash == hash_token(token))
        )
        auth_session = result.scalar_one_or_none()
        if auth_session is not None:
            user = await db.get(User, auth_session.user_id)
            username = user.username if user else None
            await db.delete(auth_session)

    await write_audit(
        db, "LOGOUT", username=username, ip_address=get_client_ip(request),
        user_agent=request.headers.get("user-agent"),
    )
    await db.commit()

    response.delete_cookie(SESSION_COOKIE_NAME, path="/")
    return {"detail": "Logged out"}


@router.get("/me", response_model=UserResponse)
async def me(current_user: User = Depends(get_current_user)):
    return current_user