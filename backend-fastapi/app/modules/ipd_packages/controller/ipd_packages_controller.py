"""IPD packages controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.core.query import query_object
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_beds.service.ipd_beds_common_service import body_dto, to_number, uuid_param
from app.modules.ipd_packages.service import ipd_packages_service as service
from app.modules.ipd_packages.dto.ipd_packages_dto import (
    APPLY_FIELDS,
    LIST_FIELDS,
    REMOVE_FIELDS,
    UPSERT_FIELDS,
)

READ = require_permission("tenant:ipd.billing:read")
TARIFF = require_permission("tenant:ipd.billing:tariff")
CHARGE = require_permission("tenant:ipd.billing:charge")

router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


@router.get("/billing/packages")
def list_packages(request: Request, user: User = Depends(READ)):
    query = dict(query_object(request))
    if "all" in query:
        query["all"] = query["all"] == "true"
    dto = check(query, LIST_FIELDS)
    data = service.list_packages(request, user, dto.get("all") is True)
    return success(data, "Packages retrieved")


@router.put("/billing/packages")
async def upsert(request: Request, user: User = Depends(TARIFF)):
    body = await read_json(request)
    if isinstance(body, dict):
        body = dict(body)
        for key in ("price", "gstPercent", "includedDays"):
            if key in body:
                body[key] = to_number(body[key])
    data = await run_in_threadpool(service.upsert, request, user, check(body, UPSERT_FIELDS))
    return success(data, "Package saved")


@router.post("/billing/packages/{package_id}/retire", status_code=201)
def retire(package_id: str, request: Request, user: User = Depends(TARIFF)):
    return success(service.retire(request, user, uuid_param(package_id)), "Package retired")


@router.get("/admissions/{admission_id}/package")
def for_admission(admission_id: str, request: Request, user: User = Depends(READ)):
    data = service.for_admission(request, user, uuid_param(admission_id))
    return success(data, "Package retrieved")


@router.post("/admissions/{admission_id}/package", status_code=201)
async def apply(admission_id: str, request: Request, user: User = Depends(CHARGE)):
    dto = await body_dto(request, APPLY_FIELDS)
    data = await run_in_threadpool(
        service.apply, request, user, uuid_param(admission_id), dto)
    return success(data, "Package applied")


@router.post("/admissions/{admission_id}/package/remove", status_code=201)
async def remove(admission_id: str, request: Request, user: User = Depends(CHARGE)):
    dto = await body_dto(request, REMOVE_FIELDS)
    data = await run_in_threadpool(
        service.remove, request, user, uuid_param(admission_id), dto)
    return success(data, "Package removed")
