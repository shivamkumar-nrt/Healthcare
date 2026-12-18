"""Pharmacy operators controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.core.nest_rules import params_dto
from app.core.pharmacy_roles import PHARMACY_OPERATORS_SLUG
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.pharmacy_operators.service import pharmacy_operators_service as service
from app.modules.pharmacy_operators.dto.pharmacy_operators_dto import OPERATOR

MANAGE = require_permission(PHARMACY_OPERATORS_SLUG)


def tenant(user: User) -> User:
    if not user.tenant_id:
        raise bad_request("Authenticated user does not belong to a tenant.")
    return user


router = APIRouter(prefix="/api/v1/pharmacy-operators", tags=["pharmacy-operators"])


@router.get("")
def list_operators(request: Request, user: User = Depends(MANAGE)):
    data = service.list_operators(request, tenant(user))
    return success(data, "Pharmacy operators retrieved successfully")


@router.get("/{operator_id}")
def get_operator(operator_id: str, request: Request, user: User = Depends(MANAGE)):
    params_dto(id=operator_id)
    data = service.get_operator(request, tenant(user), operator_id)
    return success(data, "Pharmacy operator retrieved successfully")


@router.post("", status_code=201)
async def create_operator(request: Request, user: User = Depends(MANAGE)):
    body = dto.check(await read_json(request), OPERATOR)
    data = await run_in_threadpool(service.create_operator, request, tenant(user), body)
    return success(data, "Pharmacy operator created successfully")


@router.post("/{operator_id}/suspend", status_code=201)
def suspend(operator_id: str, request: Request, user: User = Depends(MANAGE)):
    params_dto(id=operator_id)
    data = service.set_status(request, tenant(user), operator_id, "suspended")
    return success(data, "Pharmacy operator suspended")


@router.post("/{operator_id}/reactivate", status_code=201)
def reactivate(operator_id: str, request: Request, user: User = Depends(MANAGE)):
    params_dto(id=operator_id)
    data = service.set_status(request, tenant(user), operator_id, "active")
    return success(data, "Pharmacy operator reactivated")
