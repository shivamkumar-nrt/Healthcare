"""Sales, refunds, unclaimed write-offs, inventory ageing, margin and the counselling sheet."""

import math
import re
from datetime import UTC, date, datetime

from app.core import clock
from app.core.pharmacy_common import num, plain
from app.core.pharmacy_stock import multi_location
from app.core.pharmacy_core2 import js, require, total, user_names
from app.core.pharmacy_values import locale_key, round2, utc_today
from app.modules.pharmacy_core2_reports.repository import pharmacy_core2_reports_repository as repo
from app.modules.pharmacy_core2_reports.entity.pharmacy_core2_reports_entity import GROUPINGS  # noqa: F401


def _day_gap(start: str, end: str) -> int:
    return (date.fromisoformat(end[:10]) - date.fromisoformat(start[:10])).days


def unit_labels(row) -> dict:
    return {"salesUnitLabel": row["salesUnitLabel"] or None,
            "purchaseUnitLabel": row["purchaseUnitLabel"] or None,
            "unitsPerPurchaseUnit": max(1, num(row["unitsPerPurchaseUnit"]) or 1)}


# ------------------------------------------------------------------ sales


def company_key(company) -> str:
    return (company or "").strip().lower() or "unknown"


_GROUPERS = {
    "item": lambda r: (r["medicineId"], r["medicineName"]),
    "category": lambda r: (r["category"] or "uncategorised", r["category"] or "Uncategorised"),
    "manufacturer": lambda r: (company_key(r["manufacturer"]),
                               (r["manufacturer"] or "").strip() or "No company"),
    "operator": lambda r: (r["operatorId"] or "unknown", r["operatorName"] or "Unknown operator"),
    "tender": lambda r: (r["tender"], r["tender"]),
    "doctor": lambda r: (r["doctorId"] or "none", r["doctorName"] or "No prescriber"),
    "patient": lambda r: (r["patientId"] or "walkin", r["patientName"] or "Walk-in"),
    "day": lambda r: (r["saleDate"], r["saleDate"]),
    "month": lambda r: (r["saleDate"][:7], r["saleDate"][:7]),
    "department": lambda r: (r["departmentId"] or "none", r["departmentName"] or "No department"),
    "branch": lambda r: (r["branchId"] or "unassigned", r["branchName"] or "Unassigned"),
}
_SUMS = (("grossAmount", "grossAmount"), ("discountAmount", "discountAmount"),
         ("taxableValue", "taxableValue"), ("taxAmount", "taxAmount"),
         ("netAmount", "totalAmount"))


def _empty(key, label) -> dict:
    return {"key": key, "label": label, "billCount": 0, "qty": 0, "grossAmount": 0,
            "discountAmount": 0, "taxableValue": 0, "taxAmount": 0, "netAmount": 0, "cogs": 0,
            "margin": 0, "marginPercent": 0, "_bills": set()}


def _finalise(row: dict) -> dict:
    bills = row.pop("_bills")
    margin = round2(row["taxableValue"] - row["cogs"])
    percent = round2(margin / row["taxableValue"] * 100) if row["taxableValue"] > 0 else 0
    return {**row, "billCount": len(bills), "margin": margin, "marginPercent": percent}


def _group(lines: list, group_by: str) -> dict:
    groups: dict = {}
    totals = _empty("total", "Total")
    for line in lines:
        key, label = _GROUPERS[group_by](line)
        row = groups.get(key) or _empty(key, label)
        if group_by == "item":
            if not row.get("salesUnitLabel"):
                row["salesUnitLabel"] = line["salesUnitLabel"]
            if not row.get("purchaseUnitLabel"):
                row["purchaseUnitLabel"] = line["purchaseUnitLabel"]
                row["unitsPerPurchaseUnit"] = line["unitsPerPurchaseUnit"]
        cost = round2(line["qty"] * line["unitCost"])
        for target in (row, totals):
            target["_bills"].add(line["saleId"])
            target["qty"] += line["qty"]
            for name, source in _SUMS:
                target[name] = round2(target[name] + line[source])
            target["cogs"] = round2(target["cogs"] + cost)
        groups[key] = row
    rows = sorted((_finalise(r) for r in groups.values()),
                  key=lambda r: (-r["netAmount"], locale_key(r["label"])))
    return {"rows": rows, "totals": _finalise(totals)}


def _departments(conn, ids: list) -> dict:
    if not ids:
        return {}
    rows = repo.departments(conn, ids)
    return {str(r["userId"]): (plain("id", r["departmentId"]),
                               r["name"] if r["name"] is not None else r["department"])
            for r in rows}


def sales_report(conn, tenant: str, date_from: str, date_to: str, branch_id=None,
                 group_by: str = "item", manufacturer: str | None = None) -> dict:
    found = repo.sale_lines(conn, tenant, date_from, date_to, branch_id)
    sold = [r for r in found if r["kind"] == "Sale"]
    rx_ids = list({str(r["prescriptionId"]) for r in sold if r["prescriptionId"]})
    doctors = {}
    if rx_ids:
        for r in repo.prescription_doctors(conn, tenant, rx_ids):
            doctors[str(r["id"])] = plain("id", r["doctorId"])
    names = user_names(conn, [*(r["createdBy"] for r in sold), *doctors.values()])
    departments = _departments(conn, list({d for d in doctors.values() if d}))
    lines = []
    for r in sold:
        if r["itemId"] is None:
            continue
        doctor = doctors.get(str(r["prescriptionId"])) if r["prescriptionId"] else None
        department = departments.get(doctor, (None, None)) if doctor else (None, None)
        operator = plain("id", r["createdBy"])
        patient = plain("id", r["patientId"])
        lines.append({
            "saleId": str(r["saleId"]), "saleDate": r["createdAt"].date().isoformat(),
            "medicineId": str(r["medicineId"]), "medicineName": r["medicineName"],
            "category": r["category"], "manufacturer": r["manufacturer"],
            "departmentId": department[0], "departmentName": department[1],
            "operatorId": operator, "operatorName": names.get(operator), "tender": r["tender"],
            "doctorId": doctor, "doctorName": names.get(doctor) if doctor else None,
            "patientId": patient, "patientName": r["customerName"] if patient else None,
            "branchId": plain("id", r["branchId"]), "branchName": r["branchName"],
            "qty": num(r["qty"]), **unit_labels(r), "grossAmount": num(r["subtotal"]),
            "discountAmount": num(r["discountAmount"]),
            "taxableValue": num(r["taxableValue"] if r["taxableValue"] is not None
                                else r["subtotal"]),
            "taxAmount": num(r["gstAmount"]), "totalAmount": num(r["totalAmount"]),
            "unitCost": num(r["unitCost"])})
    company = (manufacturer or "").strip().lower()
    if company:
        lines = [x for x in lines if company_key(x["manufacturer"]) == company]
    adjustments = {r["saleId"]: num(r["saleTotal"]) for r in found if r["kind"] == "Adjustment"}
    return {"period": {"from": date_from, "to": date_to}, "groupBy": group_by,
            **_group(lines, group_by), "adjustmentAmount": round2(sum(adjustments.values()))}


# ------------------------------------------------------------------ refunds and write-offs


def outstanding_refunds(conn, tenant: str, query: dict) -> dict:
    today = utc_today()
    rows = []
    for note in repo.outstanding_credit_notes(conn, tenant, query):
        day = note["noteDate"].isoformat()
        amount = round2(note["totalAmount"])
        refunded = round2(note["refundedAmount"])
        adjusted = round2(note["adjustedAgainstDueAmount"])
        rows.append({
            "creditNoteId": str(note["id"]), "noteNumber": note["noteNumber"], "noteDate": day,
            "patientId": plain("id", note["patientId"]), "customerName": note["customerName"],
            "totalAmount": amount, "refundedAmount": refunded,
            "adjustedAgainstDueAmount": adjusted,
            "outstandingAmount": round2(amount - refunded - adjusted),
            "refundMethod": note["refundMethod"],
            "daysOutstanding": max(0, _day_gap(day, today))})
    owed = total(rows, "outstandingAmount")
    return {"rows": rows, "totalOutstanding": owed,
            "note": "Every credit note has been refunded in full." if not rows else
            f"{len(rows)} credit note(s) worth ₹{js(owed)} are owed to patients."}


def unclaimed_write_offs(conn, tenant: str, query: dict) -> dict:
    rows = []
    for w in repo.unclaimed_write_offs(conn, tenant, query):
        approved = w["approvedAt"]
        rows.append({
            "writeOffId": str(w["id"]), "code": w["code"], "medicineName": w["medicineName"],
            **unit_labels(w), "batchNo": w["batchNo"], "reason": w["reason"],
            "quantity": num(w["quantity"]), "lostValue": round2(w["totalCost"]),
            "approvedAt": approved.astimezone(UTC).date().isoformat() if approved else None,
            "supplierId": plain("id", w["batchSupplier"]), "supplierName": w["supplierName"]})
    lost = total(rows, "lostValue")
    return {"period": {"from": query.get("dateFrom"), "to": query.get("dateTo")}, "rows": rows,
            "totalLostValue": lost,
            "note": "Every approved write-off on supplier stock has a return against its batch."
            if not rows else
            f"{len(rows)} approved write-off(s) worth ₹{js(lost)} were never put to the supplier."
            ' Batches only partly claimed are not listed — this is the "never asked" list.'}


# ------------------------------------------------------------------ inventory ageing

_BUCKETS = (("0–30 days", 0, 31), ("31–60 days", 31, 61), ("61–90 days", 61, 91),
            ("91–180 days", 91, 181), ("181–365 days", 181, 366), ("Over a year", 366, None))


def undated_note(count: int, value) -> str:
    if count == 0:
        return "Every batch on hand has a received date."
    worth = "" if value is None else f" worth ₹{js(value)}"
    return (f"{count} batch(es){worth} have no received date and are not in any bucket above."
            " They are not new stock — they are undated.")


def _gap_or_none(start: str, end: str):
    try:
        return _day_gap(start, end)
    except ValueError:
        return None


def inventory_ageing(conn, tenant: str, as_of: str | None, warehouse_id=None) -> dict:
    as_of = (as_of or "").strip() or utc_today()
    batches = repo.ageing_batches(conn, tenant)
    held = None
    if warehouse_id:
        held = {str(r["batchId"]): num(r["qty"])
                for r in repo.warehouse_held(conn, tenant, warehouse_id)}
    buckets = [{"label": label, "fromDays": low, "toDays": high, "batchCount": 0, "stockQty": 0,
                "stockValue": 0} for label, low, high in _BUCKETS]
    rows, undated, undated_value, quantity, value = [], 0, 0.0, 0, 0.0
    for b in batches:
        batch_id = str(b["id"])
        if held is not None and held.get(batch_id, 0) <= 0:
            continue
        stock = held.get(batch_id, 0) if held is not None else num(b["stockQty"])
        received = clock.iso(b["receivedAt"])[:10] if b["receivedAt"] else None
        # The raw query reads a date as local midnight and writes it back in UTC.
        expiry = b["expiryDate"]
        expiry = clock.iso(datetime(expiry.year, expiry.month, expiry.day))[:10] if expiry else None
        worth = round2(stock * num(b["purchasePrice"]))
        age = _gap_or_none(received, as_of) if received else None
        rows.append({
            "batchId": batch_id, "medicineId": str(b["medicineId"]), "medicineName": b["name"],
            "batchNo": b["batchNo"], "receivedAt": received, "expiryDate": expiry,
            "stockQty": stock, **unit_labels(b), "unitCost": num(b["purchasePrice"]),
            "ageDays": age, "stockValue": worth,
            "daysToExpiry": _gap_or_none(as_of, expiry) if expiry else None})
        quantity += stock
        value += worth
        if age is None:
            undated += 1
            undated_value += worth
            continue
        for bucket in buckets:
            if age >= bucket["fromDays"] and (bucket["toDays"] is None or age < bucket["toDays"]):
                bucket["batchCount"] += 1
                bucket["stockQty"] += stock
                bucket["stockValue"] = round2(bucket["stockValue"] + worth)
                break
    oldest = sorted((r for r in rows if r["ageDays"] is not None), key=lambda r: -r["ageDays"])
    return {"asOf": as_of, "buckets": buckets, "oldest": oldest[:25],
            "totals": {"batchCount": len(rows), "stockQty": quantity, "stockValue": round2(value)},
            "undated": {"batchCount": undated, "stockValue": round2(undated_value),
                        "note": undated_note(undated, round2(undated_value))}}


# ------------------------------------------------------------------ margin


def margin_report(conn, tenant: str, date_from: str, date_to: str, branch_id=None) -> dict:
    items: dict = {}
    unpriced, unpriced_revenue = 0, 0.0
    for r in repo.margin_rows(conn, tenant, date_from, date_to, branch_id):
        revenue = num(r["taxableValue"] if r["taxableValue"] is not None else r["subtotal"])
        if r["unitCost"] is None:
            unpriced += 1
            unpriced_revenue += revenue
            continue
        entry = items.setdefault(str(r["medicineId"]), {
            "medicineName": r["medicineName"], "category": r["category"],
            "salesUnitLabel": r["salesUnitLabel"],
            "purchaseUnitLabel": r["purchaseUnitLabel"] or None,
            "unitsPerPurchaseUnit": max(1, num(r["unitsPerPurchaseUnit"]) or 1),
            "qty": 0, "revenue": 0, "cost": 0})
        entry["qty"] += num(r["qty"])
        entry["revenue"] += revenue
        entry["cost"] += num(r["unitCost"]) * num(r["qty"])
    rows = []
    for medicine_id, entry in items.items():
        revenue, cost = round2(entry["revenue"]), round2(entry["cost"])
        amount = round2(revenue - cost)
        percent = 0
        if cost > 0 and revenue > 0:
            percent = math.floor(amount / revenue * 10000 + 0.5) / 100
        rows.append({"medicineId": medicine_id, **entry, "revenue": revenue, "cost": cost,
                     "marginAmount": amount, "marginPercent": percent})
    rows.sort(key=lambda r: r["marginPercent"])
    revenue, cost = total(rows, "revenue"), total(rows, "cost")
    amount = round2(revenue - cost)
    return {
        "period": {"from": date_from, "to": date_to}, "rows": rows,
        "totals": {"revenue": revenue, "cost": cost, "marginAmount": amount,
                   "marginPercent": round2(amount / revenue * 100) if revenue > 0 else 0},
        "unpriced": {
            "lineCount": unpriced, "revenue": round2(unpriced_revenue),
            "note": "Every line had a batch cost." if not unpriced else
            f"{unpriced} line(s) worth ₹{js(round2(unpriced_revenue))} had no batch cost recorded"
            " and are excluded from the margin above. They are not zero-cost sales."}}


# ------------------------------------------------------------------ counselling

_COLD = re.compile(r"refrigerat|2\s*°?c|cold\s*chain|2\s*-\s*8", re.IGNORECASE)


def _clean(value):
    return (value or "").strip() or None


def _how_to_take(rx: dict, prescription_required: bool) -> str:
    parts = [p for p in (_clean(rx.get("dosage")), _clean(rx.get("frequency")),
                         _clean(rx.get("duration"))) if p]
    extra = _clean(rx.get("instructions"))
    if not parts:
        return extra or ("As directed by your doctor." if prescription_required
                         else "Follow the directions on the pack.")
    joined = ", ".join(parts)
    return f"{joined}. {extra}" if extra else f"{joined}."


def counselling_sheet(conn, tenant: str, sale_id: str) -> dict:
    sale = require(repo.find_sale(conn, tenant, sale_id), "Sale not found")
    items = repo.sale_items(conn, sale_id)
    medicines = {}
    if items:
        medicines = {r["id"]: r for r in repo.counselling_medicines(
            conn, tenant, [str(i["medicineId"]) for i in items])}
    rx, prescriber = {}, None
    if sale["prescriptionId"]:
        for item in repo.prescription_items(conn, sale["prescriptionId"]):
            if item.get("matchedMedicineId"):
                rx[item["matchedMedicineId"]] = item
        prescriber = sale["doctorName"]
    lines = []
    for item in items:
        medicine = medicines.get(item["medicineId"]) or {}
        storage = _clean(medicine.get("storageCondition"))
        lines.append({
            "medicineName": item["medicineName"], "qty": num(item["qty"]),
            "howToTake": _how_to_take(rx.get(item["medicineId"]) or {},
                                      bool(medicine.get("prescriptionRequired"))),
            "watchFor": _clean(medicine.get("sideEffects")),
            "doNotTakeIf": _clean(medicine.get("contraindications")),
            "storageWarning": f"Keep refrigerated — {storage}"
            if storage and _COLD.search(storage) else None})
    notes = []
    if prescriber is None:
        notes.append("This was a counter sale. If you are unsure how to take this, ask the"
                     " pharmacist or your doctor before starting.")
    if any(x["watchFor"] is None for x in lines):
        notes.append('Where nothing is listed under "watch for", it means none is recorded here'
                     " — not that there are none. Ask the pharmacist if you are concerned.")
    if any(x["storageWarning"] is not None for x in lines):
        notes.append("Refrigerated items must go into a fridge as soon as you get home."
                     " Do not freeze.")
    notes.append("Keep all medicines out of reach of children.")
    dispensed = sale["invoiceDate"] or sale["createdAt"].date()
    return {"saleCode": sale["invoiceNumber"] if sale["invoiceNumber"] is not None
            else sale["code"], "dispensedOn": dispensed.isoformat(),
            "pharmacistName": sale["pharmacistName"], "prescriberName": prescriber,
            "lines": lines, "footnotes": notes}


# ------------------------------------------------------------------ prescription conversion


def rx_conversion(conn, tenant: str, query: dict) -> dict:
    found = repo.prescriptions(conn, tenant, query)
    dispensed = set()
    if found:
        dispensed = {r["prescriptionId"] for r in repo.dispensed_prescriptions(
            conn, tenant, [str(r["id"]) for r in found])}
    names = user_names(conn, [r["doctorId"] for r in found])
    groups: dict = {}
    for r in found:
        doctor = plain("id", r["doctorId"])
        group = groups.setdefault(doctor or "none", {
            "doctorId": doctor, "doctorName": names.get(doctor) or "No prescriber",
            "prescriptions": 0, "dispensed": 0})
        group["prescriptions"] += 1
        group["dispensed"] += r["id"] in dispensed

    def percent(done, seen):
        return round2(done / seen * 100) if seen else 0

    rows = sorted(({**g, "conversionPercent": percent(g["dispensed"], g["prescriptions"])}
                   for g in groups.values()),
                  key=lambda g: (-g["prescriptions"], locale_key(g["doctorName"])))
    seen, done = len(found), sum(r["id"] in dispensed for r in found)
    return {"period": {"from": query["dateFrom"], "to": query["dateTo"]}, "rows": rows,
            "totals": {"doctorId": None, "doctorName": "Total", "prescriptions": seen,
                       "dispensed": done, "conversionPercent": percent(done, seen)}}


# ------------------------------------------------------------------ closing stock


def closing_stock(conn, tenant: str, query: dict) -> dict:
    as_of, branch = query["asOfDate"], query.get("branchId")
    by_location = multi_location(conn, tenant)
    branch_scope = branch if branch and by_location else None
    if by_location:
        current = repo.location_balances(conn, tenant, branch_scope)
    else:
        current = repo.batch_balances(conn, tenant)
    movements = repo.movements_after(conn, tenant, as_of, branch_scope)
    balances: dict = {}
    for r in current:
        key = (str(r["medicineId"]), plain("id", r["batchId"]))
        balances[key] = balances.get(key, 0) + num(r["stockQty"])
    for tx in movements:
        key = (str(tx["medicineId"]), plain("id", tx["batchId"]))
        balances[key] = balances.get(key, 0) - (num(tx["newStock"]) - num(tx["previousStock"]))
    held = [(k, v) for k, v in balances.items() if v != 0]
    medicines = {str(r["id"]): r
                 for r in repo.medicines_by_id(conn, tenant, [k[0] for k, _ in held])}
    numbers = {str(r["id"]): r["batchNo"] for r in repo.batch_numbers(
        conn, tenant, [k[1] for k, _ in held if k[1]])}
    for tx in movements:
        if tx["batchId"] and tx.get("batchNo"):
            numbers.setdefault(str(tx["batchId"]), tx["batchNo"])
    rows = []
    for (medicine_id, batch_id), quantity in held:
        medicine = medicines.get(medicine_id) or {}
        cost = num(medicine.get("purchasePrice"))
        rows.append({
            "medicineId": medicine_id, "medicineName": medicine.get("name") or "Unknown",
            "medicineCode": medicine.get("code") or "", "category": medicine.get("categoryText"),
            "batchId": batch_id, "batchNumber": numbers.get(batch_id) if batch_id else None,
            "stockQty": quantity, "salesUnitLabel": medicine.get("salesUnitLabel") or None,
            "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
            "unitsPerPurchaseUnit": max(1, num(medicine.get("unitsPerPurchaseUnit")) or 1),
            "unitCost": cost, "stockValue": round2(quantity * cost)})
    rows.sort(key=lambda r: -r["stockValue"])
    return {"asOfDate": as_of, "branchId": branch, "rows": rows,
            "totals": {"lineCount": len(rows), "stockQty": sum(r["stockQty"] for r in rows),
                       "stockValue": total(rows, "stockValue")},
            "valuationBasis": "current purchase price"}
