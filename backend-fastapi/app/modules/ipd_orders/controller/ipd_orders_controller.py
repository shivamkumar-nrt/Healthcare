"""IPD orders controller (ipd-orders.controller.ts): HTTP routes only."""

import logging

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import Field, check
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_beds.service.ipd_beds_common_service import VIEW, body_dto, to_number, uuid_param
from app.modules.ipd_orders.service import ipd_orders_service as service
from app.modules.ipd_orders.dto.ipd_orders_dto import (
    CHECK_FIELDS, INSTRUCTION_FIELDS, LAB_FIELDS, MEDICATION_FIELDS, REASON_FIELDS)

logger = logging.getLogger("klinivate")

PLACE = require_permission("tenant:ipd.orders:place")
ADMINISTER = require_permission("tenant:ipd.nursing:administer")
READ = require_permission(*VIEW)

router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


def _search_term(request: Request) -> str:
    # The pipe turns a repeated key's array into one string.
    return ",".join(request.query_params.getlist("q"))[:100]


@router.get("/medicines/search")
def search_medicines(request: Request, user: User = Depends(PLACE)):
    data = service.search_medicines(request, user, _search_term(request))
    return success(data, "Medicines retrieved successfully")


@router.post("/admissions/{admission_id}/orders/check", status_code=201)
async def check_order(admission_id: str, request: Request, user: User = Depends(PLACE)):
    dto = await body_dto(request, CHECK_FIELDS)
    data = await run_in_threadpool(
        service.check_safety, request, user, uuid_param(admission_id), dto["medicineId"])
    return success(data, "Safety check completed")


@router.get("/admissions/{admission_id}/orders")
def list_orders(admission_id: str, request: Request, user: User = Depends(READ)):
    data = service.list_orders(request, user, uuid_param(admission_id))
    return success(data, "Orders retrieved successfully")


@router.post("/admissions/{admission_id}/orders/medication", status_code=201)
async def place_medication(admission_id: str, request: Request, user: User = Depends(PLACE)):
    body = await read_json(request)
    body = dict(body) if isinstance(body, dict) else {}
    for key in ("doseAmount", "durationDays"):
        if key in body:
            body[key] = to_number(body[key])
    fields = MEDICATION_FIELDS
    if body.get("frequency") != "PRN":  # @ValidateIf: any value passes when it is not PRN
        fields = {**fields, "prnIndication": Field(optional=True)}
    dto = check(body, fields)
    data = await run_in_threadpool(
        service.place_medication, request, user, uuid_param(admission_id), dto)
    return success(data, "Order placed successfully")


@router.post("/admissions/{admission_id}/orders/instruction", status_code=201)
async def place_instruction(admission_id: str, request: Request, user: User = Depends(PLACE)):
    dto = await body_dto(request, INSTRUCTION_FIELDS)
    data = await run_in_threadpool(
        service.place_instruction, request, user, uuid_param(admission_id), dto)
    return success(data, "Order placed successfully")


@router.post("/admissions/{admission_id}/orders/lab", status_code=201)
async def place_lab(admission_id: str, request: Request, user: User = Depends(PLACE)):
    dto = await body_dto(request, LAB_FIELDS)
    data = await run_in_threadpool(
        service.place_lab, request, user, uuid_param(admission_id), dto)
    return success(data, "Order placed successfully")


@router.get("/lab/tests")
def search_tests(request: Request, user: User = Depends(PLACE)):
    data = service.search_tests(request, user, _search_term(request))
    return success(data, "Tests retrieved successfully")


@router.post("/orders/{order_id}/hold", status_code=201)
async def hold(order_id: str, request: Request, user: User = Depends(PLACE)):
    dto = await body_dto(request, REASON_FIELDS)
    data = await run_in_threadpool(
        service.change_status, request, user, uuid_param(order_id), "Held",
        dto["reason"].strip())
    return success(data, "Order held")


@router.post("/orders/{order_id}/resume", status_code=201)
def resume(order_id: str, request: Request, user: User = Depends(PLACE)):
    data = service.change_status(request, user, uuid_param(order_id), "Active", None)
    return success(data, "Order resumed")


@router.post("/orders/{order_id}/stop", status_code=201)
async def stop(order_id: str, request: Request, user: User = Depends(PLACE)):
    dto = await body_dto(request, REASON_FIELDS)
    data = await run_in_threadpool(
        service.change_status, request, user, uuid_param(order_id), "Stopped",
        dto["reason"].strip())
    return success(data, "Order stopped")


@router.post("/orders/{order_id}/prn-doses", status_code=201)
async def prn_dose(order_id: str, request: Request, user: User = Depends(ADMINISTER)):
    dto = await body_dto(request, REASON_FIELDS)
    data = await run_in_threadpool(
        service.record_prn_dose, request, user, uuid_param(order_id), dto)
    return success(data, "Dose recorded")
