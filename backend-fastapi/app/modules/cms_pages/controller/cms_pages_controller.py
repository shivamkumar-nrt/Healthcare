"""CMS pages controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.cms_pages.service import cms_pages_service as service
from app.modules.cms_pages.dto.cms_pages_dto import FIELDS


def _permission(action: str):
    guard = require_permission(f"admin:cms_page:{action}", f"tenant:cms_page:{action}")

    def dependency(user: User = Depends(guard)) -> User:
        if not user.tenant_id:
            raise bad_request("Authenticated user does not belong to a tenant.")
        return user

    return dependency


READ, CREATE = _permission("read"), _permission("create")
UPDATE, DELETE = _permission("update"), _permission("delete")

router = APIRouter(prefix="/api/v1/cms-pages", tags=["cms-pages"])


@router.get("")
def list_pages(request: Request, user: User = Depends(READ)):
    rows, meta, links = service.list_pages(
        request.app.state.engine, user.tenant_id, parse_query(request)
    )
    return paginated(rows, meta, links, "CMS pages retrieved successfully")


@router.get("/{page_id}")
def get_page(page_id: str, request: Request, user: User = Depends(READ)):
    data = service.get_page(request.app.state.engine, user.tenant_id, page_id)
    return success(data, "CMS page retrieved successfully")


@router.post("", status_code=201)
async def create_page(request: Request, user: User = Depends(CREATE)):
    dto = check(await read_json(request), FIELDS)
    data = await run_in_threadpool(service.create_page, request, user, dto)
    return success(data, "CMS page created successfully")


@router.put("/{page_id}")
async def update_page(page_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), FIELDS, partial=True)
    data = await run_in_threadpool(service.update_page, request, user, page_id, dto)
    return success(data, "CMS page updated successfully")


@router.delete("/{page_id}")
def delete_page(page_id: str, request: Request, user: User = Depends(DELETE)):
    return success(service.delete_page(request, user, page_id), "CMS page deleted successfully")
