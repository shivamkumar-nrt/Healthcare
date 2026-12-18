"""Global limit: 100 requests a minute per route, per tenant and client IP.

In-memory and per process, like the NestJS throttler's default store.
"""

import math
import os
import threading
import time
from collections import deque

from fastapi import Request

from app.common.filters.errors import ApiError

LIMIT = 100
WINDOW_SECONDS = 60


class Throttle:
    def __init__(self, limit: int = LIMIT, window: int = WINDOW_SECONDS):
        self.limit = limit
        self.window = window
        # key -> [hit times, blocked-until or None]; mirrors @nestjs/throttler's in-memory store:
        # each hit lives `window` seconds, going over the limit blocks the key for a full window
        # (blockDuration defaults to ttl), blocked requests are not counted, and the block's end
        # clears the count.
        self._hits: dict[str, list] = {}
        self._lock = threading.Lock()
        self._next_sweep = 0.0

    def hit(self, key: str) -> int | None:
        """Counts a request. Returns the seconds to wait once over the limit."""
        now = time.monotonic()
        with self._lock:
            if now >= self._next_sweep:
                self._hits = {k: v for k, v in self._hits.items()
                              if v[1] is not None or (v[0] and v[0][-1] + self.window > now)}
                self._next_sweep = now + self.window
            state = self._hits.setdefault(key, [deque(), None])
            times, blocked_until = state
            if blocked_until is not None and blocked_until - now <= 0:
                times.clear()
                state[1] = blocked_until = None
            while times and times[0] + self.window <= now:
                times.popleft()
            if blocked_until is None:
                times.append(now)
                if len(times) > self.limit:
                    state[1] = blocked_until = now + self.window
            if blocked_until is None:
                return None
            # Rounded first: (now + window) - now can come out a hair over the window, and
            # ceil would then report one second (and, at 900s, one minute) too many.
            return math.ceil(round(blocked_until - now, 3))


def tracker(request: Request) -> str:
    """Client key for rate limits.

    Forwarding headers are client-controlled, so they count only when the app sits behind
    a proxy that overwrites them: set TRUST_PROXY_HEADERS=true then. Otherwise the socket
    address is used, and a caller cannot dodge a limit by rotating header values.
    """
    if os.environ.get("TRUST_PROXY_HEADERS", "").strip().lower() == "true":
        tenant = request.headers.get("x-tenant-subdomain", "").strip() or "admin"
        for header in ("cf-connecting-ip", "x-real-ip", "x-forwarded-for"):
            ip = request.headers.get(header, "").split(",")[0].strip()
            if ip:
                return f"{tenant}:{ip}"
        return f"{tenant}:{request.client.host if request.client else 'unknown'}"
    return f"direct:{request.client.host if request.client else 'unknown'}"


def enforce_throttle(request: Request) -> None:
    route = request.scope.get("route")
    key = f"{request.method} {getattr(route, 'path', request.url.path)} {tracker(request)}"
    wait = request.app.state.throttle.hit(key)
    if wait is None:
        return
    if wait < 60:
        amount, unit = max(1, wait), "second"
    else:
        amount, unit = math.ceil(wait / 60), "minute"
    plural = "" if amount == 1 else "s"
    raise ApiError(
        429,
        f"Too many attempts. Please wait {amount} {unit}{plural} and try again.",
        {"Retry-After": str(wait)},
    )


class PostgresThrottle:
    """Same contract as Throttle.hit, but shared by every worker/instance (THROTTLE_STORE=postgres).

    One row per key in security_throttle (created lazily): hits = jsonb array of epoch seconds,
    blocked_until = timestamptz. Rows are locked FOR UPDATE so concurrent hits count exactly.
    """

    def __init__(self, engine, limit: int = LIMIT, window: int = WINDOW_SECONDS):
        self.engine, self.limit, self.window = engine, limit, window
        self._ready = False
        self._lock = threading.Lock()
        self._last_sweep = 0.0

    def _ensure(self, conn) -> None:
        if self._ready:
            return
        from sqlalchemy import text
        conn.execute(text("CREATE TABLE IF NOT EXISTS security_throttle ("
                          "key text PRIMARY KEY, hits jsonb NOT NULL DEFAULT '[]'::jsonb, "
                          "blocked_until timestamptz, updated_at timestamptz NOT NULL DEFAULT now())"))
        self._ready = True

    def hit(self, key: str) -> int | None:
        import json
        from sqlalchemy import text
        key = f"{self.limit}/{self.window}:{key}"
        now = time.time()
        with self._lock, self.engine.begin() as conn:
            self._ensure(conn)
            conn.execute(text("INSERT INTO security_throttle (key) VALUES (:k) ON CONFLICT DO NOTHING"),
                         {"k": key})
            row = conn.execute(text("SELECT hits, extract(epoch FROM blocked_until) AS b "
                                    "FROM security_throttle WHERE key = :k FOR UPDATE"),
                               {"k": key}).one()
            times = [t for t in (row.hits or []) if t + self.window > now]
            blocked = float(row.b) if row.b is not None else None
            if blocked is not None and blocked - now <= 0:
                times, blocked = [], None
            if blocked is None:
                times.append(now)
                if len(times) > self.limit:
                    blocked = now + self.window
            conn.execute(text("UPDATE security_throttle SET hits = CAST(:h AS jsonb), "
                              "blocked_until = to_timestamp(:b), updated_at = now() WHERE key = :k"),
                         {"k": key, "h": json.dumps(times), "b": blocked})
            if now - self._last_sweep > self.window:
                self._last_sweep = now
                conn.execute(text("DELETE FROM security_throttle WHERE updated_at < now() - "
                                  "make_interval(secs => :s) AND (blocked_until IS NULL "
                                  "OR blocked_until < now())"), {"s": self.window * 2})
        if blocked is None:
            return None
        return math.ceil(round(blocked - now, 3))


def make_throttle(engine=None, limit: int = LIMIT, window: int = WINDOW_SECONDS):
    """Memory store by default; THROTTLE_STORE=postgres shares counters across instances."""
    if os.environ.get("THROTTLE_STORE", "memory").strip().lower() == "postgres" and engine is not None:
        return PostgresThrottle(engine, limit, window)
    return Throttle(limit, window)
