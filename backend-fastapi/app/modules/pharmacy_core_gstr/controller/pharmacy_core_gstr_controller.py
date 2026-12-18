"""TenantPharmacyController: returns/* and tally/*."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import body_of
from app.core.pharmacy_http import ok, query_dto
from app.modules.pharmacy_core_gstr.service import pharmacy_core_gstr_service as service
from app.modules.pharmacy_core_gstr.dto.pharmacy_core_gstr_dto import DATES, EXPORT_QUERY, LEDGER_MAP, PERIOD

READ = require_permission("tenant:pharmacy.accounting:read", "tenant:pharmacy.inventory:stock",
                          "tenant:nav.pharmacy.gst-returns:read")
REGISTER = require_permission("tenant:pharmacy.accounting:read",
                              "tenant:pharmacy.inventory:purchase",
                              "tenant:nav.pharmacy.gst-returns:read")
STOCK = require_permission("tenant:pharmacy.inventory:stock")
EXPORT = require_permission("tenant:pharmacy.accounting:read", "tenant:pharmacy.costs:read")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


def _read(request: Request, user: User, fields: dict | None, act):
    query = query_dto(request, user, fields)
    return service.run_in_transaction(request, lambda conn: act(conn, query))


@router.get("/returns/gstr1")
def gstr1(request: Request, user: User = Depends(READ)):
    data = _read(request, user, PERIOD, lambda c, q: service.gstr1(c, user.tenant_id, q))
    return ok(data, "GSTR-1 generated successfully")


@router.get("/returns/gstr3b")
def gstr3b(request: Request, user: User = Depends(READ)):
    data = _read(request, user, PERIOD, lambda c, q: service.gstr3b(c, user.tenant_id, q))
    return ok(data, "GSTR-3B generated successfully")


@router.get("/returns/purchase-register")
def purchase_register(request: Request, user: User = Depends(REGISTER)):
    data = _read(request, user, DATES,
                 lambda c, q: service.purchase_register(c, user.tenant_id, q))
    return ok(data, "Purchase register generated successfully")


@router.get("/tally/ledger-map")
def ledger_map(request: Request, user: User = Depends(READ)):
    data = _read(request, user, None, lambda c, q: service.ledger_map(c, user.tenant_id))
    return ok(data, "Tally ledger map retrieved")


@router.put("/tally/ledger-map")
async def save_ledger_map(request: Request, user: User = Depends(STOCK)):
    body = await body_of(request)

    def run():
        dto.check(body, LEDGER_MAP)
        return service.run_in_transaction(
            request, lambda conn: service.save_ledger_map(conn, user.tenant_id, body["map"]))
    return ok(await run_in_threadpool(run), "Tally ledger map saved")


@router.get("/tally/export")
def export(request: Request, user: User = Depends(EXPORT)):
    data = _read(request, user, EXPORT_QUERY,
                 lambda c, q: service.tally_export(c, user.tenant_id, q))
    return ok(data, "Tally export generated successfully")
