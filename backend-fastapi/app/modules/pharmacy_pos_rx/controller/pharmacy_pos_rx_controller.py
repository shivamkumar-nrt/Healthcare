"""TenantPharmacyController: GET prescriptions/pending and POST prescriptions/:id/dispense."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import pharmacy_notices as notices
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import param_id
from app.core.pharmacy_core2 import PREFIX, allow
from app.core.pharmacy_http import ok, query_dto, read_body
from app.core.pharmacy_stock import write_tx
from app.common.interceptors.response import paginated
from app.modules.pharmacy_pos_rx.service import pharmacy_pos_rx_service as service
from app.modules.pharmacy_pos_rx.dto.pharmacy_pos_rx_dto import DISPENSE, QUERY
from app.modules.prescription_fulfilment.service import prescription_fulfilment_service as fulfilment_view

QUEUE = require_permission("tenant:pharmacy.inventory:stock", "tenant:pharmacy.dispensing:issue")
DISPENSING = allow("dispensing:issue")
router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


def _pending(request: Request, user: User, query: dict):
    engine, fresh = request.app.state.engine, []
    with engine.connect() as conn:
        result = service.list_pending(conn, user, query, fresh)
    fulfilment_view._store(engine, fresh)
    return result


@router.get("/prescriptions/pending")
async def pending(request: Request, user: User = Depends(QUEUE)):
    query = query_dto(request, user, QUERY, number="page limit")
    rows, meta, links = await run_in_threadpool(_pending, request, user, query)
    return paginated(rows, meta, links, "Pending prescriptions retrieved successfully")


def _dispense(request: Request, user: User, consultation_id: str, body: dict) -> dict:
    engine = request.app.state.engine
    with write_tx(engine) as conn:
        result = service.dispense(conn, request, user, consultation_id, body)
    notices.notify_prescription_dispensed(
        engine, user, consultation_id,
        [{"medicineId": i["medicineId"], "qty": i["qty"]} for i in body["items"]])
    return result


@router.post("/prescriptions/{consultation_id}/dispense", status_code=201)
async def dispense(consultation_id: str, request: Request, user: User = Depends(DISPENSING)):
    body = await read_body(request, DISPENSE)
    param_id(consultation_id, "consultationId")
    data = await run_in_threadpool(_dispense, request, user, consultation_id, body)
    return ok(data, "Prescription dispensed successfully")
