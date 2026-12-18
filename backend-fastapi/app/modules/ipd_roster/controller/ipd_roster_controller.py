"""Nurse roster controller: HTTP routes only."""

import re

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.modules.ipd_beds.service.ipd_beds_common_service import VIEW, body_dto, uuid_param
from app.modules.ipd_roster.service import ipd_roster_service as service
from app.modules.ipd_roster.dto.ipd_roster_dto import ASSIGN_FIELDS, is_day as _day

MANAGE = require_permission("tenant:ipd.roster:manage")
SEE = require_permission(*VIEW, "tenant:ipd.roster:manage")
READ = require_permission(*VIEW)


router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


@router.get("/roster")
def roster(request: Request, user: User = Depends(SEE)):
    q = {k: ",".join(request.query_params.getlist(k))
         for k in ("wardId", "from", "to") if k in request.query_params}
    # The controller drops a value of the wrong shape instead of refusing it.
    ward = q.get("wardId", "")
    ward = ward if re.fullmatch(r"[0-9a-fA-F-]{36}", ward) else None
    first, last = (q[k] if k in q and _day(q[k]) else None for k in ("from", "to"))
    data = service.roster(request, user, ward, first, last)
    return success(data, "Roster retrieved")


@router.get("/wards/{ward_id}/on-duty")
def on_duty(ward_id: str, request: Request, user: User = Depends(SEE)):
    data = service.on_duty(request, user, uuid_param(ward_id))
    return success(data, "On-duty nurses retrieved")


@router.post("/roster", status_code=201)
async def assign(request: Request, user: User = Depends(MANAGE)):
    dto = await body_dto(request, ASSIGN_FIELDS)
    data = await run_in_threadpool(service.assign, request, user, dto)
    return success(data, "Nurse assigned to the shift")


@router.delete("/roster/{shift_id}")
def unassign(shift_id: str, request: Request, user: User = Depends(MANAGE)):
    service.unassign(request, user, uuid_param(shift_id))
    return success(None, "Nurse taken off the shift")


@router.get("/wards/{ward_id}/station-stock")
def station_stock(ward_id: str, request: Request, user: User = Depends(READ)):
    data = service.station_stock(request, user, uuid_param(ward_id))
    return success(data, "Station stock retrieved")
