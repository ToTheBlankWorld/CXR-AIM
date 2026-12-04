import hashlib
import secrets
from datetime import datetime, timedelta

from app.core.config import settings

SESSION_COOKIE_NAME = settings.AUTH_COOKIE_NAME
SESSION_MAX_AGE = settings.AUTH_SESSION_TTL_HOURS * 3600


def generate_session_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def session_expiry() -> datetime:
    return datetime.utcnow() + timedelta(hours=settings.AUTH_SESSION_TTL_HOURS)


def cookie_attributes() -> dict:
    return {
        "key": SESSION_COOKIE_NAME,
        "httponly": True,
        "samesite": settings.AUTH_COOKIE_SAMESITE,
        "secure": settings.AUTH_COOKIE_SECURE,
        "max_age": SESSION_MAX_AGE,
        "path": "/",
    }