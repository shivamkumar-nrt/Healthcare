"""Plans controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.common.filters.errors import bad_request
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.guards.throttle import enforce_throttle
from app.common.interceptors.response import paginated, success
from app.common.pipes.pagination import parse_query
from app.common.pipes.validation import read_json
from app.modules.plans.service import plans_service as service
from app.modules.plans.dto.plans_dto import CREATE_FIELDS, UPDATE_FIELDS, _whole


def _permission(action: str):
    guard = require_permission(f"admin:plan:{action}")

    def dependency(user: User = Depends(guard)) -> User:
        if not user.tenant_id:
            raise bad_request("Authenticated user does not belong to a tenant.")
        return user

    return dependency


READ, CREATE = _permission("read"), _permission("create")
UPDATE, DELETE = _permission("update"), _permission("delete")

router = APIRouter(prefix="/api/v1", tags=["plans"])


@router.get("/plans/public", dependencies=[Depends(enforce_throttle)])
@router.get("/onboarding/plans", dependencies=[Depends(enforce_throttle)])
def public_plans(request: Request):
    data = service.public_plans(request.app.state.engine)
    return success(data, "Public plans retrieved successfully")


@router.get("/plans")
def list_plans(request: Request, user: User = Depends(READ)):
    rows, meta, links = service.list_plans(request.app.state.engine, parse_query(request))
    return paginated(rows, meta, links, "Plans retrieved successfully")


@router.get("/plans/{plan_id}")
def get_plan(plan_id: str, request: Request, user: User = Depends(READ)):
    data = service.get_plan(request.app.state.engine, plan_id)
    return success(data, "Plan retrieved successfully")


@router.post("/plans", status_code=201)
async def create_plan(request: Request, user: User = Depends(CREATE)):
    dto = check(_whole(await read_json(request)), CREATE_FIELDS)
    data = await run_in_threadpool(service.create_plan, request, user, dto)
    return success(data, "Plan created successfully")


@router.put("/plans/{plan_id}")
async def update_plan(plan_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = check(_whole(await read_json(request)), UPDATE_FIELDS)
    data = await run_in_threadpool(service.update_plan, request, user, plan_id, dto)
    return success(data, "Plan updated successfully")


@router.delete("/plans/{plan_id}")
def delete_plan(plan_id: str, request: Request, user: User = Depends(DELETE)):
    return success(service.delete_plan(request, user, plan_id), "Plan deleted successfully")
