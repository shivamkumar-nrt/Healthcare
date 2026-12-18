"""Port of pharmacy.operations.service.ts (replacements, home delivery, rate rules) and the
rules of pharmacy.rate-schemes.ts."""

import math
from datetime import UTC, datetime

from app.core.branches import assert_branch_allowed
from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.pharmacy_common import entity, find, insert, next_code, num, soft_delete, update
from app.core.pharmacy_values import round2
from app.modules.pharmacy_operations.repository import pharmacy_operations_repository as repo
from app.modules.pharmacy_operations.entity.pharmacy_operations_entity import (
    ACTIVE_SHIPMENTS,
    DELIVERIES,
    REPLACEMENTS,
    RULE_KEYS as _RULE_KEYS,
    RULES,
)

UNDEFINED = object()


def _utc_today() -> str:
    return datetime.now(UTC).date().isoformat()


def rider_move_blocked(row) -> str | None:
    if row.get("mode") == "courier" and row.get("shipmentStatus") in ACTIVE_SHIPMENTS:
        awb = f" (AWB {row['awbNumber']})" if row.get("awbNumber") else ""
        return (f"{row.get('code') or 'This delivery'} is with a courier{awb}. Update it from"
                " Shipping, or mark it returned (RTO) first.")
    return None


# ------------------------------------------------------------------ replacements

def _replacement(row) -> dict:
    seen = entity(row)
    return {**{k: seen[k] for k in ("id", "code", "direction", "replacementDate", "medicineId")},
            "medicineName": row["m_name"], "medicineCode": row["m_code"],
            "batchNo": row["batchNo"], "quantity": row["quantity"],
            "replacementMedicineId": seen["replacementMedicineId"],
            "replacementMedicineName": row["rm_name"],
            "replacementBatchNo": row["replacementBatchNo"], "patientId": seen["patientId"],
            "supplierId": seen["supplierId"], "supplierName": row["s_name"],
            **{k: seen[k] for k in ("counterpartyName", "againstReference", "reason", "status")},
            "goodsValue": round2(num(row["goodsValue"])),
            **{k: seen[k] for k in ("completedAt", "cancelReason", "notes", "createdAt")}}


def list_replacements(conn, tenant, filters) -> list:
    return [_replacement(r) for r in repo.list_replacements(conn, tenant, filters)]


def get_replacement(conn, tenant, row_id) -> dict:
    row = repo.get_replacement(conn, tenant, row_id)
    if not row:
        raise not_found("Replacement not found")
    return _replacement(row)


def assert_replacement_access(conn, user, row_id) -> None:
    row = find(conn, REPLACEMENTS, user.tenant_id, row_id)
    if row and row["branchId"]:
        assert_branch_allowed(conn, user, str(row["branchId"]))


def _medicine(conn, tenant, medicine_id) -> dict:
    row = find(conn, "pharmacy_medicines", tenant, medicine_id)
    if not row:
        raise not_found("Medicine not found")
    return row


def create_replacement(conn, user, body) -> dict:
    tenant = user.tenant_id
    counterparty = (body.get("counterpartyName") or "").strip()
    if not body.get("patientId") and not body.get("supplierId") and not counterparty:
        raise bad_request("Say who the swap is with. A replacement raised against nobody cannot"
                          " be chased, and the register exists to chase them.")
    medicine = _medicine(conn, tenant, body["medicineId"])
    row = insert(conn, REPLACEMENTS, {
        "tenantId": tenant, "code": next_code(conn, tenant, "RPL"),
        "direction": body["direction"], "replacementDate": body["replacementDate"],
        "medicineId": body["medicineId"], "batchNo": body.get("batchNo"),
        "quantity": int(body["quantity"]),
        "replacementMedicineId": body.get("replacementMedicineId"),
        "replacementBatchNo": body.get("replacementBatchNo"),
        "patientId": body.get("patientId"), "supplierId": body.get("supplierId"),
        "counterpartyName": counterparty or None,
        "againstReference": body.get("againstReference"), "reason": body["reason"],
        "status": "Pending",
        "goodsValue": round2(num(medicine["purchasePrice"]) * body["quantity"]),
        "createdByUserId": user.id, "notes": body.get("notes")})
    return get_replacement(conn, tenant, row["id"])


def _replacement_row(conn, tenant, row_id) -> dict:
    row = find(conn, REPLACEMENTS, tenant, row_id, lock=True)
    if not row:
        raise not_found("Replacement not found")
    return row


def complete_replacement(conn, user, row_id, body) -> dict:
    row = _replacement_row(conn, user.tenant_id, row_id)
    if row["status"] != "Pending":
        raise ApiError(409, f"{row['code']} is already {row['status'].lower()}.")
    values = {"status": "Completed", "completedAt": datetime.now(),
              "completedByUserId": user.id}
    values |= {k: body[k] for k in ("replacementBatchNo", "notes") if body.get(k)}
    update(conn, REPLACEMENTS, row, values)
    return get_replacement(conn, user.tenant_id, row_id)


def cancel_replacement(conn, tenant, row_id, reason) -> dict:
    if not (reason or "").strip():
        raise bad_request("Say why the replacement is being cancelled.")
    row = _replacement_row(conn, tenant, row_id)
    if row["status"] == "Completed":
        raise ApiError(409, "That swap has already happened. Raise a fresh replacement in the"
                            " other direction instead.")
    update(conn, REPLACEMENTS, row, {"status": "Cancelled", "cancelReason": reason.strip()})
    return get_replacement(conn, tenant, row_id)


# ------------------------------------------------------------------ deliveries

def delivery_dto(row, items=None) -> dict:
    seen = entity(row)
    out = {k: seen[k] for k in (
        "id", "code", "branchId", "saleId", "patientId", "recipientName", "recipientPhone",
        "address", "pincode", "scheduledFor", "scheduledSlot", "status", "assignedTo",
        "courier", "trackingRef")}
    out |= {"deliveryCharge": round2(num(row["deliveryCharge"])),
            "codAmount": round2(num(row["codAmount"]))}
    out |= {k: seen[k] for k in ("codCollected", "dispatchedAt", "deliveredAt", "failureReason",
                                 "attemptCount", "notes", "createdAt", "updatedAt", "mode",
                                 "courierId", "awbNumber", "shipmentStatus", "expectedBy",
                                 "reorderRequestId")}
    if items is not None:
        out["items"] = items
    return out


def list_deliveries(conn, tenant, filters) -> dict:
    rows = repo.list_deliveries(conn, tenant, filters)
    items: dict = {}
    if rows:
        for item in repo.sale_items(conn, list({str(r["saleId"]) for r in rows})):
            items.setdefault(item["saleId"], []).append(
                {"medicineName": item["medicineName"], "qty": num(item["qty"])})
    return {
        "rows": [delivery_dto(r, items.get(r["saleId"], [])) for r in rows],
        "counts": {s.lower(): sum(1 for r in rows if r["status"] == s)
                   for s in ("Pending", "Dispatched", "Delivered", "Failed")},
        "outstandingCod": round2(sum(num(r["codAmount"]) for r in rows
                                     if r["status"] == "Dispatched" and not r["codCollected"]))}


def create_delivery(conn, user, body) -> dict:
    tenant = user.tenant_id
    sale = find(conn, "pharmacy_pos_sales", tenant, body["saleId"])
    if not sale:
        raise not_found("Sale not found")
    if sale["branchId"]:
        assert_branch_allowed(conn, user, str(sale["branchId"]))
    if repo.open_delivery(conn, tenant, body["saleId"]):
        raise ApiError(409, "A delivery is already open for that bill. Two parcels for one sale"
                            " means the second rider finds nothing to hand over.")
    row = insert(conn, DELIVERIES, {
        "tenantId": tenant, "branchId": sale["branchId"],
        "code": next_code(conn, tenant, "DLV"), "saleId": body["saleId"],
        "patientId": sale["patientId"], "recipientName": body["recipientName"].strip(),
        "recipientPhone": body.get("recipientPhone"), "address": body["address"].strip(),
        "pincode": body.get("pincode"), "scheduledFor": body.get("scheduledFor"),
        "scheduledSlot": body.get("scheduledSlot"), "status": "Pending",
        "assignedTo": body.get("assignedTo"), "courier": body.get("courier"),
        "deliveryCharge": round2(body.get("deliveryCharge") or 0),
        "codAmount": round2(body.get("codAmount") or 0), "createdByUserId": user.id,
        "notes": body.get("notes")})
    out = delivery_dto(row)
    # TypeORM's save returns what it was given, not what the database normalised.
    out["scheduledFor"] = body.get("scheduledFor")
    return out


def move_delivery(conn, user, row_id, body) -> dict:
    row = find(conn, DELIVERIES, user.tenant_id, row_id, lock=True)
    if not row:
        raise not_found("Delivery not found")
    if row["branchId"]:
        assert_branch_allowed(conn, user, str(row["branchId"]))
    if row["status"] in ("Delivered", "Cancelled"):
        raise ApiError(409, f"{row['code']} is already {row['status'].lower()} and cannot be"
                            " changed.")
    blocked = rider_move_blocked(row)
    if blocked:
        raise ApiError(409, blocked)
    status = body["status"]
    if status == "Failed" and not (body.get("failureReason") or "").strip():
        raise bad_request(
            "Say why it did not arrive. A failure with no reason is indistinguishable from a"
            " parcel that walked off, and the pattern in these reasons is the only thing that"
            " says whether the problem is addresses, timing or a rider.")
    if status == "Delivered" and row["status"] != "Dispatched":
        raise bad_request("Dispatch it first. A parcel that jumps straight to delivered has no"
                          " dispatch time, so nobody can say how long it took.")
    values = {"status": status}
    values |= {k: body[k] for k in ("assignedTo", "courier", "trackingRef") if k in body}
    if status == "Dispatched":
        values |= {"dispatchedAt": datetime.now(), "attemptCount": row["attemptCount"] + 1,
                   "mode": "rider", "shipmentStatus": None}
    if status == "Delivered":
        collected = body.get("codCollected")
        values |= {"deliveredAt": datetime.now(),
                   "codCollected": num(row["codAmount"]) > 0 if collected is None else collected}
    if status == "Failed":
        values["failureReason"] = body["failureReason"].strip()
    update(conn, DELIVERIES, row, values)
    return delivery_dto(row)


# ------------------------------------------------------------------ rate rules

def rule_dto(row) -> dict:
    seen = entity(row)
    out = {"id": seen["id"], **{k: seen[k] for k in ("ruleType", "name", "medicineId")},
           "medicineName": row.get("m_name"),
           **{k: seen[k] for k in ("manufacturer", "category", "supplierId")},
           "supplierName": row.get("s_name"),
           **{k: seen[k] for k in ("patientId", "buyQty", "freeQty", "rateBasis")},
           **{k: None if row[k] is None else num(row[k])
              for k in ("discountPercent", "fixedRate")},
           **{k: seen[k] for k in ("validFrom", "validTo", "isActive", "notes")}}
    return out


def list_rules(conn, tenant, filters) -> list:
    return [rule_dto(r) for r in repo.list_rules(conn, tenant, filters)]


def assert_terms(rule) -> None:
    start, end = rule.get("validFrom"), rule.get("validTo")
    if not start or not end:
        raise bad_request("A rule needs a start and an end date. An open-ended scheme is still"
                          " being claimed in March, and the argument about it happens with a"
                          " supplier entitled to refuse.")
    if end < start:
        raise bad_request("The end date is before the start date, so this rule would match"
                          " nothing while looking configured.")
    kind = rule.get("ruleType")
    if kind == "Scheme":
        if not rule.get("buyQty") or not rule.get("freeQty"):
            raise bad_request(
                "A scheme needs both quantities — buy how many, get how many free.")
        return
    if kind == "PartyRate":
        basis = rule.get("rateBasis")
        if basis == "Percent" and rule.get("discountPercent") is None:
            raise bad_request("Set the discount percentage.")
        if basis == "FixedRate" and rule.get("fixedRate") is None:
            raise bad_request("Set the agreed rate.")
        if not basis:
            raise bad_request("Say whether the rate is a percentage off or a fixed price.")
        return
    raise bad_request("Unknown rule type.")


def _echo(row_id, values: dict) -> dict:
    """What save() leaves on the entity: the request's values, not the database's."""
    out = {"id": str(row_id), "medicineName": None, "supplierName": None}
    for key in _RULE_KEYS:
        value = values.get(key)
        if key in ("discountPercent", "fixedRate") and value is not None:
            value = float(value)
        out[key] = value
    return out


def create_rule(conn, user, body) -> dict:
    assert_terms(body)
    values = {k: body[k] for k in _RULE_KEYS if k in body}
    if values.get("isActive") is None:
        values["isActive"] = True
    row = insert(conn, RULES, {"tenantId": user.tenant_id, "createdByUserId": user.id,
                               **{k: v for k, v in values.items() if v is not None}})
    return _echo(row["id"], values)


def update_rule(conn, tenant, row_id, body) -> dict:
    row = find(conn, RULES, tenant, row_id, lock=True)
    if not row:
        raise not_found("Rule not found")
    # Every DTO property overwrites the loaded row, absent ones with undefined.
    assert_terms({k: body.get(k) for k in _RULE_KEYS})
    values = {k: body[k] for k in _RULE_KEYS if k in body}
    update(conn, RULES, row, values)
    out = _echo(row_id, values)
    if "isActive" not in values:
        del out["isActive"]
    return out


def delete_rule(conn, tenant, row_id) -> dict:
    if not find(conn, RULES, tenant, row_id):
        raise not_found("Rule not found")
    soft_delete(conn, RULES, tenant, row_id)
    return {"id": row_id, "deleted": True}


def _as_rule(row) -> dict:
    seen = entity(row)
    out = {k: seen[k] for k in ("id", "ruleType", "name", "medicineId", "manufacturer",
                                "category", "supplierId", "patientId", "buyQty", "freeQty",
                                "rateBasis")}
    out |= {k: None if row[k] is None else num(row[k])
            for k in ("discountPercent", "fixedRate")}
    out |= {k: seen[k] for k in ("validFrom", "validTo", "isActive")}
    return out


def _matches(rule, context) -> bool:
    if not rule["isActive"] or not rule["validFrom"] <= context["on"] <= rule["validTo"]:
        return False
    if rule["medicineId"] and rule["medicineId"] != context["medicineId"]:
        return False
    for key in ("manufacturer", "category"):
        if rule[key] and rule[key].strip().lower() != (context[key] or "").strip().lower():
            return False
    return all(not rule[k] or rule[k] == context[k] for k in ("supplierId", "patientId"))


def _specificity(rule) -> int:
    return (8 * bool(rule["medicineId"]) + 4 * bool(rule["manufacturer"])
            + 2 * bool(rule["category"]) + bool(rule["supplierId"] or rule["patientId"]))


def effective(rules, context) -> tuple:
    found = [r for r in rules if _matches(r, context)]

    def best(kind):
        of_kind = sorted((r for r in found if r["ruleType"] == kind),
                         key=lambda r: (-_specificity(r), r["validTo"]))
        return of_kind[0] if of_kind else None

    return best("Scheme"), best("PartyRate")


def apply_party_rate(list_rate, rule) -> tuple:
    listed = round2(list_rate)
    if rule and rule["rateBasis"] == "FixedRate" and rule["fixedRate"] is not None:
        rate = max(0, round2(rule["fixedRate"]))
        return rate, round2(max(0, listed - rate))
    if rule and rule["rateBasis"] == "Percent" and rule["discountPercent"] is not None:
        rate = max(0, round2(listed - round2(listed * rule["discountPercent"] / 100)))
        return rate, round2(listed - rate)
    return listed, 0


def free_units(quantity, scheme) -> int:
    if not scheme or not scheme["buyQty"] or not scheme["freeQty"] or quantity < scheme["buyQty"]:
        return 0
    return math.floor(quantity / scheme["buyQty"]) * scheme["freeQty"]


def supplier_terms(conn, tenant, query) -> list:
    medicines = repo.medicines_by_ids(conn, tenant, list(set(query["medicineIds"])))
    if not medicines:
        return []
    on = query.get("on") or _utc_today()
    supplier = query["supplierId"]
    rules = [_as_rule(r) for r in repo.supplier_rules(conn, tenant, supplier)]
    out = []
    for medicine in medicines:
        own = [r for r in rules if r["supplierId"] == supplier]
        scheme, party = effective(own, {
            "on": on, "medicineId": str(medicine["id"]),
            "manufacturer": medicine["manufacturer"], "category": medicine["category"],
            "supplierId": supplier, "patientId": None})
        per_unit = max(1, math.trunc(num(medicine["unitsPerPurchaseUnit"]) or 1))
        listed = round2(max(0, round2(num(medicine["purchasePrice"]) * per_unit)))
        out.append({
            "medicineId": str(medicine["id"]), "listRate": listed,
            "contractRate": apply_party_rate(listed, party)[0] if party else None,
            "contract": {k: party[k] for k in ("id", "name", "validTo")} if party else None,
            "scheme": {k: scheme[k] for k in ("id", "name", "buyQty", "freeQty")}
            if scheme and scheme["buyQty"] and scheme["freeQty"] else None})
    return out


def preview(conn, tenant, query) -> dict:
    medicine = _medicine(conn, tenant, query["medicineId"])
    on = query.get("on") or _utc_today()
    rules = [_as_rule(r) for r in repo.active_rules(conn, tenant)]
    scheme, party = effective(rules, {
        "on": on, "medicineId": str(medicine["id"]), "manufacturer": medicine["manufacturer"],
        "category": medicine["category"], "supplierId": query.get("supplierId"),
        "patientId": query.get("patientId")})
    list_rate = num(medicine["sellingPrice"])
    rate, discount = apply_party_rate(list_rate, party)
    return {"medicineId": str(medicine["id"]), "medicineName": medicine["name"],
            "quantity": query["quantity"], "listRate": round2(list_rate), "effectiveRate": rate,
            "discountAmount": discount, "appliedPartyRate": party, "appliedScheme": scheme,
            "freeUnits": free_units(query["quantity"], scheme), "asOn": on}
