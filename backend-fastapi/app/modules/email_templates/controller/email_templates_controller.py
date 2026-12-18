"""Email templates controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.core.tenant_context import with_tenant
from app.common.pipes.validation import read_json
from app.modules.email_templates.service import email_templates_service as service
from app.modules.email_templates.dto.email_templates_dto import FIELDS, PREVIEW_FIELDS


def _guard(action: str):
    return with_tenant(require_permission(
        f"admin:email_template:{action}", f"tenant:email_template:{action}"))


READ, CREATE, UPDATE, DELETE = (_guard(a) for a in ("read", "create", "update", "delete"))

router = APIRouter(prefix="/api/v1/email-templates", tags=["email-templates"])


@router.get("")
def list_templates(request: Request, user: User = Depends(READ)):
    rows, meta, links = service.list_templates(
        request.app.state.engine, user, parse_query(request))
    return paginated(rows, meta, links, "Email templates retrieved successfully")


@router.get("/identifiers")
def list_identifiers(request: Request, user: User = Depends(READ)):
    data = service.list_identifiers(request.app.state.engine, user)
    return success(data, "Email template identifiers retrieved successfully")


@router.get("/layout-presets")
def list_layout_presets(request: Request, user: User = Depends(READ)):
    data = service.list_layout_presets(request.app.state.engine, user)
    return success(data, "Email template layout presets retrieved successfully")


@router.get("/{template_id}")
def get_template(template_id: str, request: Request, user: User = Depends(READ)):
    data = service.get_template(request.app.state.engine, user, template_id)
    return success(data, "Email template retrieved successfully")


@router.post("", status_code=201)
async def create_template(request: Request, user: User = Depends(CREATE)):
    dto = check(await read_json(request), FIELDS)
    data = await run_in_threadpool(service.create_template, request, user, dto)
    return success(data, "Email template created successfully")


@router.post("/preview", status_code=201)
async def preview_template(request: Request, user: User = Depends(READ)):
    dto = check(await read_json(request), PREVIEW_FIELDS)
    data = await run_in_threadpool(
        service.preview_template, request.app.state.engine, user, dto)
    return success(data, "Email template preview generated successfully")


@router.put("/{template_id}")
async def update_template(template_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), FIELDS, partial=True)
    data = await run_in_threadpool(
        service.update_template, request, user, template_id, dto)
    return success(data, "Email template updated successfully")


@router.patch("/{template_id}/activate")
def activate_template(template_id: str, request: Request, user: User = Depends(UPDATE)):
    data = service.activate_template(request, user, template_id)
    return success(data, "Email template activated successfully")


@router.delete("/{template_id}")
def delete_template(template_id: str, request: Request, user: User = Depends(DELETE)):
    data = service.delete_template(request, user, template_id)
    return success(data, "Email template deleted successfully")
