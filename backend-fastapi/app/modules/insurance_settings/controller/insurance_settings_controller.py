"""Integration settings controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.insurance import validate
from app.core.nest_rules import params_dto
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.insurance_settings.service import insurance_settings_service as service
from app.modules.insurance_settings.dto.insurance_settings_dto import PMJAY_FIELDS, V4_BRANCH, VINGS_FIELDS

router = APIRouter(prefix="/api/v1/insurance", tags=["tenant-insurance-settings"])


def _guard(feature: str, action: str):
    return Depends(require_permission(f"tenant:insurance.{feature}:{action}"))


def _branch(value: str) -> str:
    params_dto(branchId=value)
    return value


@router.get("/pmjay-settings/{branch_id}")
def get_pmjay(branch_id: str, request: Request, user: User = _guard("pmjay-setting", "read")):
    data = service.get_pmjay(request.app.state.engine, user, _branch(branch_id))
    return success(data, "PM-JAY setting retrieved successfully")


@router.put("/pmjay-settings")
async def save_pmjay(request: Request, user: User = _guard("pmjay-setting", "update")):
    body = validate(await read_json(request), PMJAY_FIELDS)
    data = await run_in_threadpool(
        service.save_pmjay, request.app.state.engine, user, request, body)
    return success(data, "PM-JAY setting saved successfully")


@router.post("/pmjay-settings/{branch_id}/test-connection", status_code=201)
def test_pmjay(branch_id: str, request: Request, user: User = _guard("pmjay-setting", "update")):
    data = service.test_pmjay(request.app.state.engine, user, _branch(branch_id))
    return success(data, "PM-JAY connection test completed")


@router.get("/vings-settings/{branch_id}")
def get_vings(branch_id: str, request: Request, user: User = _guard("vings-setting", "read")):
    data = service.get_vings(request.app.state.engine, user, branch_id)
    return success(data, "VINGS setting retrieved successfully")


@router.put("/vings-settings")
async def save_vings(request: Request, user: User = _guard("vings-setting", "update")):
    body = validate(await read_json(request), VINGS_FIELDS)
    data = await run_in_threadpool(
        service.save_vings, request.app.state.engine, user, request, body)
    return success(data, "VINGS setting saved successfully")


@router.post("/vings-settings/test-connection", status_code=201)
async def test_vings(request: Request, user: User = _guard("vings-setting", "update")):
    body = validate(await read_json(request), {"branchId": V4_BRANCH})
    data = await run_in_threadpool(
        service.test_vings, request.app.state.engine, user, body["branchId"])
    return success(data, "Connection test succeeded" if data["success"]
                   else "Connection test failed")
