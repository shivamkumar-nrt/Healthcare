"""TenantPharmacyController: PATCH pos/settings and POST pos/sales/:id/adjust."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto as validation
from app.core import pharmacy_pos_dto as shapes
from app.core.pharmacy_common import param_id
from app.core.pharmacy_core2 import PREFIX, allow
from app.core.pharmacy_http import ok, read_body
from app.common.guards.auth import User
from app.modules.pharmacy_pos_edit.service import pharmacy_pos_edit_service as service
from app.modules.pharmacy_pos_edit.dto.pharmacy_pos_edit_dto import ADJUST, SETTINGS, cast_alerts
from app.modules.pharmacy_pos_edit.entity.pharmacy_pos_edit_entity import BOOLEANS, NUMBERS

DISPENSING = allow("dispensing:issue")
router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.patch("/pos/settings")
async def update_settings(request: Request, user: User = Depends(DISPENSING)):
    from app.core.pharmacy_values import convert
    from app.common.pipes.validation import read_json
    raw = convert(await read_json(request), boolean=BOOLEANS, number=NUMBERS)
    body = validation.check(cast_alerts(raw), SETTINGS)
    data = await run_in_threadpool(service.update_pos_settings, request.app.state.engine, user,
                                   request, body)
    return ok(data, "POS settings updated successfully")


@router.post("/pos/sales/{sale_id}/adjust", status_code=201)
async def adjust_sale(sale_id: str, request: Request, user: User = Depends(DISPENSING)):
    body = await read_body(request, ADJUST, nested=shapes.SALE_NESTED, number=shapes.SALE_NUMBERS)
    param_id(sale_id)
    data = await run_in_threadpool(service.adjust_pos_sale, request.app.state.engine, user,
                                   request, sale_id, body)
    return ok(data, "POS sale adjusted successfully")
