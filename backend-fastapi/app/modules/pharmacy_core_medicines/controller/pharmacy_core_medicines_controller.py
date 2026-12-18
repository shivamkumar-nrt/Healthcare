"""Medicines controller: the `medicines`, `pos/catalogue` and `stock/company-wise` routes."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import pharmacy_stock as stock
from app.common.guards.auth import User
from app.core.dto import Field, check, one_of
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.core.pharmacy_common import (body_of, dto_query, may_see_costs, param_id, pipe_uuid, redact,
                                      scoped_query, with_costs)
from app.common.interceptors.response import paginated, success
from app.modules.pharmacy_core_medicines.service import pharmacy_core_medicines_service as service
from app.modules.pharmacy_core_medicines.dto.pharmacy_core_medicines_dto import MEDICINE, id_field
from app.modules.pharmacy_orders_stock.controller.pharmacy_orders_stock_controller import export_medicines

LIST = require_permission(
    "tenant:pharmacy.inventory:stock", "tenant:pharmacy.inventory:expiry",
    "tenant:opd.consultation:emr", "tenant:opd.consultation:view",
    "tenant:pharmacy.dispensing:issue", "tenant:pharmacy.inventory:purchase",
    "tenant:pharmacy:multi-location", "tenant:medical-masters.prescription-templates:create",
    "tenant:medical-masters.prescription-templates:update")
CATALOGUE = require_permission("tenant:pharmacy.dispensing:issue", "tenant:pharmacy.inventory:stock")
SUMMARY = require_permission("tenant:pharmacy.inventory:stock", "tenant:pharmacy.inventory:expiry")
STOCK = require_permission("tenant:pharmacy.inventory:stock")
FACETS = require_permission("tenant:pharmacy.inventory:stock", "tenant:pharmacy.inventory:expiry",
                            "tenant:pharmacy.dispensing:issue")
COMPANY = require_permission("tenant:pharmacy.inventory:stock", "tenant:pharmacy.accounting:read")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


@router.get("/medicines")
def list_medicines(request: Request, user: User = Depends(LIST)):
    engine = request.app.state.engine
    with engine.connect() as conn:
        raw = scoped_query(conn, user, request)
    warehouse = pipe_uuid(raw.get("warehouseId"), optional=True)
    pharmacy = pipe_uuid(raw.get("pharmacyId"), optional=True)
    stock.sync_derived_statuses(engine, user.tenant_id)
    with engine.begin() as conn:
        rows, meta, links = service.list_medicines(
            conn, user.tenant_id, parse_query(request), raw, warehouse, pharmacy)
        if not may_see_costs(conn, user):
            rows = redact(rows)
    return paginated(rows, meta, links, "Medicines retrieved successfully")


@router.get("/pos/catalogue")
def pos_catalogue(request: Request, user: User = Depends(CATALOGUE)):
    engine = request.app.state.engine
    with engine.connect() as conn:
        raw = scoped_query(conn, user, request)
    pharmacy = pipe_uuid(raw.get("pharmacyId"), optional=True)
    stock.sync_derived_statuses(engine, user.tenant_id)
    with engine.begin() as conn:
        data = service.pos_catalogue(conn, user.tenant_id, pharmacy)
        data["items"] = with_costs(conn, user, data["items"])
    return success(data, "Catalogue retrieved successfully")


@router.get("/medicines/summary")
def medicine_summary(request: Request, user: User = Depends(SUMMARY)):
    engine = request.app.state.engine
    with engine.connect() as conn:
        raw = scoped_query(conn, user, request, takes_branch=True)
    query = dto_query(raw, {"branchId": id_field("branchId")})
    stock.sync_derived_statuses(engine, user.tenant_id)
    with engine.begin() as conn:
        data = with_costs(conn, user, service.summary(conn, user.tenant_id, query.get("branchId")))
    return success(data, "Medicine summary retrieved successfully")


@router.get("/medicines/import-template")
def import_template(request: Request, user: User = Depends(STOCK)):
    with request.app.state.engine.connect() as conn:
        raw = scoped_query(conn, user, request)
    query = dto_query(raw, {"format": Field(*one_of("format", ("csv", "xlsx")), optional=True)})
    return success(service.import_template(query.get("format")),
                   "Medicine import template retrieved successfully")


@router.get("/medicines/facets")
def facets(request: Request, user: User = Depends(FACETS)):
    with request.app.state.engine.connect() as conn:
        scoped_query(conn, user, request)
        data = service.facets(conn, user.tenant_id)
    return success(data, "Facets retrieved successfully")


@router.get("/stock/company-wise")
def company_wise(request: Request, user: User = Depends(COMPANY)):
    with request.app.state.engine.begin() as conn:
        raw = scoped_query(conn, user, request)
        search = raw.get("search")
        data = service.company_wise(conn, user.tenant_id,
                                    search if isinstance(search, str) else None)
        data = with_costs(conn, user, data)
    return success(data, "Company-wise stock retrieved")


# Ahead of the id route, which would otherwise take "export" for an id.
router.add_api_route("/medicines/export", export_medicines, methods=["GET"])


@router.get("/medicines/{medicine_id}")
def get_medicine(medicine_id: str, request: Request, user: User = Depends(FACETS)):
    engine = request.app.state.engine
    with engine.connect() as conn:
        scoped_query(conn, user, request)
    param_id(medicine_id)
    stock.sync_derived_statuses(engine, user.tenant_id)
    with engine.begin() as conn:
        row = service.find_with_supplier(conn, user.tenant_id, medicine_id)
        summaries = stock.stock_summaries(conn, user.tenant_id, [medicine_id])
        data = with_costs(conn, user, service.response(row, summaries.get(medicine_id.lower())))
    return success(data, "Medicine retrieved successfully")


def _create(request, user, body):
    check(body, MEDICINE)
    with stock.write_tx(request.app.state.engine) as conn:
        data = service.create(conn, request, user, body)
        data = with_costs(conn, user, data)
    return success(data, "Medicine created successfully")


@router.post("/medicines", status_code=201)
async def create_medicine(request: Request, user: User = Depends(STOCK)):
    return await run_in_threadpool(_create, request, user, await body_of(request))


def _update(request, user, medicine_id, body):
    check(body, MEDICINE, partial=True)
    param_id(medicine_id)
    with stock.write_tx(request.app.state.engine) as conn:
        data = service.update_medicine(conn, request, user, medicine_id, body)
        data = with_costs(conn, user, data)
    return success(data, "Medicine updated successfully")


@router.put("/medicines/{medicine_id}")
async def update_medicine(medicine_id: str, request: Request, user: User = Depends(STOCK)):
    return await run_in_threadpool(_update, request, user, medicine_id, await body_of(request))


@router.delete("/medicines/{medicine_id}")
def delete_medicine(medicine_id: str, request: Request, user: User = Depends(STOCK)):
    param_id(medicine_id)
    with request.app.state.engine.begin() as conn:
        data = service.delete(conn, user, medicine_id)
    return success(data, "Medicine deleted successfully")
