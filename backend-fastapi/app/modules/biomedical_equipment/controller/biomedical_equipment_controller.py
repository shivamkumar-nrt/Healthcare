"""Biomedical equipment controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import biomedical as bme
from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.ipd_second import uuid_pipe
from app.common.interceptors.response import success
from app.core.tenant_context import with_tenant
from app.common.pipes.validation import read_json
from app.modules.biomedical_equipment.service import biomedical_equipment_service as service
from app.modules.biomedical_equipment.dto.biomedical_equipment_dto import (
    CONTRACT_CHANGES, CONTRACT_QUERY, CONTRACT_QUERY_CHANGES, CREATE_CONTRACT, EQUIPMENT,
    EQUIPMENT_CHANGES, IMPORT, LIST_CHANGES, LIST_QUERY, LOCATION_QUERY, REASON, REASON_CHANGES,
    STATUS_BODY, UPDATE_CONTRACT)

PICKERS = with_tenant(require_permission(*bme.VIEW_PERMISSIONS, bme.TICKET_CREATE))
VIEWERS = with_tenant(require_permission(*bme.VIEW_PERMISSIONS))
MANAGE = with_tenant(require_permission(bme.EQUIPMENT_MANAGE))
STATUS = with_tenant(require_permission(bme.EQUIPMENT_MANAGE, bme.MAINTENANCE_MANAGE))
MAINTAIN = with_tenant(require_permission(bme.MAINTENANCE_MANAGE))

router = APIRouter(prefix="/api/v1/biomedical", tags=["biomedical"])


async def _body(request: Request, fields: dict, changes: dict, *ids: str) -> dict:
    """The body is validated first, then the id in the path."""
    dto = check(bme.prepare(await read_json(request), changes), fields)
    uuid_pipe(*ids)
    return dto


def _query(request: Request, fields: dict, changes: dict) -> dict:
    return check(bme.prepare(bme.query_dict(request), changes), fields)


@router.get("/locations")
def locations(request: Request, user: User = Depends(PICKERS)):
    query = _query(request, LOCATION_QUERY, {})
    return success(service.locations(request, user, query["branchId"]), "Locations retrieved")


@router.get("/equipment")
def equipment_list(request: Request, user: User = Depends(PICKERS)):
    query = _query(request, LIST_QUERY, LIST_CHANGES)
    return success(service.list_equipment(request, user, query), "Equipment retrieved")


@router.get("/equipment/import/procedures")
def importable(request: Request, user: User = Depends(MANAGE)):
    return success(service.importable(request, user), "Assets retrieved")


@router.post("/equipment/import/procedures", status_code=201)
async def import_assets(request: Request, user: User = Depends(MANAGE)):
    dto = await _body(request, IMPORT, {})
    return success(await run_in_threadpool(service.import_assets, request, user, dto),
                   "Equipment imported")


@router.get("/equipment/{equipment_id}")
def equipment_get(equipment_id: str, request: Request, user: User = Depends(PICKERS)):
    uuid_pipe(equipment_id)
    return success(service.get_equipment(request, user, equipment_id), "Equipment retrieved")


@router.post("/equipment", status_code=201)
async def equipment_create(request: Request, user: User = Depends(MANAGE)):
    dto = await _body(request, EQUIPMENT, EQUIPMENT_CHANGES)
    return success(await run_in_threadpool(service.create_equipment, request, user, dto),
                   "Equipment added")


@router.put("/equipment/{equipment_id}")
async def equipment_update(equipment_id: str, request: Request, user: User = Depends(MANAGE)):
    dto = await _body(request, EQUIPMENT, EQUIPMENT_CHANGES, equipment_id)
    return success(await run_in_threadpool(
        service.update_equipment, request, user, equipment_id, dto), "Equipment saved")


@router.post("/equipment/{equipment_id}/status", status_code=201)
async def equipment_status(equipment_id: str, request: Request, user: User = Depends(STATUS)):
    dto = await _body(request, STATUS_BODY, {}, equipment_id)
    return success(await run_in_threadpool(
        service.set_status, request, user, equipment_id, dto["status"]), "Status changed")


@router.post("/equipment/{equipment_id}/condemn", status_code=201)
async def equipment_condemn(equipment_id: str, request: Request, user: User = Depends(MANAGE)):
    dto = await _body(request, REASON, REASON_CHANGES, equipment_id)
    return success(await run_in_threadpool(
        service.condemn, request, user, equipment_id, dto["reason"]), "Equipment condemned")


@router.delete("/equipment/{equipment_id}")
async def equipment_delete(equipment_id: str, request: Request, user: User = Depends(MANAGE)):
    uuid_pipe(equipment_id)
    await run_in_threadpool(service.remove, request, user, equipment_id)
    return success(None, "Equipment deleted")


@router.get("/contracts")
def contracts(request: Request, user: User = Depends(VIEWERS)):
    query = _query(request, CONTRACT_QUERY, CONTRACT_QUERY_CHANGES)
    return success(service.list_contracts(request, user, query), "Contracts retrieved")


@router.post("/contracts", status_code=201)
async def contract_add(request: Request, user: User = Depends(MAINTAIN)):
    dto = await _body(request, CREATE_CONTRACT, CONTRACT_CHANGES)
    return success(await run_in_threadpool(service.create_contract, request, user, dto),
                   "Contract added")


@router.put("/contracts/{contract_id}")
async def contract_update(contract_id: str, request: Request, user: User = Depends(MAINTAIN)):
    dto = await _body(request, UPDATE_CONTRACT, CONTRACT_CHANGES, contract_id)
    return success(await run_in_threadpool(
        service.update_contract, request, user, contract_id, dto), "Contract updated")


@router.post("/contracts/{contract_id}/cancel", status_code=201)
async def contract_cancel(contract_id: str, request: Request, user: User = Depends(MAINTAIN)):
    dto = await _body(request, REASON, REASON_CHANGES, contract_id)
    return success(await run_in_threadpool(
        service.cancel_contract, request, user, contract_id, dto["reason"]),
        "Contract cancelled")
