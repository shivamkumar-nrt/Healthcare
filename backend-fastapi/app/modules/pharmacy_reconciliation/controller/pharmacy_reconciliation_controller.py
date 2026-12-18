"""TenantPharmacyReconciliationController: the payments register and the purchase match."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_core2 import PREFIX, read
from app.core.pharmacy_http import ok, query_dto
from app.modules.pharmacy_reconciliation.service import pharmacy_reconciliation_service as service
from app.modules.pharmacy_reconciliation.dto.pharmacy_reconciliation_dto import FILTER, LIST_QUERY, NUMBERS, PURCHASE_QUERY

PAYMENT_VIEW = require_permission("tenant:pharmacy.billing:payment",
                                  "tenant:pharmacy.accounting:read")
PURCHASE_VIEW = require_permission("tenant:pharmacy.inventory:purchase",
                                   "tenant:pharmacy.accounting:read")
router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy-reconciliation"])


@router.get("/pos/payments")
def list_payments(request: Request, user: User = Depends(PAYMENT_VIEW)):
    query = query_dto(request, user, LIST_QUERY, number=NUMBERS)
    return ok(read(request, lambda c: service.list_payments(c, user.tenant_id, query)),
              "Payments retrieved successfully")


@router.get("/pos/payments/summary")
def summarise_payments(request: Request, user: User = Depends(PAYMENT_VIEW)):
    query = query_dto(request, user, FILTER, number=NUMBERS)
    return ok(read(request, lambda c: service.summarise_payments(c, user.tenant_id, query)),
              "Payments summary built successfully")


@router.get("/reports/purchase-checking")
def purchase_checking(request: Request, user: User = Depends(PURCHASE_VIEW)):
    query = query_dto(request, user, PURCHASE_QUERY, number=NUMBERS)
    return ok(read(request, lambda c: service.purchase_checking(c, user.tenant_id, query)),
              "Purchase checking built successfully")
