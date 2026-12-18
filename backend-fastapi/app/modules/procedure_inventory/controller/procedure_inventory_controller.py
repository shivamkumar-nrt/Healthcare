"""Routes of procedure-inventory.controller.ts: HTTP only. Logic lives in the service files."""

import math

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User, is_uuid
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.core.tabular import read_upload
from app.common.pipes.validation import read_json
from app.modules.procedure_inventory.dto import procedure_inventory_dto as dtos
from app.modules.procedure_inventory.service import procedure_inventory_consumables_service as consumables
from app.modules.procedure_inventory.service import procedure_inventory_equipment_service as equipment
from app.modules.procedure_inventory.service import procedure_inventory_orders_service as orders
from app.modules.procedure_inventory.service import procedure_inventory_suppliers_service as suppliers

_P = "tenant:procedure."

router = APIRouter(prefix="/api/v1/procedures/inventory", tags=["tenant-procedure-inventory"])


def _perm(feature: str, action: str, *also: str):
    return require_permission(f"{_P}{feature}:{action}", *also)


def _engine(request: Request):
    return request.app.state.engine


def _id(value: str) -> str:
    """NestJS validates a route's body before its id, so call this after the body."""
    if not is_uuid(value):
        raise bad_request("Id is not valid.")
    return value


def _query(request: Request) -> dict:
    query = {}
    for key, value in request.query_params.multi_items():
        query.setdefault(key, []).append(value)
    return {k: v[0] if len(v) == 1 else v for k, v in query.items()}


def _lookup_query(request: Request) -> tuple[str | None, int]:
    query = _query(request)
    if "limit" in query:
        raw = query["limit"]
        try:
            query["limit"] = float(raw) if raw.strip() else 0.0
        except (AttributeError, ValueError):
            query["limit"] = math.nan
    dto.check(query, {
        "search": dto.Field(*dto.string("search", 160), optional=True),
        "limit": dto.Field(*dto.integer("limit", 1, 25), optional=True),
    })
    return query.get("search"), int(query.get("limit", 10))


def _export_query(request: Request) -> dict:
    """The export handlers take the raw query string, not nestjs-paginate's reading of it,
    so only `search` (and `searchBy` sent more than once) has any effect."""
    search_by = request.query_params.getlist("searchBy")
    return {
        "page": 1, "limit": 1000, "sortBy": None, "filter": None, "path": request.url.path,
        "search": ",".join(request.query_params.getlist("search")) or None,
        "searchBy": None if not search_by else (search_by if len(search_by) > 1 else ["?"]),
    }


def _crud(feature: str, path: str, module, fields: dict | None, one: str, many: str,
          check=None):
    """The routes equipment, consumables and suppliers share."""
    read = _perm(feature, "read")
    check = check or (lambda body: dto.check(body, fields))

    def export(request: Request, user: User = Depends(_perm(feature, "export"))):
        data = module.export(_engine(request), user.tenant_id, _export_query(request))
        return success(data, f"Procedure {many} exported successfully")

    def template(request: Request, user: User = Depends(_perm(feature, "import"))):
        data = module.import_template(request.query_params.get("format"))
        return success(data, f"Procedure {one} import template retrieved successfully")

    async def import_file(request: Request, user: User = Depends(_perm(feature, "import"))):
        filename, content = await read_upload(request)
        data = await run_in_threadpool(
            module.import_rows, _engine(request), request, user, filename, content)
        return success(data, f"Procedure {many} imported successfully")

    def get_one(entry_id: str, request: Request, user: User = Depends(read)):
        data = module.get(_engine(request), user.tenant_id, _id(entry_id))
        return success(data, f"Procedure {one} retrieved successfully")

    async def create(request: Request, user: User = Depends(_perm(feature, "create"))):
        body = check(await read_json(request))
        data = await run_in_threadpool(module.create, _engine(request), request, user, body)
        return success(data, f"Procedure {one} created successfully")

    async def update(entry_id: str, request: Request,
                     user: User = Depends(_perm(feature, "update"))):
        body = check(await read_json(request))
        data = await run_in_threadpool(
            module.update, _engine(request), request, user, _id(entry_id), body)
        return success(data, f"Procedure {one} updated successfully")

    def delete(entry_id: str, request: Request,
               user: User = Depends(_perm(feature, "delete"))):
        data = module.delete(_engine(request), request, user, _id(entry_id))
        return success(data, f"Procedure {one} deleted successfully")

    router.add_api_route(f"/{path}/export", export, methods=["GET"])
    router.add_api_route(f"/{path}/import-template", template, methods=["GET"])
    router.add_api_route(f"/{path}/import", import_file, methods=["POST"], status_code=201)
    router.add_api_route(f"/{path}/{{entry_id}}", get_one, methods=["GET"])
    router.add_api_route(f"/{path}", create, methods=["POST"], status_code=201)
    router.add_api_route(f"/{path}/{{entry_id}}", update, methods=["PUT"])
    router.add_api_route(f"/{path}/{{entry_id}}", delete, methods=["DELETE"])


# ── Static paths first, so `:id` never swallows them ─────────────────────────

_EQUIPMENT_READ = _perm("equipment", "read")
_CONSUMABLE_READ = _perm("consumables", "read")
_SUPPLIER_READ = _perm("suppliers", "read")


@router.get("/equipment")
def list_equipment(request: Request, user: User = Depends(_EQUIPMENT_READ)):
    rows, meta, links = equipment.list_equipment(
        _engine(request), user.tenant_id, parse_query(request))
    return paginated(rows, meta, links, "Procedure equipment retrieved successfully")


@router.get("/equipment/summary")
def equipment_summary(request: Request, user: User = Depends(_EQUIPMENT_READ)):
    data = equipment.summary(_engine(request), user.tenant_id)
    return success(data, "Procedure equipment summary retrieved successfully")


@router.get("/equipment/options")
def equipment_options(request: Request, user: User = Depends(
        _perm("equipment", "read", f"{_P}catalog:read"))):
    search, limit = _lookup_query(request)
    data = equipment.lookup(_engine(request), user.tenant_id, search, limit)
    return success(data, "Procedure equipment options retrieved successfully")


@router.get("/consumables")
def list_consumables(request: Request, user: User = Depends(_CONSUMABLE_READ)):
    rows, meta, links = consumables.list_consumables(
        _engine(request), user.tenant_id, parse_query(request))
    return paginated(rows, meta, links, "Procedure consumables retrieved successfully")


@router.get("/consumables/summary")
def consumable_summary(request: Request, user: User = Depends(_CONSUMABLE_READ)):
    data = consumables.summary(_engine(request), user.tenant_id)
    return success(data, "Procedure consumables summary retrieved successfully")


@router.get("/consumables/options")
def consumable_options(request: Request, user: User = Depends(
        _perm("consumables", "read", f"{_P}catalog:read"))):
    search, limit = _lookup_query(request)
    data = consumables.lookup(_engine(request), user.tenant_id, search, limit)
    return success(data, "Procedure consumable options retrieved successfully")


@router.get("/suppliers")
def list_suppliers(request: Request, user: User = Depends(_SUPPLIER_READ)):
    rows, meta, links = suppliers.list_suppliers(
        _engine(request), user.tenant_id, parse_query(request))
    return paginated(rows, meta, links, "Procedure suppliers retrieved successfully")


@router.get("/suppliers/options")
def supplier_options(request: Request, user: User = Depends(_SUPPLIER_READ)):
    query = dto.check(_query(request),
                      {"search": dto.Field(*dto.string("search", 160), optional=True)})
    data = suppliers.options(_engine(request), user.tenant_id, query.get("search"))
    return success(data, "Procedure supplier options retrieved successfully")


_crud("equipment", "equipment", equipment, dtos.EQUIPMENT, "equipment", "equipment")
_crud("consumables", "consumables", consumables, dtos.CONSUMABLE, "consumable", "consumables")
_crud("suppliers", "suppliers", suppliers, None, "supplier", "suppliers", suppliers.check_body)


@router.patch("/equipment/{entry_id}/status")
async def equipment_status(entry_id: str, request: Request,
                           user: User = Depends(_perm("equipment", "update"))):
    body = dto.check(await read_json(request), dtos.EQUIPMENT_STATUS)
    data = await run_in_threadpool(
        equipment.update_status, _engine(request), request, user, _id(entry_id), body["status"])
    return success(data, "Procedure equipment status updated successfully")


@router.get("/equipment/{entry_id}/maintenance-logs")
def maintenance_logs(entry_id: str, request: Request, user: User = Depends(_EQUIPMENT_READ)):
    data = equipment.list_logs(_engine(request), user.tenant_id, _id(entry_id))
    return success(data, "Equipment maintenance logs retrieved successfully")


@router.post("/equipment/{entry_id}/maintenance-logs", status_code=201)
async def add_maintenance_log(entry_id: str, request: Request,
                              user: User = Depends(_perm("equipment", "maintain"))):
    body = dto.check(await read_json(request), dtos.MAINTENANCE_LOG)
    data = await run_in_threadpool(
        equipment.add_log, _engine(request), request, user, _id(entry_id), body)
    return success(data, "Equipment maintenance log created successfully")


@router.get("/consumables/{entry_id}/stock-transactions")
def stock_transactions(entry_id: str, request: Request,
                       user: User = Depends(_CONSUMABLE_READ)):
    rows, meta, links = consumables.list_transactions(
        _engine(request), user.tenant_id, _id(entry_id), parse_query(request))
    return paginated(rows, meta, links,
                     "Procedure consumable stock transactions retrieved successfully")


@router.post("/consumables/{entry_id}/stock-adjustments", status_code=201)
async def stock_adjustment(entry_id: str, request: Request,
                           user: User = Depends(_perm("consumables", "adjust"))):
    body = dto.check(await read_json(request), dtos.ADJUSTMENT)
    data = await run_in_threadpool(
        consumables.adjust_stock, _engine(request), request, user, _id(entry_id), body)
    return success(data, "Procedure consumable stock adjusted successfully")


@router.get("/purchase-orders")
def list_orders(request: Request, user: User = Depends(_perm("purchase-orders", "read"))):
    rows, meta, links = orders.list_orders(
        _engine(request), user.tenant_id, parse_query(request))
    return paginated(rows, meta, links, "Procedure purchase orders retrieved successfully")


@router.get("/purchase-orders/{entry_id}")
def get_order(entry_id: str, request: Request,
              user: User = Depends(_perm("purchase-orders", "read"))):
    data = orders.get(_engine(request), user.tenant_id, _id(entry_id))
    return success(data, "Procedure purchase order retrieved successfully")


@router.post("/purchase-orders", status_code=201)
async def create_order(request: Request,
                       user: User = Depends(_perm("purchase-orders", "create"))):
    body = dto.check(await read_json(request), dtos.ORDER)
    data = await run_in_threadpool(orders.create, _engine(request), request, user, body)
    return success(data, "Procedure purchase order created successfully")


@router.put("/purchase-orders/{entry_id}")
async def update_order(entry_id: str, request: Request,
                       user: User = Depends(_perm("purchase-orders", "update"))):
    body = dto.check(await read_json(request), dtos.ORDER)
    data = await run_in_threadpool(
        orders.update, _engine(request), request, user, _id(entry_id), body)
    return success(data, "Procedure purchase order updated successfully")


@router.patch("/purchase-orders/{entry_id}/status")
async def order_status(entry_id: str, request: Request,
                       user: User = Depends(_perm("purchase-orders", "status"))):
    body = dto.check(await read_json(request), dtos.ORDER_STATUS)
    data = await run_in_threadpool(
        orders.update_status, _engine(request), request, user, _id(entry_id), body["status"])
    return success(data, "Procedure purchase order status updated successfully")


@router.post("/purchase-orders/{entry_id}/receive", status_code=201)
async def receive_order(entry_id: str, request: Request,
                        user: User = Depends(_perm("purchase-orders", "receive"))):
    body = dto.check(await read_json(request), dtos.RECEIVE)
    data = await run_in_threadpool(
        orders.receive, _engine(request), request, user, _id(entry_id), body)
    return success(data, "Procedure purchase order received successfully")
