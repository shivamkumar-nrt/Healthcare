"""Internal supply controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.nest_rules import parse_uuid_pipe
from app.core.pharmacy_http import ok, query_dto, read_body
from app.modules.pharmacy_stock_supply.service import pharmacy_stock_supply_service as service
from app.modules.pharmacy_stock_supply.dto.pharmacy_stock_supply_dto import (
    APPROVE, CANCEL, CREATE, DASHBOARD, DISPATCH, DISPATCH_QUERY, HISTORY, RECEIVE,
    REQUISITION_QUERY, STAFF, SUGGEST, UPDATE,
)

STOCK = require_permission("tenant:pharmacy.inventory:stock")
LOCATIONS = require_permission("tenant:pharmacy:multi-location")

router = APIRouter(prefix="/api/v1/pharmacy/supply", tags=["tenant-pharmacy-stock-supply"])


def _engine(request: Request):
    return request.app.state.engine


@router.get("/requisitions")
def list_requisitions(request: Request, user: User = Depends(STOCK)):
    query = query_dto(request, user, REQUISITION_QUERY)
    return ok(service.list_requisitions(_engine(request), user, query), "Requisitions retrieved")


@router.post("/requisitions", status_code=201)
async def create_requisition(request: Request, user: User = Depends(STOCK)):
    body = await read_body(request, CREATE, nested={"items": {"number": "requestedQty"}})
    data = await run_in_threadpool(service.create_requisition, _engine(request), request, user,
                                   body)
    return ok(data, f"Requisition {data['code']} created")


@router.post("/requisitions/suggest", status_code=201)
async def suggest_requisition(request: Request, user: User = Depends(STOCK)):
    body = await read_body(request, SUGGEST)
    data = await run_in_threadpool(service.suggest_requisition, _engine(request), request, user,
                                   body["pharmacyId"])
    return ok(data, f"Requisition {data['code']} drafted" if data
              else "Nothing is below its reorder level")


@router.get("/requisitions/{record_id}")
def get_requisition(record_id: str, request: Request, user: User = Depends(STOCK)):
    query_dto(request, user)
    data = service.get_requisition(_engine(request), user, parse_uuid_pipe(record_id))
    return ok(data, "Requisition retrieved")


@router.put("/requisitions/{record_id}")
async def update_requisition(record_id: str, request: Request, user: User = Depends(STOCK)):
    body = await read_body(request, UPDATE, nested={"items": {"number": "requestedQty"}})
    parse_uuid_pipe(record_id)
    data = await run_in_threadpool(service.update_requisition, _engine(request), request, user,
                                   record_id, body)
    return ok(data, "Requisition updated")


@router.post("/requisitions/{record_id}/submit", status_code=201)
def submit_requisition(record_id: str, request: Request, user: User = Depends(STOCK)):
    data = service.submit_requisition(_engine(request), request, user, parse_uuid_pipe(record_id))
    return ok(data, "Requisition submitted")


@router.post("/requisitions/{record_id}/approve", status_code=201)
async def approve_requisition(record_id: str, request: Request, user: User = Depends(STOCK)):
    body = await read_body(request, APPROVE, nested={"items": {"number": "approvedQty"}})
    parse_uuid_pipe(record_id)
    data = await run_in_threadpool(service.approve_requisition, _engine(request), request, user,
                                   record_id, body)
    return ok(data, "Requisition approved")


@router.post("/requisitions/{record_id}/cancel", status_code=201)
async def cancel_requisition(record_id: str, request: Request, user: User = Depends(STOCK)):
    body = await read_body(request, CANCEL)
    parse_uuid_pipe(record_id)
    data = await run_in_threadpool(service.cancel_requisition, _engine(request), request, user,
                                   record_id, body["reason"])
    return ok(data, "Requisition cancelled")


@router.get("/dispatch-notes")
def list_dispatch_notes(request: Request, user: User = Depends(STOCK)):
    query = query_dto(request, user, DISPATCH_QUERY)
    return ok(service.list_dispatch_notes(_engine(request), user, query),
              "Dispatch notes retrieved")


@router.post("/dispatch-notes", status_code=201)
async def create_dispatch_note(request: Request, user: User = Depends(STOCK)):
    body = await read_body(request, DISPATCH, nested={"items": {"number": "quantity"}})
    data = await run_in_threadpool(service.create_dispatch_note, _engine(request), request, user,
                                   body)
    return ok(data, f"Dispatch note {data['code']} created")


@router.get("/dispatch-notes/{note_id}")
def get_dispatch_note(note_id: str, request: Request, user: User = Depends(STOCK)):
    query_dto(request, user)
    data = service.get_dispatch_note(_engine(request), user, parse_uuid_pipe(note_id))
    return ok(data, "Dispatch note retrieved")


@router.post("/dispatch-notes/{note_id}/receive", status_code=201)
async def receive_dispatch_note(note_id: str, request: Request, user: User = Depends(STOCK)):
    body = await read_body(request, RECEIVE, nested={"items": {"number": "receivedQty"}})
    parse_uuid_pipe(note_id)
    data = await run_in_threadpool(service.receive_dispatch_note, _engine(request), request, user,
                                   note_id, body)
    return ok(data, f"Dispatch note {data['code']} received")


@router.post("/dispatch-notes/{note_id}/cancel", status_code=201)
async def cancel_dispatch_note(note_id: str, request: Request, user: User = Depends(STOCK)):
    body = await read_body(request, CANCEL)
    parse_uuid_pipe(note_id)
    data = await run_in_threadpool(service.cancel_dispatch_note, _engine(request), request, user,
                                   note_id, body["reason"])
    return ok(data, "Dispatch called back")


@router.get("/dispatch-notes/{note_id}/challan")
def challan(note_id: str, request: Request, user: User = Depends(STOCK)):
    query_dto(request, user)
    content, name = service.challan(_engine(request), user, parse_uuid_pipe(note_id))
    return Response(content, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="{name}"'})


@router.get("/sources")
def list_sources(request: Request, user: User = Depends(STOCK)):
    query_dto(request, user)
    return ok(service.list_sources(_engine(request), user), "Supply sources retrieved")


@router.get("/dashboard")
def dashboard(request: Request, user: User = Depends(STOCK)):
    query = query_dto(request, user, DASHBOARD)
    return ok(service.dashboard(_engine(request), user, query), "Supply dashboard retrieved")


@router.get("/warehouses/{warehouse_id}/staff")
def list_staff(warehouse_id: str, request: Request, user: User = Depends(LOCATIONS)):
    query_dto(request, user)
    data = service.list_staff(_engine(request), user, parse_uuid_pipe(warehouse_id))
    return ok(data, "Godown staff retrieved")


@router.get("/warehouses/{warehouse_id}/batches/{batch_id}/history")
def batch_history(warehouse_id: str, batch_id: str, request: Request,
                  user: User = Depends(STOCK)):
    parse_uuid_pipe(warehouse_id)
    parse_uuid_pipe(batch_id)
    query = query_dto(request, user, HISTORY, number="page limit")
    data = service.batch_history(_engine(request), user, warehouse_id, batch_id, query)
    return ok(data, "Batch history retrieved")


@router.put("/warehouses/{warehouse_id}/staff")
async def set_staff(warehouse_id: str, request: Request, user: User = Depends(LOCATIONS)):
    body = await read_body(request, STAFF)
    parse_uuid_pipe(warehouse_id)
    data = await run_in_threadpool(service.set_staff, _engine(request), request, user,
                                   warehouse_id, body["userIds"])
    return ok(data, "Godown staff updated")
