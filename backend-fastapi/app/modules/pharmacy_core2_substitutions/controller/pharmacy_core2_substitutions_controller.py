"""TenantPharmacyController: substitution routes."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.pharmacy_common import param_id
from app.core.pharmacy_core2 import PREFIX, allow, awrite, read, write
from app.core.pharmacy_http import ok, query_dto, read_body
from app.modules.pharmacy_core2_substitutions.service import pharmacy_core2_substitutions_service as service
from app.modules.pharmacy_core2_substitutions.dto.pharmacy_core2_substitutions_dto import CREATE, OPTIONS, QUERY

APPROVE = allow("substitutions:approve")
router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.get("/substitutions")
def listing(request: Request,
            user: User = Depends(allow("dispensing:issue", "inventory:stock"))):
    query = query_dto(request, user, QUERY)
    data = read(request, lambda c: service.listing(
        c, user.tenant_id, query.get("prescribedMedicineId"),
        query.get("includeInactive") == "true"))
    return ok(data, "Substitutions retrieved successfully")


@router.get("/substitutions/options")
def options(request: Request, user: User = Depends(allow("dispensing:issue"))):
    query = query_dto(request, user, OPTIONS)
    data = read(request, lambda c: service.options(
        c, user.tenant_id, query["prescribedMedicineId"].lower()))
    return ok(data, "Substitute options retrieved successfully")


@router.post("/substitutions", status_code=201)
async def create(request: Request, user: User = Depends(APPROVE)):
    body = await read_body(request, CREATE)
    data = await awrite(request, lambda c: service.create(c, request, user, body))
    return ok(data, "Substitution approved successfully")


@router.delete("/substitutions/{record_id}")
def withdraw(record_id: str, request: Request, user: User = Depends(APPROVE)):
    param_id(record_id)
    data = write(request, lambda c: service.withdraw(c, request, user, record_id))
    return ok(data, "Substitution withdrawn successfully")
