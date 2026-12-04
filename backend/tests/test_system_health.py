import pytest
from httpx import AsyncClient, ASGITransport
from app.main import app

@pytest.mark.asyncio
async def test_health_check_endpoint():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.get("/api/v1/health")
        assert response.status_code in (200, 503)
        data = response.json()
        assert "ready" in data
        assert "status" in data
        assert "subsystems" in data
        assert "database" in data["subsystems"]
        assert "blueprints" in data["subsystems"]
        assert "cv_engine" in data["subsystems"]
        assert "camera" in data["subsystems"]

@pytest.mark.asyncio
async def test_health_root_shortcut():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        response = await ac.get("/health")
        assert response.status_code in (200, 503)
        data = response.json()
        assert "ready" in data
        assert "subsystems" in data
