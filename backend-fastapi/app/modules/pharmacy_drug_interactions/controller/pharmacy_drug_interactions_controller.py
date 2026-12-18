"""TenantPharmacyDrugInteractionsController. Routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.core.nest_rules import params_dto
from app.core.pharmacy_core2 import PREFIX, allow, read, write
from app.core.pharmacy_http import ok, query_dto, read_body
from app.core.pharmacy_scope import scoped_query
from app.common.guards.auth import User
from app.common.pipes.validation import read_json
from app.modules.pharmacy_drug_interactions.service import pharmacy_drug_interactions_service as service
from app.modules.pharmacy_drug_interactions.dto.pharmacy_drug_interactions_dto import CHECK, QUERY, UPSERT, trim_upsert

READ = allow("inventory:stock", "dispensing:issue")
STOCK = allow("inventory:stock")

router = APIRouter(prefix=f"{PREFIX}/drug-interactions", tags=["tenant-pharmacy"])


async def _upsert_body(request: Request) -> dict:
    return dto.check(trim_upsert(await read_json(request)), UPSERT)


@router.get("")
def list_interactions(request: Request, user: User = Depends(READ)):
    with request.app.state.engine.connect() as conn:
        query = scoped_query(conn, request, user, False)
    if "includeInactive" in query:
        query["includeInactive"] = query["includeInactive"] == "true"
    dto.check(query, QUERY)
    return ok(read(request, lambda c: service.list_rules(c, user.tenant_id, query)),
              "Drug interactions retrieved")


@router.post("/check", status_code=201)
async def check(request: Request, user: User = Depends(READ)):
    body = await read_body(request, CHECK)
    data = await run_in_threadpool(
        read, request, lambda c: service.check(c, user.tenant_id, body["medicineIds"]))
    return ok(data, "Interactions checked")


@router.post("/starter-list", status_code=201)
def starter_list(request: Request, user: User = Depends(STOCK)):
    query_dto(request, user)
    return ok(write(request, lambda c: service.load_starter_list(c, user.tenant_id)),
              "Starter list loaded")


@router.post("", status_code=201)
async def create(request: Request, user: User = Depends(STOCK)):
    body = await _upsert_body(request)
    data = await run_in_threadpool(write, request,
                                   lambda c: service.create(c, user.tenant_id, body))
    return ok(data, "Interaction added")


@router.patch("/{row_id}")
async def update(row_id: str, request: Request, user: User = Depends(STOCK)):
    body = await _upsert_body(request)
    params_dto(id=row_id)
    data = await run_in_threadpool(write, request,
                                   lambda c: service.update_rule(c, user.tenant_id, row_id, body))
    return ok(data, "Interaction updated")


@router.delete("/{row_id}")
def remove(row_id: str, request: Request, user: User = Depends(STOCK)):
    params_dto(id=row_id)
    return ok(write(request, lambda c: service.remove(c, user.tenant_id, row_id)),
              "Interaction removed")
