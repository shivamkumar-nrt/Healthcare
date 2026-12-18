"""Pharmacy appearance controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_core2 import PREFIX, read, write
from app.core.pharmacy_http import ok, read_body
from app.common.guards.tenancy import resolve_subdomain
from app.modules.pharmacy_appearance.service import pharmacy_appearance_service as service
from app.modules.pharmacy_appearance.dto.pharmacy_appearance_dto import BODY

UPDATE = require_permission("tenant:pharmacy:multi-location", "tenant:settings.general:update")

router = APIRouter(prefix=f"{PREFIX}/appearance", tags=["tenant-pharmacy"])


@router.get("/public")
def public(request: Request):
    slug = resolve_subdomain(request, request.app.state.settings.root_domains)
    return ok(read(request, lambda c: service.for_slug(c, slug)),
              "Pharmacy appearance retrieved")


@router.patch("")
async def update_appearance(request: Request, user: User = Depends(UPDATE)):
    body = await read_body(request, BODY)
    data = await run_in_threadpool(write, request,
                                   lambda c: service.save(c, request, user, body))
    return ok(data, "Pharmacy appearance updated")
