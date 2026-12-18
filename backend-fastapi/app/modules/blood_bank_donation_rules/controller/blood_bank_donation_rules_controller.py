"""Donation rules controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_donation_rules.service import blood_bank_donation_rules_service as service
from app.modules.blood_bank_donation_rules.dto.blood_bank_donation_rules_dto import CHANGES, CREATE_FIELDS, FIELDS, STATUS

READ = http.guard("tenant:blood_bank.settings:read")
UPDATE = http.guard("tenant:blood_bank.settings:update")

router = APIRouter(prefix="/api/v1/blood-bank/donation-rules",
                   tags=["tenant-blood-bank-configuration"])


@router.get("")
def list_rules(request: Request, user: User = Depends(READ)):
    return paginated(*service.list_rules(request, user.tenant_id),
                     "Donation rules retrieved successfully")


@router.get("/{rule_id}")
def get_rule(rule_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(rule_id))
    return success(data, "Donation rule retrieved successfully")


@router.post("", status_code=201)
async def create_rule(request: Request, user: User = Depends(UPDATE)):
    dto = http.check(await read_json(request), CREATE_FIELDS, CHANGES)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Donation rule created successfully")


@router.patch("/{rule_id}")
async def update_rule(rule_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(rule_id)
    dto = http.check(await read_json(request), FIELDS, CHANGES, partial=True)
    data = await run_in_threadpool(service.update, request.app.state.engine,
                                   context(request, user), rule_id, dto)
    return success(data, "Donation rule updated successfully")


@router.patch("/{rule_id}/status")
async def set_rule_status(rule_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(rule_id)
    dto = http.check(await read_json(request), STATUS)
    data = await run_in_threadpool(service.set_active, request.app.state.engine,
                                   context(request, user), rule_id, dto["isActive"])
    return success(data, "Donation rule status updated successfully")
