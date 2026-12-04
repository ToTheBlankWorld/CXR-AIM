"""Stage 4-W: trusted-proxy / X-Forwarded-For policy.

Direct-client mode (``TRUSTED_PROXY_IPS=[]``, the default) always returns the
immediate peer. A spoofed forwarding header therefore cannot create fresh
login rate-limit buckets or poison audit rows. Forwarding headers are only
used when the immediate peer is an explicitly configured proxy, and the
right-to-left X-Forwarded-For chain prevents a client from prepending a fake
address.

Run: cd backend && python -m pytest tests/test_trusted_proxy.py -q
"""

import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from starlette.requests import Request

from app.core.config import settings
from app.security.dependencies import get_client_ip
from app.security.ratelimit import login_key


def _request(peer: str, forwarded: str | None = None, forwarded_header: str | None = None) -> Request:
    headers = []
    if forwarded is not None:
        headers.append((b"x-forwarded-for", forwarded.encode("latin-1")))
    if forwarded_header is not None:
        headers.append((b"forwarded", forwarded_header.encode("latin-1")))
    scope = {
        "type": "http",
        "http_version": "1.1",
        "method": "GET",
        "scheme": "http",
        "path": "/auth/login",
        "raw_path": b"/auth/login",
        "query_string": b"",
        "root_path": "",
        "headers": headers,
        "client": (peer, 45678),
        "server": ("testserver", 80),
    }
    return Request(scope)


def test_direct_client_ignores_spoofed_x_forwarded_for(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_IPS", [], raising=False)
    assert get_client_ip(_request("203.0.113.10", "198.51.100.7")) == "203.0.113.10"


def test_direct_client_ignores_rfc7239_forwarded_header(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_IPS", [], raising=False)
    request = _request("203.0.113.10", forwarded_header="for=198.51.100.7")
    assert get_client_ip(request) == "203.0.113.10"


def test_trusted_proxy_single_hop_uses_forwarded_client(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_IPS", ["10.0.0.5"], raising=False)
    assert get_client_ip(_request("10.0.0.5", "198.51.100.7")) == "198.51.100.7"


def test_trusted_proxy_cidr_is_supported(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_IPS", ["10.0.0.0/24"], raising=False)
    assert get_client_ip(_request("10.0.0.42", "198.51.100.7")) == "198.51.100.7"


def test_trusted_proxy_chain_uses_first_untrusted_hop_from_the_right(monkeypatch):
    monkeypatch.setattr(
        settings,
        "TRUSTED_PROXY_IPS",
        ["10.0.0.0/24", "192.0.2.10"],
        raising=False,
    )
    # Client prepended 1.2.3.4, but the trusted proxy's real observed client
    # is the right-most non-proxy address.
    forwarded = "1.2.3.4, 198.51.100.7, 192.0.2.10"
    assert get_client_ip(_request("10.0.0.42", forwarded)) == "198.51.100.7"


def test_untrusted_peer_cannot_use_forwarding_chain(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_IPS", ["10.0.0.5"], raising=False)
    request = _request("203.0.113.10", "1.2.3.4, 198.51.100.7")
    assert get_client_ip(request) == "203.0.113.10"


def test_malformed_forwarding_chain_fails_closed_to_peer(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_IPS", ["10.0.0.5"], raising=False)
    request = _request("10.0.0.5", "198.51.100.7, not-an-ip")
    assert get_client_ip(request) == "10.0.0.5"


def test_ipv6_and_whitespace_are_normalised(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_IPS", ["2001:db8::/64"], raising=False)
    request = _request("2001:db8::5", " 2001:db8::7 , 2001:db8::6 ")
    assert get_client_ip(request) == "2001:db8::7"


def test_spoofed_header_cannot_rotate_rate_limit_buckets_from_untrusted_peer(monkeypatch):
    """The login key must stay stable when an untrusted client rotates XFF."""
    monkeypatch.setattr(settings, "TRUSTED_PROXY_IPS", [], raising=False)
    first = login_key(get_client_ip(_request("203.0.113.10", "1.1.1.1")), "shooter")
    second = login_key(get_client_ip(_request("203.0.113.10", "2.2.2.2")), "shooter")
    assert first == second


def test_trusted_proxy_reports_distinct_clients_to_the_limiter(monkeypatch):
    monkeypatch.setattr(settings, "TRUSTED_PROXY_IPS", ["10.0.0.5"], raising=False)
    first = login_key(get_client_ip(_request("10.0.0.5", "198.51.100.7")), "shooter")
    second = login_key(get_client_ip(_request("10.0.0.5", "198.51.100.8")), "shooter")
    assert first != second
