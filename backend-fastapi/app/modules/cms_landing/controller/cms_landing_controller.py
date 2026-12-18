"""The public landing page and menus, and the clinic's editor for them. Routes only;
logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.guards.tenancy import resolve_subdomain
from app.common.guards.throttle import enforce_throttle
from app.common.pipes.validation import read_json
from app.modules.cms_landing.service import cms_landing_service as service
from app.modules.cms_landing.dto.cms_landing_dto import CONTENT, ITEM, ITEM_ORDER, SECTION_ORDER, VISIBILITY


def _permission(action: str):
    return require_permission(f"admin:cms_page:{action}", f"tenant:cms_page:{action}")


READ, CREATE = _permission("read"), _permission("create")
UPDATE, DELETE = _permission("update"), _permission("delete")

router = APIRouter(prefix="/api/v1/cms", tags=["cms-landing"])


def _engine(request: Request):
    return request.app.state.engine


def _require_tenant(user: User) -> None:
    """buildTenantRequestContext runs after the body is validated."""
    if not user.tenant_id:
        raise bad_request("Authenticated user does not belong to a tenant.")


async def _dto(request: Request, user: User, fields: dict) -> dict:
    dto = check(await read_json(request), fields)
    _require_tenant(user)
    return dto


def _slug(request: Request) -> str:
    return resolve_subdomain(request, request.app.state.settings.root_domains) or "admin"


@router.get("/landing/public", dependencies=[Depends(enforce_throttle)])
def public_landing(request: Request):
    return success(service.public_landing(_engine(request), _slug(request)),
                   "Public CMS landing content retrieved")


@router.get("/navigation/public", dependencies=[Depends(enforce_throttle)])
def public_navigation(request: Request):
    return success(service.public_navigation(_engine(request), _slug(request)),
                   "Public CMS navigation retrieved")


@router.get("/landing")
def get_landing(request: Request, user: User = Depends(READ)):
    _require_tenant(user)
    return success(service.get_landing(_engine(request), user.tenant_id),
                   "CMS landing content retrieved")


@router.patch("/landing/sections/order")
async def section_order(request: Request, user: User = Depends(UPDATE)):
    dto = await _dto(request, user, SECTION_ORDER)
    data = await run_in_threadpool(service.update_section_order, request, user, dto["items"])
    return success(data, "CMS landing section order updated")


@router.patch("/landing/sections/{section_key}/visibility")
async def section_visibility(section_key: str, request: Request,
                             user: User = Depends(UPDATE)):
    dto = await _dto(request, user, VISIBILITY)
    data = await run_in_threadpool(
        service.update_visibility, request, user, section_key, dto["enabled"])
    return success(data, "CMS landing section visibility updated")


@router.patch("/landing/sections/{section_key}")
async def section_content(section_key: str, request: Request, user: User = Depends(UPDATE)):
    dto = await _dto(request, user, CONTENT)
    data = await run_in_threadpool(
        service.update_section, request, user, section_key, dto["content"])
    return success(data, "CMS landing section updated")


@router.get("/navigation")
def get_navigation(request: Request, user: User = Depends(READ)):
    _require_tenant(user)
    return success(service.get_navigation(_engine(request), user.tenant_id),
                   "CMS navigation retrieved")


@router.post("/navigation/items", status_code=201)
async def create_item(request: Request, user: User = Depends(CREATE)):
    dto = await _dto(request, user, ITEM)
    data = await run_in_threadpool(service.create_item, request, user, dto)
    return success(data, "CMS navigation item created")


@router.patch("/navigation/items/order")
async def item_order(request: Request, user: User = Depends(UPDATE)):
    dto = await _dto(request, user, ITEM_ORDER)
    data = await run_in_threadpool(service.update_item_order, request, user, dto["items"])
    return success(data, "CMS navigation item order updated")


@router.patch("/navigation/items/{item_id}")
async def update_item(item_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = await _dto(request, user, ITEM)
    data = await run_in_threadpool(service.update_item, request, user, item_id, dto)
    return success(data, "CMS navigation item updated")


@router.delete("/navigation/items/{item_id}")
def delete_item(item_id: str, request: Request, user: User = Depends(DELETE)):
    _require_tenant(user)
    return success(service.delete_item(request, user, item_id), "CMS navigation item deleted")
