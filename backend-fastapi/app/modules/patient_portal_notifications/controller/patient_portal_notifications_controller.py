"""/api/v1/patient-portal/notifications"""

import asyncio
from datetime import UTC, datetime

import jwt
from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool

from app.core import sse
from app.common.guards.auth import User
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.modules.patient_portal_auth.service.patient_portal_auth_common_service import patient_only
from app.modules.patient_portal_notifications.service import patient_portal_notifications_service as service
from app.modules.patient_portal_notifications.entity.patient_portal_notifications_entity import CONNECTED

router = APIRouter(prefix="/api/v1/patient-portal/notifications",
                   tags=["patient-portal-notifications"])


@router.get("")
def notifications(request: Request, user: User = Depends(patient_only)):
    rows, meta, links = service.list_notifications(request, user, parse_query(request))
    return paginated(rows, meta, links, "Patient notifications retrieved successfully")


@router.get("/stream")
async def stream(request: Request, user: User = Depends(patient_only)):
    await run_in_threadpool(service.check_patient, request.app.state.engine, user.id)
    token = request.headers.get("authorization", "").partition(" ")[2].strip()
    expires = jwt.decode(token, options={"verify_signature": False}).get("exp")

    async def body():
        entry = service.hub.subscribe(user.id)
        try:
            yield sse.event(CONNECTED, {"type": CONNECTED, "patientId": user.id,
                                        "timestamp": sse.now()})
            while True:
                # The stream ends with the token; patients have no revocable session.
                left = expires - datetime.now(UTC).timestamp() if expires else None
                if left is not None and left <= 0:
                    return
                wait = sse.HEARTBEAT_SECONDS if left is None else min(left, sse.HEARTBEAT_SECONDS)
                try:
                    yield await asyncio.wait_for(entry[1].get(), wait)
                except TimeoutError:
                    yield ": keep-alive\n\n"
        finally:
            service.hub.unsubscribe(user.id, entry)

    return StreamingResponse(body(), media_type="text/event-stream", headers=sse.HEADERS)


@router.patch("/read-all")
def read_all(request: Request, user: User = Depends(patient_only)):
    data = service.mark_all_read(request, user)
    return success(data, "Patient notifications marked as read")


@router.patch("/{notification_id}/read")
def read(notification_id: str, request: Request, user: User = Depends(patient_only)):
    data = service.mark_read(request, user, notification_id)
    return success(data, "Patient notification marked as read")


@router.delete("/{notification_id}")
def delete(notification_id: str, request: Request, user: User = Depends(patient_only)):
    data = service.delete(request, user, notification_id)
    return success(data, "Patient notification deleted successfully")
