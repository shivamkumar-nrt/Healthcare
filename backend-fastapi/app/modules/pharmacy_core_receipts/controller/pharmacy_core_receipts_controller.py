"""Goods-receipts controller: HTTP routes only (the reads)."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import param_id
from app.core.pharmacy_http import ok, query_dto
from app.modules.pharmacy_core_receipts.service import pharmacy_core_receipts_service as service
from app.modules.pharmacy_core_receipts.dto.pharmacy_core_receipts_dto import LIST, NEXT

READ = require_permission("tenant:pharmacy.inventory:purchase", "tenant:pharmacy.inventory:stock")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


@router.get("/goods-receipts")
def list_receipts(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, LIST, number="limit")
    with request.app.state.engine.connect() as conn:
        data = service.listing(conn, user.tenant_id, query)
    return ok(data, "Goods receipts retrieved successfully")


@router.get("/goods-receipts/next-number")
def next_number(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, NEXT)
    with request.app.state.engine.connect() as conn:
        data = service.next_number(conn, request, user.tenant_id, query)
    return ok(data, "Next entry number")


@router.get("/goods-receipts/{receipt_id}")
def get_receipt(receipt_id: str, request: Request, user: User = Depends(READ)):
    query_dto(request, user)
    param_id(receipt_id)
    with request.app.state.engine.connect() as conn:
        data = service.one(conn, user.tenant_id, receipt_id)
    return ok(data, "Goods receipt retrieved successfully")
