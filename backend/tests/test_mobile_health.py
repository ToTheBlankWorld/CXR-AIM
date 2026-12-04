"""Tests for the Stage 2 mobile workstation health endpoint and the
configurable backend bind configuration (BACKEND_HOST / BACKEND_PORT).

The health endpoint must be stateless, minimal, and free of any secret or
infrastructure detail, so any number of LAN clients may probe it.

Run: cd backend && python -m pytest tests/test_mobile_health.py -q
"""

import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from contextlib import asynccontextmanager

import pytest
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError

from app.core.config import Settings, settings
from app.main import PILSS_PROTOCOL_VERSION, PILSS_SERVICE_VERSION, app


@asynccontextmanager
async def _client():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


@pytest.mark.asyncio
async def test_health_endpoint_returns_minimal_identity():
    async with _client() as ac:
        response = await ac.get(f"{settings.API_V1_STR}/mobile/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["service"] in ("TARIS", "PILSS")
    assert payload["status"] == "online"
    assert payload["version"] == PILSS_SERVICE_VERSION
    assert payload["protocol_version"] == PILSS_PROTOCOL_VERSION


@pytest.mark.asyncio
async def test_health_response_has_no_extra_fields():
    async with _client() as ac:
        response = await ac.get(f"{settings.API_V1_STR}/mobile/health")
    assert set(response.json().keys()) == {"service", "status", "version", "protocol_version"}


@pytest.mark.asyncio
async def test_health_response_exposes_no_secrets_or_infrastructure():
    async with _client() as ac:
        response = await ac.get(f"{settings.API_V1_STR}/mobile/health")
    text = response.text.lower()
    for forbidden in (
        settings.DATABASE_URL.lower(),
        "postgres",
        "sqlite",
        "asyncpg",
        "aiosqlite",
        "password",
        "secret",
        "token",
        "upload_dir",
        "cors",
        "c:\\",
        "d:\\",
        ".env",
    ):
        assert forbidden not in text, f"health response leaked: {forbidden}"


@pytest.mark.asyncio
async def test_health_endpoint_is_stateless_across_calls():
    async with _client() as ac:
        first = await ac.get(f"{settings.API_V1_STR}/mobile/health")
        second = await ac.get(f"{settings.API_V1_STR}/mobile/health")
    assert first.status_code == second.status_code == 200
    assert first.json() == second.json()


def test_bind_configuration_defaults_unchanged():
    """Defaults must preserve localhost dev + start_platform.py behavior."""
    fresh = Settings()
    assert fresh.BACKEND_HOST == "0.0.0.0"
    assert fresh.BACKEND_PORT == 8000


def test_bind_configuration_env_override():
    os.environ["BACKEND_HOST"] = "192.168.1.105"
    os.environ["BACKEND_PORT"] = "9001"
    try:
        fresh = Settings()
        assert fresh.BACKEND_HOST == "192.168.1.105"
        assert fresh.BACKEND_PORT == 9001
    finally:
        os.environ.pop("BACKEND_HOST", None)
        os.environ.pop("BACKEND_PORT", None)


def test_malformed_bind_configuration_fails_safely():
    """A non-numeric port must fail fast at startup, not start a broken server."""
    os.environ["BACKEND_PORT"] = "not-a-number"
    try:
        with pytest.raises((ValidationError, ValueError)):
            Settings()
    finally:
        os.environ.pop("BACKEND_PORT", None)
