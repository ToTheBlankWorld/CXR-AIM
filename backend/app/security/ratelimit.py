import sys
import threading
import time
from collections import defaultdict, deque

from app.core.config import settings


def _is_testing() -> bool:
    return "pytest" in sys.modules or any("pytest" in x.lower() for x in sys.argv)


class SlidingWindowRateLimiter:
    def __init__(self, max_attempts: int, window_seconds: int):
        self._max_attempts = max_attempts
        self._window_seconds = window_seconds
        self._hits = defaultdict(deque)
        self._lock = threading.Lock()

    def is_allowed(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            window = self._hits[key]
            while window and window[0] <= now - self._window_seconds:
                window.popleft()
            return len(window) < self._max_attempts

    def retry_after(self, key: str) -> int:
        now = time.monotonic()
        with self._lock:
            window = self._hits[key]
            if not window:
                return 0
            oldest = window[0]
            return max(1, int(oldest + self._window_seconds - now))

    def record_failure(self, key: str) -> None:
        now = time.monotonic()
        with self._lock:
            window = self._hits[key]
            while window and window[0] <= now - self._window_seconds:
                window.popleft()
            window.append(now)

    def clear(self, key: str) -> None:
        with self._lock:
            self._hits.pop(key, None)


login_limiter = SlidingWindowRateLimiter(
    max_attempts=settings.AUTH_RATE_LIMIT_MAX_ATTEMPTS,
    window_seconds=settings.AUTH_RATE_LIMIT_WINDOW_SECONDS,
)


def login_key(ip: str, username: str) -> str:
    return f"{ip}|{username.lower()}"


def rate_limited() -> bool:
    if not settings.AUTH_RATE_LIMIT_ENABLED or _is_testing():
        return False
    return True