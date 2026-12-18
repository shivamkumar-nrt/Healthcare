"""Batch-corrections controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import body_of, dto_query, param_id, scoped_query
from app.common.interceptors.response import success
from app.modules.pharmacy_core_corrections.service import pharmacy_core_corrections_service as service
from app.modules.pharmacy_core_corrections.dto.pharmacy_core_corrections_dto import DECIDE, QUERY, REQUEST

EXPIRY = require_permission("tenant:pharmacy.inventory:expiry")
READ = require_permission("tenant:pharmacy.inventory:stock", "tenant:pharmacy.batches:update")
CHANGE = require_permission("tenant:pharmacy.batches:update")


router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


def _scope(request, user) -> dict:
    with request.app.state.engine.connect() as conn:
        return scoped_query(conn, user, request)


def _run(request, action, message):
    """`message` may depend on the result."""
    with request.app.state.engine.begin() as conn:
        data = action(conn)
    return success(data, message(data) if callable(message) else message)


@router.post("/expiry/quarantine-run", status_code=201)
def quarantine_run(request: Request, user: User = Depends(EXPIRY)):
    return _run(request, lambda c: service.quarantine_run(c, request, user),
                "Expired batches quarantined")


@router.get("/batch-corrections")
def list_corrections(request: Request, user: User = Depends(READ)):
    query = dto_query(_scope(request, user), QUERY)
    return _run(request, lambda c: service.list_corrections(c, user.tenant_id, query),
                "Batch corrections retrieved")


@router.get("/batch-corrections/approval-rule")
def approval_rule(request: Request, user: User = Depends(CHANGE)):
    _scope(request, user)
    return _run(request, lambda c: service.approval_rule(c, request, user),
                "Batch correction rule retrieved")


@router.post("/batch-corrections", status_code=201)
async def request_correction(request: Request, user: User = Depends(CHANGE)):
    body = await body_of(request)

    def run():
        check(body, REQUEST)
        return _run(request, lambda c: service.request_correction(c, request, user, body),
                    lambda d: "Batch corrected" if d["status"] == "Approved"
                    else "Batch correction sent for approval")
    return await run_in_threadpool(run)


@router.post("/batch-corrections/{correction_id}/decide", status_code=201)
async def decide(correction_id: str, request: Request, user: User = Depends(CHANGE)):
    body = await body_of(request)

    def run():
        check(body, DECIDE)
        param_id(correction_id)
        return _run(request,
                    lambda c: service.decide(c, request, user, correction_id, body),
                    "Batch correction decision recorded")
    return await run_in_threadpool(run)
