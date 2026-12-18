"""POS register controller: HTTP routes only (the sales register, one bill and its GST invoice)."""

from fastapi import APIRouter, Depends, Request

from app.core import dto
from app.core.pharmacy_common import param_id
from app.core.pharmacy_core2 import PREFIX, read
from app.core.pharmacy_http import ok, query_dto
from app.core.pharmacy_pos_shared import assert_sale_scope
from app.core.pharmacy_scope import scoped_query
from app.core.pharmacy_values import convert
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.modules.pharmacy_pos_register.service import pharmacy_pos_register_service as service
from app.modules.pharmacy_pos_register.dto.pharmacy_pos_register_dto import DASHBOARD, SALES

_LIST_SLUGS = ("tenant:pharmacy.dispensing:issue", "tenant:nav.pharmacy.sales-records:read")
RECORDS = require_permission(*_LIST_SLUGS)
FIGURES = require_permission(*_LIST_SLUGS, "tenant:nav.pharmacy.reports:read",
                             "tenant:pharmacy.accounting:read")

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


def _sales_query(request: Request, user: User) -> dict:
    """PosSalesQueryDto: `limit` and `linkedPrescription` are @Type'd, `dueOnly` @Transform'ed."""
    with request.app.state.engine.connect() as conn:
        query = convert(scoped_query(conn, request, user, True), number="limit",
                        boolean="linkedPrescription")
    if "dueOnly" in query:
        query["dueOnly"] = query["dueOnly"] == "true"
    return dto.check(query, SALES)


@router.get("/pos/sales")
def list_sales(request: Request, user: User = Depends(RECORDS)):
    query = _sales_query(request, user)
    data = read(request, lambda c: service.list_sales(c, user, query))
    return ok(data, "POS sales retrieved successfully")


@router.get("/pos/sales/dashboard")
def dashboard(request: Request, user: User = Depends(FIGURES)):
    query = query_dto(request, user, DASHBOARD)
    data = read(request, lambda c: service.dashboard(c, user, query))
    return ok(data, "POS sales dashboard retrieved successfully")


@router.get("/pos/sales/export")
def export(request: Request, user: User = Depends(RECORDS)):
    query = _sales_query(request, user)
    data = read(request, lambda c: service.export(c, user, query))
    return ok(data, "POS sales exported successfully")


@router.get("/pos/sales/{sale_id}")
def get_sale(sale_id: str, request: Request, user: User = Depends(RECORDS)):
    query_dto(request, user)
    param_id(sale_id)
    data = read(request, lambda c: (assert_sale_scope(c, user, sale_id),
                                    service.get_sale(c, user, sale_id))[1])
    return ok(data, "POS sale retrieved successfully")


@router.get("/pos/sales/{sale_id}/invoice")
def get_invoice(sale_id: str, request: Request, user: User = Depends(RECORDS)):
    query_dto(request, user)
    param_id(sale_id)
    data = read(request, lambda c: (assert_sale_scope(c, user, sale_id),
                                    service.invoice(c, user, sale_id))[1])
    return ok(data, "Invoice retrieved successfully")
