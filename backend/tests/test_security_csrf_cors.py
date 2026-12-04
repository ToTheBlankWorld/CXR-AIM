"""Regression tests for the SecurityMiddleware CSRF/CORS origin policy.

Stage 4-S context: commit 2d6d551 added a ``"*" in settings.CORS_ORIGINS``
shortcut to ``_origin_is_trusted()``. A wildcard entry must never trust every
origin: doing so disables CSRF origin verification for unsafe methods and
reflects credentialed CORS headers to any public site.

Stage 4-W policy (current): in development, the server's own host and
private-network origins (RFC1918, localhost, ``.local``) remain trusted for
LAN development, and ``CORS_ORIGINS`` adds explicit public origins. In
``APP_ENV=production`` the private-network convenience is disabled and
``CORS_ORIGINS`` must be non-empty, exact, and explicit. A ``"*"`` entry is
never trusted, and production startup fails on wildcard/empty configuration.

These tests pin the policy so the bypass cannot silently return.

Run: cd backend && python -m pytest tests/test_security_csrf_cors.py -q
"""

import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from contextlib import asynccontextmanager

import pytest
from httpx import ASGITransport, AsyncClient

from app.core.config import settings, validate_security_configuration
from app.main import app

EVIL_ORIGIN = "http://evil.example.com"
LAN_ORIGIN = "http://192.168.1.50:3000"
PUBLIC_ORIGIN = "https://pilss.example.com"


@asynccontextmanager
async def _client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


@pytest.mark.asyncio
async def test_wildcard_config_does_not_disable_csrf(monkeypatch):
    """Default `["*"]` must not bypass origin verification for unsafe methods."""
    monkeypatch.setattr(settings, "CORS_ORIGINS", ["*"], raising=False)
    async with _client() as ac:
        res = await ac.post("/auth/logout", headers={"Origin": EVIL_ORIGIN})
        assert res.status_code == 403
        assert "blocked" in res.json()["detail"]


@pytest.mark.asyncio
async def test_untrusted_origin_blocked_for_login_post(monkeypatch):
    """The regression case from test_auth_endpoints, pinned with explicit config."""
    monkeypatch.setattr(settings, "CORS_ORIGINS", ["*"], raising=False)
    async with _client() as ac:
        res = await ac.post(
            "/auth/login",
            headers={"Origin": EVIL_ORIGIN},
            json={"username": "whoever", "password": "irrelevant"},
        )
        assert res.status_code == 403
        assert "blocked" in res.json()["detail"]


@pytest.mark.asyncio
async def test_untrusted_preflight_is_rejected(monkeypatch):
    """CORS preflight from an untrusted public origin is refused."""
    monkeypatch.setattr(settings, "CORS_ORIGINS", ["*"], raising=False)
    async with _client() as ac:
        res = await ac.options(
            "/auth/login",
            headers={
                "Origin": EVIL_ORIGIN,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
        assert res.status_code == 403
        assert "Origin not allowed" in res.json()["detail"]


@pytest.mark.asyncio
async def test_untrusted_origin_gets_no_cors_reflection(monkeypatch):
    """Credentialed CORS headers are never reflected to untrusted public origins."""
    monkeypatch.setattr(settings, "CORS_ORIGINS", ["*"], raising=False)
    async with _client() as ac:
        res = await ac.get("/auth/me", headers={"Origin": EVIL_ORIGIN})
        assert res.status_code == 401
        assert res.headers.get("access-control-allow-origin") is None
        assert res.headers.get("access-control-allow-credentials") is None


@pytest.mark.asyncio
async def test_lan_origin_is_trusted_with_credentials():
    """Private-network origins keep working (documented LAN-scoped design)."""
    async with _client() as ac:
        res = await ac.get("/auth/me", headers={"Origin": LAN_ORIGIN})
        assert res.status_code == 401  # no session, but the CORS layer allowed it
        assert res.headers.get("access-control-allow-origin") == LAN_ORIGIN
        assert res.headers.get("access-control-allow-credentials") == "true"


@pytest.mark.asyncio
async def test_lan_preflight_allowed():
    async with _client() as ac:
        res = await ac.options(
            "/auth/login",
            headers={
                "Origin": LAN_ORIGIN,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type, authorization",
            },
        )
        assert res.status_code == 200
        assert res.headers.get("access-control-allow-origin") == LAN_ORIGIN
        assert res.headers.get("access-control-allow-credentials") == "true"
        assert "POST" in res.headers.get("access-control-allow-methods", "")


@pytest.mark.asyncio
async def test_explicit_allowlist_still_enables_public_origin(monkeypatch):
    """Deployment path retained: explicitly listed public origins are trusted."""
    monkeypatch.setattr(settings, "CORS_ORIGINS", [PUBLIC_ORIGIN], raising=False)
    async with _client() as ac:
        res = await ac.get("/auth/me", headers={"Origin": PUBLIC_ORIGIN})
        assert res.status_code == 401
        assert res.headers.get("access-control-allow-origin") == PUBLIC_ORIGIN
        assert res.headers.get("access-control-allow-credentials") == "true"


@pytest.mark.asyncio
async def test_production_private_origin_is_not_auto_trusted(monkeypatch):
    """Production requires explicit origins; LAN convenience is development-only."""
    monkeypatch.setattr(settings, "APP_ENV", "production", raising=False)
    monkeypatch.setattr(settings, "CORS_ORIGINS", [PUBLIC_ORIGIN], raising=False)
    async with _client() as ac:
        res = await ac.get("/auth/me", headers={"Origin": LAN_ORIGIN})
    assert res.status_code == 401  # no session; the CORS layer did not reflect it
    assert res.headers.get("access-control-allow-origin") is None
    assert res.headers.get("access-control-allow-credentials") is None


@pytest.mark.asyncio
async def test_production_explicit_origin_remains_allowed(monkeypatch):
    monkeypatch.setattr(settings, "APP_ENV", "production", raising=False)
    monkeypatch.setattr(settings, "CORS_ORIGINS", [PUBLIC_ORIGIN], raising=False)
    async with _client() as ac:
        res = await ac.get("/auth/me", headers={"Origin": PUBLIC_ORIGIN})
    assert res.status_code == 401
    assert res.headers.get("access-control-allow-origin") == PUBLIC_ORIGIN
    assert res.headers.get("access-control-allow-credentials") == "true"


@pytest.mark.asyncio
async def test_production_private_preflight_is_rejected(monkeypatch):
    monkeypatch.setattr(settings, "APP_ENV", "production", raising=False)
    monkeypatch.setattr(settings, "CORS_ORIGINS", [PUBLIC_ORIGIN], raising=False)
    async with _client() as ac:
        res = await ac.options(
            "/auth/login",
            headers={
                "Origin": LAN_ORIGIN,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
    assert res.status_code == 403
    assert "Origin not allowed" in res.json()["detail"]


def test_production_rejects_wildcard_configuration(monkeypatch):
    monkeypatch.setattr(settings, "APP_ENV", "production", raising=False)
    monkeypatch.setattr(settings, "CORS_ORIGINS", ["*"], raising=False)
    with pytest.raises(RuntimeError, match="wildcard"):
        validate_security_configuration()


def test_production_rejects_empty_origin_configuration(monkeypatch):
    monkeypatch.setattr(settings, "APP_ENV", "production", raising=False)
    monkeypatch.setattr(settings, "CORS_ORIGINS", [], raising=False)
    with pytest.raises(RuntimeError, match="at least one explicit"):
        validate_security_configuration()


def test_production_rejects_malformed_origin(monkeypatch):
    monkeypatch.setattr(settings, "APP_ENV", "production", raising=False)
    monkeypatch.setattr(settings, "CORS_ORIGINS", ["not-an-origin"], raising=False)
    with pytest.raises(RuntimeError, match="exact"):
        validate_security_configuration()


def test_production_warns_when_only_development_origins_are_configured(monkeypatch):
    monkeypatch.setattr(settings, "APP_ENV", "production", raising=False)
    monkeypatch.setattr(settings, "CORS_ORIGINS", [LAN_ORIGIN], raising=False)
    warnings = validate_security_configuration()
    assert any("development origins" in warning for warning in warnings)


def test_development_warns_about_wildcard_but_does_not_trust_it(monkeypatch):
    monkeypatch.setattr(settings, "APP_ENV", "development", raising=False)
    monkeypatch.setattr(settings, "CORS_ORIGINS", ["*"], raising=False)
    warnings = validate_security_configuration()
    assert any("never trusted" in warning for warning in warnings)


def test_unknown_app_env_fails_closed(monkeypatch):
    monkeypatch.setattr(settings, "APP_ENV", "prod", raising=False)
    with pytest.raises(RuntimeError, match="APP_ENV"):
        validate_security_configuration()


def test_invalid_trusted_proxy_entry_warns(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_IPS", ["not-an-ip"], raising=False)
    warnings = validate_security_configuration()
    assert any("TRUSTED_PROXY_IPS" in warning for warning in warnings)


@pytest.mark.asyncio
async def test_explicit_origin_is_restricted_to_credentials(monkeypatch):
    """A trusted explicit origin gets the exact reflective CORS contract."""
    monkeypatch.setattr(settings, "CORS_ORIGINS", [PUBLIC_ORIGIN], raising=False)
    async with _client() as ac:
        res = await ac.options(
            "/auth/login",
            headers={
                "Origin": PUBLIC_ORIGIN,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "content-type",
            },
        )
    assert res.status_code == 200
    assert res.headers.get("access-control-allow-origin") == PUBLIC_ORIGIN
    assert res.headers.get("access-control-allow-credentials") == "true"
    assert res.headers.get("vary") == "Origin"
