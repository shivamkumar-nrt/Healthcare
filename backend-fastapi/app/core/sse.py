"""Server-sent event streams that end when the caller's session does."""

import asyncio
import json
import threading
from datetime import UTC, datetime

import jwt
from fastapi import Request
from fastapi.responses import StreamingResponse
from sqlalchemy import text
from starlette.concurrency import run_in_threadpool

HEARTBEAT_SECONDS = 25
RECHECK_SECONDS = 60
HEADERS = {"Cache-Control": "no-cache, no-transform", "Connection": "keep-alive",
           "X-Accel-Buffering": "no"}


class Hub:
    """Open streams by key. `publish` may be called from any thread."""

    def __init__(self):
        self._open: dict[str, set] = {}
        self._lock = threading.Lock()

    def subscribe(self, key: str):
        entry = (asyncio.get_running_loop(), asyncio.Queue())
        with self._lock:
            self._open.setdefault(key, set()).add(entry)
        return entry

    def unsubscribe(self, key: str, entry) -> None:
        with self._lock:
            bucket = self._open.get(key, set())
            bucket.discard(entry)
            if not bucket:
                self._open.pop(key, None)

    def publish(self, key: str, name: str, data: dict) -> None:
        with self._lock:
            entries = list(self._open.get(key, ()))
        for loop, queue in entries:
            if not loop.is_closed():
                loop.call_soon_threadsafe(queue.put_nowait, event(name, data))


def event(name: str, data: dict) -> str:
    body = json.dumps(data, separators=(",", ":"), ensure_ascii=False)
    return f"event: {name}\ndata: {body}\n\n"


def now() -> str:
    moment = datetime.now(UTC)
    return f"{moment:%Y-%m-%dT%H:%M:%S}.{moment.microsecond // 1000:03d}Z"


def _claims(request: Request) -> tuple[str | None, float | None]:
    """Session id and expiry of the already verified bearer token."""
    token = request.headers.get("authorization", "").partition(" ")[2].strip()
    payload = jwt.decode(token, options={"verify_signature": False})
    expires = payload.get("exp")
    return payload.get("jti"), expires if isinstance(expires, (int, float)) else None


def _session_open(engine, session_id: str) -> bool:
    try:
        with engine.connect() as conn:
            return bool(conn.execute(text(
                'SELECT 1 FROM user_sessions WHERE id = :id AND "revokedAt" IS NULL'
                ' AND "expiresAt" > now()'), {"id": session_id}).first())
    except Exception:  # a failed re-check must not drop a healthy stream
        return True


def stream(request: Request, hub: Hub, key: str, connected: str) -> StreamingResponse:
    """`connected` names the first event, sent as soon as the stream opens."""
    session_id, expires = _claims(request)
    engine = request.app.state.engine

    async def body():
        entry = hub.subscribe(key)
        clock = asyncio.get_running_loop().time
        heartbeat, recheck = clock() + HEARTBEAT_SECONDS, clock() + RECHECK_SECONDS
        try:
            yield event(connected, {"type": connected, "timestamp": now()})
            while True:
                waits = [heartbeat - clock()]
                if session_id:
                    waits.append(recheck - clock())
                if expires is not None:
                    left = expires - datetime.now(UTC).timestamp()
                    if left <= 0:
                        return
                    waits.append(left)
                try:
                    yield await asyncio.wait_for(entry[1].get(), max(0, min(waits)))
                except TimeoutError:
                    pass
                if clock() >= heartbeat:
                    heartbeat += HEARTBEAT_SECONDS
                    yield ": keep-alive\n\n"
                if session_id and clock() >= recheck:
                    recheck += RECHECK_SECONDS
                    if not await run_in_threadpool(_session_open, engine, session_id):
                        return
        finally:
            hub.unsubscribe(key, entry)

    return StreamingResponse(body(), media_type="text/event-stream", headers=HEADERS)
