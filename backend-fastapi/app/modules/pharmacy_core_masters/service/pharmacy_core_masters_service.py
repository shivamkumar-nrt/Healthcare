"""The catalogue masters: category, brand, manufacturer, salt, unit and the rest."""

from fastapi import Request
from sqlalchemy.engine import Connection

from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.pharmacy_common import conflict, entity, journal, num, num_or_none, scoped_query
from app.common.interceptors.response import iso_utc
from app.modules.pharmacy_core_masters.repository import pharmacy_core_masters_repository as repo
from app.modules.pharmacy_core_masters.entity.pharmacy_core_masters_entity import (
    ITEM_COLUMNS, NESTABLE, TABLE, TEXT_COLUMNS, UNITS)
from app.modules.pharmacy_core_medicines.service.pharmacy_core_medicines_service import resolve_master


def tidy(raw) -> str:
    return " ".join((raw or "").split())


def response(record: dict, item_count: int) -> dict:
    """toMasterResponse; the `...Name` keys exist only when the relation was joined."""
    r = record

    def ident(key):
        return str(r[key]) if r.get(key) else None

    return {
        "id": str(r["id"]), "kind": r["kind"], "name": r["name"], "code": r["code"],
        "description": r["description"], "parentId": ident("parentId"),
        "parentName": r.get("parentName"), "manufacturerId": ident("manufacturerId"),
        "manufacturerName": r.get("manufacturerName"), "unitMeasure": r["unitMeasure"],
        "baseUnitId": ident("baseUnitId"), "baseUnitName": r.get("baseUnitName"),
        "factorToBase": num_or_none(r["factorToBase"]), "sortOrder": num(r["sortOrder"]),
        "isSystem": r["isSystem"] is True, "isActive": r["isActive"] is not False,
        "mergedIntoId": ident("mergedIntoId"), "mergedIntoName": r.get("mergedIntoName"),
        "details": r["details"], "itemCount": item_count, "updatedAt": iso_utc(r["updatedAt"]),
    }


def _usage(conn: Connection, tenant_id: str, kind: str, ids: list[str]) -> dict:
    return repo.usage_counts(conn, tenant_id, kind, ids)


def _seed_units(conn: Connection, tenant_id: str) -> None:
    if repo.has_units(conn, tenant_id):
        return
    for position, (name, code, measure) in enumerate(UNITS, 1):
        repo.insert_unit(conn, {"t": tenant_id, "n": name, "c": code, "m": measure,
                                "o": position * 10})


def list_records(conn: Connection, tenant_id: str, query: dict) -> dict:
    kind = query["kind"]
    if kind == "unit":
        _seed_units(conn, tenant_id)
    page = max(1, int(query.get("page") or 1))
    limit = min(200, max(1, int(query.get("limit") or 50)))
    search = tidy(query.get("search")).lower()
    total, records = repo.list_page(
        conn, tenant_id, kind, include_retired=query.get("includeRetired"),
        parent_id=query.get("parentId"), search=search, limit=limit, offset=(page - 1) * limit)
    counts = _usage(conn, tenant_id, kind, [str(r["id"]) for r in records])
    return {"rows": [response(r, counts.get(str(r["id"]), 0)) for r in records], "total": total,
            "page": page, "limit": limit}


def summary(conn: Connection, tenant_id: str) -> list:
    rows = repo.summary_rows(conn, tenant_id)
    return [{"kind": r["kind"], "count": r["total"]} for r in rows]


def convert(conn: Connection, tenant_id: str, quantity, from_id: str, to_id: str) -> dict:
    units = {str(u["id"]): u for u in repo.all_units(conn, tenant_id)}
    unknown = "That unit is not in the unit master."
    loop = "This unit is defined in a loop. Fix its base unit before converting."

    def factor(unit_id):
        current = units.get(unit_id)
        if not current:
            raise bad_request(unknown)
        total, seen = 1, {unit_id}
        for _ in range(10):
            base = str(current["baseUnitId"]) if current["baseUnitId"] else None
            if not base:
                return total, str(current["id"])
            step = float(current["factorToBase"] or 0)
            if step <= 0:
                raise bad_request(unknown)
            total *= step
            if base in seen:
                raise bad_request(loop)
            seen.add(base)
            current = units.get(base)
            if not current:
                raise bad_request(unknown)
        raise bad_request(loop)

    source, source_base = factor(from_id)
    target, target_base = factor(to_id)
    from_measure, to_measure = units[from_id]["unitMeasure"], units[to_id]["unitMeasure"]
    if from_measure and to_measure and from_measure != to_measure:
        raise bad_request(f"A {from_measure} cannot be converted into a {to_measure}.")
    if source_base != target_base:
        raise bad_request("These two units are not defined against the same base unit, so there is"
                          " no conversion between them.")
    return {"quantity": num(quantity * source / target), "fromUnitId": from_id, "toUnitId": to_id,
            "sourceFactor": num(source), "targetFactor": num(target)}


def _details(kind: str, value) -> dict | None:
    if value is None:
        return None
    kept = {k: v.strip() for k, v in value.items() if isinstance(v, str) and v.strip()}
    if not kept:
        return None
    if kind != "manufacturer":
        raise bad_request("Only a manufacturer carries company details.")
    gstin, pan = kept.get("gstin"), kept.get("pan")
    if gstin and pan and gstin[2:12] != pan:
        raise bad_request("The PAN does not match the GSTIN, whose characters 3–12 are"
                          f" {gstin[2:12]}.")
    return kept


def create(conn: Connection, request, user, dto: dict) -> dict:
    kind, name = dto["kind"], tidy(dto["name"])
    if not name:
        raise bad_request("A name is required.")
    if dto.get("parentId") and kind not in NESTABLE:
        raise bad_request("This list does not nest, so a record in it cannot have a parent.")
    details = _details(kind, dto.get("details"))
    clash = resolve_master(conn, user.tenant_id, kind, name, create=False)
    if clash:
        raise conflict(f'"{clash["name"]}" is already in this list. Use it, or rename it if the'
                       " spelling is wrong.")
    unit = dto.get("unitMeasure")
    values = {
        "tenantId": user.tenant_id, "kind": kind, "name": name,
        "code": (dto.get("code") or "").strip() or None,
        "description": (dto.get("description") or "").strip() or None,
        "parentId": dto.get("parentId"), "manufacturerId": dto.get("manufacturerId"),
        "unitMeasure": unit if unit is not None else ("count" if kind == "unit" else None),
        "baseUnitId": dto.get("baseUnitId"), "factorToBase": dto.get("factorToBase"),
        "details": details, "sortOrder": dto.get("sortOrder") or 0, "createdByUserId": user.id,
    }
    saved = repo.insert_record(conn, values)
    # The journal holds the object NestJS saved: what was written plus the database defaults.
    logged = entity(saved)
    logged["factorToBase"] = values["factorToBase"]
    journal(conn, request, user, "CREATE", "pharmacy_master_record", saved["id"], None, logged)
    return response(saved, 0)


def update_record(conn: Connection, request, user, record_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    record = repo.find_record(conn, tenant, record_id)
    if not record:
        raise not_found("Master record not found.")
    if record["mergedIntoId"]:
        raise bad_request("This record was merged into another one and cannot be edited. Edit the"
                          " one that survived.")
    before = entity(record)
    patch: dict = {}
    if "name" in dto:
        name = tidy(dto["name"])
        if not name:
            raise bad_request("A name is required.")
        if name.lower() != tidy(record["name"]).lower():
            clash = resolve_master(conn, tenant, record["kind"], name, create=False)
            if clash and str(clash["id"]) != str(record["id"]):
                raise conflict(f'"{clash["name"]}" is already in this list.')
        patch["name"] = name
    for key in ("code", "description"):
        if key in dto:
            if not isinstance(dto[key], str):  # NestJS: null.trim() is a 500
                raise ApiError(500, "Internal server error")
            patch[key] = dto[key].strip() or None
    if "parentId" in dto:
        if dto["parentId"] and record["kind"] not in NESTABLE:
            raise bad_request("This list does not nest.")
        if dto["parentId"] == str(record["id"]):
            raise bad_request("A record cannot be its own parent.")
        patch["parentId"] = dto["parentId"]
    if "manufacturerId" in dto:
        patch["manufacturerId"] = dto["manufacturerId"]
    if "unitMeasure" in dto:
        patch["unitMeasure"] = dto["unitMeasure"]
    if "baseUnitId" in dto:
        if dto["baseUnitId"] == str(record["id"]):
            raise bad_request("A unit cannot be defined against itself.")
        patch["baseUnitId"] = dto["baseUnitId"]
    if "factorToBase" in dto:
        patch["factorToBase"] = dto["factorToBase"]
    if "details" in dto:
        patch["details"] = _details(record["kind"], dto["details"])
    if "sortOrder" in dto:
        patch["sortOrder"] = dto["sortOrder"]
    if "isActive" in dto:
        if record["isSystem"] and dto["isActive"] is False:
            raise bad_request("This unit comes with the module and cannot be switched off — items"
                              " count in it. Rename it instead.")
        patch["isActive"] = dto["isActive"]
    saved = repo.update_record(conn, record, patch)
    _propagate_name(conn, tenant, saved)
    after = entity(saved)
    if "factorToBase" in dto:
        after["factorToBase"] = dto["factorToBase"]
    journal(conn, request, user, "UPDATE", "pharmacy_master_record", saved["id"], before, after)
    counts = _usage(conn, tenant, saved["kind"], [str(saved["id"])])
    return response(saved, counts.get(str(saved["id"]), 0))


def delete(conn: Connection, request, user, record_id: str) -> dict:
    tenant = user.tenant_id
    record = repo.find_record(conn, tenant, record_id)
    if not record:
        raise not_found("Master record not found.")

    def count(table, column, extra=""):
        return repo.count_references(conn, tenant, table, column, record_id, extra)

    items = sum(count("pharmacy_medicines", c) for c in ITEM_COLUMNS[record["kind"]])
    if record["isSystem"]:
        raise conflict("This unit comes with the module and items count in it. It cannot be deleted.")
    live = ' AND "mergedIntoId" IS NULL'
    uses = ((items, "item"), (count(TABLE, "parentId", live), "record"),
            (count(TABLE, "manufacturerId", live), "brand"),
            (count(TABLE, "baseUnitId", live), "unit"))
    named = [f"{n} {word if n == 1 else word + 's'}" for n, word in uses if n > 0]
    if named:
        raise conflict(f"In use by {', '.join(named)}. Change those first, or merge this record"
                       " into another.")
    repo.soft_delete_record(conn, tenant, record_id)
    journal(conn, request, user, "DELETE", "pharmacy_master_record", record_id, entity(record), None)
    return {"id": record_id}


def _propagate_name(conn: Connection, tenant_id: str, record: dict) -> None:
    for id_column, text_column in TEXT_COLUMNS.get(record["kind"], ()):
        repo.propagate_name(conn, tenant_id, id_column, text_column, record["id"], record["name"])


def merge(conn: Connection, request, user, record_id: str, into_id: str) -> dict:
    tenant = user.tenant_id
    loser, winner = repo.find_record(conn, tenant, record_id), repo.find_record(conn, tenant, into_id)
    if not loser or not winner:
        raise not_found("Master record not found.")
    ancestors, cursor = [], winner["parentId"]
    for _ in range(10):
        if not cursor:
            break
        ancestors.append(str(cursor))
        parent = repo.find_record(conn, tenant, cursor)
        cursor = parent["parentId"] if parent else None
    if loser["id"] == winner["id"]:
        raise bad_request("A record cannot be merged into itself.")
    if loser["kind"] != winner["kind"]:
        raise bad_request("Both records must be in the same list to be merged.")
    if loser["mergedIntoId"]:
        raise bad_request("That record has already been merged into another one.")
    if winner["mergedIntoId"]:
        raise bad_request("The record being merged into has itself been merged away. Merge into the"
                          " one that survived.")
    if str(loser["id"]) in ancestors:
        raise bad_request("That record sits under the one being merged away, so the merge would"
                          " make it its own parent.")
    moved = 0
    params = {"w": winner["id"], "t": tenant, "l": loser["id"]}
    for column in ITEM_COLUMNS[loser["kind"]]:
        moved += repo.move_items(conn, column, params)
    repo.reparent_children(conn, params)
    repo.update_record(conn, loser, {"mergedIntoId": winner["id"], "isActive": False})
    _propagate_name(conn, tenant, winner)
    journal(conn, request, user, "UPDATE", "pharmacy_master_record", loser["id"],
            {"name": loser["name"], "itemsMoved": moved},
            {"mergedInto": winner["name"], "itemsMoved": moved})
    counts = _usage(conn, tenant, winner["kind"], [str(winner["id"])])
    return {"merged": response(winner, counts.get(str(winner["id"]), 0)), "itemsMoved": moved}


# ---- request-level entry points: connection and transaction handling for the controller


def scope_query(request: Request, user) -> dict:
    with request.app.state.engine.connect() as conn:
        return scoped_query(conn, user, request)


def list_masters(request: Request, user, query: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        return list_records(conn, user.tenant_id, query)


def get_summary(request: Request, user) -> list:
    with request.app.state.engine.connect() as conn:
        return summary(conn, user.tenant_id)


def convert_units(request: Request, user, query: dict) -> dict:
    with request.app.state.engine.connect() as conn:
        return convert(conn, user.tenant_id, query["quantity"], query["fromUnitId"],
                       query["toUnitId"])


def create_master(request: Request, user, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        return create(conn, request, user, dto)


def update_master(request: Request, user, record_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        return update_record(conn, request, user, record_id, dto)


def delete_master(request: Request, user, record_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        return delete(conn, request, user, record_id)


def merge_masters(request: Request, user, record_id: str, into_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        return merge(conn, request, user, record_id, into_id)
