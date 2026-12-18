"""PharmacyAutomationController: when each unattended job last ran."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.pharmacy_core2 import PREFIX, allow, read
from app.core.pharmacy_http import ok
from app.modules.pharmacy_automation.service import pharmacy_automation_service as service

VIEW = allow("dispensing:issue", "inventory:stock", "accounting:read")

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.get("/jobs/runs")
def job_runs(request: Request, user: User = Depends(VIEW)):
    return ok(read(request, lambda conn: service.job_runs(conn, user.tenant_id)),
              "Job runs retrieved successfully")
