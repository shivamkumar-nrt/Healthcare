"""/api/v1/patient-portal/.../payments: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.billing.dto import billing_dto as dtos
from app.modules.patient_portal_auth.service.patient_portal_auth_common_service import patient_only
from app.modules.patient_portal_payments.service import patient_portal_payments_service as service
from app.modules.patient_portal_visits.controller.patient_portal_visits_controller import require_uuid

router = APIRouter(prefix="/api/v1/patient-portal", tags=["patient-portal-payments"])


def _payment_routes(path: str, booking: bool, label: str) -> None:
    def create_order(invoice_id: str, request: Request, user: User = Depends(patient_only)):
        require_uuid(invoice_id)
        data = service.create_order(request, user.id, invoice_id, booking)
        return success(data, f"Patient {label} payment order created successfully")

    async def verify(invoice_id: str, request: Request, user: User = Depends(patient_only)):
        # NestJS reports a body's faults before a malformed id.
        dto = dtos.verify_payment(await read_json(request))
        require_uuid(invoice_id)
        data = await run_in_threadpool(service.verify, request, user.id, invoice_id, dto, booking)
        return success(data, f"Patient {label} payment verified successfully")

    for name, endpoint in (("create-order", create_order), ("verify", verify)):
        router.add_api_route(f"{path}/{{invoice_id}}/payments/{name}", endpoint,
                             methods=["POST"], status_code=201)


_payment_routes("/booking/invoices", True, "booking")
_payment_routes("/invoices", False, "invoice")


@router.post("/invoices/{invoice_id}/payments/check", status_code=201)
def check(invoice_id: str, request: Request, user: User = Depends(patient_only)):
    require_uuid(invoice_id)
    data = service.check(request, user.id, invoice_id)
    return success(data, "Patient payment status checked")
