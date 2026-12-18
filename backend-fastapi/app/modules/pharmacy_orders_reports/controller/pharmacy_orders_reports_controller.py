"""TenantPharmacyController: day-end, customer credit and ops KPI reports."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.pharmacy_common import with_costs
from app.core.pharmacy_core2 import PREFIX, allow, read
from app.core.pharmacy_http import ok, query_dto
from app.modules.pharmacy_orders_reports.service import pharmacy_orders_reports_service as service
from app.modules.pharmacy_orders_reports.dto.pharmacy_orders_reports_dto import CREDIT, DAY_END, KPIS

router = APIRouter(prefix=PREFIX, tags=["pharmacy"])
BILLING = allow("billing:payment", "accounting:read")


@router.get("/reports/day-end")
def day_end(request: Request, user: User = Depends(BILLING)):
    query = query_dto(request, user, DAY_END)
    return ok(read(request, lambda c: service.day_end(c, user.tenant_id, query)),
              "Day-end position built successfully")


@router.get("/reports/patient-credit")
def patient_credit(request: Request, user: User = Depends(BILLING)):
    query = query_dto(request, user, CREDIT, number="minOutstanding")
    return ok(read(request, lambda c: service.patient_credit(c, user.tenant_id, query)),
              "Customer credit ledger built successfully")


@router.get("/reports/ops-kpi")
def ops_kpi(request: Request,
            user: User = Depends(allow("accounting:read", "dispensing:issue"))):
    query = query_dto(request, user, KPIS)
    return ok(read(request, lambda c: with_costs(
        c, user, service.ops_kpis(c, user.tenant_id, query))), "Ops KPIs built successfully")
