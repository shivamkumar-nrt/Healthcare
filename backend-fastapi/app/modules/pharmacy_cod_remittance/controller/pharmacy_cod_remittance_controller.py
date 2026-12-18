"""TenantPharmacyCodRemittanceController: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.core.nest_rules import params_dto
from app.common.pipes.pagination import parse_query
from app.core.pharmacy_core2 import PREFIX, allow, read, write
from app.core.pharmacy_http import ok, query_dto
from app.core.pharmacy_values import convert, plain
from app.common.interceptors.response import paginated
from app.common.pipes.validation import read_json
from app.modules.pharmacy_cod_remittance.service import pharmacy_cod_remittance_service as service
from app.modules.pharmacy_cod_remittance.dto.pharmacy_cod_remittance_dto import CREATE, LIST, OUTSTANDING

VIEW = allow("dispensing:issue", "accounting:read", "billing:payment")
PAY = allow("billing:payment")

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.get("/cod-remittances/outstanding")
def outstanding(request: Request, user: User = Depends(VIEW)):
    query = query_dto(request, user, OUTSTANDING)
    return ok(read(request, lambda c: service.outstanding_summary(c, user.tenant_id, query)),
              "Outstanding COD retrieved")


@router.get("/couriers/{row_id}/cod-outstanding")
def courier_outstanding(row_id: str, request: Request, user: User = Depends(VIEW)):
    query = query_dto(request, user, OUTSTANDING)
    params_dto(id=row_id)
    return ok(read(request, lambda c: service.courier_outstanding(c, user.tenant_id, row_id,
                                                                  query)),
              "Outstanding COD retrieved")


@router.get("/cod-remittances")
def list_remittances(request: Request, user: User = Depends(VIEW)):
    query = query_dto(request, user, LIST, number="page limit")
    with request.app.state.engine.connect() as conn:
        data, meta, links = service.list_remittances(conn, user.tenant_id, query,
                                                     parse_query(request))
    return plain(paginated(data, meta, links, "COD remittances retrieved"))


@router.get("/cod-remittances/{row_id}")
def detail(row_id: str, request: Request, user: User = Depends(VIEW)):
    query_dto(request, user)
    params_dto(id=row_id)
    return ok(read(request, lambda c: service.detail(c, user.tenant_id, row_id)),
              "COD remittance retrieved")


@router.post("/cod-remittances", status_code=201)
async def record(request: Request, user: User = Depends(PAY)):
    raw = await read_json(request)
    if isinstance(raw, dict):
        if isinstance(raw.get("remittanceRef"), str):
            raw["remittanceRef"] = raw["remittanceRef"].strip()
        if isinstance(raw.get("lines"), list):
            raw["lines"] = [convert(x, number="amountRemitted") if isinstance(x, dict) else x
                            for x in raw["lines"]]
    body = dto.check(raw, CREATE)
    data = await run_in_threadpool(write, request,
                                   lambda c: service.record(c, request, user, body))
    return ok(data, "COD remittance recorded")
