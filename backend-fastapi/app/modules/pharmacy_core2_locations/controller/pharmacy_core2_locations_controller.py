"""Locations controller: /pharmacy/warehouses* and /pharmacy/pharmacies* (not the stock transfer)."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import param_id
from app.core.pharmacy_values import convert
from app.common.pipes.validation import read_json
from app.core.pharmacy_core2 import PREFIX, read, write
from app.core.pharmacy_http import ok, query_dto, read_body
from app.core.pharmacy_stock import pos_settings
from app.core import dto

from app.modules.pharmacy_core2_locations.service import pharmacy_core2_locations_service as service
from app.modules.pharmacy_core2_locations.dto.pharmacy_core2_locations_dto import PHARMACY_FIELDS, WAREHOUSE_FIELDS

router = APIRouter(prefix=PREFIX, tags=["pharmacy"])
MANAGE = require_permission("tenant:pharmacy:multi-location")
OPTIONS = require_permission("tenant:pharmacy.dispensing:issue", "tenant:pharmacy:multi-location")
LIST_FIELDS = {"includeInactive": dto.Field(*dto.boolean("includeInactive"), optional=True)}


def _enabled(request, user) -> None:
    def work(conn):
        pos_settings(conn, user.tenant_id)

    write(request, work)
    read(request, lambda c: service.assert_multiple(c, user.tenant_id))


async def _pharmacy_body(request) -> dict:
    """@Transform trims the name before it is judged."""
    body = convert(await read_json(request))
    if isinstance(body.get("name"), str):
        body["name"] = body["name"].strip()
    return dto.check(body, PHARMACY_FIELDS)


def _include(request, user) -> bool:
    query = query_dto(request, user, LIST_FIELDS, boolean="includeInactive")
    return bool(query.get("includeInactive"))


@router.get("/warehouses")
def warehouses(request: Request, user: User = Depends(MANAGE)):
    include = _include(request, user)
    return ok(write(request, lambda c: service.list_warehouses(c, user.tenant_id, include)),
              "Warehouses retrieved successfully")


@router.get("/warehouses/options")
def warehouse_options(request: Request, user: User = Depends(OPTIONS)):
    query_dto(request, user)
    return ok(read(request, lambda c: service.warehouse_options(c, user.tenant_id)),
              "Warehouse options retrieved successfully")


@router.get("/warehouses/{id}")
def warehouse(id: str, request: Request, user: User = Depends(MANAGE)):
    query_dto(request, user)
    param_id(id)
    return ok(read(request, lambda c: service.warehouse_response(
        c, service.warehouse_of(c, user.tenant_id, id))), "Warehouse retrieved successfully")


@router.post("/warehouses", status_code=201)
async def create_warehouse(request: Request, user: User = Depends(MANAGE)):
    body = await read_body(request, WAREHOUSE_FIELDS)
    return ok(write(request, lambda c: service.create_warehouse(c, user.tenant_id, body)),
              "Warehouse created successfully")


@router.put("/warehouses/{id}")
async def update_warehouse(id: str, request: Request, user: User = Depends(MANAGE)):
    body = await read_body(request, WAREHOUSE_FIELDS)
    param_id(id)
    return ok(write(request, lambda c: service.update_warehouse(c, user.tenant_id, id, body)),
              "Warehouse updated successfully")


@router.delete("/warehouses/{id}")
def delete_warehouse(id: str, request: Request, user: User = Depends(MANAGE)):
    param_id(id)
    return ok(write(request, lambda c: service.delete_warehouse(c, user.tenant_id, id)),
              "Warehouse deleted successfully")


@router.get("/pharmacies")
def pharmacies(request: Request, user: User = Depends(MANAGE)):
    include = _include(request, user)
    _enabled(request, user)
    return ok(write(request, lambda c: service.list_pharmacies(c, user, include)),
              "Pharmacies retrieved successfully")


@router.get("/pharmacies/options")
def pharmacy_options(request: Request, user: User = Depends(OPTIONS)):
    query_dto(request, user)
    _enabled(request, user)
    return ok(write(request, lambda c: service.pharmacy_options(c, user)),
              "Pharmacy options retrieved successfully")


@router.get("/pharmacies/{id}")
def pharmacy(id: str, request: Request, user: User = Depends(MANAGE)):
    query_dto(request, user)
    param_id(id)

    read(request, lambda c: service.assert_pharmacy_branch(c, user, id))
    _enabled(request, user)
    return ok(read(request, lambda c: service.get_pharmacy(c, user.tenant_id, id)), "Pharmacy retrieved successfully")


@router.post("/pharmacies", status_code=201)
async def create_pharmacy(request: Request, user: User = Depends(MANAGE)):
    body = await _pharmacy_body(request)
    _enabled(request, user)
    return ok(write(request, lambda c: service.create_pharmacy(c, user.tenant_id, body)),
              "Pharmacy created successfully")


@router.put("/pharmacies/{id}")
async def update_pharmacy(id: str, request: Request, user: User = Depends(MANAGE)):
    body = await _pharmacy_body(request)
    param_id(id)

    def guard(conn):
        service.assert_pharmacy_branch(conn, user, id, body["branchId"])
        service.assert_may_manage(conn, user, id)

    def work(conn):
        return service.update_pharmacy(conn, user.tenant_id, id, body)

    read(request, guard)
    _enabled(request, user)
    return ok(write(request, work), "Pharmacy updated successfully")


@router.delete("/pharmacies/{id}")
def delete_pharmacy(id: str, request: Request, user: User = Depends(MANAGE)):
    param_id(id)

    def guard(conn):
        service.assert_pharmacy_branch(conn, user, id)
        service.assert_may_manage(conn, user, id)

    def work(conn):
        return service.delete_pharmacy(conn, user.tenant_id, id)

    read(request, guard)
    _enabled(request, user)
    return ok(write(request, work), "Pharmacy deleted successfully")
