"""The storage tree (rooms, racks, shelves, bins) and putting an item on a shelf."""

import re

from app.core.dto import check
from app.core.pharmacy_common import (assert_record_branch, conflict, dto_query, entity, journal,
                                      param_id, scoped_query)
from app.common.filters.errors import bad_request, not_found
from app.modules.pharmacy_core_storage.repository import pharmacy_core_storage_repository as repo
from app.modules.pharmacy_core_storage.dto.pharmacy_core_storage_dto import ASSIGN, CREATE, QUERY, UPDATE
from app.modules.pharmacy_core_storage.entity.pharmacy_core_storage_entity import KIND as _KIND
from app.modules.pharmacy_core_storage.entity.pharmacy_core_storage_entity import (MEDICINE_KIND, MEDICINES, NODE_TYPES,
                                                      PLACEMENTS, TABLE)


def sort_key(full_code) -> str:
    """storageSortKey. The separator is remapped so plain sorting agrees with localeCompare."""
    if not full_code:
        return "￿"
    out = []
    for segment in full_code.split("-"):
        match = re.fullmatch(r"([A-Za-z]*)([0-9]+)", segment)
        out.append(match[1].ljust(4) + match[2].rjust(4, "0") if match else segment.ljust(8))
    return "/".join(out)


def _can_nest(child: str, parent: str | None) -> bool:
    if parent is None:
        return child == "Room"
    return NODE_TYPES.index(child) > NODE_TYPES.index(parent)


def _full_code(chain: list, node: dict) -> str:
    return "-".join(c for c in (n["code"].strip().upper() for n in [*chain, node]) if c)


def _chain(by_id: dict, node: dict) -> list:
    """The ancestors, root first; stops on already-looping data."""
    chain, seen = [], {str(node["id"])}
    cursor = by_id.get(str(node["parentId"])) if node["parentId"] else None
    while cursor and str(cursor["id"]) not in seen:
        seen.add(str(cursor["id"]))
        chain.insert(0, cursor)
        cursor = by_id.get(str(cursor["parentId"])) if cursor["parentId"] else None
    return chain


def _branch_nodes(conn, tenant_id: str, branch_id) -> dict:
    return {str(r["id"]): r for r in repo.branch_nodes(conn, tenant_id, branch_id)}


def _check_band(low, high) -> None:
    if (low is None) != (high is None):
        raise bad_request("Set both ends of the temperature band, or neither.")
    if low is not None and float(low) > float(high):
        raise bad_request("The lower end of the temperature band cannot be above the upper end.")


def list_locations(conn, tenant_id: str, query: dict) -> list:
    rows = repo.list_all(conn, tenant_id, query.get("branchId"), query.get("includeInactive"))
    return [entity(r) for r in sorted(rows, key=lambda r: sort_key(r["fullCode"]))]


def create(conn, request, user, dto: dict) -> dict:
    tenant = user.tenant_id
    parent_id = dto.get("parentId")
    parent = repo.find_location(conn, tenant, parent_id) if parent_id else None
    if parent_id and not parent:
        raise not_found("Parent storage location not found")
    if parent and str(parent["branchId"]) != dto["branchId"]:
        raise bad_request("A storage node must sit in the same branch as its parent.")
    kind = dto["nodeType"]
    if not _can_nest(kind, parent["nodeType"] if parent else None):
        raise bad_request(
            f"A {kind.lower()} cannot sit inside a {parent['nodeType'].lower()}." if parent
            else f"A {kind.lower()} needs a parent — only a room stands on its own.")
    code = dto["code"].strip().upper()
    chain = []
    if parent:
        chain = [*_chain(_branch_nodes(conn, tenant, parent["branchId"]), parent), parent]
    full_code = _full_code(chain, {"code": code})
    if repo.code_taken(conn, tenant, dto["branchId"], full_code):
        raise bad_request(f"{full_code} already exists in this branch.")
    low, high = dto.get("minCelsius"), dto.get("maxCelsius")
    _check_band(low, high)
    refrigerated = dto.get("isRefrigerated")
    saved = repo.insert_location(conn, {
        "tenantId": tenant, "branchId": dto["branchId"], "parentId": parent_id, "nodeType": kind,
        "code": code, "fullCode": full_code, "name": dto["name"].strip(),
        "isRefrigerated": False if refrigerated is None else refrigerated,
        "minCelsius": low, "maxCelsius": high, "isActive": True,
        "notes": (dto.get("notes") or "").strip() or None})
    journal(conn, request, user, "CREATE", _KIND, saved["id"], None,
            {"fullCode": saved["fullCode"], "name": saved["name"]})
    # The saved object still holds the temperatures as the numbers it was given.
    return {**entity(saved), "minCelsius": low, "maxCelsius": high}


def assert_in_scope(conn, user, location_id: str) -> None:
    node = repo.find_location(conn, user.tenant_id, location_id)
    assert_record_branch(conn, user, node["branchId"] if node else None)


def update_location(conn, request, user, location_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    node = repo.find_location(conn, tenant, location_id, lock=True)
    if not node:
        raise not_found("Storage location not found")
    before = {"fullCode": node["fullCode"], "name": node["name"]}
    by_id = _branch_nodes(conn, tenant, node["branchId"])
    key = str(node["id"])
    target = by_id[key] = dict(node)

    if "parentId" in dto:
        wanted = dto["parentId"] or None
        cursor, seen = wanted, set()
        while cursor:
            if cursor == key or cursor in seen:
                raise bad_request("A storage node cannot be moved inside itself.")
            seen.add(cursor)
            above = by_id.get(cursor, {}).get("parentId")
            cursor = str(above) if above else None
        parent = by_id.get(wanted) if wanted else None
        if wanted and not parent:
            raise not_found("Parent storage location not found")
        if not _can_nest(target["nodeType"], parent["nodeType"] if parent else None):
            raise bad_request(f"A {target['nodeType'].lower()} cannot sit there.")
        target["parentId"] = wanted
    if "code" in dto:
        target["code"] = dto["code"].strip().upper()
    if "name" in dto:
        target["name"] = dto["name"].strip()
    for field in ("isRefrigerated", "minCelsius", "maxCelsius"):
        if field in dto:
            target[field] = dto[field]
    _check_band(target["minCelsius"], target["maxCelsius"])
    if "isActive" in dto:
        target["isActive"] = dto["isActive"]
    if "notes" in dto:
        target["notes"] = (dto["notes"] or "").strip() or None

    children: dict = {}
    for other in by_id.values():
        children.setdefault(str(other["parentId"]) if other["parentId"] else None, []).append(other)
    touched, queue = [target], [key]
    while queue:
        for child in children.get(queue.pop(), []):
            touched.append(child)
            queue.append(str(child["id"]))
    for item in touched:
        item["fullCode"] = _full_code(_chain(by_id, item), item)

    columns = ("parentId", "code", "name", "isRefrigerated", "minCelsius", "maxCelsius",
               "isActive", "notes", "fullCode")
    saved = repo.update_location(conn, node, {c: target[c] for c in columns})
    for item in touched[1:]:
        stored = repo.find_location(conn, tenant, item["id"])
        repo.update_location(conn, stored, {"fullCode": item["fullCode"]})
    for item in touched:
        repo.recode_medicines(conn, tenant, item["id"], item["fullCode"])
    journal(conn, request, user, "UPDATE", _KIND, node["id"], before,
            {"fullCode": saved["fullCode"], "name": saved["name"],
             "descendantsRecoded": len(touched) - 1})
    given = {k: dto[k] for k in ("minCelsius", "maxCelsius") if k in dto}
    return {**entity(saved), **given}


def _plural(count: int, one: str, many: str | None = None) -> str:
    return f"{count} {one if count == 1 else many or one + 's'}"


def delete(conn, request, user, location_id: str) -> dict:
    tenant = user.tenant_id
    node = repo.find_location(conn, tenant, location_id, lock=True)
    if not node:
        raise not_found("Storage location not found")

    def count(table, column, soft=True):
        return repo.count_uses(conn, tenant, table, column, location_id, soft)

    uses = [
        (count(TABLE, "parentId"), "location beneath it", "locations beneath it"),
        (count(PLACEMENTS, "storageLocationId", soft=False)
         + count(MEDICINES, "storageLocationId"), "item placement", None),
        (count("pharmacy_temperature_logs", "storageLocationId"), "temperature reading", None),
    ]
    named = [_plural(n, one, many) for n, one, many in uses if n > 0]
    if named:
        raise conflict(f"In use by {', '.join(named)}. Move or remove those first, or retire this"
                       " location instead.")
    repo.soft_delete_location(conn, tenant, location_id)
    journal(conn, request, user, "DELETE", _KIND, location_id,
            {"fullCode": node["fullCode"], "name": node["name"]}, None)
    return {"id": location_id}


# ------------------------------------------------------------------ shelf assignment

def assign(conn, request, user, medicine_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    medicine = repo.find_medicine(conn, tenant, medicine_id, lock=True)
    if not medicine:
        raise not_found("Medicine not found")
    location_id = dto.get("storageLocationId")
    location = None
    if location_id:
        location = repo.find_location(conn, tenant, location_id)
        if not location:
            raise not_found("Storage location not found")
        if not location["isActive"]:
            raise bad_request(f"{location['fullCode']} is retired — pick a shelf still in use.")
        if medicine["isRefrigerated"] and not location["isRefrigerated"]:
            raise bad_request(
                f"{medicine['name']} needs cold storage and {location['fullCode']} is not"
                " refrigerated. Pick a refrigerated location, or mark that one refrigerated if it"
                " has a fridge.")
    before = medicine["storageLocationId"]
    # NestJS answers with the row as first read plus the shelf fields it patched.
    shown = dict(medicine)
    _shelve(conn, user, shown, location)
    old = str(before) if before else None
    new = str(shown["storageLocationId"]) if shown["storageLocationId"] else None
    journal(conn, request, user, "UPDATE", MEDICINE_KIND, medicine["id"],
            {"storageLocationId": old}, {"storageLocationId": new})
    return entity(shown)


def _patch_medicine(conn, medicine: dict, patch: dict) -> None:
    repo.patch_medicine(conn, medicine, patch)
    medicine.update(patch)


def _placements(conn, tenant_id: str, branch_id, medicine_id) -> list:
    return repo.placements(conn, tenant_id, branch_id, medicine_id)


def _shelve(conn, user, medicine: dict, location: dict | None) -> None:
    """applyLegacyShelfAssignment: the single shelf expressed as placements."""
    tenant = medicine["tenantId"]
    if location:
        branch = location["branchId"]
        assert_record_branch(conn, user, branch)
        existing = _placements(conn, tenant, branch, medicine["id"])
        rows = [(location["id"], True)] + [
            (r["storageLocationId"], False) for r in existing
            if not r["isPrimary"] and r["storageLocationId"] != location["id"]]
    else:
        current = medicine["storageLocationId"]
        previous = repo.find_location(conn, tenant, current) if current else None
        if not previous:
            if current:
                _patch_medicine(conn, medicine, {"storageLocationId": None})
            return
        branch = previous["branchId"]
        assert_record_branch(conn, user, branch)
        existing = _placements(conn, tenant, branch, medicine["id"])
        ordered = sorted(existing, key=lambda r: not r["isPrimary"])
        kept = [r for r in ordered if r["storageLocationId"] != previous["id"]]
        # planPlacementSet refuses more than twenty shelves, which empties the branch.
        if len(kept) > 20:
            kept = []
        primary = any(r["isPrimary"] for r in kept)
        rows = [(r["storageLocationId"], r["isPrimary"] if primary else i == 0)
                for i, r in enumerate(kept)]
    _replace(conn, user, medicine, branch, rows)


def _replace(conn, user, medicine: dict, branch, rows: list) -> None:
    """replaceBranchPlacements, then re-mirroring the item-level shelf."""
    tenant = medicine["tenantId"]
    existing = _placements(conn, tenant, branch, medicine["id"])
    wanted = dict(rows)
    for row in existing:
        if row["storageLocationId"] not in wanted:
            repo.delete_placement(conn, tenant, row["id"])
    repo.clear_primary(conn, tenant, branch, medicine["id"])
    kept = {r["storageLocationId"]: r for r in existing if r["storageLocationId"] in wanted}
    for location_id, is_primary in sorted(rows, key=lambda r: r[1]):
        current = kept.get(location_id)
        if current:
            if is_primary:
                repo.set_primary(conn, tenant, current["id"])
            continue
        repo.insert_placement(conn, {
            "tenantId": tenant, "branchId": branch, "medicineId": medicine["id"],
            "storageLocationId": location_id, "isPrimary": is_primary, "createdBy": user.id})
    _mirror(conn, medicine, branch, next((i for i, primary in rows if primary), None))


def _mirror(conn, medicine: dict, branch, primary) -> None:
    """remirrorMedicineShelf."""
    tenant = medicine["tenantId"]
    current = medicine["storageLocationId"]
    here = repo.find_location(conn, tenant, current) if current else None
    chosen = primary
    if not chosen:
        chosen = current
        if current and (not here or here["branchId"] == branch):
            other = repo.other_branch_primary(conn, tenant, medicine["id"], branch)
            chosen = other["l"] if other else None
    shelf = repo.find_location(conn, tenant, chosen) if chosen else None
    patch = {}
    if chosen != current:
        patch["storageLocationId"] = chosen
    if shelf and shelf["fullCode"] != medicine["rackLocation"]:
        patch["rackLocation"] = shelf["fullCode"]
    if patch:
        _patch_medicine(conn, medicine, patch)


# ------------------------------------------------------------------ engine-level entry points

def search(engine, request, user) -> list:
    """GET list: the caller's branch scope, the query validated, then the tree."""
    with engine.connect() as conn:
        raw = scoped_query(conn, user, request, takes_branch=True)
    if "includeInactive" in raw:
        raw["includeInactive"] = bool(raw["includeInactive"])
    query = dto_query(raw, QUERY)
    with engine.connect() as conn:
        return list_locations(conn, user.tenant_id, query)


def create_location(engine, request, user, body: dict) -> dict:
    check(body, CREATE)
    with engine.begin() as conn:
        return create(conn, request, user, body)


def update_in_scope(engine, request, user, location_id: str, body: dict) -> dict:
    check(body, UPDATE)
    param_id(location_id)
    with engine.begin() as conn:
        assert_in_scope(conn, user, location_id)
        return update_location(conn, request, user, location_id, body)


def delete_in_scope(engine, request, user, location_id: str) -> dict:
    with engine.begin() as conn:
        assert_in_scope(conn, user, location_id)
        return delete(conn, request, user, location_id)


def assign_shelf(engine, request, user, medicine_id: str, body: dict) -> dict:
    check(body, ASSIGN)
    param_id(medicine_id)
    with engine.begin() as conn:
        return assign(conn, request, user, medicine_id, body)
