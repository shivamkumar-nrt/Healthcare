"""TenantPharmacyController: the `masters` routes."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import body_of, dto_query, pipe_uuid
from app.common.interceptors.response import success
from app.modules.pharmacy_core_masters.service import pharmacy_core_masters_service as service
from app.modules.pharmacy_core_masters.dto.pharmacy_core_masters_dto import CONVERT, CREATE, MERGE, QUERY, UPDATE, transform

READ = require_permission(
    "tenant:pharmacy.inventory:stock", "tenant:pharmacy.inventory:expiry",
    "tenant:pharmacy.dispensing:issue", "tenant:pharmacy.inventory:purchase")
WRITE = require_permission("tenant:pharmacy.inventory:stock")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


@router.get("/masters")
def list_records(request: Request, user: User = Depends(READ)):
    raw = service.scope_query(request, user)
    if "includeRetired" in raw:
        raw["includeRetired"] = bool(raw["includeRetired"])
    query = dto_query(raw, QUERY, numbers=("page", "limit"))
    data = service.list_masters(request, user, query)
    return success(data, "Master records retrieved successfully")


@router.get("/masters/summary")
def summary(request: Request, user: User = Depends(READ)):
    service.scope_query(request, user)
    data = service.get_summary(request, user)
    return success(data, "Master summary retrieved successfully")


@router.get("/masters/convert")
def convert(request: Request, user: User = Depends(READ)):
    query = dto_query(service.scope_query(request, user), CONVERT, numbers=("quantity",))
    data = service.convert_units(request, user, query)
    return success(data, "Quantity converted successfully")


@router.post("/masters", status_code=201)
async def create(request: Request, user: User = Depends(WRITE)):
    body = transform(await body_of(request))

    def run():
        check(body, CREATE)
        data = service.create_master(request, user, body)
        return success(data, "Master record created successfully")
    return await run_in_threadpool(run)


@router.put("/masters/{record_id}")
async def update(record_id: str, request: Request, user: User = Depends(WRITE)):
    body = transform(await body_of(request))

    def run():
        check(body, UPDATE)
        pipe_uuid(record_id)
        data = service.update_master(request, user, record_id, body)
        return success(data, "Master record updated successfully")
    return await run_in_threadpool(run)


@router.delete("/masters/{record_id}")
def delete(record_id: str, request: Request, user: User = Depends(WRITE)):
    pipe_uuid(record_id)
    data = service.delete_master(request, user, record_id)
    return success(data, "Master record deleted successfully")


@router.post("/masters/{record_id}/merge", status_code=201)
async def merge(record_id: str, request: Request, user: User = Depends(WRITE)):
    body = await body_of(request)

    def run():
        check(body, MERGE)
        pipe_uuid(record_id)
        data = service.merge_masters(request, user, record_id, body["intoId"])
        return success(data, "Master records merged successfully")
    return await run_in_threadpool(run)
