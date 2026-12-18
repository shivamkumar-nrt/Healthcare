"""Blood-bank inventory controller. Routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.core.nest_rules import parse_uuid_pipe
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_inventory.service import blood_bank_inventory_service as service
from app.modules.blood_bank_inventory.dto.blood_bank_inventory_dto import (QUARANTINE, QUERY, QUERY_CHANGES, SUMMARY_QUERY,
                                                  location_fields)

READ = http.guard("tenant:blood_bank.inventory:read")
STATUS = http.guard("tenant:blood_bank.inventory:status")

router = APIRouter(prefix="/api/v1/blood-bank/inventory", tags=["tenant-blood-bank-inventory"])


@router.get("")
def list_inventory(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, QUERY, QUERY_CHANGES)
    return paginated(*service.list_inventory(request, user.tenant_id, query),
                     "Inventory retrieved")


@router.get("/summary")
def summary(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, SUMMARY_QUERY)
    data = service.summary(request.app.state.engine, user.tenant_id, query)
    return success(data, "Inventory summary retrieved")


@router.get("/{component_id}")
def get_item(component_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id,
                       parse_uuid_pipe(component_id))
    return success(data, "Inventory item retrieved")


@router.post("/{component_id}/quarantine", status_code=201)
async def quarantine(component_id: str, request: Request, user: User = Depends(STATUS)):
    body = http.check(await read_json(request), QUARANTINE, {"reason": http.trim})
    parse_uuid_pipe(component_id)  # NestJS reports the body's faults first
    data = await run_in_threadpool(service.quarantine, request.app.state.engine,
                                   context(request, user), component_id, body["reason"])
    return success(data, "Component quarantined")


@router.post("/{component_id}/release-quarantine", status_code=201)
def release_quarantine(component_id: str, request: Request, user: User = Depends(STATUS)):
    data = service.release_quarantine(request.app.state.engine, context(request, user),
                                      parse_uuid_pipe(component_id))
    return success(data, "Component released from quarantine")


@router.patch("/{component_id}/location")
async def update_location(component_id: str, request: Request, user: User = Depends(STATUS)):
    body = await read_json(request)
    # @ValidateIf(value !== null): an explicit null clears, an absent key is refused.
    cleared = isinstance(body, dict) and "storageLocationId" in body \
        and body["storageLocationId"] is None
    body = http.check(body, location_fields(cleared))
    parse_uuid_pipe(component_id)
    data = await run_in_threadpool(service.update_location, request.app.state.engine,
                                   context(request, user), component_id,
                                   body["storageLocationId"])
    return success(data, "Storage location updated")
