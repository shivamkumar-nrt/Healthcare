"""The /ws/live-chat socket, and who counts as online. Port of LiveChatRealtimeService."""

import asyncio
import json
import os
import re
import threading
import time
from datetime import UTC, datetime
from types import SimpleNamespace
from urllib.parse import unquote

import jwt
from fastapi import WebSocket, WebSocketDisconnect
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from app.core import sse
from app.common.guards.auth import _patient_is_open, authenticate
from app.common.filters.errors import ApiError

SESSION_ENDED_CODE = 4401
# How long a chat call over HTTP keeps someone "online".
HTTP_PRESENCE_SECONDS = 30
_END = object()

_clients: set = set()
_recent: dict = {}
_lock = threading.Lock()


class Client:
    def __init__(self, user, token: str):
        payload = jwt.decode(token, options={"verify_signature": False})
        self.user = user
        self.session_id = payload.get("jti") if user.type != "PATIENT" else None
        expires = payload.get("exp")
        self.expires = expires if isinstance(expires, (int, float)) else None
        self.rooms: set[str] = set()
        self.open = True
        self.loop = asyncio.get_running_loop()
        self.queue: asyncio.Queue = asyncio.Queue()

    def send(self, message: dict) -> None:
        if not self.loop.is_closed():
            body = json.dumps(message, separators=(",", ":"), ensure_ascii=False)
            self.loop.call_soon_threadsafe(self.queue.put_nowait, body)


def _open_clients() -> list:
    with _lock:
        return [c for c in _clients if c.open]


def broadcast(conversation_id: str, payload: dict, skip: tuple | None = None) -> None:
    """Callable from any thread. `skip` is (user id, user type): nobody sees their own typing."""
    for client in _open_clients():
        if conversation_id in client.rooms and (client.user.id, client.user.type) != skip:
            client.send(payload)


def mark_active(user_id: str, user_type: str, tenant_id: str | None) -> None:
    with _lock:
        _recent[(user_type, tenant_id or "", user_id)] = time.monotonic()


def _present(match) -> bool:
    """An open socket, or a chat call over HTTP within the presence window."""
    if any(match(c.user.id, c.user.type, c.user.tenant_id) for c in _open_clients()):
        return True
    now = time.monotonic()
    with _lock:
        for key, seen in list(_recent.items()):
            if now - seen > HTTP_PRESENCE_SECONDS:
                del _recent[key]
            elif match(key[2], key[0], key[1] or None):
                return True
    return False


def is_user_online(user_id: str) -> bool:
    return _present(lambda u, kind, _: u == user_id and kind != "PATIENT")


def is_patient_online(patient_id: str) -> bool:
    return _present(lambda u, kind, _: u == patient_id and kind == "PATIENT")


def is_any_tenant_user_online(tenant_id: str, except_user_id: str | None = None) -> bool:
    return _present(lambda u, kind, t: kind == "TENANT" and t == tenant_id and u != except_user_id)


def is_any_admin_online() -> bool:
    return _present(lambda _u, kind, _t: kind == "ADMIN")


def is_user_in_conversation(conversation_id: str, user_id: str) -> bool:
    return any(c.user.id == user_id and c.user.type != "PATIENT" and conversation_id in c.rooms
               for c in _open_clients())


def is_patient_in_conversation(conversation_id: str, patient_id: str) -> bool:
    return any(c.user.id == patient_id and c.user.type == "PATIENT" and conversation_id in c.rooms
               for c in _open_clients())


def _cookies(header: str) -> dict[str, str]:
    cookies = {}
    for item in header.split(";"):
        name, _, value = item.strip().partition("=")
        if name.strip():
            cookies[name.strip()] = unquote(value)
    return cookies


def _cookie_names(host: str, as_patient: bool) -> list[str]:
    if as_patient:
        return ["auth_token__patient", "auth_token"]
    root = (os.environ.get("NEXT_PUBLIC_ROOT_DOMAIN") or "localhost").lower()
    hostname = host.split(":")[0].lower()
    scope = None
    if hostname and hostname not in ("localhost", root, "klinivate.com"):
        scope = hostname.split(".")[0]
    scope = (scope or "").strip()
    scope = "admin" if not scope or scope == "www" else scope
    names = [f"auth_token__{scope}"]
    if scope == "patient":
        names.append("auth_token__patient")
    return list(dict.fromkeys([*names, "auth_token"]))


def _token(websocket: WebSocket, as_patient: bool) -> str | None:
    header = websocket.headers.get("authorization", "")
    if header.startswith("Bearer "):
        return header[len("Bearer "):]
    cookies = _cookies(websocket.headers.get("cookie", ""))
    for name in _cookie_names(websocket.headers.get("host", ""), as_patient):
        if cookies.get(name):
            return cookies[name]
    return None


def _identify(app, token: str, as_patient: bool):
    """The same rules as an HTTP request."""
    request = SimpleNamespace(app=app, headers={"authorization": f"Bearer {token}"})
    user = authenticate(request)
    return None if as_patient and user.type != "PATIENT" else user


def _still_valid(engine, client: Client) -> bool:
    if client.expires is not None and client.expires <= datetime.now(UTC).timestamp():
        return False
    if client.user.type == "PATIENT":
        try:
            with engine.connect() as conn:
                return _patient_is_open(conn, client.user.id)
        except Exception:  # a failed re-check must not drop a healthy socket
            return True
    return not client.session_id or sse._session_open(engine, client.session_id)


async def serve(websocket: WebSocket, assert_access) -> None:
    as_patient = websocket.query_params.get("as") == "patient"
    token = _token(websocket, as_patient)
    user = None
    if token and re.fullmatch(r"\S+", token):
        try:
            user = await run_in_threadpool(_identify, websocket.app, token, as_patient)
        except ApiError:
            user = None
        except Exception:  # a subject that is not an id, say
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

    def end() -> None:
        client.open = False
        client.rooms.clear()
        client.queue.put_nowait(_END)

    async def sweep() -> None:
        while True:
            await asyncio.sleep(sse.RECHECK_SECONDS)
            if not await run_in_threadpool(_still_valid, engine, client):
                end()
                return

    async def subscribe(conversation_id: str) -> None:
        if not await run_in_threadpool(_still_valid, engine, client):
            end()
            return
        await run_in_threadpool(assert_access, engine, user, conversation_id)
        client.rooms.add(conversation_id)
        client.send({"type": "subscribed", "conversationId": conversation_id})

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
                kind, conversation_id = payload["type"], payload["conversationId"]
            except (ValueError, KeyError, TypeError):
                continue
            if (kind not in ("subscribe", "typing") or not isinstance(conversation_id, str)
                    or not conversation_id):
                continue
            # NestJS leaves a refusal here as an unhandled rejection; this stays silent.
            try:
                if kind == "subscribe":
                    await subscribe(conversation_id)
                    continue
                if conversation_id not in client.rooms:
                    await subscribe(conversation_id)
            except Exception:
                continue
            broadcast(conversation_id, {
                "type": "typing.updated", "conversationId": conversation_id,
                "userId": user.id, "userType": user.type,
                "isTyping": payload.get("isTyping") is True}, skip=(user.id, user.type))
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        client.open = False
        with _lock:
            _clients.discard(client)
        for task in tasks:
            task.cancel()
