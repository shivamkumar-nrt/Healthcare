"""TenantPharmacyController: discount approval, export log, message templates and DPDP routes."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.jsnum import to_number
from app.core.pharmacy_common import pipe_uuid, query_dict
from app.core.pharmacy_core2 import PREFIX, allow, awrite, read
from app.core.pharmacy_http import ok, query_dto, read_body
from app.modules.pharmacy_core2_office.service import pharmacy_core2_office_service as service
from app.modules.pharmacy_core2_office.dto.pharmacy_core2_office_dto import ERASE, EXPORT, EXPORT_QUERY, PIN, TEMPLATE

COUNTER = allow("dispensing:issue")
BOOKS = allow("accounting:read")

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.get("/discount-approvers")
def approvers(request: Request, user: User = Depends(COUNTER)):
    query_dto(request, user)
    raw = query_dict(request).get("discountPercent")
    percent = 0 if raw is None else to_number(raw if isinstance(raw, str) else ",".join(raw))
    percent = 0 if percent != percent else percent
    data = read(request, lambda c: service.approvers(c, user.tenant_id, percent, user.id))
    return ok(data, "Approvers retrieved successfully")


@router.get("/discount-approval-pin")
def pin_status(request: Request, user: User = Depends(COUNTER)):
    query_dto(request, user)
    return ok(read(request, lambda c: service.pin_status(c, user)), "Approval PIN status retrieved")


@router.post("/discount-approval-pin", status_code=201)
async def set_pin(request: Request, user: User = Depends(COUNTER)):
    body = await read_body(request, PIN)
    data = await awrite(request, lambda c: service.set_pin(c, request, user, body["pin"]))
    return ok(data, "Approval PIN saved")


@router.get("/exports")
def exports(request: Request,
            user: User = Depends(allow("accounting:read", "inventory:stock"))):
    query = query_dto(request, user, EXPORT_QUERY, number="limit")
    data = read(request, lambda c: service.exports(c, user.tenant_id, query.get("kind"),
                                                   query.get("limit")))
    return ok(data, "Export log retrieved successfully")


@router.post("/exports", status_code=201)
async def record_export(request: Request, user: User = Depends(BOOKS)):
    body = await read_body(request, EXPORT, number="voucherCount totalValue")
    data = await awrite(request, lambda c: service.record_export(c, user, body))
    return ok(data, "Export recorded")


@router.get("/message-templates")
def templates(request: Request, user: User = Depends(COUNTER)):
    query_dto(request, user)
    return ok(read(request, lambda c: service.templates(c, user.tenant_id)),
              "Message templates retrieved")


@router.put("/message-templates")
async def save_template(request: Request, user: User = Depends(COUNTER)):
    body = await read_body(request, TEMPLATE)
    data = await awrite(request, lambda c: service.save_template(c, request, user, body))
    return ok(data, "Message template saved")


@router.get("/patients/{patient_id}/data-disclosure")
def disclosure(patient_id: str, request: Request,
               user: User = Depends(allow("accounting:read", "dispensing:issue"))):
    query_dto(request, user)
    pipe_uuid(patient_id)
    data = read(request, lambda c: service.disclosure(c, user.tenant_id, patient_id))
    return ok(data, "Disclosure prepared successfully")


@router.post("/patients/{patient_id}/erase", status_code=201)
async def erase(patient_id: str, request: Request, user: User = Depends(BOOKS)):
    body = await read_body(request, ERASE)
    pipe_uuid(patient_id)
    data = await awrite(request, lambda c: service.erase(c, request, user, patient_id,
                                                         body["reason"]))
    return ok(data, "Erasure carried out")
