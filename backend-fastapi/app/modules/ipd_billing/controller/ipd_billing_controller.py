"""IPD billing controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import ipd_second as ipd
from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.jsnum import to_number
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_billing.service import ipd_billing_service as service
from app.modules.ipd_billing.dto.ipd_billing_dto import (
    CHARGE_FIELDS, DISCOUNTED, ENTRY, ISSUE, PAY, REFUND, REVERSE, UPSERT)
from app.modules.ipd_billing.entity.ipd_billing_entity import NUMERIC

READ, CHARGE, DEPOSIT, BILL, DISCOUNT, TARIFF = (
    require_permission(f"tenant:ipd.billing:{a}")
    for a in ("read", "charge", "deposit", "bill", "discount", "tariff"))

router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


async def _body(request: Request, fields: dict) -> dict:
    body = await read_json(request)
    if isinstance(body, dict):
        body = body | {k: to_number(body[k]) for k in NUMERIC if k in body and k in fields}
    return check(body, fields)


async def _write(request: Request, fields: dict, identifier: str, function, *args):
    """Body faults are reported before a bad id, as NestJS does."""
    dto = await _body(request, fields)
    ipd.uuid_pipe(identifier)
    return await run_in_threadpool(function, request, *args, dto)


@router.get("/admissions/{admission_id}/billing")
def summary(admission_id: str, request: Request, user: User = Depends(READ)):
    ipd.uuid_pipe(admission_id)
    return success(service.summary(request, user, admission_id), "Billing retrieved")


@router.post("/admissions/{admission_id}/charges", status_code=201)
async def add_charge(admission_id: str, request: Request, user: User = Depends(CHARGE)):
    data = await _write(request, CHARGE_FIELDS, admission_id, service.add_charge, user,
                        admission_id)
    return success(data, "Charge added")


@router.post("/charges/{charge_id}/reverse", status_code=201)
async def reverse(charge_id: str, request: Request, user: User = Depends(CHARGE)):
    data = await _write(
        request, REVERSE, charge_id,
        lambda req, dto: service.reverse_charge(req, user, charge_id, dto["reason"]))
    return success(data, "Charge reversed")


@router.post("/admissions/{admission_id}/deposits", status_code=201)
async def deposit(admission_id: str, request: Request, user: User = Depends(DEPOSIT)):
    data = await _write(request, ENTRY, admission_id, service.write_deposit, user, admission_id,
                        "Deposit")
    return success(data, "Deposit recorded")


@router.post("/admissions/{admission_id}/deposits/refund", status_code=201)
async def refund(admission_id: str, request: Request, user: User = Depends(DEPOSIT)):
    data = await _write(request, REFUND, admission_id, service.write_deposit, user, admission_id,
                        "Refund")
    return success(data, "Refund recorded")


@router.post("/admissions/{admission_id}/bills", status_code=201)
async def issue(admission_id: str, request: Request, user: User = Depends(BILL)):
    data = await _write(
        request, ISSUE, admission_id,
        lambda req, dto: service.issue_bill(req, user, admission_id, dto["billType"], None))
    return success(data, "Bill issued")


@router.post("/admissions/{admission_id}/bills/discounted", status_code=201)
async def issue_discounted(admission_id: str, request: Request,
                           user: User = Depends(DISCOUNT)):
    data = await _write(
        request, DISCOUNTED, admission_id,
        lambda req, dto: service.issue_bill(
            req, user, admission_id, dto["billType"],
            {"amount": dto["discountAmount"], "reason": dto["discountReason"]}))
    return success(data, "Bill issued")


@router.get("/bills/{bill_id}")
def get_bill(bill_id: str, request: Request, user: User = Depends(READ)):
    ipd.uuid_pipe(bill_id)
    return success(service.get_bill(request, user, bill_id), "Bill retrieved")


@router.post("/bills/{bill_id}/cancel", status_code=201)
async def cancel(bill_id: str, request: Request, user: User = Depends(BILL)):
    data = await _write(
        request, REVERSE, bill_id,
        lambda req, dto: service.cancel_bill(req, user, bill_id, dto["reason"]))
    return success(data, "Bill cancelled")


@router.post("/bills/{bill_id}/payments", status_code=201)
async def pay(bill_id: str, request: Request, user: User = Depends(DEPOSIT)):
    data = await _write(request, PAY, bill_id, service.pay_bill, user, bill_id)
    return success(data, "Payment recorded")


@router.get("/billing/tariffs")
def tariffs(request: Request, user: User = Depends(READ)):
    return success(service.list_tariffs(request, user), "Tariffs retrieved")


@router.put("/billing/tariffs")
async def set_tariff(request: Request, user: User = Depends(TARIFF)):
    dto = await _body(request, UPSERT)
    data = await run_in_threadpool(service.upsert_tariff, request, user, dto)
    return success(data, "Tariff saved")


@router.delete("/billing/tariffs/{tariff_id}")
def remove_tariff(tariff_id: str, request: Request, user: User = Depends(TARIFF)):
    ipd.uuid_pipe(tariff_id)
    service.remove_tariff(request, user, tariff_id)
    return success(None, "Tariff removed")
