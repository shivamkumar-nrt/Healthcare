"""TenantPharmacyEwayBillsController: HTTP routes only. Nothing here calls the e-way bill portal."""

import re

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.core.nest_rules import params_dto
from app.core.pharmacy_core2 import PREFIX, allow, read, write
from app.core.pharmacy_http import ok, query_dto
from app.core.pharmacy_values import convert
from app.common.pipes.validation import read_json
from app.modules.pharmacy_eway_bills.service import pharmacy_eway_bills_service as service
from app.modules.pharmacy_eway_bills.dto.pharmacy_eway_bills_dto import PERIOD, PREPARE, RECORD

STOCK = allow("inventory:stock", "inventory:purchase")

router = APIRouter(prefix=f"{PREFIX}/eway-bills", tags=["tenant-pharmacy"])


@router.get("/candidates")
def candidates(request: Request, user: User = Depends(STOCK)):
    query = query_dto(request, user, PERIOD)
    return ok(read(request, lambda c: service.candidates(c, user.tenant_id, query)),
              "E-way bill candidates retrieved")


@router.get("")
def register(request: Request, user: User = Depends(STOCK)):
    query = query_dto(request, user, PERIOD)
    return ok(read(request, lambda c: service.register(c, user.tenant_id, query)),
              "E-way bill register retrieved")


@router.post("/prepare", status_code=201)
async def prepare(request: Request, user: User = Depends(STOCK)):
    body = await read_json(request)
    if isinstance(body, dict):
        for key in ("vehicleNo", "transporterId"):
            if isinstance(body.get(key), str):
                body[key] = body[key].upper().replace(" ", "")
    body = dto.check(convert(body, number="distanceKm"), PREPARE)
    data = await run_in_threadpool(write, request, lambda c: service.prepare(
        c, user.tenant_id, user.id, body))
    return ok(data, "E-way bill prepared")


@router.patch("/{row_id}/record")
async def record(row_id: str, request: Request, user: User = Depends(STOCK)):
    body = await read_json(request)
    if isinstance(body, dict) and isinstance(body.get("ewayBillNo"), str):
        body["ewayBillNo"] = re.sub(r"\s", "", body["ewayBillNo"])
    body = dto.check(body, RECORD)
    params_dto(id=row_id)
    data = await run_in_threadpool(write, request,
                                   lambda c: service.record(c, user.tenant_id, row_id, body))
    return ok(data, "E-way bill recorded")
