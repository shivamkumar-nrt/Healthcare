"""TenantPharmacyController: department-stores, indents and consumptions."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import body_of, param_id, query_dict, with_costs
from app.core.pharmacy_http import query_dto
from app.core.pharmacy_values import convert
from app.common.interceptors.response import success
from app.modules.pharmacy_core_stores.service import pharmacy_core_stores_service as service
from app.modules.pharmacy_core_stores.dto.pharmacy_core_stores_dto import (
    CANCEL,
    CONSUMPTION,
    CONSUMPTION_QUERY,
    INDENT,
    INDENT_QUERY,
    INDENT_UPDATE,
    ISSUE_BODY,
    RETURN_BODY,
    STORE,
    STORE_UPDATE,
)

READ = require_permission("tenant:pharmacy.inventory:stock", "tenant:pharmacy.dispensing:issue")
STOCK = require_permission("tenant:pharmacy.inventory:stock")
ISSUE = require_permission("tenant:pharmacy.dispensing:issue")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


def _tx(request: Request):
    return request.app.state.engine.begin()


async def _body(request: Request) -> dict:
    body = dict(await body_of(request))
    if isinstance(body.get("items"), list):
        body["items"] = [convert(i, number="qty") if isinstance(i, dict) else i
                         for i in body["items"]]
    return body


async def _write(request: Request, fields: dict, act, path_id: str | None = None):
    """Body faults are reported before a bad id, then `act` runs in one transaction."""
    body = await _body(request)

    def run():
        check(body, fields)
        if path_id is not None:
            param_id(path_id)
        with _tx(request) as conn:
            return act(conn, body)
    return await run_in_threadpool(run)


@router.get("/department-stores")
def list_stores(request: Request, user: User = Depends(READ)):
    query_dto(request, user)
    include = query_dict(request).get("includeInactive") == "true"
    with _tx(request) as conn:
        data = service.list_stores(conn, user.tenant_id, include)
    return success(data, "Department stores retrieved successfully")


@router.post("/department-stores", status_code=201)
async def create_store(request: Request, user: User = Depends(STOCK)):
    data = await _write(request, STORE,
                        lambda c, body: service.create_store(c, request, user, body))
    return success(data, "Department store created successfully")


@router.put("/department-stores/{store_id}")
async def update_store(store_id: str, request: Request, user: User = Depends(STOCK)):
    def act(conn, body):
        service.assert_store_in_scope(conn, user, store_id)
        return service.update_store(conn, request, user, store_id, body)

    data = await _write(request, STORE_UPDATE, act, store_id)
    return success(data, "Department store updated successfully")


@router.get("/department-stores/{store_id}/stock")
def store_stock(store_id: str, request: Request, user: User = Depends(READ)):
    query_dto(request, user)
    param_id(store_id)
    with _tx(request) as conn:
        service.assert_store_in_scope(conn, user, store_id)
        data = service.store_stock(conn, user.tenant_id, store_id)
    return success(data, "Department store stock retrieved successfully")


@router.get("/indents")
def list_indents(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, INDENT_QUERY, number="limit")
    with _tx(request) as conn:
        data = service.list_indents(conn, user.tenant_id, query)
    return success(data, "Indents retrieved successfully")


@router.get("/indents/{indent_id}")
def get_indent(indent_id: str, request: Request, user: User = Depends(READ)):
    query_dto(request, user)
    param_id(indent_id)
    with _tx(request) as conn:
        data = with_costs(conn, user, service.get_indent(conn, user.tenant_id, indent_id))
    return success(data, "Indent retrieved successfully")


@router.post("/indents", status_code=201)
async def create_indent(request: Request, user: User = Depends(ISSUE)):
    data = await _write(request, INDENT,
                        lambda c, body: service.create_indent(c, request, user, body))
    if data["status"] == "Submitted":
        await run_in_threadpool(service.notify_submitted, request.app.state.engine, user, data)
    return success(data, "Indent raised successfully")


@router.put("/indents/{indent_id}")
async def update_indent(indent_id: str, request: Request, user: User = Depends(ISSUE)):
    data, before = await _write(
        request, INDENT_UPDATE,
        lambda c, body: service.update_indent(c, request, user, indent_id, body), indent_id)
    if before == "Draft" and data["status"] == "Submitted":
        await run_in_threadpool(service.notify_submitted, request.app.state.engine, user, data)
    return success(data, "Indent updated successfully")


@router.post("/indents/{indent_id}/issue", status_code=201)
async def issue_indent(indent_id: str, request: Request, user: User = Depends(ISSUE)):
    data = await _write(
        request, ISSUE_BODY,
        lambda c, body: service.issue_indent(c, request, user, indent_id, body), indent_id)
    await run_in_threadpool(service.notify_issued, request.app.state.engine, user, data)
    return success(data, "Stock issued against indent")


@router.post("/indents/{indent_id}/return", status_code=201)
async def return_indent(indent_id: str, request: Request, user: User = Depends(ISSUE)):
    data = await _write(
        request, RETURN_BODY,
        lambda c, body: service.return_indent(c, request, user, indent_id, body), indent_id)
    return success(data, "Stock returned to pharmacy")


@router.post("/indents/{indent_id}/cancel", status_code=201)
async def cancel_indent(indent_id: str, request: Request, user: User = Depends(ISSUE)):
    data, before = await _write(
        request, CANCEL,
        lambda c, body: service.cancel_indent(c, request, user, indent_id,
                                              body.get("reason") or ""), indent_id)
    await run_in_threadpool(service.notify_cancelled, request.app.state.engine, user, data, before)
    return success(data, "Indent cancelled")


@router.post("/consumptions", status_code=201)
async def record_consumption(request: Request, user: User = Depends(ISSUE)):
    data = await _write(request, CONSUMPTION,
                        lambda c, body: service.record_consumption(c, user, body))
    return success(data, "Consumption recorded successfully")


@router.get("/consumptions")
def list_consumptions(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, CONSUMPTION_QUERY, number="limit")
    with _tx(request) as conn:
        data = with_costs(conn, user, service.list_consumptions(conn, user.tenant_id, query))
    return success(data, "Consumptions retrieved successfully")


@router.get("/consumptions/procedure/{record_id}")
def procedure_cost(record_id: str, request: Request, user: User = Depends(READ)):
    query_dto(request, user)
    param_id(record_id, "procedureRecordId")
    with _tx(request) as conn:
        data = with_costs(conn, user, service.procedure_cost(conn, user.tenant_id, record_id))
    return success(data, "Procedure consumption cost retrieved successfully")
