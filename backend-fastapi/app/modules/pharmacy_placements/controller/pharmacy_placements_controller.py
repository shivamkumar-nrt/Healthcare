"""Medicine placements controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.nest_rules import params_dto
from app.core.pharmacy_core2 import PREFIX, allow, read, write
from app.core.pharmacy_http import ok, query_dto, read_body
from app.modules.pharmacy_placements.service import pharmacy_placements_service as service
from app.modules.pharmacy_placements.dto.pharmacy_placements_dto import QUERY, REPLACE

STOCK = allow("inventory:stock")

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.get("/medicines/{row_id}/placements")
def list_placements(row_id: str, request: Request, user: User = Depends(STOCK)):
    query = query_dto(request, user, QUERY)
    params_dto(id=row_id)
    return ok(read(request, lambda c: service.list_for_medicine(c, user, row_id, query)),
              "Item shelves retrieved")


@router.put("/medicines/{row_id}/placements")
async def replace_placements(row_id: str, request: Request, user: User = Depends(STOCK)):
    body = await read_body(request, REPLACE)
    params_dto(id=row_id)
    data = await run_in_threadpool(write, request, lambda c: service.replace_for_medicine(
        c, request, user, row_id, body))
    return ok(data, "Item shelves saved")
