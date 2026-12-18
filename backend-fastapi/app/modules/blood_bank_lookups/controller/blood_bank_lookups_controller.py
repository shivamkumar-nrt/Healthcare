"""A lookup is open to any role that works with the thing being looked up."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.common.interceptors.response import success
from app.modules.blood_bank_lookups.service import blood_bank_lookups_service as service
from app.modules.blood_bank_lookups.dto.blood_bank_lookups_dto import (
    MASTERS_QUERY, SEARCH, SEARCH_CHANGES, STORAGE_QUERY)


def _any(*keys: str):
    """`feature:action` pairs of the blood bank."""
    return http.guard(*(f"tenant:blood_bank.{key}" for key in keys))


BANKS = _any(*(f"{f}:read" for f in (
    "facility", "donor", "screening", "eligibility", "collection", "testing", "inventory",
    "request", "transfer", "expiry", "disposal", "wastage", "report", "dashboard")))
MASTERS = _any(*(f"{f}:read" for f in (
    "settings", "donor", "screening", "eligibility", "collection", "testing", "component",
    "inventory", "request", "return", "transfusion", "reaction", "transfer", "disposal",
    "wastage", "report")))
DONORS = _any("donor:read", "screening:create", "eligibility:create", "collection:create")
STORAGE = _any("storage:read", "inventory:status", "component:create", "transfer:receive")
STAFF = _any("collection:create", "collection:read", "testing:read", "issue:create",
             "issue:read", "request:create", "transfer:create")
WORKFLOW = _any(*(f"{f}:read" for f in (
    "settings", "eligibility", "collection", "testing", "inventory", "request", "dashboard")))

router = APIRouter(prefix="/api/v1/blood-bank/lookups", tags=["tenant-blood-bank-lookups"])


@router.get("/banks")
def banks(request: Request, user: User = Depends(BANKS)):
    return success(service.banks(request.app.state.engine, user.tenant_id),
                   "Blood banks retrieved successfully")


@router.get("/masters")
def masters(request: Request, user: User = Depends(MASTERS)):
    query = http.check_query(request, MASTERS_QUERY)
    return success(service.masters(request.app.state.engine, user.tenant_id, query["type"]),
                   "Master values retrieved successfully")


@router.get("/donors")
def donors(request: Request, user: User = Depends(DONORS)):
    query = http.check_query(request, SEARCH, SEARCH_CHANGES)
    return success(service.donors(request.app.state.engine, user.tenant_id, query.get("search")),
                   "Donors retrieved successfully")


@router.get("/storage-locations")
def storage_locations(request: Request, user: User = Depends(STORAGE)):
    query = http.check_query(request, STORAGE_QUERY)
    data = service.storage_locations(request.app.state.engine, user.tenant_id,
                                     query["bloodBankId"])
    return success(data, "Storage locations retrieved successfully")


@router.get("/staff")
def staff(request: Request, user: User = Depends(STAFF)):
    query = http.check_query(request, SEARCH, SEARCH_CHANGES)
    return success(service.staff(request.app.state.engine, user.tenant_id, query.get("search")),
                   "Staff retrieved successfully")


@router.get("/workflow-settings")
def workflow_settings(request: Request, user: User = Depends(WORKFLOW)):
    return success(service.workflow_settings(request.app.state.engine, user.tenant_id),
                   "Workflow settings retrieved successfully")
