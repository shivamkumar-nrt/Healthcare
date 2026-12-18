"""Blood bank audit controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.common.interceptors.response import paginated, success
from app.modules.blood_bank_audit.service import blood_bank_audit_service as service
from app.modules.blood_bank_audit.dto.blood_bank_audit_dto import CHANGES, QUERY

READ = http.guard("tenant:blood_bank.audit:read")

router = APIRouter(prefix="/api/v1/blood-bank/audit", tags=["tenant-blood-bank-audit"])


@router.get("")
def list_entries(request: Request, user: User = Depends(READ)):
    filters = http.check_query(request, QUERY, CHANGES)
    data, meta, links = service.list_entries(request.app.state.engine, request, user.tenant_id,
                                             filters)
    return paginated(data, meta, links, "Blood Bank audit entries retrieved successfully")


@router.get("/units/{unit_id}/timeline")
def unit_timeline(unit_id: str, request: Request, user: User = Depends(READ)):
    data = service.unit_timeline(request.app.state.engine, user.tenant_id,
                                 http.id_param(unit_id, "unitId"))
    return success(data, "Unit timeline retrieved successfully")
