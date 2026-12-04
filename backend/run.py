import os
import uvicorn

from app.core.config import settings

if __name__ == "__main__":
    backend_dir = os.path.dirname(os.path.abspath(__file__))
    reload_dirs = [
        os.path.join(backend_dir, "app"),
        os.path.join(backend_dir, "modules"),
        os.path.join(backend_dir, "src"),
    ]
    # Bind host/port come from the central settings (BACKEND_HOST /
    # BACKEND_PORT env vars or backend/.env). Defaults keep localhost
    # development and start_platform.py behavior unchanged.
    # ws_ping_* provides protocol-level WebSocket keepalive (Stage 6).
    uvicorn.run(
        "app.main:app",
        host=settings.BACKEND_HOST,
        port=settings.BACKEND_PORT,
        reload=True,
        reload_dirs=reload_dirs,
        reload_excludes=["uploads", "uploads/*", "data", "data/*", "*.jpg", "*.png", "*.jpeg", "*.db", "*.sqlite"],
        ws_ping_interval=settings.WS_PING_INTERVAL_SECONDS,
        ws_ping_timeout=settings.WS_PING_TIMEOUT_SECONDS,
    )
