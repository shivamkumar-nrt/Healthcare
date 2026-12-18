"""Server-sent event streams: appointments queue/stream and calendar/stream, pharmacy queue/stream."""

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.modules.appointments.dto import appointments_dto as query_dto
from app.modules.appointments.service import appointments_reads_service as reads
from app.modules.appointments.repository import appointments_repository as db
from app.modules.realtime_streams.service import realtime_streams_service as service
from app.modules.realtime_streams.dto.realtime_streams_dto import CALENDAR
from app.modules.realtime_streams.entity.realtime_streams_entity import SSE_HEADERS, STREAM_HEADERS

OPD = require_permission("tenant:opd.appointment:booking", "tenant:opd.consultation:emr",
                         "tenant:opd.consultation:view")
PHARMACY = require_permission("tenant:pharmacy.inventory:stock",
                              "tenant:pharmacy.dispensing:issue")

router = APIRouter(tags=["tenant-appointments"])


def _stream(generator, headers=STREAM_HEADERS) -> StreamingResponse:
    return StreamingResponse(generator, headers=headers)


def _read(request: Request, function, *args):
    with request.app.state.engine.connect() as conn:
        return function(conn, request, *args)


@router.get("/api/v1/appointments/queue/stream")
def queue_stream(request: Request, user: User = Depends(OPD)):
    query = query_dto.read(request, query_dto.QUEUE)
    day = query.get("appointmentDate")
    return _stream(service.snapshots(
        request, user, "queue.snapshot", lambda: _read(request, reads.queue, user, query),
        lambda event: event["appointmentDate"] == (day or db.today_utc())))


@router.get("/api/v1/appointments/calendar/stream")
def calendar_stream(request: Request, user: User = Depends(OPD)):
    query = query_dto.read(request, CALENDAR)
    # @Transform(value === true || value === 'true'): anything else is false.
    query["includeAllDoctors"] = request.query_params.getlist("includeAllDoctors") == ["true"]
    _, date_from, date_to = service.calendar_range(query)
    return _stream(service.snapshots(
        request, user, "calendar.snapshot",
        lambda: _read(request, service.calendar_snapshot, user, query),
        lambda event: date_from <= event["appointmentDate"] <= date_to))


@router.get("/api/v1/pharmacy/queue/stream")
def pharmacy_queue_stream(request: Request, user: User = Depends(PHARMACY)):
    return _stream(service.pharmacy_events(request, user), SSE_HEADERS)
