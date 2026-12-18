"""GET /units/{id}/traceability; the other unit routes belong to the units module."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.core.nest_rules import parse_uuid_pipe
from app.common.interceptors.response import success
from app.modules.blood_bank_traceability.service import blood_bank_traceability_service as service

READ = http.guard("tenant:blood_bank.qr:read")

router = APIRouter(prefix="/api/v1/blood-bank/units", tags=["tenant-blood-bank-units"])


@router.get("/{unit_id}/traceability")
def traceability(unit_id: str, request: Request, user: User = Depends(READ)):
    parse_uuid_pipe(unit_id)
    with request.app.state.engine.connect() as conn:
        data = service.unit_traceability(conn, context(request, user), unit_id)
    return success(data, "Traceability retrieved")
