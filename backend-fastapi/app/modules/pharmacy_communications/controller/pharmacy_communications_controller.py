"""TenantPharmacyCommunicationsController: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.core.pharmacy_core2 import PREFIX, allow, read
from app.core.pharmacy_http import ok, query_dto
from app.core.pharmacy_values import plain
from app.common.interceptors.response import paginated
from app.modules.pharmacy_communications.service import pharmacy_communications_service as service
from app.modules.pharmacy_communications.dto.pharmacy_communications_dto import LOG, RANGE
from app.modules.pharmacy_communications.entity.pharmacy_communications_entity import READ_PERMISSIONS

ISSUE = allow("dispensing:issue")
CHANNELS_READ = require_permission(*READ_PERMISSIONS)

router = APIRouter(prefix=f"{PREFIX}/communications", tags=["tenant-pharmacy"])


@router.get("/log")
def message_log(request: Request, user: User = Depends(ISSUE)):
    query = query_dto(request, user, LOG, number="page limit")
    rows, meta, links = service.message_log(
        request.app.state.engine, user, query, parse_query(request))
    return plain(paginated(rows, meta, links, "Message log retrieved"))


@router.get("/summary")
def summary(request: Request, user: User = Depends(ISSUE)):
    query = query_dto(request, user, RANGE)
    period, where, params = service.log_filters(user, query)
    return ok(read(request, lambda c: service.summary(c, period, where, params)),
              "Message summary retrieved")


@router.get("/channels")
def channels(request: Request, user: User = Depends(CHANNELS_READ)):
    query_dto(request, user)
    return ok(read(request, lambda c: service.channel_status(c, user.tenant_id)),
              "Channel status retrieved")
