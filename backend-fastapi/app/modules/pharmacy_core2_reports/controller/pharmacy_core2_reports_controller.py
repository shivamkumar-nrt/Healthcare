"""TenantPharmacyController: refund, write-off, ageing and margin reports; counselling."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.pharmacy_common import assert_record_branch, find, param_id, redact, with_costs
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_core2 import PREFIX, allow, may_costs, read, write
from app.core.pharmacy_http import ok, query_dto
from app.core.pharmacy_values import utc_today
from app.modules.pharmacy_core2_reports.service import pharmacy_core2_reports_service as service
from app.modules.pharmacy_core2_reports.dto.pharmacy_core2_reports_dto import AGEING, CLOSING, MARGIN, PERIOD, RANGE, SALES


def allow_sales(slug: str):
    """The sales-records navigation key, or the pharmacy permission."""
    return require_permission("tenant:nav.pharmacy.sales-records:read", f"tenant:pharmacy.{slug}")


router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.get("/reports/outstanding-refunds")
def outstanding_refunds(request: Request,
                        user: User = Depends(allow("billing:refund", "accounting:read"))):
    query = query_dto(request, user, RANGE)
    data = read(request, lambda c: service.outstanding_refunds(c, user.tenant_id, query))
    return ok(data, "Outstanding refunds retrieved")


@router.get("/reports/unclaimed-write-offs")
def unclaimed(request: Request,
              user: User = Depends(allow("inventory:expiry", "inventory:purchase"))):
    query = query_dto(request, user, RANGE)

    def work(conn):
        data = service.unclaimed_write_offs(conn, user.tenant_id, query)
        if may_costs(conn, user):
            return data
        note = data["note"] if not data["rows"] else (
            f"{len(data['rows'])} approved write-off(s) were never put to the supplier. Batches"
            ' only partly claimed are not listed — this is the "never asked" list.')
        return {**redact(data), "note": note}
    return ok(read(request, work), "Unclaimed write-offs retrieved")


@router.get("/reports/inventory-ageing")
def ageing(request: Request, user: User = Depends(allow("inventory:stock", "costs:read"))):
    query = query_dto(request, user, AGEING)

    def work(conn):
        data = service.inventory_ageing(conn, user.tenant_id, query.get("dateTo"),
                                        query.get("warehouseId"))
        if may_costs(conn, user):
            return data
        out = redact(data)
        out["undated"] = {**out["undated"], "note": service.undated_note(
            data["undated"]["batchCount"], None)}
        return out
    return ok(read(request, work), "Inventory ageing built successfully")


@router.get("/reports/margin")
def margin(request: Request, user: User = Depends(allow("costs:read"))):
    query = query_dto(request, user, MARGIN)
    today = utc_today()
    start = query.get("dateFrom") or f"{today[:7]}-01"
    data = read(request, lambda c: service.margin_report(
        c, user.tenant_id, start, query.get("dateTo") or today, query.get("branchId")))
    return ok(data, "Margin report built successfully")


@router.get("/pos/sales/{sale_id}/counselling")
def counselling(sale_id: str, request: Request,
                user: User = Depends(allow("dispensing:issue"))):
    query_dto(request, user)
    param_id(sale_id)

    def work(conn):
        sale = find(conn, "pharmacy_pos_sales", user.tenant_id, sale_id)
        assert_record_branch(conn, user, sale["branchId"] if sale else None)
        return service.counselling_sheet(conn, user.tenant_id, sale_id)
    return ok(read(request, work), "Counselling sheet built successfully")


@router.get("/reports/sales")
def sales(request: Request, user: User = Depends(allow_sales("inventory:stock"))):
    query = query_dto(request, user, SALES)

    def work(conn):
        data = service.sales_report(
            conn, user.tenant_id, query["dateFrom"], query["dateTo"], query.get("branchId"),
            query["groupBy"] if query.get("groupBy") is not None else "item",
            query.get("manufacturer"))
        return with_costs(conn, user, data)
    return ok(read(request, work), "Sales report generated successfully")


@router.get("/reports/rx-conversion")
def rx_conversion(request: Request, user: User = Depends(allow_sales("dispensing:issue"))):
    query = query_dto(request, user, PERIOD)
    data = read(request, lambda c: service.rx_conversion(c, user.tenant_id, query))
    return ok(data, "Prescription conversion generated successfully")


@router.get("/reports/closing-stock")
def closing_stock(request: Request, user: User = Depends(allow("inventory:stock"))):
    query = query_dto(request, user, CLOSING)

    def work(conn):
        return with_costs(conn, user, service.closing_stock(conn, user.tenant_id, query))
    return ok(write(request, work), "Closing stock generated successfully")
