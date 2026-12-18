from fastapi import APIRouter, Depends, Request, Response

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.guards.permission_guard import require_permission
from app.core.nest_rules import parse_uuid_pipe
from app.common.interceptors.response import success
from app.common.guards.route_throttle import throttled
from app.core.tenant_context import with_tenant
from app.modules.blood_bank_qr.service import blood_bank_qr_service as service

READ = http.guard("tenant:blood_bank.qr:read")
CREATE = http.guard("tenant:blood_bank.qr:create")


def _scan_guard():
    """A token is a lookup key, so scanning has its own, tighter limit (60 a minute)."""
    limiter = throttled(60, 60)
    check = require_permission("tenant:blood_bank.qr:read")

    def limited(request: Request, _=Depends(limiter)) -> User:
        return check(request, None)

    return with_tenant(limited)


SCAN = _scan_guard()

router = APIRouter(prefix="/api/v1/blood-bank/qr", tags=["tenant-blood-bank-qr"])


def _pdf(label: dict) -> Response:
    name, content = service.label_file(label)
    return Response(content, headers={
        "Content-Type": "application/pdf",
        "Content-Disposition": f'inline; filename="{name}"'})


@router.get("/units/{unit_id}")
def unit_label(unit_id: str, request: Request, user: User = Depends(READ)):
    parse_uuid_pipe(unit_id)
    data = service.unit_label(request.app.state.engine, user.tenant_id, unit_id)
    return success(data, "Unit label retrieved")


@router.get("/units/{unit_id}/label.pdf")
def unit_label_pdf(unit_id: str, request: Request, user: User = Depends(CREATE)):
    parse_uuid_pipe(unit_id)
    return _pdf(service.unit_label(request.app.state.engine, user.tenant_id, unit_id))


@router.post("/units/{unit_id}/label-printed", status_code=201)
def label_printed(unit_id: str, request: Request, user: User = Depends(CREATE)):
    parse_uuid_pipe(unit_id)
    data = service.mark_unit_label_printed(request.app.state.engine, context(request, user),
                                           unit_id)
    return success(data, "Label print recorded")


@router.get("/components/{component_id}")
def component_label(component_id: str, request: Request, user: User = Depends(READ)):
    parse_uuid_pipe(component_id)
    data = service.component_label(request.app.state.engine, user.tenant_id, component_id)
    return success(data, "Component label retrieved")


@router.get("/components/{component_id}/label.pdf")
def component_label_pdf(component_id: str, request: Request, user: User = Depends(CREATE)):
    parse_uuid_pipe(component_id)
    return _pdf(service.component_label(request.app.state.engine, user.tenant_id, component_id))


@router.get("/scan/{token}")
def scan(token: str, request: Request, user: User = Depends(SCAN)):
    data = service.scan(request.app.state.engine, context(request, user), token)
    return success(data, "QR resolved")
