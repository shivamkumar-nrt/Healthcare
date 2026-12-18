"""Godowns and pharmacy counters."""

from app.core.branches import resolve_scope
from app.common.filters.errors import bad_request, forbidden, not_found
from app.core.pharmacy_common import (assert_record_branch, entity, find, insert, next_code,
                                      update)
from app.core.pharmacy_stock import get_or_create_balance, pos_settings, supply_mode
from app.modules.pharmacy_core2_locations.repository import pharmacy_core2_locations_repository as repo
from app.modules.pharmacy_core2_locations.entity.pharmacy_core2_locations_entity import CONTACT, OPEN_STATUSES



def _trimmed(value) -> str | None:
    return (value or "").strip() or None


def _contacts(body) -> dict:
    out = {}
    for key in CONTACT:
        value = _trimmed(body.get(key))
        out[key] = value.lower() if value and key.lower().endswith("email") else value
    return out


def _given(body, key, fallback):
    value = body.get(key)
    return fallback if value is None else value


def _stock_counts(conn, tenant, column, location_id) -> dict:
    rows = repo.stock_quantities(conn, tenant, column, location_id)
    return {"stockItemCount": sum(1 for r in rows if r["stockQty"] > 0),
            "totalStockQty": sum(r["stockQty"] for r in rows)}


def _name_of(conn, table, tenant, row_id):
    if not row_id:
        return None
    return repo.name_of(conn, table, tenant, row_id)


def _base(row, keys) -> dict:
    seen = entity(row)
    return {k: seen[k] for k in keys}


def warehouse_response(conn, row) -> dict:
    tenant = str(row["tenantId"])
    return {
        **_base(row, ("id", "tenantId", "name", "code", "description", "branchId", *CONTACT,
                      "isActive", "isDefault", "createdAt", "updatedAt")),
        "branchName": _name_of(conn, "branches", tenant, row["branchId"]),
        **_stock_counts(conn, tenant, "warehouseId", row["id"]),
    }


def pharmacy_response(conn, row) -> dict:
    tenant = str(row["tenantId"])
    return {
        **_base(row, ("id", "tenantId", "name", "code", "description", "branchId", "warehouseId",
                      "parentPharmacyId", *CONTACT, "isActive", "isDefault", "createdAt",
                      "updatedAt")),
        "branchName": _name_of(conn, "branches", tenant, row["branchId"]),
        "stockMode": row["stockMode"] or "fed",
        "warehouseName": _name_of(conn, "pharmacy_warehouses", tenant, row["warehouseId"]),
        "parentPharmacyName": _name_of(conn, "pharmacy_locations", tenant,
                                       row["parentPharmacyId"]),
        "allowDirectPurchase": row["allowDirectPurchase"] is True,
        **_stock_counts(conn, tenant, "pharmacyId", row["id"]),
    }


def _rows(conn, table, tenant, include_inactive) -> list:
    return repo.location_rows(conn, table, tenant, include_inactive)


def list_warehouses(conn, tenant, include_inactive) -> list:
    return [warehouse_response(conn, r)
            for r in _rows(conn, "pharmacy_warehouses", tenant, include_inactive)]


def warehouse_options(conn, tenant) -> list:
    return [_base(r, ("id", "name", "code", "branchId", "isDefault"))
            for r in _rows(conn, "pharmacy_warehouses", tenant, False)]


def warehouse_of(conn, tenant, warehouse_id) -> dict:
    row = find(conn, "pharmacy_warehouses", tenant, warehouse_id)
    if not row:
        raise not_found("Warehouse not found")
    return row


def _assert_unique(conn, table, noun, tenant, name, code, exclude=None) -> None:
    found = repo.find_by_name(conn, table, tenant, name.strip().lower())
    if found and str(found["id"]) != exclude:
        raise bad_request(f"{noun} name already exists.")
    wanted = (code or "").strip().upper()
    if not wanted:
        return
    found = repo.find_by_code(conn, table, tenant, wanted)
    if found and str(found["id"]) != exclude:
        raise bad_request(f"{noun} code already exists.")


def _clear_default(conn, table, tenant) -> None:
    for row in repo.default_rows(conn, table, tenant):
        update(conn, table, row, {"isDefault": False})


def _warehouse_branch(conn, tenant, branch_id):
    if not branch_id:
        return None
    if not repo.active_row(conn, "branches", tenant, branch_id):
        raise bad_request("Godown branch must be an active branch.")
    return branch_id


def _held_anywhere(conn, tenant, batch_id) -> bool:
    return repo.held_anywhere(conn, tenant, batch_id)


def ensure_warehouse_balances(conn, tenant, warehouse_id, seed=False) -> None:
    """A balance row per batch at a godown; `seed` hands it stock nobody else holds."""
    if not warehouse_id:
        return
    location = {"type": "warehouse", "warehouseId": str(warehouse_id), "pharmacyId": None,
                "departmentStoreId": None}
    batches = repo.active_medicine_batches(conn, tenant)
    for batch in batches:
        balance = get_or_create_balance(conn, tenant, batch["medicineId"], batch["id"], location)
        if (seed and balance["stockQty"] == 0 and batch["stockQty"] > 0
                and not _held_anywhere(conn, tenant, batch["id"])):
            update(conn, "pharmacy_stock_balances", balance, {"stockQty": batch["stockQty"]})


def create_warehouse(conn, tenant, body) -> dict:
    _assert_unique(conn, "pharmacy_warehouses", "Warehouse", tenant, body["name"],
                   body.get("code"))
    count = repo.count_all(conn, "pharmacy_warehouses", tenant)
    default = _given(body, "isDefault", count == 0)
    if default:
        _clear_default(conn, "pharmacy_warehouses", tenant)
    code = (body.get("code") or "").strip().upper() or next_code(conn, tenant, "PHW")
    row = insert(conn, "pharmacy_warehouses", {
        "tenantId": tenant, "name": body["name"].strip(), "code": code,
        "description": _trimmed(body.get("description")),
        "branchId": _warehouse_branch(conn, tenant, body.get("branchId")),
        **_contacts(body), "isActive": _given(body, "isActive", True), "isDefault": default})
    ensure_warehouse_balances(conn, tenant, row["id"], default)
    return warehouse_response(conn, row)


def update_warehouse(conn, tenant, warehouse_id, body) -> dict:
    row = warehouse_of(conn, tenant, warehouse_id)
    _assert_unique(conn, "pharmacy_warehouses", "Warehouse", tenant, body["name"],
                   body.get("code"), warehouse_id.lower())
    if body.get("isDefault"):
        _clear_default(conn, "pharmacy_warehouses", tenant)
    values = {
        "name": body["name"].strip(),
        "code": (body.get("code") or "").strip().upper() or row["code"],
        "description": _trimmed(body.get("description")), **_contacts(body),
        "isActive": _given(body, "isActive", row["isActive"]),
        "isDefault": _given(body, "isDefault", row["isDefault"])}
    if "branchId" in body:
        values["branchId"] = _warehouse_branch(conn, tenant, body["branchId"])
    # `row` was read before the default was cleared, as the entity was.
    update(conn, "pharmacy_warehouses", row, values)
    ensure_warehouse_balances(conn, tenant, row["id"], row["isDefault"])
    return warehouse_response(conn, row)


def delete_warehouse(conn, tenant, warehouse_id) -> dict:
    row = warehouse_of(conn, tenant, warehouse_id)
    if row["isDefault"]:
        raise bad_request(
            "Default warehouse cannot be deleted. Assign another default warehouse first.")
    used = repo.warehouse_uses(conn, tenant, row["id"])
    if used:
        raise bad_request(
            "Warehouse is in use. Reassign pharmacies and POS settings before deleting it.")
    update(conn, "pharmacy_warehouses", row, {"isActive": False})
    return warehouse_response(conn, row)


# ------------------------------------------------------------------ pharmacies

def assert_multiple(conn, tenant) -> None:
    """Run in its own transaction: the settings row it may create outlives a refusal."""
    if not pos_settings(conn, tenant)["enableMultiplePharmacies"]:
        raise bad_request("Multiple pharmacy management is disabled.")


def pharmacy_of(conn, tenant, pharmacy_id) -> dict:
    row = find(conn, "pharmacy_locations", tenant, pharmacy_id)
    if not row:
        raise not_found("Pharmacy not found")
    return row


def assert_pharmacy_branch(conn, user, pharmacy_id, moving_to=None) -> None:
    branch = repo.pharmacy_branch(conn, pharmacy_id, user.tenant_id)
    assert_record_branch(conn, user, branch)
    assert_record_branch(conn, user, moving_to)


def _posted(conn, tenant, user_id) -> list:
    return [str(r["pharmacyId"]) for r in repo.posted_rows(conn, tenant, user_id)]


def assert_may_manage(conn, user, pharmacy_id) -> None:
    posted = _posted(conn, user.tenant_id, user.id)
    if not posted or pharmacy_id.lower() in posted or resolve_scope(conn, user).tenant_wide:
        return
    raise forbidden("You are posted at another pharmacy, so you cannot change this one."
                    " Ask a clinic admin or someone posted here.")


def list_pharmacies(conn, user, include_inactive) -> list:
    tenant = user.tenant_id
    rows = [pharmacy_response(conn, r)
            for r in _rows(conn, "pharmacy_locations", tenant, include_inactive)]
    scope = resolve_scope(conn, user)
    posted = [] if scope.tenant_wide else _posted(conn, tenant, user.id)
    for row in rows:
        row["canManage"] = scope.tenant_wide or (
            row["branchId"] in scope.branch_ids and (not posted or row["id"] in posted))
    return rows


def _closed_branches(conn, tenant) -> set:
    """Branches whose pharmacy is off or run by an outside operator."""
    rows = repo.branch_modes(conn, tenant)
    return {str(r["id"]) for r in rows if r["mode"] in ("off", "external")}


def pharmacy_options(conn, user) -> list:
    tenant = user.tenant_id
    scope = resolve_scope(conn, user)
    if not scope.tenant_wide and not scope.branch_ids:
        return []
    closed = _closed_branches(conn, tenant)
    posted = [] if scope.tenant_wide else _posted(conn, tenant, user.id)
    out = []
    for r in _rows(conn, "pharmacy_locations", tenant, False):
        branch = str(r["branchId"])
        if branch in closed or (not scope.tenant_wide and branch not in scope.branch_ids):
            continue
        if posted and str(r["id"]) not in posted:
            continue
        mode = r["stockMode"] or "fed"
        out.append({
            **_base(r, ("id", "name", "code", "branchId", "warehouseId", "parentPharmacyId",
                        "isDefault")),
            "stockMode": mode,
            "receivesFromSupplier": r["stockMode"] != "fed" or r["allowDirectPurchase"] is True})
    return out


def get_pharmacy(conn, tenant, pharmacy_id) -> dict:
    return pharmacy_response(conn, pharmacy_of(conn, tenant, pharmacy_id))


def _normalise(mode, warehouse_id, parent_id, self_id) -> dict:
    mode = mode or ("fed" if warehouse_id or parent_id else "independent")
    if mode == "fed":
        if warehouse_id and parent_id:
            raise bad_request(
                "A pharmacy is supplied by one godown or one hub pharmacy, not both.")
        if not warehouse_id and not parent_id:
            raise bad_request("Choose the godown or hub pharmacy that supplies this pharmacy.")
        if self_id and parent_id == self_id:
            raise bad_request("A pharmacy cannot supply itself.")
        return {"stockMode": mode, "warehouseId": warehouse_id, "parentPharmacyId": parent_id,
                "allowDirectPurchase": False}
    return {"stockMode": mode, "warehouseId": None, "parentPharmacyId": None,
            "allowDirectPurchase": False}


def _active(conn, table, tenant, row_id):
    return repo.active_row(conn, table, tenant, row_id)


def _shape(conn, tenant, body, self_id=None) -> dict:
    """How the pharmacy is stocked follows the clinic's warehouse setting, not the form."""
    branch = _active(conn, "branches", tenant, body["branchId"])
    if not branch or branch["type"] not in ("clinic", "branch"):
        raise bad_request("Pharmacy must be linked to an active clinic or branch.")
    settings = pos_settings(conn, tenant)
    mode = supply_mode(settings)
    hub = str(settings["hubPharmacyId"]) if settings["hubPharmacyId"] else None
    default = settings["defaultWarehouseId"]
    stock_mode, warehouse, parent = "fed", None, None
    if mode == "off":
        stock_mode = "independent"
    elif mode == "godown":
        warehouse = body.get("warehouseId") or (str(default) if default else None)
    elif self_id and self_id == hub:
        stock_mode = "hub"
    else:
        parent = hub
    if mode == "hub" and not hub:
        raise bad_request("Set the master pharmacy (hub) in settings before adding pharmacies.")
    # The form's allowDirectPurchase is never passed on, so it always saves as false.
    shape = _normalise(stock_mode, warehouse, parent, self_id)
    if shape["warehouseId"] and not _active(conn, "pharmacy_warehouses", tenant,
                                            shape["warehouseId"]):
        raise bad_request("Linked warehouse must be an active pharmacy warehouse.")
    if shape["parentPharmacyId"]:
        supplier = _active(conn, "pharmacy_locations", tenant, shape["parentPharmacyId"])
        if not supplier:
            raise bad_request("The supplying pharmacy must be an active pharmacy.")
        if supplier["stockMode"] != "hub":
            raise bad_request(f"{supplier['name']} does not supply other pharmacies."
                              " Set it to hub mode first.")
    return shape


def _count(conn, table, where, **params) -> int:
    return repo.count_where(conn, table, where, **params)


def _assert_shape_change(conn, tenant, pharmacy, shape, active) -> None:
    pid = pharmacy["id"]
    if pharmacy["stockMode"] == "hub" and not (shape["stockMode"] == "hub" and active):
        fed = _count(conn, "pharmacy_locations", '"parentPharmacyId" = :p', t=tenant, p=pid)
        if fed > 0:
            raise bad_request(f"{fed} pharmacy(ies) are supplied by this hub. Give them another"
                              " supplier first.")
        if (_count(conn, "pharmacy_requisitions",
                   f'"sourcePharmacyId" = :p AND status IN {OPEN_STATUSES}', t=tenant, p=pid)
                or _count(conn, "pharmacy_dispatch_notes",
                          '"sourcePharmacyId" = :p AND status = \'In Transit\'', t=tenant, p=pid)):
            raise bad_request("This hub has requisitions or dispatches still open. Finish or"
                              " cancel them first.")
    changed = ((pharmacy["stockMode"] or "fed") != shape["stockMode"]
               or any((str(pharmacy[k]) if pharmacy[k] else None) != shape[k]
                      for k in ("warehouseId", "parentPharmacyId")))
    if changed and (
            _count(conn, "pharmacy_requisitions", f'"pharmacyId" = :p AND status IN {OPEN_STATUSES}',
                   t=tenant, p=pid)
            or _count(conn, "pharmacy_dispatch_notes",
                      'status = \'In Transit\' AND ("destinationPharmacyId" = :p OR'
                      ' ("sourcePharmacyId" = :p AND kind = \'return\'))', t=tenant, p=pid)):
        raise bad_request("This pharmacy has requisitions or dispatches still open with its"
                          " supplier. Finish or cancel them before changing who supplies it.")


def create_pharmacy(conn, tenant, body) -> dict:
    shape = _shape(conn, tenant, body)
    name = body["name"]
    _assert_unique(conn, "pharmacy_locations", "Pharmacy", tenant, name, body.get("code"))
    default = body.get("isDefault")
    if default is None:
        default = not repo.count_all(conn, "pharmacy_locations", tenant)
    if default:
        _clear_default(conn, "pharmacy_locations", tenant)
    code = (body.get("code") or "").strip().upper() or next_code(conn, tenant, "PHL")
    row = insert(conn, "pharmacy_locations", {
        "tenantId": tenant, "name": name.strip(), "code": code,
        "description": _trimmed(body.get("description")), "branchId": body["branchId"], **shape,
        "warehouseBranchId": None, **_contacts(body),
        "isActive": _given(body, "isActive", True), "isDefault": default})
    ensure_warehouse_balances(conn, tenant, row["warehouseId"])
    return pharmacy_response(conn, row)


def update_pharmacy(conn, tenant, pharmacy_id, body) -> dict:
    row = pharmacy_of(conn, tenant, pharmacy_id)
    shape = _shape(conn, tenant, body, pharmacy_id.lower())
    active = _given(body, "isActive", row["isActive"])
    _assert_shape_change(conn, tenant, row, shape, active)
    _assert_unique(conn, "pharmacy_locations", "Pharmacy", tenant, body["name"],
                   body.get("code"), pharmacy_id.lower())
    if body.get("isDefault"):
        _clear_default(conn, "pharmacy_locations", tenant)
    update(conn, "pharmacy_locations", row, {
        "name": body["name"].strip(),
        "code": (body.get("code") or "").strip().upper() or row["code"],
        "description": _trimmed(body.get("description")), "branchId": body["branchId"], **shape,
        "warehouseBranchId": None, **_contacts(body), "isActive": active,
        "isDefault": _given(body, "isDefault", row["isDefault"])})
    ensure_warehouse_balances(conn, tenant, row["warehouseId"])
    return pharmacy_response(conn, row)


def delete_pharmacy(conn, tenant, pharmacy_id) -> dict:
    row = pharmacy_of(conn, tenant, pharmacy_id)
    if row["isDefault"]:
        raise bad_request(
            "Default pharmacy cannot be deleted. Assign another default pharmacy first.")
    update(conn, "pharmacy_locations", row, {"isActive": False})
    return pharmacy_response(conn, row)
