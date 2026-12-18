"""Biomedical masters controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import biomedical as bme
from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.ipd_second import uuid_pipe
from app.common.interceptors.response import success
from app.core.tenant_context import with_tenant
from app.common.pipes.validation import read_json
from app.modules.biomedical_masters.service import biomedical_masters_service as service
from app.modules.biomedical_masters.dto.biomedical_masters_dto import (
    ACTIVE, CATEGORY, CATEGORY_CHANGES, INACTIVE_QUERY, SETTINGS, VENDOR, VENDOR_CHANGES)

PICKERS = with_tenant(require_permission(*bme.VIEW_PERMISSIONS, bme.TICKET_CREATE))
VIEWERS = with_tenant(require_permission(*bme.VIEW_PERMISSIONS))
MANAGE = with_tenant(require_permission(bme.EQUIPMENT_MANAGE))
VENDOR_MANAGE = with_tenant(require_permission(bme.EQUIPMENT_MANAGE, bme.MAINTENANCE_MANAGE))

router = APIRouter(prefix="/api/v1/biomedical", tags=["biomedical"])


def _flag(request: Request) -> bool:
    query = check(bme.prepare(bme.query_dict(request), {"all": bme.to_bool}), INACTIVE_QUERY)
    return bool(query.get("all"))


async def _body(request: Request, fields: dict, changes: dict, item_id: str | None = None) -> dict:
    dto = check(bme.prepare(await read_json(request), changes), fields)
    if item_id is not None:
        uuid_pipe(item_id)
    return dto


@router.get("/categories")
def categories(request: Request, user: User = Depends(PICKERS)):
    show_all = _flag(request)
    return success(service.list_categories(request, user, show_all), "Categories retrieved")


@router.post("/categories", status_code=201)
async def add_category(request: Request, user: User = Depends(MANAGE)):
    dto = await _body(request, CATEGORY, CATEGORY_CHANGES)
    return success(await run_in_threadpool(service.create_category, request, user, dto),
                   "Category added")


@router.put("/categories/{category_id}")
async def edit_category(category_id: str, request: Request, user: User = Depends(MANAGE)):
    dto = await _body(request, CATEGORY, CATEGORY_CHANGES, category_id)
    return success(await run_in_threadpool(
        service.update_category, request, user, category_id, dto), "Category saved")


@router.patch("/categories/{category_id}/active")
async def category_active(category_id: str, request: Request, user: User = Depends(MANAGE)):
    dto = await _body(request, ACTIVE, {}, category_id)
    return success(await run_in_threadpool(
        service.set_category_active, request, user, category_id, dto["isActive"]),
        "Category updated")


@router.get("/vendors")
def vendors(request: Request, user: User = Depends(VIEWERS)):
    show_all = _flag(request)
    return success(service.list_vendors(request, user, show_all), "Vendors retrieved")


@router.post("/vendors", status_code=201)
async def add_vendor(request: Request, user: User = Depends(VENDOR_MANAGE)):
    dto = await _body(request, VENDOR, VENDOR_CHANGES)
    return success(await run_in_threadpool(service.create_vendor, request, user, dto),
                   "Vendor added")


@router.put("/vendors/{vendor_id}")
async def edit_vendor(vendor_id: str, request: Request, user: User = Depends(VENDOR_MANAGE)):
    dto = await _body(request, VENDOR, VENDOR_CHANGES, vendor_id)
    return success(await run_in_threadpool(
        service.update_vendor, request, user, vendor_id, dto), "Vendor saved")


@router.patch("/vendors/{vendor_id}/active")
async def vendor_active(vendor_id: str, request: Request, user: User = Depends(VENDOR_MANAGE)):
    dto = await _body(request, ACTIVE, {}, vendor_id)
    return success(await run_in_threadpool(
        service.set_vendor_active, request, user, vendor_id, dto["isActive"]), "Vendor updated")


@router.get("/settings")
def settings(request: Request, user: User = Depends(VIEWERS)):
    return success(service.get_settings(request, user), "Settings retrieved")


@router.put("/settings")
async def save_settings(request: Request, user: User = Depends(MANAGE)):
    dto = await _body(request, SETTINGS, {})
    return success(await run_in_threadpool(service.update_settings, request, user, dto),
                   "Settings saved")
