"""Roles controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.core.nest_rules import params_dto
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.roles.service import roles_service as service
from app.modules.roles.dto.roles_dto import CREATE, UPDATE


def _guard(action: str):
    return require_permission(f"admin:role:{action}", f"tenant:role:{action}")


def _tenant(user: User) -> User:
    if not user.tenant_id:
        raise bad_request("Authenticated user does not belong to a tenant.")
    return user


router = APIRouter(prefix="/api/v1/roles", tags=["roles"])


@router.get("/permissions")
def list_permissions(request: Request, user: User = Depends(_guard("read"))):
    data = service.list_permissions(request, _tenant(user))
    return success(data, "Permissions retrieved successfully")


@router.get("")
def list_roles(request: Request, user: User = Depends(_guard("read"))):
    rows, meta, links = service.list_roles(request, _tenant(user), parse_query(request))
    return paginated(rows, meta, links, "Roles retrieved successfully")


@router.get("/{role_id}")
def get_role(role_id: str, request: Request, user: User = Depends(_guard("read"))):
    params_dto(id=role_id)
    data = service.get_role(request, _tenant(user), role_id)
    return success(data, "Role retrieved successfully")


@router.post("", status_code=201)
async def create_role(request: Request, user: User = Depends(_guard("create"))):
    body = dto.check(await read_json(request), CREATE)
    data = await run_in_threadpool(service.create_role, request, _tenant(user), body)
    return success(data, "Role created successfully")


@router.put("/{role_id}")
async def update_role(role_id: str, request: Request, user: User = Depends(_guard("update"))):
    # The body's faults are reported ahead of the id's.
    body = dto.check(await read_json(request), UPDATE)
    params_dto(id=role_id)
    data = await run_in_threadpool(service.update_role, request, _tenant(user), role_id, body)
    return success(data, "Role updated successfully")


@router.delete("/{role_id}")
def delete_role(role_id: str, request: Request, user: User = Depends(_guard("delete"))):
    params_dto(id=role_id)
    data = service.delete_role(request, _tenant(user), role_id)
    return success(data, "Role deleted successfully")
