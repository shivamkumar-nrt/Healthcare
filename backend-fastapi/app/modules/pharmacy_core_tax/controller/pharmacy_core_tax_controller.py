"""Pharmacy tax controller: hsn-codes, reports, tax-rates and gst-profile(s)."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.jsnum import to_number
from app.core.pharmacy_common import body_of, dto_query, param_id, scoped_query
from app.core.pharmacy_hsn import CATALOGUE, check_hsn
from app.common.interceptors.response import success
from app.modules.pharmacy_core_tax.service import pharmacy_core_tax_service as service
from app.modules.pharmacy_core_tax.dto.pharmacy_core_tax_dto import (
    HSN_QUERY, PROFILE_BODY, PROFILE_QUERY, RATE_CREATE, RATE_QUERY, RATE_UPDATE,
    VALUATION_QUERY)

_P = "tenant:pharmacy"
ACCOUNTS = require_permission(f"{_P}.inventory:stock", f"{_P}.accounting:read")
VALUATION = require_permission(f"{_P}.accounting:read", f"{_P}.costs:read")
RATES = require_permission(f"{_P}.inventory:stock", f"{_P}.inventory:purchase")
PROFILE = require_permission(f"{_P}.inventory:stock", "tenant:nav.pharmacy.pos-settings:read")
STOCK = require_permission(f"{_P}.inventory:stock")
router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


def _scope(request, user, takes_branch: bool = False) -> dict:
    with request.app.state.engine.connect() as conn:
        return scoped_query(conn, user, request, takes_branch=takes_branch)


def _run(request, action, message):
    with request.app.state.engine.begin() as conn:
        data = action(conn)
    return success(data, message)


@router.get("/hsn-codes")
def hsn_codes(request: Request, user: User = Depends(ACCOUNTS)):
    query = dto_query(_scope(request, user), HSN_QUERY)
    code = query.get("code")
    data = ({"check": check_hsn(code), "catalogue": []} if code
            else {"check": None, "catalogue": list(CATALOGUE)})
    return success(data, "HSN codes retrieved successfully")


@router.get("/reports/hsn-audit")
def hsn_audit(request: Request, user: User = Depends(ACCOUNTS)):
    _scope(request, user)
    return _run(request, lambda c: service.hsn_audit(c, user.tenant_id),
                "HSN audit completed successfully")


@router.get("/reports/stock-valuation")
def stock_valuation(request: Request, user: User = Depends(VALUATION)):
    query = dto_query(_scope(request, user, takes_branch=True), VALUATION_QUERY)
    return _run(request, lambda c: service.valuation(c, user.tenant_id, query),
                "Stock valuation built successfully")


@router.get("/tax-rates")
def list_rates(request: Request, user: User = Depends(RATES)):
    raw = _scope(request, user)
    if "includeInactive" in raw:
        raw["includeInactive"] = bool(raw["includeInactive"])
    query = dto_query(raw, RATE_QUERY)
    return _run(request, lambda c: service.list_rates(c, user.tenant_id, query),
                "Tax rates retrieved successfully")


@router.post("/tax-rates", status_code=201)
async def create_rate(request: Request, user: User = Depends(STOCK)):
    body = await body_of(request)

    def run():
        check(body, RATE_CREATE)
        return _run(request, lambda c: service.create_rate(c, user, body),
                    "Tax rate created successfully")
    return await run_in_threadpool(run)


@router.put("/tax-rates/{rate_id}")
async def update_rate(rate_id: str, request: Request, user: User = Depends(STOCK)):
    body = await body_of(request)

    def run():
        check(body, RATE_UPDATE)
        param_id(rate_id)
        return _run(request, lambda c: service.update_rate(c, user, rate_id, body),
                    "Tax rate updated successfully")
    return await run_in_threadpool(run)


@router.get("/gst-profile")
def get_profile(request: Request, user: User = Depends(PROFILE)):
    query = dto_query(_scope(request, user, takes_branch=True), PROFILE_QUERY)
    return _run(request,
                lambda c: service.get_profile(c, user.tenant_id, query.get("branchId")),
                "GST profile retrieved successfully")


@router.put("/gst-profile")
async def save_profile(request: Request, user: User = Depends(STOCK)):
    body = await body_of(request)
    if body.get("hsnDigits") is not None:
        body["hsnDigits"] = to_number(body["hsnDigits"])
    if body.get("deliveryChargeGstPercent") is not None:
        body["deliveryChargeGstPercent"] = to_number(body["deliveryChargeGstPercent"])

    def run():
        check(body, PROFILE_BODY)
        return _run(request, lambda c: service.save_profile(c, request, user, body),
                    "GST profile saved successfully")
    return await run_in_threadpool(run)


@router.get("/gst-profiles")
def list_profiles(request: Request, user: User = Depends(STOCK)):
    _scope(request, user)
    return _run(request, lambda c: service.list_profiles(c, user.tenant_id),
                "GST profiles retrieved successfully")
