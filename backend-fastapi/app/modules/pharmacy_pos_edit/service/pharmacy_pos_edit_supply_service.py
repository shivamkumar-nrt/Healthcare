"""Service layer: applyStockSupplyMode and moveGodownStockToHub: what a warehouse-mode switch does to the clinic."""

from datetime import datetime

from fastapi import Request
from sqlalchemy.engine import Connection

from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.core.pharmacy_common import journal, next_code, next_sequence
from app.core.pharmacy_stock import supply_mode, sync_mirror
from app.modules.pharmacy_pos_edit.repository import pharmacy_pos_edit_repository as repo
from app.modules.pharmacy_pos_edit.entity.pharmacy_pos_edit_entity import MOVE_REASON, NEEDS_HUB, OPEN_REQUISITION


def _ids(value) -> str | None:
    return str(value) if value else None


def _codes(conn: Connection, tenant: str, scope: str, count: int) -> list[str]:
    """nextCodes: `count` consecutive codes claimed with one lock."""
    if count <= 0:
        return []
    last = next_sequence(conn, tenant, scope, count)
    return [f"{scope}-{last - count + 1 + i:06d}" for i in range(count)]


def _active_hub(conn: Connection, tenant: str, hub_id) -> dict:
    hub = repo.active_hub(conn, tenant, hub_id)
    if not hub:
        raise bad_request("The hub must be an active pharmacy.")
    return hub


def _hub_rows(conn: Connection, tenant: str, hub_id, batch_ids: list) -> dict:
    """hubBalancesByBatch: the row without a branch first, then the oldest."""
    found: dict = {}
    if not batch_ids:
        return found
    rows = repo.hub_balances(conn, tenant, hub_id,
                             list(dict.fromkeys(str(b) for b in batch_ids)))
    for row in rows:
        key = str(row["batchId"])
        current = found.get(key)
        if not current or (current["warehouseBranchId"] and not row["warehouseBranchId"]):
            found[key] = row
    return found


def move_godown_stock_to_hub(conn: Connection, request: Request, user: User, hub_id) -> dict:
    """Every batch each godown holds goes to the hub as a transfer received on the spot."""
    tenant = user.tenant_id
    hub = _active_hub(conn, tenant, hub_id)
    held = repo.godown_holdings(conn, tenant)
    sources = [s for s in held if s["warehouseId"]]
    transfer_codes = _codes(conn, tenant, "PST", len(sources))
    ledger_codes = _codes(conn, tenant, "STK", len(sources) * 2)
    at_hub = _hub_rows(conn, tenant, hub["id"], [s["batchId"] for s in sources])
    now = datetime.now()
    touched: dict = {}
    units = 0
    for index, source in enumerate(sources):
        quantity = int(source["stockQty"])
        transfer = repo.insert_row(conn, "pharmacy_stock_transfers", {
            "tenantId": tenant, "code": transfer_codes[index], "medicineId": source["medicineId"],
            "batchId": source["batchId"], "sourceWarehouseId": source["warehouseId"],
            "sourceWarehouseBranchId": None, "sourcePharmacyId": None,
            "destinationPharmacyId": hub["id"], "quantity": quantity, "receivedQty": quantity,
            "createdBy": user.id, "receivedBy": user.id, "reason": MOVE_REASON, "notes": None,
            "status": "Received", "dispatchedAt": now, "receivedAt": now})
        price = source["unitCost"] if source["unitCost"] is not None else 0
        common = {"tenantId": tenant, "medicineId": source["medicineId"],
                  "batchId": source["batchId"], "batchNo": source["batchLabel"],
                  "quantity": quantity, "unitPrice": price, "amount": float(price) * quantity,
                  "referenceType": "Manual", "referenceId": str(transfer["id"]),
                  "referenceCode": transfer["code"], "reason": MOVE_REASON, "notes": None,
                  "createdBy": user.id, "warehouseId": source["warehouseId"],
                  "warehouseBranchId": None, "transactionDate": datetime.now()}
        repo.insert_row(conn, "pharmacy_stock_transactions", {
            **common, "code": ledger_codes[index * 2], "type": "Stock Out",
            "previousStock": quantity, "newStock": 0, "pharmacyId": None,
            "destinationPharmacyId": hub["id"]})
        repo.zero_balance(conn, source["id"])
        key = str(source["batchId"])
        destination = at_hub.get(key)
        if not destination:
            destination = repo.insert_row(conn, "pharmacy_stock_balances", {
                "tenantId": tenant, "medicineId": source["medicineId"],
                "batchId": source["batchId"], "locationType": "pharmacy",
                "warehouseBranchId": None, "warehouseId": None, "pharmacyId": hub["id"],
                "departmentStoreId": None, "stockQty": 0})
            at_hub[key] = destination
        previous = int(destination["stockQty"] or 0)
        destination["stockQty"] = previous + quantity
        repo.set_balance(conn, destination["id"], destination["stockQty"])
        repo.insert_row(conn, "pharmacy_stock_transactions", {
            **common, "code": ledger_codes[index * 2 + 1], "type": "Stock In",
            "previousStock": previous, "newStock": destination["stockQty"],
            "pharmacyId": hub["id"]})
        touched[str(source["medicineId"])] = True
        units += quantity
    for medicine_id in touched:
        sync_mirror(conn, tenant, medicine_id)
    if held:
        journal(conn, request, user, "UPDATE", "pharmacy_stock_transfer", hub["id"], None,
                {"movedToHub": str(hub["id"]), "batches": len(held), "units": units,
                 "reason": MOVE_REASON})
    return {"batches": len(held), "units": units}


def _assert_no_open_supply(conn: Connection, tenant: str, *, source_pharmacy=None,
                           godowns: bool = False) -> None:
    """Refuses while requisitions or cartons with the old supplier are open."""
    if not godowns and not source_pharmacy:
        return
    open_requisitions = repo.count_open_requisitions(
        conn, tenant, list(OPEN_REQUISITION), source_pharmacy=source_pharmacy, godowns=godowns)
    open_dispatches = repo.count_open_dispatches(
        conn, tenant, source_pharmacy=source_pharmacy, godowns=godowns)
    if open_requisitions > 0 or open_dispatches > 0:
        raise bad_request(f"{open_requisitions} requisition(s) and {open_dispatches} dispatch(es)"
                          " are still open with the current "
                          f"{'godowns' if godowns else 'hub'}. Finish or cancel them, then switch.")


def _assert_godowns_empty(conn: Connection, tenant: str, next_mode: str) -> None:
    """Leaving godown mode is refused while any godown still holds stock or has work open."""
    held = repo.godown_stock_totals(conn, tenant)
    if held:
        listed = ", ".join(f"{row['name']}: {int(row['qty'])}" for row in held)
        hint = ', or tick "Move all godown stock to the hub" to move it as part of the switch' \
            if next_mode == "hub" else ""
        raise bad_request(f"Godowns still hold stock ({listed}). Send it to the pharmacies"
                          f" first, then switch{hint}.")
    on_road = repo.count_godown_transfers_on_road(conn, tenant)
    if on_road > 0:
        raise bad_request(f"{on_road} transfer(s) from a godown are still on the road. Receive"
                          " or cancel them first.")
    _assert_no_open_supply(conn, tenant, godowns=True)


def _first_godown(conn: Connection, tenant: str) -> dict:
    code = next_code(conn, tenant, "PHW")
    taken = repo.count_main_godowns(conn, tenant)
    return repo.insert_warehouse(conn, {
        "tenantId": tenant, "name": f"Main Godown ({code})" if taken else "Main Godown",
        "code": code, "description": None, "branchId": None, "isActive": True, "isDefault": True})


def _relocate(conn: Connection, tenant: str, location_id, values: dict) -> None:
    """manager.update on a location: always written, updatedAt moved."""
    repo.relocate(conn, tenant, location_id, values)


def apply_supply_mode(conn: Connection, request: Request, user: User, settings: dict,
                      changes: dict, previous_mode: str, previous_hub, move: bool) -> None:
    """Puts the clinic into the mode its settings now name; what it fills in goes to `changes`."""
    tenant = user.tenant_id
    merged = {**settings, **changes}
    if merged["warehouseManagementEnabled"] and not merged["warehouseMode"]:
        raise bad_request("Choose how warehouse management works: Godown or Hub.")
    mode = supply_mode(merged)
    hub_changed = (previous_mode == "hub" and mode == "hub"
                   and _ids(merged["hubPharmacyId"]) != _ids(previous_hub))
    if mode == previous_mode and not hub_changed:
        return
    if previous_mode == "godown" and mode != "godown":
        if mode == "hub" and move:
            if not merged["hubPharmacyId"]:
                raise bad_request(NEEDS_HUB)
            move_godown_stock_to_hub(conn, request, user, merged["hubPharmacyId"])
        _assert_godowns_empty(conn, tenant, mode)
    if (previous_mode == "hub" and mode != "hub") or hub_changed:
        _assert_no_open_supply(conn, tenant, source_pharmacy=_ids(previous_hub))

    if mode == "godown":
        warehouse = _ids(merged["defaultWarehouseId"])
        if warehouse and not repo.active_warehouse(conn, tenant, warehouse):
            warehouse = None
        if not warehouse:
            first = repo.first_warehouse(conn, tenant)
            warehouse = str((first or _first_godown(conn, tenant))["id"])
        changes.update({"defaultWarehouseId": warehouse, "defaultWarehouseBranchId": None,
                        "hubPharmacyId": None})
        active = {str(r["id"]) for r in repo.active_warehouse_ids(conn, tenant)}
        for pharmacy in repo.all_locations(conn, tenant):
            keeps = (pharmacy["stockMode"] == "fed" and pharmacy["warehouseId"] is not None
                     and str(pharmacy["warehouseId"]) in active)
            _relocate(conn, tenant, pharmacy["id"], {
                "stockMode": "fed", "warehouseId": str(pharmacy["warehouseId"]) if keeps
                else warehouse, "parentPharmacyId": None, "allowDirectPurchase": False})
        return

    if mode == "hub":
        if not merged["hubPharmacyId"]:
            raise bad_request(NEEDS_HUB)
        hub = _active_hub(conn, tenant, merged["hubPharmacyId"])
        changes["defaultPharmacyId"] = str(hub["id"])
        _relocate(conn, tenant, hub["id"], {"stockMode": "hub", "warehouseId": None,
                                            "parentPharmacyId": None,
                                            "allowDirectPurchase": False})
        repo.feed_from_hub(conn, tenant, hub["id"])
        return

    changes["hubPharmacyId"] = None
    if previous_mode != "off":
        changes["defaultWarehouseId"] = None
        changes["defaultWarehouseBranchId"] = None
    repo.make_all_independent(conn, tenant)
    default = _ids(merged["defaultPharmacyId"])
    if default and not repo.active_location(conn, tenant, default):
        changes["defaultPharmacyId"] = None
