"""Blood bank expiry controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.modules.blood_bank_expiry.service import blood_bank_expiry_service as service
from app.modules.blood_bank_expiry.dto.blood_bank_expiry_dto import CHANGES, COMPONENT_QUERY, EVENT_QUERY

READ = http.guard("tenant:blood_bank.expiry:read")
UPDATE = http.guard("tenant:blood_bank.expiry:update")

router = APIRouter(prefix="/api/v1/blood-bank/expiry", tags=["tenant-blood-bank-expiry"])


@router.get("/near")
def near(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, COMPONENT_QUERY, CHANGES)
    return paginated(*service.list_near(request, user.tenant_id, query),
                     "Near-expiry components retrieved successfully")


@router.get("/expired")
def expired(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, COMPONENT_QUERY, CHANGES)
    return paginated(*service.list_expired(request, user.tenant_id, query),
                     "Expired components retrieved successfully")


@router.get("/events")
def events(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, EVENT_QUERY, CHANGES)
    return paginated(*service.list_events(request, user.tenant_id, query),
                     "Expiry events retrieved successfully")


@router.get("/disposal-queue")
def disposal_queue(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, COMPONENT_QUERY, CHANGES)
    return paginated(*service.list_disposal_queue(request, user.tenant_id, query),
                     "Disposal queue retrieved successfully")


@router.post("/run", status_code=201)
def run(request: Request, user: User = Depends(UPDATE)):
    data = service.detect_for_tenant(request.app.state.engine, user.tenant_id,
                                     context(request, user))
    return success(data, "Expiry detection completed")
