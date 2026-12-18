"""Write-offs and hand stock adjustments: a request moves nothing until it is approved."""

from datetime import datetime

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import pharmacy_auto_post
from app.core import pharmacy_stock as stock
from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_common import (
    entity,
    find,
    insert,
    journal,
    next_code,
    num,
    update,
)
from app.core.pharmacy_supply_stock import (
    assert_pharmacy_operator,
    assert_warehouse_operator,
)
from app.core.pharmacy_values import round2
from app.modules.pharmacy_core_writeoffs.repository import pharmacy_core_writeoffs_repository as repo
from app.modules.pharmacy_core_writeoffs.entity.pharmacy_core_writeoffs_entity import ADJUSTMENTS, WRITE_OFFS


def other_stock_managers(conn: Connection, request: Request, user,
                         feature: str = "pharmacy.inventory", action: str = "stock") -> int:
    """Other active pharmacy-role users holding the permission, in the active branch if any."""
    branch = (request.headers.get("x-active-branch-id") or "").strip()
    return repo.count_other_stock_managers(conn, user.tenant_id, user.id, feature, action, branch)


def _labels(medicine: dict | None) -> dict:
    medicine = medicine or {}
    return {"salesUnitLabel": medicine.get("salesUnitLabel") or None,
            "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
            "unitsPerPurchaseUnit": max(1, int(medicine.get("unitsPerPurchaseUnit") or 1))}


def _medicine(conn, tenant_id: str, medicine_id) -> dict | None:
    return repo.find_medicine(conn, tenant_id, medicine_id)


def user_names(conn: Connection, ids: list) -> dict:
    ids = list(dict.fromkeys(str(i) for i in ids if i))
    if not ids:
        return {}
    names = {}
    for row in repo.profile_names(conn, ids):
        name = " ".join(p for p in (row["firstName"], row["lastName"]) if p).strip()
        if name:
            names[str(row["userId"])] = name
    unnamed = [i for i in ids if i not in names]
    if unnamed:
        for row in repo.user_emails(conn, unnamed):
            if row["email"]:
                names[str(row["id"])] = row["email"]
    return names


# ------------------------------------------------------------------ stock adjustments

def list_adjustments(conn, tenant_id: str, query: dict) -> list:
    rows = repo.list_adjustments(conn, tenant_id, query.get("branchId"), query.get("status"))
    out = []
    for row in rows:
        medicine = _medicine(conn, tenant_id, row["medicineId"])
        out.append({**entity(row), "medicine": None if not medicine else {
            "id": str(medicine["id"]), "salesUnitLabel": medicine["salesUnitLabel"],
            "purchaseUnitLabel": medicine["purchaseUnitLabel"],
            "unitsPerPurchaseUnit": medicine["unitsPerPurchaseUnit"]}})
    return out


def _log(conn, request, user, action: str, kind: str, row: dict) -> None:
    journal(conn, request, user, action, kind, row["id"], None, entity(row))


def request_adjustment(conn, request: Request, user, dto: dict) -> dict:
    tenant = user.tenant_id
    notes = (dto.get("notes") or "").strip() or None
    if dto["reasonCode"] == "Other" and not notes:
        raise bad_request("Say what happened: a note is required when the reason is Other.")
    quantity = int(dto["quantity"])
    batch = find(conn, "pharmacy_medicine_batches", tenant, dto["batchId"])
    if not batch or str(batch["medicineId"]) != dto["medicineId"].lower():
        raise bad_request("Selected batch does not belong to this medicine.")
    assert_pharmacy_operator(conn, user, dto.get("pharmacyId"))
    medicine = _medicine(conn, tenant, batch["medicineId"])
    saved = insert(conn, ADJUSTMENTS, {
        "tenantId": tenant, "code": next_code(conn, tenant, "ADJ"),
        "medicineId": str(batch["medicineId"]),
        "medicineName": medicine["name"] if medicine else "Unknown", "batchId": str(batch["id"]),
        "batchNo": batch["batchNo"], "direction": dto["direction"], "quantity": quantity,
        "reasonCode": dto["reasonCode"], "notes": notes, "status": "Pending",
        "requestedByUserId": user.id, "requestedAt": datetime.now(),
        "warehouseId": dto.get("warehouseId"), "pharmacyId": dto.get("pharmacyId")})
    _log(conn, request, user, "CREATE", "pharmacy_stock_adjustment_request", saved)
    if not dto.get("approveNow"):
        return entity(saved)
    if other_stock_managers(conn, request, user) > 0:
        raise bad_request("Another pharmacy user holds Manage stock, so this adjustment has to"
                          " wait for their approval.")
    return _approve_adjustment(conn, request, user, saved, True)


def decide_adjustment(conn, request: Request, user, request_id: str, dto: dict) -> dict:
    row = find(conn, ADJUSTMENTS, user.tenant_id, request_id, lock=True)
    if not row:
        raise not_found("Stock adjustment request not found")
    if row["status"] != "Pending":
        raise bad_request(f"{row['code']} has already been {row['status'].lower()}.")
    assert_pharmacy_operator(conn, user, row["pharmacyId"])
    if not dto["approve"]:
        saved = update(conn, ADJUSTMENTS, row, {
            "status": "Rejected", "rejectionReason": (dto.get("reason") or "").strip() or None,
            "decidedByUserId": user.id, "decidedAt": datetime.now()})
        _log(conn, request, user, "UPDATE", "pharmacy_stock_adjustment_request", saved)
        return entity(saved)
    own = str(row["requestedByUserId"]) == str(user.id)
    if own and other_stock_managers(conn, request, user) > 0:
        raise bad_request("You raised this adjustment, so another pharmacy user with the Manage"
                          " stock permission has to approve it.")
    return _approve_adjustment(conn, request, user, row, own)


def _adjust_location(conn, tenant_id: str, warehouse_id, pharmacy_id) -> dict | None:
    settings = stock.pos_settings(conn, tenant_id)
    if not settings["enableMultiplePharmacies"]:
        return None
    mode = stock.supply_mode(settings)
    if warehouse_id and mode != "godown":
        raise bad_request("Warehouse management runs a hub: there is no godown." if mode == "hub"
                          else "Warehouse management is off: there is no godown.")
    if bool(warehouse_id) == bool(pharmacy_id):
        raise bad_request("Stock adjustment requires either a warehouse or a pharmacy.")
    if warehouse_id:
        warehouse = stock.warehouse_or_404(conn, tenant_id, warehouse_id)
        if not warehouse["isActive"]:
            raise bad_request("Warehouse must be active.")
        return {"type": "warehouse", "warehouseId": str(warehouse["id"])}
    pharmacy = stock.pharmacy_or_404(conn, tenant_id, pharmacy_id)
    if not pharmacy["isActive"]:
        raise bad_request("Pharmacy must be active.")
    return {"type": "pharmacy", "pharmacyId": str(pharmacy["id"]),
            "warehouseId": str(pharmacy["warehouseId"]) if pharmacy["warehouseId"] else None}


def _approve_adjustment(conn, request: Request, user, row: dict, own: bool) -> dict:
    tenant = user.tenant_id
    medicine = find(conn, "pharmacy_medicines", tenant, row["medicineId"])
    if not medicine:
        raise not_found("Medicine not found")
    how = "self-approved (only stock manager)" if own else "approved"
    reason = " - ".join(p for p in (f"{row['reasonCode']}: {how}", row["notes"]) if p)
    location = _adjust_location(
        conn, tenant, str(row["warehouseId"]) if row["warehouseId"] else None,
        str(row["pharmacyId"]) if row["pharmacyId"] else None)
    batch = find(conn, "pharmacy_medicine_batches", tenant, row["batchId"])
    increase = row["direction"] == "increase"
    if not batch or str(batch["medicineId"]) != str(medicine["id"]):
        raise bad_request("Selected batch does not belong to this medicine.")
    options = {"type": "Adjustment", "referenceType": "Manual", "referenceId": row["id"],
               "referenceCode": row["code"], "reason": reason, "notes": None, "location": location}
    if increase:
        stock.receive_into_batch(conn, user, medicine, batch, row["quantity"], options)
    else:
        stock.apply_batch_delta(conn, user, medicine, batch["id"], row["quantity"], options)
    saved = update(conn, ADJUSTMENTS, row, {
        "status": "Approved", "selfApproved": own, "decidedByUserId": user.id,
        "decidedAt": datetime.now()})
    _log(conn, request, user, "UPDATE", "pharmacy_stock_adjustment_request", saved)
    return entity(saved)


# ------------------------------------------------------------------ write-offs

def approval_rule(conn, request: Request, user) -> dict:
    return {"selfApproval": other_stock_managers(conn, request, user) == 0}


def _write_off_location(conn, user, dto: dict) -> dict | None:
    tenant = user.tenant_id
    warehouse_id, pharmacy_id = dto.get("warehouseId"), dto.get("pharmacyId")
    if not warehouse_id and not pharmacy_id:
        return None
    if warehouse_id and pharmacy_id:
        raise bad_request("Name a godown or a pharmacy for the write-off, not both.")
    settings = stock.pos_settings(conn, tenant)
    if settings["enableMultiplePharmacies"] is not True:
        return None
    if pharmacy_id:
        assert_pharmacy_operator(conn, user, pharmacy_id)
        pharmacy = stock.pharmacy_or_404(conn, tenant, pharmacy_id)
        if not pharmacy["isActive"]:
            raise bad_request("Pharmacy must be active.")
        return {"type": "pharmacy", "pharmacyId": str(pharmacy["id"]),
                "warehouseId": str(pharmacy["warehouseId"]) if pharmacy["warehouseId"] else None}
    mode = stock.supply_mode(settings)
    if mode != "godown":
        raise bad_request("Warehouse management runs a hub: there is no godown." if mode == "hub"
                          else "Warehouse management is off: there is no godown.")
    assert_warehouse_operator(conn, user, warehouse_id)
    warehouse = stock.warehouse_or_404(conn, tenant, warehouse_id)
    if not warehouse["isActive"]:
        raise bad_request("Warehouse must be active.")
    return {"type": "warehouse", "warehouseId": str(warehouse["id"])}


def request_write_off(conn, request: Request, user, dto: dict) -> dict:
    tenant = user.tenant_id
    batch = find(conn, "pharmacy_medicine_batches", tenant, dto["batchId"])
    if not batch:
        raise not_found("Batch not found")
    quantity, number = int(dto["quantity"]), batch["batchNo"]
    if quantity > num(batch["stockQty"]):
        raise bad_request(f"Cannot write off {quantity}; batch {number} holds {batch['stockQty']}.")
    location = _write_off_location(conn, user, dto)
    if location:
        held = stock.batch_balances(conn, tenant, [batch["id"]], location).get(str(batch["id"]), 0)
        if quantity > held:
            raise bad_request(f"Cannot write off {quantity}; only {held} of batch {number} is held"
                              " there.")
    cost = float(batch["purchasePrice"] or 0)
    medicine = _medicine(conn, tenant, batch["medicineId"])
    kind = location["type"] if location else None
    saved = insert(conn, WRITE_OFFS, {
        "tenantId": tenant, "code": next_code(conn, tenant, "WOF"),
        "medicineId": str(batch["medicineId"]), "batchId": str(batch["id"]), "batchNo": number,
        "medicineName": medicine["name"] if medicine else "Unknown",
        "expiryDate": batch["expiryDate"], "quantity": quantity, "unitCost": cost,
        "totalCost": round2(cost * quantity), "reason": dto["reason"], "status": "Pending",
        "requestedByUserId": user.id, "requestedAt": datetime.now(),
        "notes": (dto.get("notes") or "").strip() or None,
        "warehouseId": location["warehouseId"] if kind == "warehouse" else None,
        "pharmacyId": location["pharmacyId"] if kind == "pharmacy" else None})
    _log(conn, request, user, "CREATE", "pharmacy_write_off", saved)
    return entity(saved)


def _held_location(conn, tenant_id: str, batch_id) -> dict | None:
    """Where most of the batch is held."""
    balances = repo.stock_balances_of_batch(conn, tenant_id, batch_id)
    if not balances:
        return None
    holding = sorted(balances, key=lambda b: -num(b["stockQty"]))[0]
    if holding["locationType"] == "pharmacy" and holding["pharmacyId"]:
        parent = holding["warehouseId"]
        if not parent:
            pharmacy = repo.pharmacy_warehouse(conn, tenant_id, holding["pharmacyId"])
            parent = pharmacy["warehouseId"] if pharmacy else None
        return {"type": "pharmacy", "pharmacyId": str(holding["pharmacyId"]),
                "warehouseId": str(parent) if parent else None}
    if holding["locationType"] == "department" and holding["departmentStoreId"]:
        return {"type": "department", "departmentStoreId": str(holding["departmentStoreId"])}
    if holding["warehouseId"]:
        return {"type": "warehouse", "warehouseId": str(holding["warehouseId"])}
    return None


def decide_write_off(conn, request: Request, user, write_off_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    reason = (dto.get("reason") or "").strip()
    if not dto["approve"] and not reason:
        raise bad_request("Give a reason for rejecting this write-off.")
    row = find(conn, WRITE_OFFS, tenant, write_off_id, lock=True)
    if not row:
        raise not_found("Write-off not found")
    if row["status"] != "Pending":
        raise bad_request(f"This write-off has already been {row['status'].lower()}.")
    if row["pharmacyId"]:
        held = {"type": "pharmacy", "pharmacyId": str(row["pharmacyId"]), "warehouseId": None}
    elif row["warehouseId"]:
        held = {"type": "warehouse", "warehouseId": str(row["warehouseId"])}
    else:
        held = _held_location(conn, tenant, row["batchId"])
    if held and held["type"] == "pharmacy":
        assert_pharmacy_operator(conn, user, held["pharmacyId"])
    if held and held["type"] == "warehouse":
        assert_warehouse_operator(conn, user, held["warehouseId"])
    if not dto["approve"]:
        return entity(update(conn, WRITE_OFFS, row, {
            "status": "Rejected", "rejectionReason": reason or None, "approvedByUserId": user.id}))
    own = str(row["requestedByUserId"]) == str(user.id)
    if own and other_stock_managers(conn, request, user) > 0:
        raise bad_request("You raised this write-off, so another pharmacy user with the Manage"
                          " stock permission has to approve it.")
    medicine = find(conn, "pharmacy_medicines", tenant, row["medicineId"])
    if not medicine:
        raise not_found("Medicine not found")
    how = "write-off self-approved (only stock manager)" if own else "write-off approved"
    stock.apply_batch_delta(conn, user, medicine, row["batchId"], row["quantity"], {
        "type": "Write Off", "referenceType": "Write Off", "referenceId": row["id"],
        "referenceCode": row["code"], "reason": f"{row['reason']} {how}", "notes": row["notes"],
        "unitPrice": float(row["unitCost"] or 0), "location": held})
    saved = update(conn, WRITE_OFFS, row, {
        "status": "Approved", "approvedByUserId": user.id, "approvedAt": datetime.now()})
    pharmacy_auto_post.write_off(conn, tenant, saved, user.id)
    _log(conn, request, user, "UPDATE", "pharmacy_write_off", saved)
    return entity(saved)


def list_write_offs(conn, tenant_id: str, query: dict) -> list:
    rows = repo.list_write_offs(conn, tenant_id, query)
    names = user_names(conn, [r[k] for r in rows for k in
                              ("requestedByUserId", "approvedByUserId")])
    out = []
    for raw in rows:
        row = entity(raw)
        approver = row["approvedByUserId"]
        out.append({
            **{k: row[k] for k in (
                "id", "code", "medicineId", "medicineName", "batchId", "batchNo", "expiryDate",
                "quantity", "reason", "status", "requestedByUserId", "requestedAt",
                "approvedByUserId", "approvedAt", "rejectionReason", "notes", "updatedAt")},
            **_labels(_medicine(conn, tenant_id, raw["medicineId"])),
            "unitCost": num(raw["unitCost"]), "totalCost": num(raw["totalCost"]),
            "requestedByName": names.get(row["requestedByUserId"]),
            "approvedByName": names.get(approver) if approver else None})
    return out
