"""Corporate sponsors controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import ipd_second as ipd
from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_corporate.service import ipd_corporate_service as service
from app.modules.ipd_corporate.dto.ipd_corporate_dto import COMPANY, LINK, LIST, RECEIVABLES, REMOVE, prepare as _prepare

READ = require_permission("tenant:ipd.billing:read")
TARIFF = require_permission("tenant:ipd.billing:tariff")
CHARGE = require_permission("tenant:ipd.billing:charge")

router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


def _query(request: Request) -> dict:
    found: dict = {}
    for key, value in request.query_params.multi_items():
        found[key] = [found[key], value] if key in found else value
    return found


@router.get("/billing/corporates")
def list_companies(request: Request, user: User = Depends(READ)):
    query = check(_query(request), LIST)
    return success(service.list_companies(request, user, query.get("all") == "true"),
                   "Companies retrieved")


@router.put("/billing/corporates")
async def upsert(request: Request, user: User = Depends(TARIFF)):
    dto = check(_prepare(await read_json(request), COMPANY), COMPANY)
    return success(await run_in_threadpool(service.upsert, request, user, dto), "Company saved")


@router.post("/billing/corporates/{company_id}/retire", status_code=201)
def retire(company_id: str, request: Request, user: User = Depends(TARIFF)):
    ipd.uuid_pipe(company_id)
    return success(service.retire(request, user, company_id), "Company retired")


@router.get("/billing/receivables/corporate")
def receivables(request: Request, user: User = Depends(READ)):
    query = check(_query(request), RECEIVABLES)
    return success(service.receivables(request, user, query), "Receivables retrieved")


@router.get("/admissions/{admission_id}/corporate")
def for_admission(admission_id: str, request: Request, user: User = Depends(READ)):
    ipd.uuid_pipe(admission_id)
    return success(service.for_admission(request, user, admission_id), "Sponsor retrieved")


async def _write(request: Request, user: User, admission_id: str, fields: dict, function):
    dto = check(_prepare(await read_json(request), fields), fields)
    ipd.uuid_pipe(admission_id)
    return await run_in_threadpool(function, request, user, admission_id, dto)


@router.post("/admissions/{admission_id}/corporate", status_code=201)
async def link(admission_id: str, request: Request, user: User = Depends(CHARGE)):
    data = await _write(request, user, admission_id, LINK, service.link)
    return success(data, "Company added")


@router.post("/admissions/{admission_id}/corporate/remove", status_code=201)
async def unlink(admission_id: str, request: Request, user: User = Depends(CHARGE)):
    data = await _write(request, user, admission_id, REMOVE, service.unlink)
    return success(data, "Company removed")
