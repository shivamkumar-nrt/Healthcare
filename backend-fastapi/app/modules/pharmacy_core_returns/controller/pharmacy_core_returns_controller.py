"""Purchase returns controller: HTTP routes only (TenantPharmacyController)."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.core.pharmacy_common import body_of, param_id
from app.core.pharmacy_http import query_dto
from app.core.pharmacy_values import convert
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.modules.pharmacy_core_returns.service import pharmacy_core_returns_service as service
from app.modules.pharmacy_core_returns.dto.pharmacy_core_returns_dto import CANCEL, CREATE, QUERY, SETTLE

PURCHASE = require_permission("tenant:pharmacy.inventory:purchase")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


async def _write(request: Request, fields: dict, act, path_id: str | None = None):
    body = await body_of(request)
    if isinstance(body.get("items"), list):
        body["items"] = [convert(x, number="qty") if isinstance(x, dict) else x
                         for x in body["items"]]

    def run():
        check(body, fields)
        if path_id is not None:
            param_id(path_id)
        with request.app.state.engine.begin() as conn:
            return act(conn, body)
    return await run_in_threadpool(run)


@router.get("/purchase-returns")
def list_returns(request: Request, user: User = Depends(PURCHASE)):
    query = query_dto(request, user, QUERY)
    with request.app.state.engine.connect() as conn:
        data = service.listing(conn, user.tenant_id, query)
    return success(data, "Purchase returns retrieved successfully")


@router.post("/purchase-returns", status_code=201)
async def create_return(request: Request, user: User = Depends(PURCHASE)):
    data = await _write(request, CREATE, lambda c, body: service.create(c, request, user, body))
    return success(data, "Purchase return raised successfully")


@router.post("/purchase-returns/{note_id}/cancel", status_code=201)
async def cancel_return(note_id: str, request: Request, user: User = Depends(PURCHASE)):
    data = await _write(
        request, CANCEL,
        lambda c, body: service.cancel(c, request, user, note_id, body.get("reason")), note_id)
    return success(data, "Purchase return cancelled")


@router.post("/purchase-returns/{note_id}/settle", status_code=201)
async def settle_return(note_id: str, request: Request, user: User = Depends(PURCHASE)):
    data = await _write(request, SETTLE,
                        lambda c, body: service.settle(c, user, note_id, body["amount"]), note_id)
    return success(data, "Purchase return settlement recorded")
