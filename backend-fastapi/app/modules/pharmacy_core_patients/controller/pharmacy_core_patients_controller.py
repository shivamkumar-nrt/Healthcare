"""TenantPharmacyController: recall/trace, package-entitlements and wallet/:patientId."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.core.pharmacy_common import body_of, pipe_uuid
from app.core.pharmacy_http import ok, query_dto
from app.core.pharmacy_values import convert
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.modules.pharmacy_core_patients.service import pharmacy_core_patients_service as service
from app.modules.pharmacy_core_patients.dto.pharmacy_core_patients_dto import ENTITLEMENT, TRACE_QUERY

TRACE = require_permission("tenant:pharmacy.inventory:expiry", "tenant:pharmacy.dispensing:issue")
ISSUE = require_permission("tenant:pharmacy.dispensing:issue")
PAYMENT = require_permission("tenant:pharmacy.billing:payment")
WALLET = require_permission("tenant:pharmacy.billing:payment", "tenant:pharmacy.dispensing:issue",
                            "tenant:pharmacy.accounting:read")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


@router.get("/recall/trace")
def trace(request: Request, user: User = Depends(TRACE)):
    query = query_dto(request, user, TRACE_QUERY)
    with request.app.state.engine.connect() as conn:
        data = service.trace(conn, user.tenant_id, query)
    return ok(data, "Batch trace retrieved successfully")


@router.get("/package-entitlements/{patient_id}")
def entitlements(patient_id: str, request: Request, user: User = Depends(ISSUE)):
    query_dto(request, user)
    pipe_uuid(patient_id)
    with request.app.state.engine.connect() as conn:
        data = service.entitlements(conn, user.tenant_id, patient_id)
    return ok(data, "Package entitlements retrieved successfully")


@router.post("/package-entitlements", status_code=201)
async def add_entitlement(request: Request, user: User = Depends(PAYMENT)):
    body = convert(await body_of(request), number="includedQty")

    def run():
        check(body, ENTITLEMENT)
        with request.app.state.engine.begin() as conn:
            return service.add_entitlement(conn, user.tenant_id, body)
    return ok(await run_in_threadpool(run), "Package entitlement saved")


@router.get("/wallet/{patient_id}")
def wallet(patient_id: str, request: Request, user: User = Depends(WALLET)):
    query_dto(request, user)
    pipe_uuid(patient_id)
    with request.app.state.engine.connect() as conn:
        data = service.wallet(conn, user.tenant_id, patient_id)
    return ok(data, "Wallet statement retrieved successfully")
