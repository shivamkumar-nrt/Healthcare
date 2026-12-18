"""Vials controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import body_of, param_id, with_costs
from app.core.pharmacy_http import query_dto
from app.core.pharmacy_values import convert
from app.common.interceptors.response import success
from app.modules.pharmacy_core_vials.service import pharmacy_core_vials_service as service
from app.modules.pharmacy_core_vials.dto.pharmacy_core_vials_dto import DISCARD, DRAW, OPEN, QUERY

READ = require_permission("tenant:pharmacy.dispensing:issue", "tenant:pharmacy.inventory:stock")
ISSUE = require_permission("tenant:pharmacy.dispensing:issue")
EXPIRY = require_permission("tenant:pharmacy.inventory:expiry")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


async def _write(request: Request, fields: dict, act, path_id: str | None = None, **casts):
    body = convert(await body_of(request), **casts)

    def run():
        check(body, fields)
        if path_id is not None:
            param_id(path_id)
        with request.app.state.engine.begin() as conn:
            return act(conn, body)
    return await run_in_threadpool(run)


@router.get("/vials")
def list_vials(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, QUERY, boolean="includeClosed")
    with request.app.state.engine.begin() as conn:
        data = with_costs(conn, user, service.list_open(conn, user.tenant_id, query))
    return success(data, "Open vials retrieved successfully")


@router.post("/vials", status_code=201)
async def open_vial(request: Request, user: User = Depends(ISSUE)):
    data = await _write(request, OPEN, lambda c, body: service.open_vial(c, user, body))
    return success(data, "Vial opened successfully")


@router.post("/vials/draw", status_code=201)
async def draw(request: Request, user: User = Depends(ISSUE)):
    data = await _write(request, DRAW, lambda c, body: service.draw(c, user, body),
                        number="units")
    return success(data, "Dose drawn successfully")


@router.post("/vials/sweep-expired", status_code=201)
def sweep(request: Request, user: User = Depends(EXPIRY)):
    with request.app.state.engine.begin() as conn:
        data = service.sweep(conn, user.tenant_id)
    return success(data, "Expired vials closed")


@router.post("/vials/{vial_id}/discard", status_code=201)
async def discard(vial_id: str, request: Request, user: User = Depends(EXPIRY)):
    data = await _write(
        request, DISCARD,
        lambda c, body: service.discard(c, user.tenant_id, vial_id, body), vial_id)
    return success(data, "Vial discarded successfully")
