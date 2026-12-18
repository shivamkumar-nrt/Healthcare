"""Compliance controller (h1-register, discount-policies): HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import body_of, dto_query, scoped_query
from app.common.interceptors.response import success
from app.modules.pharmacy_core_compliance.service import pharmacy_core_compliance_service as service
from app.modules.pharmacy_core_compliance.dto.pharmacy_core_compliance_dto import H1_QUERY, POLICY

DISPENSE = require_permission("tenant:pharmacy.dispensing:issue")
STOCK = require_permission("tenant:pharmacy.inventory:stock")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


def _scope(request, user) -> dict:
    with request.app.state.engine.connect() as conn:
        return scoped_query(conn, user, request)


def _run(request, action, message):
    with request.app.state.engine.begin() as conn:
        data = action(conn)
    return success(data, message)


@router.get("/h1-register")
def h1_register(request: Request, user: User = Depends(DISPENSE)):
    query = dto_query(_scope(request, user), H1_QUERY)
    return _run(request, lambda c: service.h1_register(c, user.tenant_id, query),
                "H1 register retrieved successfully")


@router.get("/discount-policies")
def list_policies(request: Request, user: User = Depends(STOCK)):
    _scope(request, user)
    return _run(request, lambda c: service.list_policies(c, user.tenant_id),
                "Discount policies retrieved successfully")


@router.get("/discount-policies/roles")
def role_names(request: Request, user: User = Depends(STOCK)):
    _scope(request, user)
    return _run(request, lambda c: service.role_names(c, user.tenant_id),
                "Roles retrieved successfully")


@router.get("/discount-policies/mine")
def my_cap(request: Request, user: User = Depends(DISPENSE)):
    _scope(request, user)
    return _run(request, lambda c: service.my_cap(c, user), "Discount cap retrieved successfully")


@router.put("/discount-policies")
async def save_policy(request: Request, user: User = Depends(STOCK)):
    body = await body_of(request)

    def run():
        check(body, POLICY)
        return _run(request, lambda c: service.save_policy(c, user, body),
                    "Discount policy saved successfully")
    return await run_in_threadpool(run)
