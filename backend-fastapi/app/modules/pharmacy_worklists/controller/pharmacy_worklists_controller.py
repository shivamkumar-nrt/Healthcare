"""TenantPharmacyController (worklists): refill worklist, customer profile and the recall notice."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import pipe_uuid
from app.core.pharmacy_http import ok, query_dto, read_body
from app.modules.pharmacy_worklists.service import pharmacy_worklists_service as service
from app.modules.pharmacy_worklists.dto.pharmacy_worklists_dto import RECALL_BODY, WORKLIST

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])
ISSUE = require_permission("tenant:pharmacy.dispensing:issue")
SALES = require_permission("tenant:pharmacy.dispensing:issue",
                           "tenant:nav.pharmacy.sales-records:read")
RECALL = require_permission("tenant:pharmacy.inventory:expiry", "tenant:pharmacy.dispensing:issue")


@router.get("/refills/worklist")
def refill_worklist(request: Request, user: User = Depends(ISSUE)):
    query = query_dto(request, user, WORKLIST, number="remindDaysBefore")
    with request.app.state.engine.connect() as conn:
        data = service.refill_worklist(conn, user.tenant_id, query)
    return ok(data, "Refill worklist retrieved successfully")


@router.get("/customers/{patient_id}/profile")
def customer_profile(patient_id: str, request: Request, user: User = Depends(SALES)):
    query_dto(request, user)
    pipe_uuid(patient_id)
    data = service.customer_profile(request.app.state.engine, user.tenant_id, patient_id)
    return ok(data, "Customer profile retrieved successfully")


@router.post("/recall/notify", status_code=201)
async def recall_notify(request: Request, user: User = Depends(RECALL)):
    body = await read_body(request, RECALL_BODY)

    data = await run_in_threadpool(service.recall_notice, request.app.state.engine, user, body)
    unreachable = data["unreachable"]
    return ok(data, f"Recall notice sent to {data['sent']} patient(s)" if not unreachable
              else f"Recall notice sent to {data['sent']}; {len(unreachable)} need a phone call")
