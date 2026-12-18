"""TenantPharmacyStorageStockController: HTTP routes only."""

from fastapi import APIRouter, Depends, Request

from app.core import dto
from app.common.guards.auth import User
from app.core.pharmacy_common import with_costs
from app.core.pharmacy_core2 import PREFIX, allow, read
from app.core.pharmacy_http import ok
from app.core.pharmacy_scope import scoped_query
from app.modules.pharmacy_storage_stock.service import pharmacy_storage_stock_service as service
from app.modules.pharmacy_storage_stock.dto.pharmacy_storage_stock_dto import QUERY

VIEW = allow("inventory:stock", "inventory:expiry", "dispensing:issue")
router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.get("/storage-locations/stock")
def storage_stock(request: Request, user: User = Depends(VIEW)):
    with request.app.state.engine.connect() as conn:
        query = scoped_query(conn, request, user, True)
    for key in ("includeUnplaced", "withStockOnly"):
        if key in query:
            query[key] = query[key] == "true"
    dto.check(query, QUERY)

    def work(conn):
        return with_costs(conn, user, service.build(conn, user.tenant_id, query))

    return ok(read(request, work), "Storage stock retrieved successfully")
