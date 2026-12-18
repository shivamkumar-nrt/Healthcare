"""Tax rates controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, is_uuid
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json, validate
from app.modules.tax_rates.service import tax_rates_service as service
from app.modules.tax_rates.dto.tax_rates_dto import FIELDS

# Anyone who prices something may read the list; only General Settings edits it.
READ = require_permission(
    "tenant:settings.general:read",
    "tenant:medical-masters.services:read",
    "tenant:procedure.catalog:read",
    "tenant:procedure.packages:read",
    "tenant:procedure.purchase-orders:read",
    "tenant:finance.billing:invoice",
)
EDIT = require_permission("tenant:settings.general:update")

router = APIRouter(prefix="/api/v1/settings/tax-rates", tags=["tenant-tax-rates"])


def _rate_id(value: str) -> str:
    if not is_uuid(value):
        raise bad_request("Validation failed (uuid is expected)")
    return value


@router.get("")
def list_taxes(request: Request, user: User = Depends(READ)):
    return success(service.list_rates(request.app.state.engine, user.tenant_id), "Taxes retrieved")


@router.post("", status_code=201)  # NestJS POST answers 201 with statusCode 200 in the body
async def create_tax(request: Request, user: User = Depends(EDIT)):
    dto = validate(await read_json(request), FIELDS)
    data = await run_in_threadpool(
        service.create_rate, request.app.state.engine, user.tenant_id, dto
    )
    return success(data, "Tax added")


@router.patch("/{rate_id}")
async def update_tax(rate_id: str, request: Request, user: User = Depends(EDIT)):
    rate_id = _rate_id(rate_id)
    dto = validate(await read_json(request), FIELDS, partial=True)
    data = await run_in_threadpool(
        service.update_rate, request.app.state.engine, user.tenant_id, rate_id, dto
    )
    return success(data, "Tax updated")


@router.delete("/{rate_id}")
def delete_tax(rate_id: str, request: Request, user: User = Depends(EDIT)):
    service.delete_rate(request.app.state.engine, user.tenant_id, _rate_id(rate_id))
    return success({"deleted": True}, "Tax deleted")
