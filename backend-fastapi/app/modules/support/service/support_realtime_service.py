"""The /ws/support-tickets socket: subscribe to a ticket, receive its changes."""

import asyncio
import json
import re
import threading
from datetime import UTC, datetime
from types import SimpleNamespace
from urllib.parse import unquote

import jwt
from fastapi import WebSocket, WebSocketDisconnect
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from app.core import sse
from app.common.guards.auth import authenticate
from app.common.filters.errors import ApiError

SESSION_ENDED_CODE = 4401
_END = object()

_clients: set = set()
_lock = threading.Lock()


class Client:
    def __init__(self, user, token: str):
        payload = jwt.decode(token, options={"verify_signature": False})
        self.user = user
        self.session_id = payload.get("jti")
        expires = payload.get("exp")
        self.expires = expires if isinstance(expires, (int, float)) else None
        self.rooms: set[str] = set()
        self.loop = asyncio.get_running_loop()
        self.queue: asyncio.Queue = asyncio.Queue()

    def send(self, message: dict) -> None:
        if not self.loop.is_closed():
            body = json.dumps(message, separators=(",", ":"), ensure_ascii=False)
            self.loop.call_soon_threadsafe(self.queue.put_nowait, body)


def broadcast(ticket_id: str, payload: dict) -> None:
    """Callable from any thread. An internal note reaches platform admins only."""
    internal = (payload.get("message") or {}).get("isInternal") is True
    with _lock:
        clients = list(_clients)
    for client in clients:
        if ticket_id in client.rooms and (not internal or client.user.type == "ADMIN"):
            client.send(payload)


def _cookies(header: str) -> dict[str, str]:
    cookies = {}
    for item in header.split(";"):
        name, _, value = item.strip().partition("=")
        if name.strip():
            cookies[name.strip()] = unquote(value)
    return cookies


def _cookie_names(host: str, root: str) -> list[str]:
    hostname = host.split(":")[0].lower()
    scope = None
    if hostname and hostname not in ("localhost", root, "klinivate.com"):
        scope = hostname.split(".")[0]
    scope = "admin" if not scope or scope == "www" else scope
    return [f"auth_token__{scope}", "auth_token"]


def _token(websocket: WebSocket) -> str | None:
    header = websocket.headers.get("authorization", "")
    if header.startswith("Bearer "):
        return header[len("Bearer "):]
    cookies = _cookies(websocket.headers.get("cookie", ""))
    root = next(iter(websocket.app.state.settings.root_domains), "localhost")
    for name in _cookie_names(websocket.headers.get("host", ""), root.lower()):
        if cookies.get(name):
            return cookies[name]
    return None


def _identify(app, token: str):
    """The same rules as an HTTP request, for staff and platform users only."""
    request = SimpleNamespace(app=app, headers={"authorization": f"Bearer {token}"})
    user = authenticate(request)
    return user if user.type in ("TENANT", "ADMIN") else None


def _still_valid(engine, client: Client) -> bool:
    if client.expires is not None and client.expires <= datetime.now(UTC).timestamp():
        return False
    return not client.session_id or sse._session_open(engine, client.session_id)


async def serve(websocket: WebSocket, assert_access) -> None:
    token = _token(websocket)
    user = None
    if token and re.fullmatch(r"\S+", token):
        try:
            user = await run_in_threadpool(_identify, websocket.app, token)
        except ApiError:
            user = None
    if not user:
        try:
            await websocket.send_denial_response(Response(status_code=401))
        except RuntimeError:  # the server cannot answer an upgrade with a status
            await websocket.close(1008)
        return
    await websocket.accept()
    engine = websocket.app.state.engine
    client = Client(user, token)
    with _lock:
        _clients.add(client)

    async def write() -> None:
        while True:
            body = await client.queue.get()
            if body is _END:
                await websocket.close(SESSION_ENDED_CODE, "Session ended")
                return
            await websocket.send_text(body)

    async def sweep() -> None:
        while True:
            await asyncio.sleep(sse.RECHECK_SECONDS)
            if not await run_in_threadpool(_still_valid, engine, client):
                end()

    def end() -> None:
        client.rooms.clear()
        client.queue.put_nowait(_END)

    client.send({"type": "connected"})
    tasks = [asyncio.create_task(write()), asyncio.create_task(sweep())]
    try:
        while True:
            message = await websocket.receive()
            if message["type"] == "websocket.disconnect":
                break
            raw = message.get("text")
            if raw is None:
                raw = (message.get("bytes") or b"").decode("utf-8", "replace")
            try:
                payload = json.loads(raw)
                ticket_id = payload["ticketId"] if payload["type"] == "subscribe" else None
            except (ValueError, KeyError, TypeError):
                continue
            if not ticket_id:
                continue
            if not await run_in_threadpool(_still_valid, engine, client):
                end()
                continue
            try:
                await run_in_threadpool(assert_access, engine, user, ticket_id)
            except Exception:  # NestJS answers a refused subscription with silence
                continue
            client.rooms.add(ticket_id)
            client.send({"type": "subscribed", "ticketId": ticket_id})
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        with _lock:
            _clients.discard(client)
        for task in tasks:
            task.cancel()
