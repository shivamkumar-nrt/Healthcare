"""Scheduled-job plumbing: daemon threads that start and stop with the app, and a Postgres
advisory lock so that only one worker runs a given tick (@nestjs/schedule has no such need
on one instance; several uvicorn workers do)."""

import logging
import os
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timedelta
from typing import Callable

from sqlalchemy import text
from sqlalchemy.engine import Engine

logger = logging.getLogger("klinivate")


def disabled(*flags: str) -> bool:
    """Off under tests (NODE_ENV=test, or a running pytest) and when any `FLAG=true` is set."""
    if os.environ.get("NODE_ENV") == "test" or "PYTEST_CURRENT_TEST" in os.environ:
        return True
    return any(os.environ.get(flag) == "true" for flag in flags)


@contextmanager
def advisory_lock(engine: Engine, key: int):
    """Yields True when this process holds the lock for the block, False when another does."""
    conn = engine.connect().execution_options(isolation_level="AUTOCOMMIT")
    held = False
    try:
        held = bool(conn.execute(text("SELECT pg_try_advisory_lock(:k)"), {"k": key}).scalar())
        yield held
    finally:
        try:
            if held:
                conn.execute(text("SELECT pg_advisory_unlock(:k)"), {"k": key})
        finally:
            conn.close()


def seconds_to_boundary(period: int, offset: int = 0) -> Callable[[], float]:
    """Seconds until the next wall-clock multiple of `period` (plus `offset`), like a cron."""
    return lambda: period - (time.time() - offset) % period


def seconds_to_local_hour(hour: int) -> Callable[[], float]:
    """Seconds until the next local `hour`:00 (the server's zone, as @Cron uses)."""
    def wait() -> float:
        now = datetime.now()
        target = now.replace(hour=hour, minute=0, second=0, microsecond=0)
        if target <= now:
            target += timedelta(days=1)
        return (target - now).total_seconds()
    return wait


def spawn(name: str, stop: threading.Event, engine: Engine, next_wait: Callable[[], float],
          run: Callable[[], object], lock_key: int | None = None,
          at_start: bool = False) -> threading.Thread:
    """One daemon thread: waits, then runs `run` under the advisory lock, until `stop` is set."""
    def tick() -> None:
        try:
            if lock_key is None:
                run()
                return
            with advisory_lock(engine, lock_key) as held:
                if held:
                    run()
        except Exception as error:
            logger.warning("Scheduled job %s failed: %s", name, type(error).__name__)

    def loop() -> None:
        if at_start and not stop.is_set():
            tick()
        while not stop.wait(next_wait()):
            tick()

    thread = threading.Thread(target=loop, name=name, daemon=True)
    thread.start()
    return thread
