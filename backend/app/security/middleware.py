import ipaddress
import logging
from urllib.parse import urlsplit

from starlette.requests import Request
from starlette.responses import JSONResponse, Response
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.config import settings, validate_security_configuration

logger = logging.getLogger(__name__)

UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
ALLOWED_METHODS = "GET,POST,PUT,PATCH,DELETE,OPTIONS"


def _is_private_hostname(host):
    host = (host or "").lower().rstrip(".")
    if not host:
        return False
    if host in ("localhost", "127.0.0.1", "::1") or host.endswith(".local"):
        return True
    try:
        return ipaddress.ip_address(host).is_private
    except ValueError:
        return False


def _origin_is_trusted(origin, request: Request) -> bool:
    if not origin or origin == "null":
        return False
    normalized = origin.rstrip("/")
    allowed = {o.strip().rstrip("/") for o in (settings.CORS_ORIGINS or []) if o and o.strip()}
    # NOTE: a "*" entry is intentionally NOT treated as "trust any origin".
    # Trusting arbitrary origins here disables CSRF origin verification and
    # reflects credentialed CORS headers to any public site. Public origins
    # must be listed explicitly; private-network auto-trust is a development
    # convenience and is disabled in APP_ENV=production (see
    # validate_security_configuration in app/core/config.py).
    if normalized in allowed:
        return True
    parts = urlsplit(normalized)
    if not parts.scheme or not parts.hostname:
        return False
    server = request.scope.get("server")
    server_host = server[0] if server else ""
    if parts.hostname.lower().rstrip(".") == server_host.lower().rstrip("."):
        return True
    if (settings.APP_ENV or "").strip().lower() == "production":
        return False
    return _is_private_hostname(parts.hostname)


class SecurityMiddleware:
    """CORS (private-network aware) + CSRF origin verification + security headers."""

    def __init__(self, app: ASGIApp):
        self.app = app
        for warning in validate_security_configuration():
            logger.warning("Security configuration: %s", warning)

    async def __call__(self, scope: Scope, receive: Receive, send: Send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request = Request(scope)
        method = request.method
        origin = request.headers.get("origin")
        trusted = bool(origin) and _origin_is_trusted(origin, request)

        preflight = (
            method == "OPTIONS" and request.headers.get("access-control-request-method") is not None
        )

        if preflight:
            if not trusted:
                response = JSONResponse(status_code=403, content={"detail": "Origin not allowed"})
                await response(scope, receive, send)
                return
            response = Response(
                status_code=200,
                headers={
                    "Access-Control-Allow-Origin": origin,
                    "Access-Control-Allow-Credentials": "true",
                    "Access-Control-Allow-Methods": ALLOWED_METHODS,
                    "Access-Control-Allow-Headers": request.headers.get("access-control-request-headers", "Content-Type, Authorization, X-Requested-With, Accept, Origin"),
                    "Access-Control-Max-Age": "600",
                    "Vary": "Origin",
                },
            )
            await response(scope, receive, send)
            return

        if method in UNSAFE_METHODS and origin is not None and not trusted:
            response = JSONResponse(status_code=403, content={"detail": "Cross-site request blocked"})
            await response(scope, receive, send)
            return

        async def send_wrapper(message):
            if message["type"] == "http.response.start":
                headers = message.setdefault("headers", [])
                header_items = {k.decode("latin-1").lower(): v.decode("latin-1") for k, v in headers}
                added = []

                if settings.SECURITY_HEADERS_ENABLED:
                    if "x-content-type-options" not in header_items:
                        added.append((b"x-content-type-options", b"nosniff"))
                    if "x-frame-options" not in header_items:
                        added.append((b"x-frame-options", b"DENY"))
                    if "referrer-policy" not in header_items:
                        added.append((b"referrer-policy", b"strict-origin-when-cross-origin"))

                if origin and trusted:
                    added.append((b"access-control-allow-origin", origin.encode("latin-1")))
                    added.append((b"access-control-allow-credentials", b"true"))
                    added.append((b"vary", b"Origin"))
                    added.append((b"access-control-expose-headers", b"content-disposition"))

                if added:
                    message["headers"] = headers + added
            await send(message)

        await self.app(scope, receive, send_wrapper)