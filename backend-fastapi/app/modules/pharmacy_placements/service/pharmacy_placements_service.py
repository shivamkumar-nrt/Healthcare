"""PharmacyPlacementsService."""

from uuid import UUID

from fastapi import Request

from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed, resolve_scope
from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_common import entity, find, journal
from app.modules.pharmacy_core_storage.service.pharmacy_core_storage_service import _replace
from app.modules.pharmacy_placements.repository import pharmacy_placements_repository as repo
from app.modules.pharmacy_placements.entity.pharmacy_placements_entity import MAXIMUM


def _primary_first(rows: list) -> list:
    return [r for r in rows if r["isPrimary"]] + [r for r in rows if not r["isPrimary"]]


def _medicine(conn, tenant: str, medicine_id: str) -> dict:
    medicine = find(conn, "pharmacy_medicines", tenant, medicine_id)
    if not medicine:
        raise not_found("Medicine not found")
    return medicine


def _present(conn, tenant: str, medicine: dict, branch, rows: list) -> dict:
    ids = list({str(r["storageLocationId"]) for r in rows})
    places = {str(r["id"]): r for r in repo.find_locations(conn, tenant, ids)} if ids else {}
    out = []
    for row in _primary_first(rows):
        place = places.get(str(row["storageLocationId"]))
        out.append({"id": str(row["id"]), "branchId": str(row["branchId"]),
                    "storageLocationId": str(row["storageLocationId"]),
                    "storageFullCode": place["fullCode"] if place else None,
                    "storageName": place["name"] if place else None,
                    "isRefrigerated": place["isRefrigerated"] if place else False,
                    "isActive": place["isActive"] if place else False,
                    "isPrimary": row["isPrimary"],
                    "createdAt": entity({"createdAt": row["createdAt"]})["createdAt"]})
    legacy = medicine["storageLocationId"]
    return {"medicineId": str(medicine["id"]), "branchId": branch and str(branch),
            "legacyStorageLocationId": str(legacy) if legacy else None, "placements": out}


def _rows(conn, tenant: str, medicine_id: str, branch=None) -> list:
    return repo.find_placements(conn, tenant, medicine_id, branch)


def list_for_medicine(conn, user: User, medicine_id: str, query: dict) -> dict:
    tenant = user.tenant_id
    medicine = _medicine(conn, tenant, medicine_id)
    branch = query.get("branchId")
    if branch:
        assert_branch_allowed(conn, user, branch)
    rows = _rows(conn, tenant, medicine_id, branch)
    if not branch:
        scope = resolve_scope(conn, user)
        if not scope.tenant_wide:
            rows = [r for r in rows if str(r["branchId"]) in set(scope.branch_ids)]
    return _present(conn, tenant, medicine, branch, rows)


def _plan(requested: list):
    if len(requested) > MAXIMUM:
        raise bad_request(f"An item can stand on at most {MAXIMUM} shelves in one branch.")
    ids = [r["storageLocationId"] for r in requested]
    if len(set(ids)) != len(ids):
        raise bad_request("The same shelf is listed twice.")
    primaries = sum(1 for r in requested if r.get("isPrimary") is True)
    if primaries > 1:
        raise bad_request("Only one shelf can be the primary shelf in a branch.")
    return [(r["storageLocationId"], i == 0 if primaries == 0 else r.get("isPrimary") is True)
            for i, r in enumerate(requested)]


def replace_for_medicine(conn, request: Request, user: User, medicine_id: str, dto: dict) -> dict:
    tenant, branch = user.tenant_id, dto["branchId"]
    assert_branch_allowed(conn, user, branch)
    rows = _plan(dto["locations"])
    medicine = find(conn, "pharmacy_medicines", tenant, medicine_id, lock=True)
    if not medicine:
        raise not_found("Medicine not found")
    ids = [r[0] for r in rows]
    places = {str(r["id"]): r for r in repo.find_locations(conn, tenant, ids)} if ids else {}
    existing = _rows(conn, tenant, medicine_id, branch)
    already = {str(r["storageLocationId"]) for r in existing}
    for location_id in ids:
        place = places.get(location_id)
        if not place:
            raise not_found("Storage location not found")
        if str(place["branchId"]) != branch:
            raise bad_request(f"{place['fullCode']} belongs to another branch"
                              " — pick a shelf of this branch.")
        if not place["isActive"] and location_id not in already:
            raise bad_request(f"{place['fullCode']} is retired — pick a shelf still in use.")
        if medicine["isRefrigerated"] and not place["isRefrigerated"]:
            raise bad_request(
                f"{medicine['name']} needs cold storage and {place['fullCode']} is not "
                "refrigerated. Pick a refrigerated location, or mark that one refrigerated if "
                "it has a fridge.")
    before = [{"storageLocationId": str(r["storageLocationId"]), "isPrimary": r["isPrimary"]}
              for r in _primary_first(existing)]
    mirror_before = medicine["storageLocationId"]
    # The stored ids are UUID objects, which is what _replace compares against.
    _replace(conn, user, medicine, branch, [(UUID(i), primary) for i, primary in rows])
    after = _primary_first(_rows(conn, tenant, medicine_id, branch))
    journal(conn, request, user, "UPDATE", "PharmacyMedicinePlacement", medicine["id"],
            {"branchId": branch, "placements": before,
             "storageLocationId": str(mirror_before) if mirror_before else None},
            {"branchId": branch,
             "placements": [{"storageLocationId": str(r["storageLocationId"]),
                             "isPrimary": r["isPrimary"]} for r in after],
             "storageLocationId": str(medicine["storageLocationId"])
             if medicine["storageLocationId"] else None})
    return _present(conn, tenant, medicine, branch, after)
