"""TenantPharmacyController: temperature readings and cold-chain gaps."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.pharmacy_common import param_id
from app.core.pharmacy_core2 import PREFIX, allow, awrite, read
from app.core.pharmacy_http import ok, query_dto, read_body
from app.modules.pharmacy_core2_coldchain.service import pharmacy_core2_coldchain_service as service
from app.modules.pharmacy_core2_coldchain.dto.pharmacy_core2_coldchain_dto import LOG_QUERY, READING

STOCK = allow("inventory:stock")

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.post("/storage-locations/{location_id}/temperature", status_code=201)
async def record(location_id: str, request: Request, user: User = Depends(STOCK)):
    body = await read_body(request, READING, number="celsius")
    param_id(location_id)
    data = await awrite(request, lambda c: service.record_checked(c, user, location_id, body))
    return ok(data, "Temperature reading recorded")


@router.get("/temperature-logs")
def readings(request: Request, user: User = Depends(STOCK)):
    query = query_dto(request, user, LOG_QUERY)
    data = read(request, lambda c: service.readings(c, user.tenant_id, query))
    return ok(data, "Temperature register retrieved")


@router.get("/cold-chain/gaps")
def gaps(request: Request, user: User = Depends(STOCK)):
    query_dto(request, user)
    data = read(request, lambda c: service.gaps(c, user.tenant_id))
    return ok(data, "Cold chain gaps retrieved")
