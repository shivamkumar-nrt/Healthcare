"""TenantPharmacyController: storage-locations and shelf assignment. Routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.pharmacy_common import body_of, param_id
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.modules.pharmacy_core_storage.service import pharmacy_core_storage_service as service
from app.modules.pharmacy_core_storage.dto.pharmacy_core_storage_dto import transform

READ = require_permission(
    "tenant:pharmacy.inventory:stock", "tenant:pharmacy.inventory:expiry",
    "tenant:pharmacy.dispensing:issue")
WRITE = require_permission("tenant:pharmacy.inventory:stock")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


@router.get("/storage-locations")
def list_locations(request: Request, user: User = Depends(READ)):
    data = service.search(request.app.state.engine, request, user)
    return success(data, "Storage locations retrieved successfully")


@router.post("/storage-locations", status_code=201)
async def create(request: Request, user: User = Depends(WRITE)):
    body = transform(await body_of(request))
    data = await run_in_threadpool(
        service.create_location, request.app.state.engine, request, user, body)
    return success(data, "Storage location added successfully")


@router.patch("/storage-locations/{location_id}")
async def update(location_id: str, request: Request, user: User = Depends(WRITE)):
    body = transform(await body_of(request))
    data = await run_in_threadpool(
        service.update_in_scope, request.app.state.engine, request, user, location_id, body)
    return success(data, "Storage location updated successfully")


@router.delete("/storage-locations/{location_id}")
def delete(location_id: str, request: Request, user: User = Depends(WRITE)):
    param_id(location_id)
    data = service.delete_in_scope(request.app.state.engine, request, user, location_id)
    return success(data, "Storage location deleted successfully")


@router.patch("/medicines/{medicine_id}/storage-location")
async def assign(medicine_id: str, request: Request, user: User = Depends(WRITE)):
    body = await body_of(request)
    data = await run_in_threadpool(
        service.assign_shelf, request.app.state.engine, request, user, medicine_id, body)
    return success(data, "Storage location assigned")
