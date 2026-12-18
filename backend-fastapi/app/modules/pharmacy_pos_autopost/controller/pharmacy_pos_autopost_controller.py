"""TenantPharmacyAutoPostingController."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_http import ok, query_dto, read_body
from app.modules.pharmacy_pos_autopost.service import pharmacy_pos_autopost_service as service
from app.modules.pharmacy_pos_autopost.dto.pharmacy_pos_autopost_dto import PERIOD, RUN

READ = require_permission("tenant:pharmacy.accounting:read")
PAYMENT = require_permission("tenant:pharmacy.billing:payment")

router = APIRouter(prefix="/api/v1/pharmacy/accounting/auto-posting",
                   tags=["tenant-pharmacy-accounting"])


@router.get("/status")
def status(request: Request, user: User = Depends(READ)):
    query = query_dto(request, user, PERIOD)
    return ok(service.status(request.app.state.engine, user, query),
              "Auto-posting status retrieved")


@router.post("/run")
async def run(request: Request, user: User = Depends(PAYMENT)):
    body = await read_body(request, RUN)
    data = await run_in_threadpool(service.run, request.app.state.engine, user, body)
    return ok(data, "Auto-posting preview ready" if data["dryRun"] else "Missing vouchers posted")
