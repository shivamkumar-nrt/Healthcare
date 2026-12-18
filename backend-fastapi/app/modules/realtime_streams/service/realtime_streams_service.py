"""Server-sent events: the OPD queue and calendar snapshots and the pharmacy queue pushes.

Ports AppointmentsService.streamQueue / streamCalendar / getCalendarStreamSnapshot and the
`queue/stream` handler of the pharmacy controller. Events come from app.core.realtime.
"""

import asyncio
import json
from datetime import UTC, datetime

from starlette.concurrency import run_in_threadpool

from app.core import realtime
from app.common.guards import auth
from app.common.interceptors.response import iso_utc
from app.modules.appointments.service import appointments_mapper_service as mapper
from app.modules.appointments.service import appointments_reads_service as reads
from app.modules.appointments.repository import appointments_repository as db
from app.modules.realtime_streams.repository import realtime_streams_repository as repo
from app.modules.realtime_streams.entity.realtime_streams_entity import HEARTBEAT_SECONDS


def dumps(value) -> str:
    """JSON.stringify."""
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), default=str)


def now_iso() -> str:
    return iso_utc(datetime.now(UTC).replace(tzinfo=None))


def calendar_range(query: dict) -> tuple[str, str, str]:
    """resolveCalendarDateRange: (appointmentDate, dateFrom, dateTo)."""
    fallback = query.get("appointmentDate") or db.today_utc()
    date_from = query.get("dateFrom") or fallback
    date_to = query.get("dateTo") or query.get("dateFrom") or fallback
    return (fallback, date_from, date_to) if date_from <= date_to else (fallback, date_to, date_from)


def calendar_snapshot(conn, request, user, query: dict) -> dict:
    """getCalendarStreamSnapshot: a day or range of appointments, as the list draws them."""
    doctor = query.get("doctorId") if query.get("includeAllDoctors") else (
        reads.doctor_scope(user) or query.get("doctorId"))
    day, date_from, date_to = calendar_range(query)
    from app.core.branches import branch_filter_ids
    scoped = branch_filter_ids(conn, user, reads.active_branch(request), query.get("branchId"))
    search = (query.get("search") or "").strip().lower()
    found = repo.calendar_appointment_ids(conn, user.tenant_id, date_from, date_to, scoped,
                                          doctor, search)
    items = mapper.load(conn, [str(r["id"]) for r in found], departed_doctors=True)
    return {"appointmentDate": day, "dateFrom": date_from, "dateTo": date_to,
            "items": reads._list_items(conn, user.tenant_id, items)}


def _alive(engine, payload: dict) -> bool:
    """The guard checked the session when the stream opened; this is the later look."""
    expires = payload.get("exp")
    if isinstance(expires, (int, float)) and expires <= datetime.now(UTC).timestamp():
        return False
    session = payload.get("jti")
    if not session or payload.get("type") == "PATIENT":
        return True
    with engine.connect() as conn:
        row = repo.session_state(conn, session)
    return bool(row) and not row["revokedAt"] and row["expiresAt"] > datetime.now(UTC)


async def snapshots(request, user, name: str, snapshot, wants):
    """The snapshot stream of one OPD screen: a frame now, and another whenever a matching
    appointment changes; a comment every 25 seconds keeps the connection from going idle."""
    engine = request.app.state.engine
    payload = auth._decode(request, request.app.state.settings.jwt_secret)
    hub = realtime.appointments
    subscription = hub.subscribe(user.tenant_id)
    version = 0

    async def frame() -> str:
        nonlocal version
        data = await run_in_threadpool(snapshot)
        version += 1
        body = dumps({"event": name, "ts": now_iso(), "version": version, "data": data})
        return f"event: {name}\ndata: {body}\n\n"

    try:
        yield await frame()
        while True:
            try:
                event = await asyncio.wait_for(subscription.queue.get(), HEARTBEAT_SECONDS)
            except TimeoutError:
                if not await run_in_threadpool(_alive, engine, payload):
                    return
                yield ": keep-alive\n\n"
                continue
            if wants(event):
                yield await frame()
    finally:
        hub.unsubscribe(user.tenant_id, subscription)


async def pharmacy_events(request, user):
    """Event names and record ids only: the listener refetches what it may see."""
    engine = request.app.state.engine
    payload = auth._decode(request, request.app.state.settings.jwt_secret)
    subscription = realtime.pharmacy_queue.subscribe(user.tenant_id)
    last = 0
    try:
        yield "\n"
        while True:
            try:
                event = await asyncio.wait_for(subscription.queue.get(), HEARTBEAT_SECONDS)
            except TimeoutError:
                if not await run_in_threadpool(_alive, engine, payload):
                    return
                last += 1
                yield f"event: heartbeat\nid: {last}\ndata: {{}}\n\n"
                continue
            last += 1
            yield f"id: {last}\ndata: {dumps(event)}\n\n"
    finally:
        realtime.pharmacy_queue.unsubscribe(user.tenant_id, subscription)
