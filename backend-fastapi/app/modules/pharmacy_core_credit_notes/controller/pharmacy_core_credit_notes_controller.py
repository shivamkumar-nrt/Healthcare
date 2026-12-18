"""TenantPharmacyController: GET credit-notes. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_http import ok, query_dto
from app.modules.pharmacy_core_credit_notes.service import pharmacy_core_credit_notes_service as service
from app.modules.pharmacy_core_credit_notes.dto.pharmacy_core_credit_notes_dto import QUERY
from app.modules.pharmacy_core_credit_notes.entity.pharmacy_core_credit_notes_entity import PERMISSIONS

READ = require_permission(*PERMISSIONS)

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


@router.get("/credit-notes")
def list_notes(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, QUERY)
    data = service.list_notes(request.app.state.engine, user.tenant_id, query)
    return ok(data, "Credit notes retrieved successfully")
