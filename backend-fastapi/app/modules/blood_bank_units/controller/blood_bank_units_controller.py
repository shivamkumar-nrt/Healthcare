"""Blood units controller: HTTP routes only. Port of blood-bank-units.controller.ts, without
traceability (blood bank QR area). Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.nest_rules import parse_uuid_pipe
from app.common.interceptors.response import paginated, success
from app.modules.blood_bank_units.service import blood_bank_units_service as service
from app.modules.blood_bank_units.dto.blood_bank_units_dto import QUERY, QUERY_CHANGES

READ = http.guard("tenant:blood_bank.component:read")

router = APIRouter(prefix="/api/v1/blood-bank/units", tags=["tenant-blood-bank-units"])


@router.get("")
def list_units(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, QUERY, QUERY_CHANGES)
    return paginated(*service.list_units(request, user.tenant_id, query),
                     "Blood units retrieved")


@router.get("/{unit_id}")
def get_unit(unit_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, parse_uuid_pipe(unit_id))
    return success(data, "Blood unit retrieved")
