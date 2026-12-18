"""Port of blood-bank-storage.service.ts: AREA → UNIT (fridge/freezer) → SHELF."""

from sqlalchemy.engine import Engine

from app.core.blood_bank import codes, core, db, http
from app.core.blood_bank.utils import apply_defined
from app.common.filters.errors import ApiError, bad_request, not_found

TABLE, ENTITY = "blood_bank_storage_locations", "blood_bank_storage_location"
CONFIG = http.page_config(
    sortable=("code", "name", "level", "createdAt"), searchable=("code", "name"),
    filterable={"bloodBankId": ("$eq",), "level": ("$eq", "$in"),
                "parentId": ("$eq", "$null"), "status": ("$eq",)},
    default_sort=(("code", "ASC"),), default_limit=50)
CODE_SERIES = {"AREA": ("STORAGE_AREA", "AR"), "UNIT": ("STORAGE_UNIT", "UN"),
               "SHELF": ("STORAGE_SHELF", "SH")}
# The level a node's parent must have; AREA is a root and has none.
PARENT_LEVEL = {"AREA": None, "UNIT": "AREA", "SHELF": "UNIT"}
# Stock in these states still physically sits in its location.
STOCKED = ("QUARANTINE", "AVAILABLE", "RESERVED", "RETURNED", "REJECTED", "EXPIRED",
           "DISPOSAL_PENDING")


def response(location: dict) -> dict:
    return {
        **{k: location[k] for k in
           ("id", "bloodBankId", "parentId", "level", "code", "name", "status")},
        "configuration": location["configuration"]
        if location["configuration"] is not None else {},
        "createdAt": db.iso(location["createdAt"]),
        "updatedAt": db.iso(location["updatedAt"]),
    }


def _snapshot(location: dict) -> dict:
    return {k: location[k] for k in ("bloodBankId", "parentId", "level", "code", "status")}


def list_locations(request, tenant_id: str):
    with request.app.state.engine.connect() as conn:
        return http.list_page(conn, request, CONFIG, TABLE, tenant_id, response)


def get(engine: Engine, tenant_id: str, location_id: str) -> dict:
    with engine.connect() as conn:
        found = db.find_one(conn, TABLE, tenant_id, id=location_id)
    if not found:
        raise not_found("Storage location not found")
    return response(found)


def _assert_parent(conn, tenant_id: str, dto: dict) -> None:
    level = dto["level"]
    required = PARENT_LEVEL[level]
    if required is None:
        if dto.get("parentId"):
            raise bad_request("An AREA cannot have a parent location")
        return
    if not dto.get("parentId"):
        raise bad_request(f"A {level} must have a parent {required}")
    parent = db.find_one(conn, TABLE, tenant_id, id=dto["parentId"])
    if not parent:
        raise bad_request("Parent location not found")
    if parent["bloodBankId"] != dto["bloodBankId"].lower():
        raise bad_request("Parent location belongs to a different blood bank")
    if parent["level"] != required:
        raise bad_request(f"A {level} must be placed under a {required}, not a {parent['level']}")
    if parent["status"] != "ACTIVE":
        raise ApiError(409, "Parent location is inactive")


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    with engine.begin() as conn:
        tenant, bank, level = ctx.tenant_id, dto["bloodBankId"], dto["level"]
        core.assert_blood_bank(conn, tenant, bank, require_active=True)
        _assert_parent(conn, tenant, dto)
        scope, prefix = CODE_SERIES[level]
        code = codes.first_free_code(
            codes.numbered_codes(lambda: codes.next_number(
                conn, tenant, scope, prefix, yearly=False, pad=3)),
            lambda c: db.find_one(conn, TABLE, tenant, bloodBankId=bank, code=c) is not None)
        with db.unique_conflict("Storage location code already exists in this blood bank"):
            saved = db.insert(conn, TABLE, {
                "tenantId": tenant, "bloodBankId": bank,
                "parentId": None if level == "AREA" else dto.get("parentId"),
                "level": level, "code": code, "name": dto["name"],
                "configuration": dto.get("configuration") or {}, "status": "ACTIVE",
                "createdByUserId": ctx.user_id, "updatedByUserId": ctx.user_id,
            })
        core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None, _snapshot(saved))
        return response(saved)


def _lock(conn, tenant_id: str, location_id: str) -> dict:
    location = db.find_one(conn, TABLE, tenant_id, lock=True, id=location_id)
    if not location:
        raise not_found("Storage location not found")
    return location


def update(engine: Engine, ctx: core.Ctx, location_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        location = _lock(conn, ctx.tenant_id, location_id)
        saved = db.update(conn, TABLE, location, {
            **apply_defined(dto, ("name", "configuration")), "updatedByUserId": ctx.user_id})
        core.audit(conn, ctx, "UPDATE", ENTITY, location_id, _snapshot(location),
                   _snapshot(saved))
        return response(saved)


def _assert_safe_to_deactivate(conn, tenant_id: str, location_id: str) -> None:
    if db.count(conn, TABLE, tenant_id, parentId=location_id, status="ACTIVE"):
        raise ApiError(409, "Deactivate the child locations before this one")
    if db.count(conn, "blood_bank_components", tenant_id, storageLocationId=location_id,
                status=STOCKED):
        raise ApiError(409, "Storage location still holds stock; move it before deactivating")


def set_status(engine: Engine, ctx: core.Ctx, location_id: str, status: str) -> dict:
    with engine.begin() as conn:
        location = _lock(conn, ctx.tenant_id, location_id)
        if status == "INACTIVE":
            _assert_safe_to_deactivate(conn, ctx.tenant_id, location_id)
        elif location["parentId"]:
            parent = db.find_one(conn, TABLE, ctx.tenant_id, id=location["parentId"])
            if not parent or parent["status"] != "ACTIVE":
                raise ApiError(409, "Reactivate the parent location before this one")
        saved = db.update(conn, TABLE, location,
                          {"status": status, "updatedByUserId": ctx.user_id})
        core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, location_id,
                   {"status": location["status"]}, {"status": status})
        return response(saved)
