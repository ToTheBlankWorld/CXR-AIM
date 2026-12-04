import ipaddress
import os
import sys
from urllib.parse import urlsplit

from pydantic_settings import BaseSettings
from typing import List, Optional

# backend/.env is the project's intended local environment-file mechanism.
# It is gitignored (see root .gitignore `*.env`). Load it if present so that
# process-environment variables still take priority (pydantic-settings reads
# env vars before dotenv), which keeps e.g. the test suite's SQLite override.
_BACKEND_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_PROJECT_ROOT = os.path.dirname(_BACKEND_ROOT)
_ENV_FILE = os.path.join(_BACKEND_ROOT, ".env")

class Settings(BaseSettings):
    PROJECT_NAME: str = "TARIS"
    API_V1_STR: str = "/api/v1"
    DATABASE_URL: str = os.getenv("DATABASE_URL", "postgresql+asyncpg://postgres:postgres@localhost:5434/taris_db")
    SQLITE_FALLBACK_URL: str = "sqlite+aiosqlite:///./data/target_analysis.db"
    # Server bind configuration (LAN + localhost). Used by backend/run.py.
    # Defaults bind all interfaces on port 8000 — unchanged historical behavior.
    BACKEND_HOST: str = "0.0.0.0"
    BACKEND_PORT: int = 8000
    UPLOAD_DIR: str = os.path.join(_BACKEND_ROOT, "uploads")
    # Deployment mode. ``production`` disables development-only origin
    # conveniences and makes insecure CORS configuration fail at startup.
    # Local development and the test suite keep using ``development``.
    APP_ENV: str = "development"
    # Browser origins allowed to make credentialed requests. These are exact
    # scheme://host[:port] values. The local development defaults are explicit;
    # set the real deployed origin before exposing the backend beyond a LAN.
    # A "*" entry is never trusted (see validate_security_configuration).
    CORS_ORIGINS: List[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]
    # Reverse proxies whose X-Forwarded-For header is trusted. Empty means
    # direct-client mode: forwarding headers from every peer are ignored.
    # Entries are IP addresses or CIDR ranges (IPv4/IPv6).
    TRUSTED_PROXY_IPS: List[str] = []
    SAHI_ENABLED: bool = False
    SAHI_MIN_ROI_SIZE: float = 32.0
    AI_VERIFIER_ENABLED: bool = True
    CAMERA_WIDTH: Optional[int] = None
    CAMERA_HEIGHT: Optional[int] = None
    ROTATE_90_CW: bool = False  # False: feed native raw unrotated frames to modern rotation-invariant pipeline
    ROTATE_DISPLAY_AFTER_PIPELINE: bool = False  # Do not rotate post-pipeline; display frames in native orientation
    DISPLAY_ROTATION_DEG: int = 0
    AUTO_ROTATE_LANDSCAPE_FOR_DISPLAY: bool = False
    DISPLAY_MAX_DIM: Optional[int] = None  # Scale display image and points to max dimension (None to keep 1:1)
    INITIAL_DEVELOPER_USERNAME: str = ""
    INITIAL_DEVELOPER_PASSWORD: str = ""
    AUTH_SESSION_TTL_HOURS: int = 24
    AUTH_COOKIE_NAME: str = "taris_session"
    AUTH_COOKIE_SECURE: bool = False
    AUTH_COOKIE_SAMESITE: str = "lax"
    AUTH_RATE_LIMIT_MAX_ATTEMPTS: int = 5
    AUTH_RATE_LIMIT_WINDOW_SECONDS: int = 60
    # Login brute-force throttling is OFF by default per the workstation
    # owner's request: repeated sign-in attempts return 401 instead of 429.
    # Set AUTH_RATE_LIMIT_ENABLED=true to re-enable the 5-failures/60s gate.
    AUTH_RATE_LIMIT_ENABLED: bool = False
    # Mobile QR pairing (Stage 3). The QR/bootstrap token is short-lived;
    # the completion endpoint is unauthenticated by design (the pairing
    # token IS the bootstrap authorization), so it is rate limited per IP.
    MOBILE_PAIRING_TTL_MINUTES: int = 5
    MOBILE_PAIRING_RATE_LIMIT_MAX_ATTEMPTS: int = 10
    MOBILE_PAIRING_RATE_LIMIT_WINDOW_SECONDS: int = 60
    MOBILE_PAIRING_RATE_LIMIT_ENABLED: bool = True
    # Multi-device management (Stage 5).
    # 0 = unlimited active devices (no artificial cap; the system is designed
    # for 20+ concurrent devices). If > 0, PAIRING rejects new devices once
    # the number of ACTIVE (status='active') devices reaches the limit —
    # revoked devices never count.
    MOBILE_MAX_ACTIVE_DEVICES: int = 0
    # A device is considered ONLINE when last_seen_at is younger than this;
    # otherwise STALE/OFFLINE (status itself is never mutated by heartbeats).
    MOBILE_DEVICE_STALE_MINUTES: int = 2
    # Realtime (Stage 6). Per-connection WebSocket send timeout in seconds:
    # a client whose send stalls longer than this is dropped from the
    # broadcast; healthy clients are unaffected. Protocol-level keepalive
    # uses uvicorn's ws_ping_interval / ws_ping_timeout (see run.py).
    WS_SEND_TIMEOUT_SECONDS: float = 5.0
    WS_PING_INTERVAL_SECONDS: int = 20
    WS_PING_TIMEOUT_SECONDS: int = 20
    SECURITY_HEADERS_ENABLED: bool = True

    # Unified Modern Computer Vision & Ballistics Differencing Pipeline
    USE_MODERN_PIPELINE: bool = True
    PIPELINE_MODE: str = "full"  # "full" (12-stage DAG recompute from scratch) or "tiered" (live simulation <50ms)
    DIFFERENCING_MODE: str = "hessian_only"  # "hessian_only" (Method C), "method_ab" (Fusion A+B), "method_b_only" (SSIM)
    REGISTRATION_MODE: str = "tagless_sift"  # Forced SIFT Feature Homography ("tagless_sift"), or "auto", "apriltag"
    YOLO_CONF_THRESH: float = 0.20  # YOLOv8s patch verification confidence threshold
    SCORECARD_FILTER: str = "YOLO Verified Only"  # "YOLO Verified Only", "All Approved (Both)", "Shape Approved Only"
    SHOW_EXTREME_SPREAD: bool = True  # Toggle extreme spread connecting line & metrics in scorecard
    SILHOUETTE_MARGIN_MM: float = 3.0  # Dynamic vector silhouette boundary margin in mm
    BLUEPRINT_ID: str = "bp_target_lab"  # Default TBAS vector blueprint identifier
    BLUEPRINTS_DIR: str = os.getenv("BLUEPRINTS_DIR", os.path.join(_PROJECT_ROOT, "blueprints"))

    class Config:
        env_file = _ENV_FILE
        env_file_encoding = "utf-8"
        case_sensitive = True
        extra = "ignore"

settings = Settings()

_ALLOWED_APP_ENVS = {"development", "test", "production"}


def _is_development_origin(origin: str) -> bool:
    """True for loopback, private-network and .local origins.

    These remain trusted without an explicit CORS entry only outside
    production (the historical LAN development model). In production the
    operator must list every browser origin explicitly.
    """
    parts = urlsplit(origin)
    host = (parts.hostname or "").lower().rstrip(".")
    if not host:
        return False
    if host in ("localhost", "127.0.0.1", "::1") or host.endswith(".local"):
        return True
    try:
        return ipaddress.ip_address(host).is_private
    except ValueError:
        return False


def validate_security_configuration() -> List[str]:
    """Validate CORS/proxy configuration and return non-fatal warnings.

    ``production`` is deliberately strict: an empty or wildcard origin list,
    or a malformed origin, stops startup. Development keeps the documented
    LAN-scoped convenience (same-host, loopback, private IPs and .local are
    trusted without being listed) while still refusing to treat ``"*"`` as a
    trust-any wildcard.

    The function is called once when the security middleware is constructed,
    so a misconfigured production deployment fails before serving traffic.
    """
    env = (settings.APP_ENV or "").strip().lower()
    if env not in _ALLOWED_APP_ENVS:
        raise RuntimeError(
            f"APP_ENV must be one of {sorted(_ALLOWED_APP_ENVS)}; got {settings.APP_ENV!r}"
        )

    warnings: List[str] = []
    raw_origins = [o.strip() for o in (settings.CORS_ORIGINS or []) if o and o.strip()]
    wildcard = [o for o in raw_origins if o == "*"]
    if wildcard:
        message = (
            "CORS_ORIGINS contains '*'. A wildcard is never trusted; list each "
            "browser origin explicitly."
        )
        if env == "production":
            raise RuntimeError(message)
        warnings.append(message)

    origins: List[str] = []
    for origin in raw_origins:
        if origin == "*":
            continue
        normalized = origin.rstrip("/")
        try:
            parts = urlsplit(normalized)
            # Accessing .port validates its syntax.
            parts.port
        except ValueError:
            parts = None
        valid = (
            parts is not None
            and parts.scheme.lower() in ("http", "https")
            and bool(parts.hostname)
            and not parts.username
            and not parts.password
            and not parts.query
            and not parts.fragment
            and parts.path in ("", "/")
        )
        if not valid:
            message = (
                f"CORS_ORIGINS entry {origin!r} is not an exact "
                "scheme://host[:port] origin."
            )
            if env == "production":
                raise RuntimeError(message)
            warnings.append(message + " The entry is ignored.")
            continue
        origins.append(normalized)

    if env == "production":
        if not origins:
            raise RuntimeError(
                "CORS_ORIGINS must list at least one explicit browser origin in production."
            )
        if all(_is_development_origin(o) for o in origins):
            warnings.append(
                "CORS_ORIGINS contains only localhost/private development origins in "
                "production; set the deployed frontend origin explicitly."
            )
    elif not raw_origins:
        warnings.append(
            "CORS_ORIGINS is empty; only same-host and private-network development "
            "origins will be accepted."
        )

    for entry in settings.TRUSTED_PROXY_IPS or []:
        try:
            ipaddress.ip_network(entry.strip(), strict=False)
        except (ValueError, AttributeError):
            warnings.append(
                f"TRUSTED_PROXY_IPS entry {entry!r} is not an IP address or CIDR range "
                "and is ignored (X-Forwarded-For will not be trusted for it)."
            )
    if env == "production" and settings.TRUSTED_PROXY_IPS:
        warnings.append(
            "TRUSTED_PROXY_IPS is enabled; verify every listed address belongs to a "
            "reverse proxy that overwrites or appends X-Forwarded-For."
        )
    return warnings


# Ensure uploads directory and data directory exist
os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
os.makedirs("data", exist_ok=True)
