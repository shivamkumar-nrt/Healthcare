"""Buildings, floors, wards and beds. Port of hospital-infrastructure.service.ts.

Table and column names are literals of this module; client values are bound.
"""

import json

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed, branch_filter_ids, resolve_branch_for_write
from app.common.filters.errors import bad_request, not_found
from app.modules.procedure_inventory.repository.procedure_inventory_common_repository import insert, save
from app.modules.procedure_rooms.repository import procedure_rooms_infrastructure_repository as repo
from app.modules.procedure_rooms.service import procedure_rooms_masters_service as masters
from app.modules.procedure_rooms.entity.procedure_rooms_infrastructure_entity import (
    BEDS, BUILDINGS, FLOORS, IPD_MANAGED, SOURCES, WARDS)
from app.modules.procedure_rooms.service.procedure_rooms_common_service import entity, log


def _find(conn: Connection, table: str, tenant_id: str, entry_id: str, missing: str,
          extra: str = "", **params):
    row = repo.find_live(conn, table, tenant_id, entry_id, extra, **params)
    if not row:
        raise not_found(missing)
    return row


def _building_allowed(conn, user: User, building_id: str):
    building = _find(conn, "hospital_buildings", user.tenant_id, building_id, "Building not found")
    assert_branch_allowed(conn, user, str(building["branchId"]))
    return building


def _floor_allowed(conn, user: User, floor_id: str):
    floor = _find(conn, "hospital_floors", user.tenant_id, floor_id, "Floor not found")
    _building_allowed(conn, user, str(floor["buildingId"]))
    return floor


def _assert_unique(conn, table: str, scope: dict, field: str, value, message: str,
                   exclude: str | None = None) -> None:
    found = repo.find_unique(conn, table, scope, field, value)
    if found and str(found) != exclude:
        raise bad_request(message)


def _optional(value: str | None) -> str | None:
    return (value or "").strip() or None


def _active(body: dict, otherwise: bool) -> bool:
    value = body.get("isActive")
    return otherwise if value is None else value


def _list(engine, request, user, query, table: str, config, branch_id,
          extra: list[str] | None = None, params: dict | None = None):
    source, branch_alias = SOURCES.get(table, (f"{table} t", "t"))
    where = ['t."tenantId" = :tenant', 't."deletedAt" IS NULL', *(extra or [])]
    params = {"tenant": user.tenant_id, **(params or {})}
    with engine.connect() as conn:
        ids = branch_filter_ids(conn, user, request.headers.get("x-active-branch-id"), branch_id)
        if ids is not None:
            if ids:
                where.append(f'{branch_alias}."branchId" = ANY(CAST(:branches AS uuid[]))')
                params["branches"] = ids
            else:
                where.append("1 = 0")
        rows, meta, links = repo.paginate_list(conn, query, config, source, where, params)
    return [entity(row) for row in rows], meta, links


def _created(conn, request, user, table: str, kind: str, values: dict) -> dict:
    entry_id = insert(conn, table, values)
    saved = entity(_find(conn, table, user.tenant_id, entry_id, "Not found"))
    log(conn, request, user, "CREATE", kind, entry_id, None, saved)
    return saved


def _updated(conn, request, user, table: str, kind: str, row, values: dict) -> dict:
    before = entity(row)
    save(conn, table, row, values)
    saved = entity(_find(conn, table, user.tenant_id, str(row["id"]), "Not found"))
    log(conn, request, user, "UPDATE", kind, row["id"], before, saved)
    return saved


def _removed(conn, request, user, table: str, kind: str, row) -> dict:
    """A hard delete; TypeORM's remove() also strips the id from the returned entity."""
    repo.delete_row(conn, table, row["id"])
    gone = {k: v for k, v in entity(row).items() if k != "id"}
    log(conn, request, user, "DELETE", kind, row["id"], gone, gone)
    return gone


def _count(conn, table: str, column: str, value: str) -> int:
    return repo.count_live(conn, table, column, value)


# ── Buildings ───────────────────────────────────────────────────────────────

def list_buildings(engine, request, user, query, branch_id):
    return _list(engine, request, user, query, "hospital_buildings", BUILDINGS, branch_id)


def get_building(engine: Engine, user: User, entry_id: str) -> dict:
    with engine.connect() as conn:
        return entity(_building_allowed(conn, user, entry_id))


_BUILDING_TAKEN = "A building with this name already exists for the branch."


def create_building(engine, request: Request, user: User, body: dict) -> dict:
    with engine.begin() as conn:
        resolve_branch_for_write(conn, user, body["branchId"])
        _assert_unique(conn, "hospital_buildings",
                       {"tenantId": user.tenant_id, "branchId": body["branchId"]},
                       "name", body["name"], _BUILDING_TAKEN)
        return _created(conn, request, user, "hospital_buildings", "hospital_building", {
            "tenantId": user.tenant_id, "branchId": body["branchId"],
            "name": body["name"].strip(), "code": _optional(body.get("code")),
            "isActive": _active(body, True),
        })


def update_building(engine, request, user, entry_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        row = _building_allowed(conn, user, entry_id)
        moved = body["branchId"] != str(row["branchId"])
        if moved:
            resolve_branch_for_write(conn, user, body["branchId"])
        if moved or body["name"].strip().lower() != row["name"].strip().lower():
            _assert_unique(conn, "hospital_buildings",
                           {"tenantId": user.tenant_id, "branchId": body["branchId"]},
                           "name", body["name"], _BUILDING_TAKEN, entry_id)
        return _updated(conn, request, user, "hospital_buildings", "hospital_building", row, {
            "branchId": body["branchId"], "name": body["name"].strip(),
            "code": _optional(body.get("code")), "isActive": _active(body, row["isActive"]),
        })


def delete_building(engine, request, user, entry_id: str) -> dict:
    with engine.begin() as conn:
        row = _building_allowed(conn, user, entry_id)
        if _count(conn, "hospital_floors", "buildingId", entry_id):
            raise bad_request("Cannot delete a building that still has floors under it.")
        return _removed(conn, request, user, "hospital_buildings", "hospital_building", row)


# ── Floors ──────────────────────────────────────────────────────────────────

_FLOOR_NUMBER_TAKEN = "A floor with this number already exists for the building."
_FLOOR_NAME_TAKEN = "A floor with this name already exists for the building."


def list_floors(engine, request, user, query, branch_id):
    return _list(engine, request, user, query, "hospital_floors", FLOORS, branch_id)


def get_floor(engine, user, entry_id: str) -> dict:
    with engine.connect() as conn:
        row = _find(conn, "hospital_floors", user.tenant_id, entry_id, "Floor not found")
        _building_allowed(conn, user, str(row["buildingId"]))
        return entity(row)


def create_floor(engine, request, user, body: dict) -> dict:
    with engine.begin() as conn:
        _building_allowed(conn, user, body["buildingId"])
        scope = {"tenantId": user.tenant_id, "buildingId": body["buildingId"]}
        _assert_unique(conn, "hospital_floors", scope, "floorNumber", body["floorNumber"],
                       _FLOOR_NUMBER_TAKEN)
        _assert_unique(conn, "hospital_floors", scope, "name", body["name"], _FLOOR_NAME_TAKEN)
        return _created(conn, request, user, "hospital_floors", "hospital_floor", {
            **scope, "name": body["name"].strip(), "floorNumber": int(body["floorNumber"]),
            "isActive": _active(body, True),
        })


def update_floor(engine, request, user, entry_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        row = _find(conn, "hospital_floors", user.tenant_id, entry_id, "Floor not found")
        _building_allowed(conn, user, str(row["buildingId"]))
        moved = body["buildingId"] != str(row["buildingId"])
        if moved:
            _building_allowed(conn, user, body["buildingId"])
        scope = {"tenantId": user.tenant_id, "buildingId": body["buildingId"]}
        if moved or body["floorNumber"] != row["floorNumber"]:
            _assert_unique(conn, "hospital_floors", scope, "floorNumber", body["floorNumber"],
                           _FLOOR_NUMBER_TAKEN, entry_id)
        if moved or body["name"].strip().lower() != row["name"].strip().lower():
            _assert_unique(conn, "hospital_floors", scope, "name", body["name"],
                           _FLOOR_NAME_TAKEN, entry_id)
        return _updated(conn, request, user, "hospital_floors", "hospital_floor", row, {
            "buildingId": body["buildingId"], "name": body["name"].strip(),
            "floorNumber": int(body["floorNumber"]),
            "isActive": _active(body, row["isActive"]),
        })


def delete_floor(engine, request, user, entry_id: str) -> dict:
    with engine.begin() as conn:
        row = _find(conn, "hospital_floors", user.tenant_id, entry_id, "Floor not found")
        _building_allowed(conn, user, str(row["buildingId"]))
        if _count(conn, "hospital_wards", "floorId", entry_id):
            raise bad_request("Cannot delete a floor that still has wards under it.")
        return _removed(conn, request, user, "hospital_floors", "hospital_floor", row)


# ── Wards ───────────────────────────────────────────────────────────────────

_WARD_TAKEN = "A ward with this name already exists for the floor."


def list_wards(engine, request, user, query, branch_id):
    return _list(engine, request, user, query, "hospital_wards", WARDS, branch_id)


def get_ward(engine, user, entry_id: str) -> dict:
    with engine.connect() as conn:
        row = _find(conn, "hospital_wards", user.tenant_id, entry_id, "Ward not found")
        _floor_allowed(conn, user, str(row["floorId"]))
        return entity(row)


def create_ward(engine, request, user, body: dict) -> dict:
    with engine.begin() as conn:
        _floor_allowed(conn, user, body["floorId"])
        scope = {"tenantId": user.tenant_id, "floorId": body["floorId"]}
        _assert_unique(conn, "hospital_wards", scope, "name", body["name"], _WARD_TAKEN)
        rate = body.get("ratePerDay")
        return _created(conn, request, user, "hospital_wards", "hospital_ward", {
            **scope, "name": body["name"].strip(), "code": _optional(body.get("code")),
            "wardType": _optional(body.get("wardType")),
            "ratePerDay": 0 if rate is None else rate, "isActive": _active(body, True),
        })


def update_ward(engine, request, user, entry_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        row = _find(conn, "hospital_wards", user.tenant_id, entry_id, "Ward not found")
        _floor_allowed(conn, user, str(row["floorId"]))
        moved = body["floorId"] != str(row["floorId"])
        if moved:
            _floor_allowed(conn, user, body["floorId"])
        if moved or body["name"].strip().lower() != row["name"].strip().lower():
            _assert_unique(conn, "hospital_wards",
                           {"tenantId": user.tenant_id, "floorId": body["floorId"]},
                           "name", body["name"], _WARD_TAKEN, entry_id)
        rate = body.get("ratePerDay")
        return _updated(conn, request, user, "hospital_wards", "hospital_ward", row, {
            "floorId": body["floorId"], "name": body["name"].strip(),
            "code": _optional(body.get("code")), "wardType": _optional(body.get("wardType")),
            "ratePerDay": row["ratePerDay"] if rate is None else rate,
            "isActive": _active(body, row["isActive"]),
        })


def delete_ward(engine, request, user, entry_id: str) -> dict:
    with engine.begin() as conn:
        row = _find(conn, "hospital_wards", user.tenant_id, entry_id, "Ward not found")
        _floor_allowed(conn, user, str(row["floorId"]))
        if _count(conn, "procedure_rooms", "wardId", entry_id):
            raise bad_request("Cannot delete a ward that still has rooms under it.")
        return _removed(conn, request, user, "hospital_wards", "hospital_ward", row)


# ── Beds (under a room) ─────────────────────────────────────────────────────

_BED_TAKEN = "A bed with this number already exists for the room."


def _room_in_tenant(conn, user, room_id: str):
    room = _find(conn, "procedure_rooms", user.tenant_id, room_id, "Procedure room not found")
    if room["branchId"]:
        assert_branch_allowed(conn, user, str(room["branchId"]))
    return room


def _assert_bed_masters(engine, tenant_id: str, category: str, features) -> None:
    sets = masters.active_name_sets(engine, tenant_id)
    if category.strip().lower() not in sets["bed_category"]:
        raise bad_request(f'"{category}" is not an active bed category.'
                          " Add it under Bed Categories first.")
    for feature in features or []:
        if feature.strip().lower() not in sets["bed_feature"]:
            raise bad_request(f'"{feature}" is not an active bed feature.'
                              " Add it under Bed Features first.")


def list_beds(engine, request, user, room_id: str, query, branch_id):
    with engine.connect() as conn:
        _room_in_tenant(conn, user, room_id)
    return _list(engine, request, user, query, "hospital_beds", BEDS, branch_id,
                 ['t."roomId" = :room'], {"room": room_id})


def create_bed(engine, request, user, room_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        room = _room_in_tenant(conn, user, room_id)
        if not room["branchId"]:
            raise bad_request(
                "This room has no branch yet — link it to a ward before adding beds.")
        _assert_unique(conn, "hospital_beds", {"tenantId": user.tenant_id, "roomId": room_id},
                       "bedNumber", body["bedNumber"], _BED_TAKEN)
        _assert_bed_masters(engine, user.tenant_id, body["category"], body.get("features"))
        entry_id = insert(conn, "hospital_beds", {
            "tenantId": user.tenant_id, "roomId": room_id, "branchId": room["branchId"],
            "bedNumber": body["bedNumber"].strip(), "status": "Vacant",
            "category": body["category"].strip(),
            "features": json.dumps(body.get("features") or []),
            "isActive": _active(body, True),
        })
        saved = entity(_find(conn, "hospital_beds", user.tenant_id, entry_id, "Bed not found"))
        log(conn, request, user, "CREATE", "hospital_bed", entry_id, None, saved)
        return saved


def _find_bed(conn, user, room_id: str, bed_id: str):
    return _find(conn, "hospital_beds", user.tenant_id, bed_id, "Bed not found",
                 ' AND "roomId" = :room', room=room_id)


def _assert_bed_edit(bed, body: dict) -> None:
    status = body.get("status")
    changing = bool(status) and status != bed["status"]
    held = bed["status"] in IPD_MANAGED
    if changing and status in IPD_MANAGED:
        raise bad_request(f"A bed becomes {status} from IPD Bed Management, not here.")
    if held and changing:
        raise bad_request(f"This bed is {bed['status'].lower()} in IPD;"
                          " change it from IPD Bed Management.")
    if held and body.get("isActive") is False:
        raise bad_request(f"This bed is {bed['status'].lower()} in IPD,"
                          " so it cannot be made inactive.")


def update_bed(engine, request, user, room_id: str, bed_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        _room_in_tenant(conn, user, room_id)
        row = _find_bed(conn, user, room_id, bed_id)
        if body["bedNumber"].strip().lower() != row["bedNumber"].strip().lower():
            _assert_unique(conn, "hospital_beds",
                           {"tenantId": user.tenant_id, "roomId": room_id},
                           "bedNumber", body["bedNumber"], _BED_TAKEN, bed_id)
        _assert_bed_masters(engine, user.tenant_id, body["category"], body.get("features"))
        _assert_bed_edit(row, body)
        before = entity(row)
        values = {"bedNumber": body["bedNumber"].strip(), "category": body["category"].strip(),
                  "isActive": _active(body, row["isActive"])}
        status = body.get("status")
        extra = []
        features = body.get("features") or []
        if features != row["features"]:
            extra.append('features = CAST(:features AS jsonb)')
        if status and status != row["status"]:
            values["status"] = status
            extra.append('"statusNote" = NULL, "statusChangedAt" = now()')
        changed = save(conn, "hospital_beds", row, values)
        if extra:
            sets = ", ".join(extra + ([] if changed else ['"updatedAt" = now()']))
            repo.update_bed_columns(conn, sets, bed_id, features)
        saved = entity(_find_bed(conn, user, room_id, bed_id))
        log(conn, request, user, "UPDATE", "hospital_bed", bed_id, before, saved)
        return saved


def delete_bed(engine, request, user, room_id: str, bed_id: str) -> dict:
    with engine.begin() as conn:
        _room_in_tenant(conn, user, room_id)
        row = _find_bed(conn, user, room_id, bed_id)
        if row["status"] in IPD_MANAGED:
            raise bad_request(f"Cannot delete a bed that is {row['status'].lower()} in IPD.")
        # Soft-deleted rows count too: history must stay readable.
        for table in ("ipd_admissions", "ipd_bed_stays"):
            if repo.has_history(conn, table, bed_id, user.tenant_id):
                raise bad_request("This bed has admission history, so it cannot be deleted."
                                  " Mark it inactive instead.")
        return _removed(conn, request, user, "hospital_beds", "hospital_bed", row)


def bed_board(engine, request, user, filters: dict) -> list[dict]:
    where = ['bed."tenantId" = :tenant', 'bed."deletedAt" IS NULL', "building.id = :building"]
    params = {"tenant": user.tenant_id, "building": filters["buildingId"]}
    with engine.connect() as conn:
        _building_allowed(conn, user, filters["buildingId"])
        for key, column in (("floorId", "floor.id"), ("wardId", "ward.id"),
                            ("roomId", "room.id"), ("category", "bed.category"),
                            ("status", "bed.status")):
            if filters.get(key):
                where.append(f"{column} = :{key}")
                params[key] = filters[key]
        ids = branch_filter_ids(conn, user, request.headers.get("x-active-branch-id"))
        if ids is not None:
            if ids:
                where.append('bed."branchId" = ANY(CAST(:branches AS uuid[]))')
                params["branches"] = ids
            else:
                where.append("1 = 0")
        rows = repo.bed_board_rows(conn, where, params)
    return [entity(row) for row in rows]


# ── Where a room is ─────────────────────────────────────────────────────────

def resolve_room_location(engine, user: User, floor_id: str, ward_id: str | None) -> dict:
    with engine.connect() as conn:
        floor = _find(conn, "hospital_floors", user.tenant_id, floor_id, "Floor not found")
        building = _find(conn, "hospital_buildings", user.tenant_id, str(floor["buildingId"]),
                         "Building not found")
        assert_branch_allowed(conn, user, str(building["branchId"]))
        if ward_id:
            ward = _find(conn, "hospital_wards", user.tenant_id, ward_id, "Ward not found")
            if ward["floorId"] != floor["id"]:
                raise bad_request("The selected ward is not on the selected floor.")
            ward_id = str(ward["id"])
    return {"floorId": str(floor["id"]), "wardId": ward_id or None, "floorName": floor["name"],
            "buildingName": building["name"], "branchId": str(building["branchId"])}
