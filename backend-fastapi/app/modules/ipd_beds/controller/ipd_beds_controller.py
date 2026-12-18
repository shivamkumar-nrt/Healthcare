"""IPD bed board controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import Field, check
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_beds.service import ipd_beds_service as service
from app.modules.ipd_beds.dto.ipd_beds_dto import QUERY, RESERVE, STATUS
from app.modules.ipd_beds.service.ipd_beds_common_service import body_dto, query_dto, uuid_param

LIST = require_permission("tenant:ipd.admission:create", "tenant:ipd.admission:transfer",
                          "tenant:ipd.bed:allocation")
BOARD = require_permission("tenant:ipd.bed:occupancy", "tenant:ipd.bed:allocation")
SUMMARY = require_permission("tenant:ipd.admission:create", "tenant:ipd.bed:occupancy",
                             "tenant:ipd.bed:allocation")
ALLOCATE = require_permission("tenant:ipd.bed:allocation")
OCCUPANCY = require_permission("tenant:ipd.bed:occupancy")

router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


@router.get("/beds")
def list_beds(request: Request, user: User = Depends(LIST)):
    data = service.list_beds(request, user, query_dto(request, QUERY))
    return success(data, "Beds retrieved successfully")


@router.get("/bed-board")
def bed_board(request: Request, user: User = Depends(BOARD)):
    data = service.bed_board(request, user, query_dto(request, QUERY))
    return success(data, "Bed board retrieved successfully")


@router.get("/occupancy-summary")
def occupancy_summary(request: Request, user: User = Depends(SUMMARY)):
    query = query_dto(request, QUERY)
    data = service.occupancy_summary(request, user, query.get("branchId"))
    return success(data, "Occupancy retrieved successfully")


@router.post("/beds/{bed_id}/reservation", status_code=201)
async def reserve_bed(bed_id: str, request: Request, user: User = Depends(ALLOCATE)):
    body = await read_json(request)
    dto = check(body, RESERVE)
    bed_id = uuid_param(bed_id)
    data = await run_in_threadpool(service.reserve_bed, request, user, bed_id, dto)
    return success(data, "Bed reserved successfully")


@router.delete("/beds/{bed_id}/reservation")
def cancel_reservation(bed_id: str, request: Request, user: User = Depends(ALLOCATE)):
    data = service.cancel_reservation(request, user, uuid_param(bed_id))
    return success(data, "Reservation cancelled successfully")


@router.patch("/beds/{bed_id}/status")
async def update_status(bed_id: str, request: Request, user: User = Depends(OCCUPANCY)):
    body = await read_json(request)
    fields = STATUS
    if not isinstance(body, dict) or body.get("status") != "Out of Service":
        # @ValidateIf: a note is only checked when the bed goes out of service.
        fields = {**STATUS, "note": Field(optional=True)}
    dto = check(body, fields)
    bed_id = uuid_param(bed_id)
    data = await run_in_threadpool(
        service.update_status, request, user, bed_id, dto)
    return success(data, "Bed status updated successfully")
