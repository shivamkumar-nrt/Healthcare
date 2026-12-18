"""TenantPharmacyPurchaseIndentController: HTTP routes only."""

from fastapi import APIRouter, Depends, Request, Response
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.core.nest_rules import params_dto
from app.common.pipes.pagination import parse_query
from app.core.pharmacy_core2 import PREFIX, allow, read, write
from app.core.pharmacy_http import ok, query_dto, read_body, uuid_field
from app.core.pharmacy_values import plain
from app.common.interceptors.response import paginated
from app.modules.pharmacy_purchase_indent.service import pharmacy_purchase_indent_service as service
from app.modules.pharmacy_purchase_indent.dto.pharmacy_purchase_indent_dto import (ADD, CANCEL, CLOSE, CREATE, DECLINE,
                                                      DIRECT, INDENT_QUERY, ORDERS, QUOTE_QUERY,
                                                      RECORD, SEND, UPDATE)

PURCHASE = allow("inventory:purchase")

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy-purchase"])


@router.get("/purchase-indents")
def list_indents(request: Request, user: User = Depends(PURCHASE)):
    query = query_dto(request, user, INDENT_QUERY, number="page limit")
    data, meta, links = service.list_indents(request.app.state.engine, user, query,
                                             parse_query(request))
    return plain(paginated(data, meta, links, "Purchase indents retrieved"))


@router.get("/purchase-quotations")
def list_quotations(request: Request, user: User = Depends(PURCHASE)):
    query = query_dto(request, user, QUOTE_QUERY, number="page limit")
    data, meta, links = service.list_quotations(request.app.state.engine, user, query,
                                                parse_query(request))
    return plain(paginated(data, meta, links, "Quotations retrieved"))


@router.get("/purchase-indents/{indent_id}")
def get_indent(indent_id: str, request: Request, user: User = Depends(PURCHASE)):
    query_dto(request, user)
    params_dto(id=indent_id)
    return ok(read(request, lambda c: service.detail(c, user.tenant_id, indent_id)),
              "Purchase indent retrieved")


@router.get("/purchase-indents/{indent_id}/request-pdf")
def request_pdf(indent_id: str, request: Request, user: User = Depends(PURCHASE)):
    query = query_dto(request, user, {"quotationId": uuid_field("quotationId", True)})
    params_dto(id=indent_id)
    content, filename = read(request, lambda c: service.request_pdf(
        c, user.tenant_id, indent_id, query.get("quotationId")))
    return Response(content, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="{filename}"'})


@router.post("/purchase-indents", status_code=201)
async def create(request: Request, user: User = Depends(PURCHASE)):
    body = await read_body(request, CREATE)
    data = await run_in_threadpool(write, request,
                                   lambda c: service.create(c, request, user, body))
    return ok(data, f"{data['code']} raised")


@router.put("/purchase-indents/{indent_id}")
async def edit(indent_id: str, request: Request, user: User = Depends(PURCHASE)):
    body = await read_body(request, UPDATE)
    params_dto(id=indent_id)
    data = await run_in_threadpool(write, request,
                                   lambda c: service.edit(c, request, user, indent_id, body))
    return ok(data, f"{data['code']} saved")


@router.post("/purchase-indents/{indent_id}/close", status_code=201)
async def close(indent_id: str, request: Request, user: User = Depends(PURCHASE)):
    body = await read_body(request, CLOSE)
    params_dto(id=indent_id)
    data = await run_in_threadpool(write, request, lambda c: service.end(
        c, request, user, indent_id, "Closed", body.get("reason")))
    return ok(data, f"{data['code']} closed")


@router.post("/purchase-indents/{indent_id}/cancel", status_code=201)
async def cancel(indent_id: str, request: Request, user: User = Depends(PURCHASE)):
    body = await read_body(request, CANCEL)
    params_dto(id=indent_id)
    if not body["reason"].strip():
        raise bad_request("Say why the indent is being cancelled.")
    data = await run_in_threadpool(write, request, lambda c: service.end(
        c, request, user, indent_id, "Cancelled", body["reason"]))
    return ok(data, f"{data['code']} cancelled")


@router.post("/purchase-indents/{indent_id}/quotations", status_code=201)
async def add_suppliers(indent_id: str, request: Request, user: User = Depends(PURCHASE)):
    body = await read_body(request, ADD)
    params_dto(id=indent_id)
    data = await run_in_threadpool(write, request, lambda c: service.add_suppliers(
        c, request, user, indent_id, body))
    return ok(data, "Suppliers added")


@router.delete("/purchase-indents/{indent_id}/quotations/{quotation_id}")
def remove_supplier(indent_id: str, quotation_id: str, request: Request,
                    user: User = Depends(PURCHASE)):
    params_dto(id=indent_id, quotationId=quotation_id)
    return ok(write(request, lambda c: service.remove_quotation(
        c, request, user, indent_id, quotation_id)), "Supplier removed")


@router.post("/purchase-indents/{indent_id}/quotations/{quotation_id}/send", status_code=201)
async def send(indent_id: str, quotation_id: str, request: Request,
               user: User = Depends(PURCHASE)):
    body = await read_body(request, SEND)
    params_dto(id=indent_id, quotationId=quotation_id)
    data = await run_in_threadpool(service.send, request.app.state.engine, request, user,
                                   indent_id, quotation_id, body)
    return ok(data, "Request for quotation sent" if data["delivered"]
              else "Request for quotation not sent")


@router.put("/purchase-indents/{indent_id}/quotations/{quotation_id}")
async def record(indent_id: str, quotation_id: str, request: Request,
                 user: User = Depends(PURCHASE)):
    body = await read_body(request, RECORD)
    params_dto(id=indent_id, quotationId=quotation_id)
    data = await run_in_threadpool(write, request, lambda c: service.record(
        c, request, user, indent_id, quotation_id, body))
    return ok(data, "Quotation recorded")


@router.post("/purchase-indents/{indent_id}/quotations/{quotation_id}/decline", status_code=201)
async def decline(indent_id: str, quotation_id: str, request: Request,
                  user: User = Depends(PURCHASE)):
    body = await read_body(request, DECLINE)
    params_dto(id=indent_id, quotationId=quotation_id)
    data = await run_in_threadpool(write, request, lambda c: service.decline(
        c, request, user, indent_id, quotation_id, body))
    return ok(data, "Quotation declined")


async def _order(request: Request, user: User, work):
    data, indent = await run_in_threadpool(write, request, work)
    await run_in_threadpool(service.notify_ordered, request.app.state.engine, user, indent,
                            data["created"])
    return data


@router.post("/purchase-indents/{indent_id}/purchase-orders", status_code=201)
async def order(indent_id: str, request: Request, user: User = Depends(PURCHASE)):
    body = await read_body(request, ORDERS)
    params_dto(id=indent_id)
    data = await _order(request, user, lambda c: service.order_from_quotations(
        c, request, user, indent_id, body))
    count = len(data["created"])
    return ok(data, f"{count} purchase order{'' if count == 1 else 's'} drafted")


@router.post("/purchase-indents/{indent_id}/direct-order", status_code=201)
async def direct_order(indent_id: str, request: Request, user: User = Depends(PURCHASE)):
    body = await read_body(request, DIRECT)
    params_dto(id=indent_id)
    data = await _order(request, user, lambda c: service.direct_order(
        c, request, user, indent_id, body))
    return ok(data, f"{data['created'][0]['code']} drafted")
