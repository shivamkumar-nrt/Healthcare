"""Reusable brute-force backoff for logins, same curve as the patient portal OTP backoff:
the 5th consecutive failure locks the key for 30s, then 60s, 120s ... capped at 300s.

    backoff = LoginBackoff()                     # or LoginBackoff(PostgresBackoffStore(engine))
    wait = backoff.check(key)                    # seconds left, 0 when free
    backoff.failed(key)                          # after a wrong password / code
    backoff.cleared(key)                         # after a successful login

Keys should combine tenant + normalised email (and optionally client IP), e.g.
f"{tenant}:{email.lower()}". THROTTLE_STORE=postgres selects the shared store in make_backoff.
"""

import math
import os
import threading
import time

FREE_ATTEMPTS = 5
BASE_WAIT = 30
MAX_WAIT = 300


def wait_for(count: int) -> int:
    return min(BASE_WAIT * 2 ** (count - FREE_ATTEMPTS), MAX_WAIT) if count >= FREE_ATTEMPTS else 0


class MemoryBackoffStore:
    def __init__(self):
        self._d: dict[str, tuple[int, float]] = {}  # key -> (count, blocked_until epoch)
        self._lock = threading.Lock()

    def get(self, key):
        return self._d.get(key, (0, 0.0))

    def record_failure(self, key, now):
        with self._lock:
            count = self._d.get(key, (0, 0.0))[0] + 1
            wait = wait_for(count)
            self._d[key] = (count, now + wait if wait else 0.0)
            return count

    def clear(self, key):
        self._d.pop(key, None)


class PostgresBackoffStore:
    """Shared across instances; uses the lazily created security_throttle table
    (hits = [count], blocked_until)."""

    def __init__(self, engine):
        self.engine, self._ready = engine, False

    def _ensure(self, conn):
        if not self._ready:
            from sqlalchemy import text
            conn.execute(text("CREATE TABLE IF NOT EXISTS security_throttle ("
                              "key text PRIMARY KEY, hits jsonb NOT NULL DEFAULT '[]'::jsonb, "
                              "blocked_until timestamptz, updated_at timestamptz NOT NULL DEFAULT now())"))
            self._ready = True

    def get(self, key):
        from sqlalchemy import text
        with self.engine.begin() as conn:
            self._ensure(conn)
            row = conn.execute(text("SELECT hits, extract(epoch FROM blocked_until) AS b "
                                    "FROM security_throttle WHERE key = :k"), {"k": f"login:{key}"}).first()
        if not row:
            return (0, 0.0)
        return (int((row.hits or [0])[0]), float(row.b) if row.b is not None else 0.0)

    def record_failure(self, key, now):
        from sqlalchemy import text
        k = f"login:{key}"
        with self.engine.begin() as conn:
            self._ensure(conn)
            conn.execute(text("INSERT INTO security_throttle (key) VALUES (:k) ON CONFLICT DO NOTHING"), {"k": k})
            row = conn.execute(text("SELECT hits FROM security_throttle WHERE key = :k FOR UPDATE"),
                               {"k": k}).one()
            count = int((row.hits or [0])[0]) + 1
            wait = wait_for(count)
            conn.execute(text("UPDATE security_throttle SET hits = CAST(:h AS jsonb), "
                              "blocked_until = CASE WHEN :w > 0 THEN to_timestamp(:b) END, "
                              "updated_at = now() WHERE key = :k"),
                         {"k": k, "h": f"[{count}]", "w": wait, "b": now + wait})
        return count

    def clear(self, key):
        from sqlalchemy import text
        with self.engine.begin() as conn:
            self._ensure(conn)
            conn.execute(text("DELETE FROM security_throttle WHERE key = :k"), {"k": f"login:{key}"})


class LoginBackoff:
    def __init__(self, store=None, clock=time.time):
        self.store, self.clock = store or MemoryBackoffStore(), clock

    def check(self, key: str) -> int:
        """Seconds the caller must still wait (0 = allowed)."""
        _, until = self.store.get(key)
        left = until - self.clock()
        return math.ceil(left) if left > 0 else 0

    def failed(self, key: str) -> int:
        return self.store.record_failure(key, self.clock())

    def cleared(self, key: str) -> None:
        self.store.clear(key)


def make_backoff(engine=None) -> LoginBackoff:
    if os.environ.get("THROTTLE_STORE", "memory").strip().lower() == "postgres" and engine is not None:
        return LoginBackoff(PostgresBackoffStore(engine))
    return LoginBackoff()
