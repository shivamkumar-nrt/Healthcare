"""TenantPharmacyController routes: GET pos/sales/:id/invoice/pdf and POST invoice/send, send-pdf.
Logic lives in service.py and service_send.py."""

from fastapi import APIRouter, Depends, Request, Response
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import param_id
from app.core.pharmacy_core2 import PREFIX, read
from app.core.pharmacy_importers import read_upload_fields
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.core.pharmacy_pos_shared import assert_sale_scope
from app.modules.pharmacy_pos_invoice.service import pharmacy_pos_invoice_service as service
from app.modules.pharmacy_pos_invoice.service import pharmacy_pos_invoice_send_service as send
from app.modules.pharmacy_pos_invoice.dto.pharmacy_pos_invoice_dto import parse_body, parse_upload

RECORDS = require_permission("tenant:nav.pharmacy.sales-records:read",
                             "tenant:pharmacy.dispensing:issue")
router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


def _pdf(request: Request, user: User, sale_id: str):
    return read(request, lambda c: (assert_sale_scope(c, user, sale_id),
                                    service.build(c, user, sale_id))[1])


@router.get("/pos/sales/{sale_id}/invoice/pdf")
async def invoice_pdf(sale_id: str, request: Request, user: User = Depends(RECORDS)):
    param_id(sale_id)
    name, content = await run_in_threadpool(_pdf, request, user, sale_id)
    return Response(content, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="{name}"'})


def _answer(data: dict):
    return success(data, f"Invoice sent on {data['sentChannel']}" if data["sentChannel"]
                   else "Invoice could not be sent \u2014 see the per-channel reasons")


@router.post("/pos/sales/{sale_id}/invoice/send", status_code=201)
async def send_invoice(sale_id: str, request: Request, user: User = Depends(RECORDS)):
    channels = parse_body(await read_json(request))
    param_id(sale_id)
    data = await run_in_threadpool(send.send, request.app.state.engine, user, sale_id,
                                   channels, None)
    return _answer(data)


@router.post("/pos/sales/{sale_id}/invoice/send-pdf", status_code=201)
async def send_invoice_pdf(sale_id: str, request: Request, user: User = Depends(RECORDS)):
    param_id(sale_id)
    name, content, fields = await read_upload_fields(request)
    channels, pdf = parse_upload(fields.get("channels"), name, content)
    data = await run_in_threadpool(send.send, request.app.state.engine, user, sale_id,
                                   channels, pdf)
    return _answer(data)
