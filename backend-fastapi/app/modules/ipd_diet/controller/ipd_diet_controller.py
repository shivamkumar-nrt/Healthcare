"""Diet controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import ipd_second as ipd
from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.jsnum import to_number
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_diet.service import ipd_diet_service as service
from app.modules.ipd_diet.dto.ipd_diet_dto import LIST_QUERY, MEAL, ORDER_FIELDS, SLIP_QUERY, STOP, TYPE
from app.modules.ipd_diet.entity.ipd_diet_entity import LIMITS

ORDER = require_permission("tenant:ipd.diet:order")
SERVE = require_permission("tenant:ipd.diet:serve")
READERS = require_permission(
    *(f"tenant:ipd.admission:{a}" for a in ("read", "create", "update", "transfer", "discharge")),
    "tenant:ipd.diet:order", "tenant:ipd.diet:serve")


router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


def _query(request: Request) -> dict:
    found: dict = {}
    for key, value in request.query_params.multi_items():
        found[key] = [*found[key], value] if isinstance(found.get(key), list) else (
            [found[key], value] if key in found else value)
    return found


@router.get("/diet/types")
def list_types(request: Request, user: User = Depends(READERS)):
    query = check(_query(request), LIST_QUERY)
    return success(service.list_types(request, user, query.get("all") == "true"),
                   "Diets retrieved")


@router.put("/diet/types")
async def upsert_type(request: Request, user: User = Depends(ORDER)):
    dto = check(await read_json(request), TYPE)
    data = await run_in_threadpool(service.upsert_type, request, user, dto)
    return success(data, "Diet saved")


@router.post("/diet/types/{type_id}/retire", status_code=201)
def retire_type(type_id: str, request: Request, user: User = Depends(ORDER)):
    ipd.uuid_pipe(type_id)
    return success(service.retire_type(request, user, type_id), "Diet retired")


@router.get("/diet/kitchen-slip")
def kitchen_slip(request: Request, user: User = Depends(READERS)):
    query = check(_query(request), SLIP_QUERY)
    return success(service.kitchen_slip(request, user, query.get("wardId"), query.get("meal")),
                   "Kitchen slip retrieved")


@router.get("/admissions/{admission_id}/diet")
def for_admission(admission_id: str, request: Request, user: User = Depends(READERS)):
    ipd.uuid_pipe(admission_id)
    return success(service.for_admission(request, user, admission_id), "Diet retrieved")


async def _write(request: Request, user: User, admission_id: str, fields: dict, function,
                 numbers: tuple = ()):
    body = await read_json(request)
    if isinstance(body, dict):
        body = body | {k: to_number(body[k]) for k in numbers if k in body}
    dto = check(body, fields)
    ipd.uuid_pipe(admission_id)
    return await run_in_threadpool(function, request, user, admission_id, dto)


@router.post("/admissions/{admission_id}/diet", status_code=201)
async def order(admission_id: str, request: Request, user: User = Depends(ORDER)):
    data = await _write(request, user, admission_id, ORDER_FIELDS, service.order,
                        tuple(LIMITS))
    return success(data, "Diet ordered")


@router.post("/admissions/{admission_id}/diet/stop", status_code=201)
async def stop(admission_id: str, request: Request, user: User = Depends(ORDER)):
    data = await _write(request, user, admission_id, STOP, service.stop)
    return success(data, "Diet stopped")


@router.post("/admissions/{admission_id}/diet/meals", status_code=201)
async def record_meal(admission_id: str, request: Request, user: User = Depends(SERVE)):
    data = await _write(request, user, admission_id, MEAL, service.record_meal)
    return success(data, "Meal charted")
