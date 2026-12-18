"""Room and bed value lists. Port of procedure-room-masters.service.ts."""

import logging

from sqlalchemy.engine import Engine

from app.core import dto, tabular
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.tabular import row_error_message
from app.modules.procedure_inventory.repository import procedure_inventory_common_repository as repo_cells
from app.modules.procedure_inventory.service import procedure_inventory_common_service as cells
from app.modules.procedure_rooms.dto import procedure_rooms_s_dto as dtos
from app.modules.procedure_rooms.repository import procedure_rooms_masters_repository as repo
from app.modules.procedure_rooms.entity.procedure_rooms_masters_entity import DEFAULTS, GROUPS, KEYS, TYPE
from app.modules.procedure_rooms.service.procedure_rooms_common_service import entity, log

logger = logging.getLogger("klinivate")


def _response(row) -> dict:
    return entity({k: row[k] for k in KEYS})


def _ensure(engine: Engine, tenant_id: str, *categories: str) -> None:
    """Seeds a clinic's defaults for a category it has never had rows in."""
    with engine.begin() as conn:
        for category in categories or dtos.CATEGORIES:
            if repo.has_category(conn, tenant_id, category):
                continue
            for index, name in enumerate(DEFAULTS[category], 1):
                repo.insert_default(conn, tenant_id, category, name, index * 10)


def active_name_sets(engine: Engine, tenant_id: str) -> dict[str, set]:
    _ensure(engine, tenant_id)
    sets = {category: set() for category in dtos.CATEGORIES}
    with engine.connect() as conn:
        for category, name in repo.active_names(conn, tenant_id):
            sets.setdefault(category, set()).add(name.strip().lower())
    return sets


def allowed_name_sets_for_room(engine: Engine, tenant_id: str, room: dict) -> dict[str, set]:
    """The active names plus whatever the room already uses."""
    sets = active_name_sets(engine, tenant_id)
    present = [("room_type", room["type"]), ("room_status", room["status"])]
    present += [("room_feature", f) for f in room["features"] or []]
    present += [("equipment_status", e.get("status")) for e in room["equipment"] or []]
    for category, value in present:
        if value and value.strip():
            sets[category].add(value.strip().lower())
    return sets


def list_options(engine, tenant_id: str, category: str, query: dict):
    _ensure(engine, tenant_id, category)
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_options(conn, query, tenant_id, category)
    return [_response(row) for row in rows], meta, links


def grouped_options(engine, tenant_id: str, active_only: bool) -> dict:
    _ensure(engine, tenant_id)
    with engine.connect() as conn:
        rows = repo.grouped_rows(conn, tenant_id, active_only)
    return {group: [_response(r) for r in rows if r["category"] == category]
            for group, category in zip(GROUPS, dtos.CATEGORIES)}


def _normalize(body: dict) -> dict:
    name = body["name"].strip()
    if not name:
        raise bad_request("Master option name is required.")
    active, order = body.get("isActive"), body.get("sortOrder")
    return {
        "name": name,
        "description": (body.get("description") or "").strip() or None,
        "isActive": True if active is None else active,
        "sortOrder": 0 if order is None else int(order),
    }


def _assert_name_free(conn, tenant_id, category, name: str, exclude: str | None = None):
    found = repo.find_by_name(conn, tenant_id, category, name.strip().lower(), exclude)
    if found:
        raise bad_request("A procedure room master option with this name already exists.")


def _find(conn, tenant_id: str, category: str, option_id: str):
    row = repo.find_one(conn, tenant_id, category, option_id)
    if not row:
        raise not_found("Procedure room master option not found")
    return row


def create_option(engine, request, user: User, category: str, body: dict) -> dict:
    values = _normalize(body)
    with engine.begin() as conn:
        _assert_name_free(conn, user.tenant_id, category, values["name"])
        option_id = repo_cells.insert(conn, "procedure_room_master_options",
                                 {"tenantId": user.tenant_id, "category": category, **values})
        response = _response(_find(conn, user.tenant_id, category, option_id))
        log(conn, request, user, "CREATE", TYPE, option_id, None, response)
    return response


def update_option(engine, request, user, category: str, option_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        row = _find(conn, user.tenant_id, category, option_id)
        old = _response(row)
        values = _normalize(body)
        if values["name"].lower() != row["name"].lower():
            _assert_name_free(conn, user.tenant_id, category, values["name"], option_id)
        repo_cells.save(conn, "procedure_room_master_options", row, values)
        response = _response(_find(conn, user.tenant_id, category, option_id))
        log(conn, request, user, "UPDATE", TYPE, option_id, old, response)
    return response


def delete_option(engine, request, user, category: str, option_id: str) -> dict:
    with engine.begin() as conn:
        response = _response(_find(conn, user.tenant_id, category, option_id))
        repo.soft_delete(conn, option_id)
        log(conn, request, user, "DELETE", TYPE, option_id, response, None)
    return response


def import_template(category: str, file_format: str | None) -> dict:
    return tabular.build_template(
        file_format, f"procedure-room-{category}-import-template", "RoomMasterOptions",
        {"name": DEFAULTS[category][0], "description": "Custom room master option",
         "sortOrder": 10, "isActive": True})


def import_options(engine, request, user, category: str, filename: str, data: bytes) -> dict:
    _ensure(engine, user.tenant_id, category)
    result = {"createdCount": 0, "updatedCount": 0, "successCount": 0, "failureCount": 0,
              "rowErrors": []}
    for index, row in enumerate(tabular.parse_rows(filename, data, ("name",))):
        try:
            body = {
                "name": cells.cell(row, "name"),
                "description": cells.optional_string(row, "description"),
                "sortOrder": cells.optional_integer(row, "sortOrder"),
                "isActive": cells.optional_boolean(row, "isActive"),
            }
            messages = dto.faults(body, dtos.MASTER_OPTION)
            if messages:
                raise bad_request(messages[0])
            with engine.connect() as conn:
                existing = repo.id_by_name(conn, user.tenant_id, category,
                                           body["name"].strip().lower())
            if existing:
                update_option(engine, request, user, category, str(existing), body)
                result["updatedCount"] += 1
            else:
                create_option(engine, request, user, category, body)
                result["createdCount"] += 1
            result["successCount"] += 1
        except Exception as error:  # one bad row must not stop the file
            if not isinstance(error, ApiError):
                logger.error("Room master import row failed", exc_info=error)
            result["failureCount"] += 1
            result["rowErrors"].append({
                "row": index + 2,
                "message": row_error_message(error),
            })
    return result
