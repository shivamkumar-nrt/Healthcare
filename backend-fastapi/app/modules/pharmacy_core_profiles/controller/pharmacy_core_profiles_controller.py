"""TenantPharmacyController: customers, doctor and supplier profiles."""

from fastapi import APIRouter, Depends, Request

from app.core import dto
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import param_id, pipe_uuid
from app.core.pharmacy_http import ok, query_dto
from app.common.interceptors.response import paginated
from app.modules.pharmacy_core_profiles.service import pharmacy_core_profiles_service as service
from app.modules.pharmacy_core_profiles.dto.pharmacy_core_profiles_dto import CUSTOMERS, EXPOSURE_QUERY, HISTORY_QUERY

SALES = require_permission("tenant:pharmacy.dispensing:issue",
                           "tenant:nav.pharmacy.sales-records:read")
PURCHASE = require_permission("tenant:pharmacy.inventory:purchase")
EXPOSURE = require_permission("tenant:pharmacy.inventory:stock",
                              "tenant:pharmacy.inventory:purchase")
HISTORY = require_permission("tenant:pharmacy.inventory:purchase",
                             "tenant:pharmacy.accounting:read")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


def _db(request: Request):
    return request.app.state.engine.connect()


@router.get("/customers")
def customers(request: Request, user: User = Depends(SALES)):
    raw = request.query_params.get("hasDues")
    casts = {"number": "page limit visitedWithinDays"}
    query = query_dto(request, user, {k: v for k, v in CUSTOMERS.items() if k != "hasDues"}
                      | ({"hasDues": dto.Field((lambda v: True, ""), optional=True)}), **casts)
    # @Transform: anything but "true" is false, so it never fails.
    query = {**query, "hasDues": raw == "true"}
    with _db(request) as conn:
        data, meta, links = service.customers(conn, request, user, query)
    return paginated(data, meta, links, "Customers retrieved successfully")


@router.get("/doctors/{doctor_id}/profile")
def doctor_profile(doctor_id: str, request: Request, user: User = Depends(SALES)):
    query_dto(request, user)
    pipe_uuid(doctor_id)
    with _db(request) as conn:
        data = service.doctor_profile(conn, user.tenant_id, doctor_id)
    return ok(data, "Doctor profile retrieved successfully")


@router.get("/suppliers/{supplier_id}/profile")
def supplier_profile(supplier_id: str, request: Request, user: User = Depends(PURCHASE)):
    query_dto(request, user)
    pipe_uuid(supplier_id)
    with _db(request) as conn:
        data = service.supplier_profile(conn, user.tenant_id, supplier_id)
    return ok(data, "Supplier profile retrieved successfully")


@router.get("/suppliers/{supplier_id}/credit-exposure")
def credit_exposure(supplier_id: str, request: Request, user: User = Depends(EXPOSURE)):
    # The query's faults are reported before the @Param() DTO's.
    query = query_dto(request, user, EXPOSURE_QUERY, number="amount")
    param_id(supplier_id)
    with _db(request) as conn:
        data = service.credit_exposure(conn, user.tenant_id, supplier_id,
                                       query.get("amount") or 0)
    return ok(data, "Supplier credit exposure retrieved successfully")


@router.get("/suppliers/{supplier_id}/purchase-history")
def purchase_history(supplier_id: str, request: Request, user: User = Depends(HISTORY)):
    query = query_dto(request, user, HISTORY_QUERY)
    param_id(supplier_id)
    with _db(request) as conn:
        data = service.purchase_history(conn, user.tenant_id, supplier_id, query)
    return ok(data, "Supplier purchase history retrieved successfully")
