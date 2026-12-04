"""HTTP-level regression tests for the uploads serving route.

History: this module originally imported a custom ``serve_upload`` handler
from ``app.main``. That handler was replaced by a StaticFiles mount
(``app.mount("/static/uploads", StaticFiles(directory=settings.UPLOAD_DIR))``
in ``app/main.py``); the import went stale and collection started failing.
The assertions below preserve the original intent: the route must never hand
back fewer bytes than it declares, rewrites between requests stay consistent,
and missing files or traversal attempts return 404.
"""

import asyncio
import os
import sys
import unittest

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from httpx import ASGITransport, AsyncClient

from app.core.config import settings
from app.main import app


def _get(path: str):
    """Issue a GET request against the real ASGI app (no server, no lifespan)."""

    async def _run():
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            return await client.get(path)

    return asyncio.run(_run())


class TestUploadServing(unittest.TestCase):
    """The uploads route must never hand back fewer bytes than it declares."""

    def setUp(self):
        self.name = "test_upload_serving_probe.png"
        self.path = os.path.join(settings.UPLOAD_DIR, self.name)
        os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
        with open(self.path, "wb") as fh:
            fh.write(b"\x89PNG\r\n\x1a\n" + b"payload" * 5000)

    def tearDown(self):
        if os.path.exists(self.path):
            os.remove(self.path)

    def test_body_matches_declared_length(self):
        response = _get(f"/static/uploads/{self.name}")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["content-type"], "image/png")
        self.assertEqual(len(response.content), os.path.getsize(self.path))
        self.assertEqual(int(response.headers["content-length"]), len(response.content))

    def test_rewrite_between_requests_stays_consistent(self):
        """A shrinking file still yields a matching Content-Length on the next request."""
        with open(self.path, "wb") as fh:
            fh.write(b"tiny")
        response = _get(f"/static/uploads/{self.name}")
        self.assertEqual(int(response.headers["content-length"]), len(response.content))
        self.assertEqual(response.content, b"tiny")

    def test_missing_file_is_404(self):
        response = _get("/static/uploads/definitely_not_here.png")
        self.assertEqual(response.status_code, 404)

    def test_path_traversal_is_rejected(self):
        # %2e%2e%2f keeps the HTTP client from normalising the URL, so the
        # encoded traversal reaches the app exactly as an attacker would send it.
        response = _get("/static/uploads/%2e%2e%2fapp%2fmain.py")
        self.assertEqual(response.status_code, 404)


if __name__ == "__main__":
    unittest.main()
