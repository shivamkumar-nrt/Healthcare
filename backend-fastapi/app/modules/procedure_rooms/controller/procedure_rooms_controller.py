"""Procedure rooms controller: HTTP routes only. Static paths come before `{room_id}`.

As NestJS answers, a body's or query DTO's faults are reported before the path's.
"""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.core.tabular import read_upload
from app.common.pipes.validation import read_json
from app.modules.procedure_rooms.dto import procedure_rooms_s_dto as dtos
from app.modules.procedure_rooms.service import procedure_rooms_infrastructure_service as infrastructure
from app.modules.procedure_rooms.service import procedure_rooms_masters_service as masters
from app.modules.procedure_rooms.service import procedure_rooms_rooms_service as rooms

router = APIRouter(prefix="/api/v1/procedures/rooms", tags=["tenant-procedure-rooms"])


def _masters(action: str):
    return require_permission(f"tenant:procedure.room-masters:{action}")


def _rooms(action: str):
    return require_permission(f"tenant:procedure.rooms:{action}")


def _engine(request: Request):
    return request.app.state.engine


def _query(request: Request) -> dict:
    query = {}
    for key, value in request.query_params.multi_items():
        query.setdefault(key, []).append(value)
    return {k: v[0] if len(v) == 1 else v for k, v in query.items()}


def _branch(request: Request):
    return request.query_params.getlist("branchId") or None


def _params(values: dict) -> None:
    """A params DTO; `values` are listed in the order NestJS reports them."""
    dto.check(values, {k: dto.Field(*dto.uuid_value(k)) for k in values})


def _one(entry_id: str) -> str:
    _params({"id": entry_id})
    return entry_id


def _category(category: str, **others) -> None:
    fields = {k: dto.Field(*dto.uuid_value(k)) for k in others}
    fields["category"] = dto.Field(*dto.one_of("category", dtos.CATEGORIES))
    dto.check({**others, "category": category}, fields)


# ── Buildings, floors, wards ────────────────────────────────────────────────

def _infrastructure(path: str, one: str, fields: dict, numbers: tuple, lister, getter, creator,
                    updater, deleter):
    read = _masters("read")
    plural = f"{one}s"

    def get_all(request: Request, user: User = Depends(read)):
        rows, meta, links = lister(_engine(request), request, user, parse_query(request),
                                   _branch(request))
        return paginated(rows, meta, links, f"{plural} retrieved successfully")

    def get_one(entry_id: str, request: Request, user: User = Depends(read)):
        data = getter(_engine(request), user, _one(entry_id))
        return success(data, f"{one} retrieved successfully")

    async def create(request: Request, user: User = Depends(_masters("create"))):
        body = dto.check(dtos.with_numbers(await read_json(request), *numbers), fields)
        data = await run_in_threadpool(creator, _engine(request), request, user, body)
        return success(data, f"{one} created successfully")

    async def update(entry_id: str, request: Request,
                     user: User = Depends(_masters("update"))):
        raw = dtos.with_numbers(await read_json(request), *numbers)
        body = dto.check(raw, fields)
        _one(entry_id)
        data = await run_in_threadpool(updater, _engine(request), request, user, entry_id, body)
        return success(data, f"{one} updated successfully")

    def delete(entry_id: str, request: Request, user: User = Depends(_masters("delete"))):
        data = deleter(_engine(request), request, user, _one(entry_id))
        return success(data, f"{one} deleted successfully")

    router.add_api_route(f"/{path}", get_all, methods=["GET"])
    router.add_api_route(f"/{path}/{{entry_id}}", get_one, methods=["GET"])
    router.add_api_route(f"/{path}", create, methods=["POST"], status_code=201)
    router.add_api_route(f"/{path}/{{entry_id}}", update, methods=["PUT"])
    router.add_api_route(f"/{path}/{{entry_id}}", delete, methods=["DELETE"])


_i = infrastructure
_infrastructure("buildings", "Building", dtos.BUILDING, (), _i.list_buildings, _i.get_building,
                _i.create_building, _i.update_building, _i.delete_building)
_infrastructure("floors", "Floor", dtos.FLOOR, ("floorNumber",), _i.list_floors, _i.get_floor,
                _i.create_floor, _i.update_floor, _i.delete_floor)
_infrastructure("wards", "Ward", dtos.WARD, (), _i.list_wards, _i.get_ward, _i.create_ward,
                _i.update_ward, _i.delete_ward)


# ── Beds ────────────────────────────────────────────────────────────────────

@router.get("/beds")
def bed_board(request: Request, user: User = Depends(_rooms("read"))):
    query = dto.check(_query(request), dtos.BED_BOARD)
    data = infrastructure.bed_board(_engine(request), request, user, query)
    return success(data, "Bed board retrieved successfully")


# ── Room masters ────────────────────────────────────────────────────────────

@router.get("/masters/options")
def master_options(request: Request, user: User = Depends(require_permission(
        "tenant:procedure.room-masters:read", "tenant:procedure.rooms:create",
        "tenant:procedure.rooms:update"))):
    query = _query(request)
    if "activeOnly" in query:  # @Type(() => Boolean): any non-empty text is true
        raw = query["activeOnly"]
        query["activeOnly"] = [bool(v) for v in raw] if isinstance(raw, list) else bool(raw)
    dto.check(query, {"activeOnly": dto.Field(*dto.boolean("activeOnly"), optional=True)})
    data = masters.grouped_options(_engine(request), user.tenant_id,
                                   query.get("activeOnly", True))
    return success(data, "Procedure room master options retrieved successfully")


@router.get("/masters/{category}/import-template")
def master_template(category: str, request: Request, user: User = Depends(_masters("import"))):
    _category(category)
    values = request.query_params.getlist("format")
    data = masters.import_template(category, values[0] if len(values) == 1 else None)
    return success(data, "Procedure room master import template retrieved successfully")


@router.post("/masters/{category}/import", status_code=201)
async def master_import(category: str, request: Request,
                        user: User = Depends(_masters("import"))):
    _category(category)
    filename, content = await read_upload(request)
    data = await run_in_threadpool(masters.import_options, _engine(request), request, user,
                                   category, filename, content)
    return success(data, "Procedure room master options imported successfully")


@router.get("/masters/{category}")
def list_master_options(category: str, request: Request, user: User = Depends(_masters("read"))):
    _category(category)
    rows, meta, links = masters.list_options(_engine(request), user.tenant_id, category,
                                             parse_query(request))
    return paginated(rows, meta, links, "Procedure room master options retrieved successfully")


@router.post("/masters/{category}", status_code=201)
async def create_master_option(category: str, request: Request,
                               user: User = Depends(_masters("create"))):
    raw = dtos.with_numbers(await read_json(request), "sortOrder")
    body = dto.check(raw, dtos.MASTER_OPTION)
    _category(category)
    data = await run_in_threadpool(masters.create_option, _engine(request), request, user,
                                   category, body)
    return success(data, "Procedure room master option created successfully")


@router.put("/masters/{category}/{option_id}")
async def update_master_option(category: str, option_id: str, request: Request,
                               user: User = Depends(_masters("update"))):
    raw = dtos.with_numbers(await read_json(request), "sortOrder")
    body = dto.check(raw, dtos.MASTER_OPTION)
    _category(category, id=option_id)
    data = await run_in_threadpool(masters.update_option, _engine(request), request, user,
                                   category, option_id, body)
    return success(data, "Procedure room master option updated successfully")


@router.delete("/masters/{category}/{option_id}")
def delete_master_option(category: str, option_id: str, request: Request,
                         user: User = Depends(_masters("delete"))):
    _category(category, id=option_id)
    data = masters.delete_option(_engine(request), request, user, category, option_id)
    return success(data, "Procedure room master option deleted successfully")


# ── Rooms ───────────────────────────────────────────────────────────────────

@router.get("")
def list_rooms(request: Request, user: User = Depends(_rooms("read"))):
    rows, meta, links = rooms.list_rooms(_engine(request), request, user, parse_query(request),
                                         _branch(request))
    return paginated(rows, meta, links, "Procedure rooms retrieved successfully")


@router.get("/summary")
def room_summary(request: Request, user: User = Depends(_rooms("read"))):
    data = rooms.summary(_engine(request), user.tenant_id)
    return success(data, "Procedure room summary retrieved successfully")


@router.get("/schedule")
def room_schedule(request: Request, user: User = Depends(_rooms("read"))):
    query = dto.check(_query(request), dtos.SCHEDULE_QUERY)
    data = rooms.schedule(_engine(request), request, user, query)
    return success(data, "Procedure room schedule retrieved successfully")


@router.get("/availability")
def room_availability(request: Request, user: User = Depends(_rooms("read"))):
    query = dto.check(dtos.with_numbers(_query(request), "durationMinutes",
                                        "slotIntervalMinutes"), dtos.AVAILABILITY_QUERY)
    data = rooms.availability(_engine(request), user, query)
    return success(data, "Procedure room availability retrieved successfully")


@router.get("/staff-availability")
def staff_availability(request: Request, user: User = Depends(_rooms("read"))):
    query = dto.check(dtos.with_numbers(_query(request), "durationMinutes",
                                        "slotIntervalMinutes"), dtos.STAFF_QUERY)
    data = rooms.staff_availability(_engine(request), user.tenant_id, query)
    return success(data, "Procedure staff availability retrieved successfully")


@router.get("/{room_id}/beds")
def list_beds(room_id: str, request: Request, user: User = Depends(_rooms("read"))):
    _params({"roomId": room_id})
    rows, meta, links = infrastructure.list_beds(
        _engine(request), request, user, room_id, parse_query(request), _branch(request))
    return paginated(rows, meta, links, "Beds retrieved successfully")


@router.post("/{room_id}/beds", status_code=201)
async def create_bed(room_id: str, request: Request, user: User = Depends(_rooms("create"))):
    raw = await read_json(request)
    body = dto.check(raw, dtos.BED)
    _params({"roomId": room_id})
    data = await run_in_threadpool(infrastructure.create_bed, _engine(request), request, user,
                                   room_id, body)
    return success(data, "Bed created successfully")


@router.put("/{room_id}/beds/{bed_id}")
async def update_bed(room_id: str, bed_id: str, request: Request,
                     user: User = Depends(_rooms("update"))):
    raw = await read_json(request)
    body = dto.check(raw, dtos.BED_UPDATE)
    _params({"bedId": bed_id, "roomId": room_id})
    data = await run_in_threadpool(infrastructure.update_bed, _engine(request), request, user,
                                   room_id, bed_id, body)
    return success(data, "Bed updated successfully")


@router.delete("/{room_id}/beds/{bed_id}")
def delete_bed(room_id: str, bed_id: str, request: Request,
               user: User = Depends(_rooms("delete"))):
    _params({"bedId": bed_id, "roomId": room_id})
    data = infrastructure.delete_bed(_engine(request), request, user, room_id, bed_id)
    return success(data, "Bed deleted successfully")


@router.get("/{room_id}")
def get_room(room_id: str, request: Request, user: User = Depends(_rooms("read"))):
    query = dto.check(_query(request), dtos.DETAIL_QUERY)
    _one(room_id)
    data = rooms.get_room(_engine(request), user, room_id, query.get("date"))
    return success(data, "Procedure room retrieved successfully")


@router.post("", status_code=201)
async def create_room(request: Request, user: User = Depends(_rooms("create"))):
    body = dtos.room(await read_json(request))
    data = await run_in_threadpool(rooms.create_room, _engine(request), request, user, body)
    return success(data, "Procedure room created successfully")


@router.put("/{room_id}")
async def update_room(room_id: str, request: Request, user: User = Depends(_rooms("update"))):
    raw = await read_json(request)
    body = dtos.room(raw)
    _one(room_id)
    data = await run_in_threadpool(rooms.update_room, _engine(request), request, user, room_id,
                                   body)
    return success(data, "Procedure room updated successfully")


@router.patch("/{room_id}/status")
async def room_status(room_id: str, request: Request, user: User = Depends(_rooms("status"))):
    raw = await read_json(request)
    body = dto.check(raw, dtos.ROOM_STATUS)
    _one(room_id)
    data = await run_in_threadpool(rooms.update_status, _engine(request), request, user, room_id,
                                   body["status"])
    return success(data, "Procedure room status updated successfully")


@router.delete("/{room_id}")
def delete_room(room_id: str, request: Request, user: User = Depends(_rooms("delete"))):
    data = rooms.delete_room(_engine(request), request, user, _one(room_id))
    return success(data, "Procedure room deleted successfully")
