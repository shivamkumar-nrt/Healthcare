"""TenantPharmacyController: POST medicines/import."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.pharmacy_core2 import PREFIX, allow
from app.core.pharmacy_http import ok
from app.core.pharmacy_importers import read_upload_fields

from app.modules.pharmacy_medicine_import.service import pharmacy_medicine_import_service as service

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.post("/medicines/import", status_code=201)
async def import_medicines(request: Request, user: User = Depends(allow("inventory:stock"))):
    name, data, fields = await read_upload_fields(request)
    result = await run_in_threadpool(
        service.import_medicines, request.app.state.engine, request, user, name, data,
        fields.get("warehouseId"), fields.get("pharmacyId"))
    return ok(result, "Medicines imported successfully")
