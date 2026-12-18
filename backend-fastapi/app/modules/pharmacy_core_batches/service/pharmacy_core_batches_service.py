"""Batch register and per-item batches, sale and purchase insight, FEFO preview, picking sheet."""

import math
import re
from datetime import UTC, datetime, time, timedelta

from app.core import pharmacy_stock as stock
from app.common.filters.errors import bad_request, not_found
from app.core.jsnum import local_iso
from app.core.pharmacy_common import find, journal, num, update
from app.common.interceptors.response import iso_utc
from app.modules.pharmacy_core_medicines.service.pharmacy_core_medicines_service import find_with_supplier, round2
from app.modules.pharmacy_core_batches.repository import pharmacy_core_batches_repository as repo
from app.modules.pharmacy_core_batches.entity.pharmacy_core_batches_entity import BATCHES as _BATCHES
from app.modules.pharmacy_core_batches.entity.pharmacy_core_batches_entity import BUCKETS
from app.modules.pharmacy_core_batches.entity.pharmacy_core_batches_entity import MEDICINES as _MEDICINES
from app.modules.pharmacy_core_storage.service.pharmacy_core_storage_service import sort_key



def _bucket(days) -> str:
    if days != days or days <= 0:
        return "expired"
    for limit in (30, 60, 90, 180):
        if days <= limit:
            return f"within{limit}"
    return "healthy"


def _raw_date(value) -> str | None:
    """A date column read by a raw query: local midnight, then cut in UTC, as NestJS does."""
    return None if value is None else local_iso(datetime.combine(value, time()))[:10]


def _labels(medicine: dict | None) -> dict:
    m = medicine or {}
    loose = m.get("looseSaleAllowed")
    return {
        "salesUnitLabel": m.get("salesUnitLabel") or None,
        "purchaseUnitLabel": m.get("purchaseUnitLabel") or None,
        "unitsPerPurchaseUnit": max(1, int(m.get("unitsPerPurchaseUnit") or 1)),
        "looseSaleAllowed": True if loose is None else loose,
    }


def _response(batch: dict, available, medicine: dict | None, supplier: str | None,
              flag: dict | None = None) -> dict:
    """toBatchResponse."""
    return {
        "id": str(batch["id"]), "medicineId": str(batch["medicineId"]), **_labels(medicine),
        "batchNo": batch["batchNo"], "expiryDate": str(batch["expiryDate"]),
        "mfgDate": str(batch["mfgDate"]) if batch["mfgDate"] else None,
        "daysToExpiry": stock.days_until(batch["expiryDate"]),
        "isExpired": stock.batch_expired(batch["expiryDate"]),
        "isSellable": stock.sellable(batch, available), "stockQty": num(batch["stockQty"]),
        "availableQty": available, "mrp": num(batch["mrp"]),
        "purchasePrice": num(batch["purchasePrice"]), "sellingPrice": num(batch["sellingPrice"]),
        "supplierId": str(batch["supplierId"]) if batch["supplierId"] else None,
        "supplierName": supplier, "supplierInvoiceNo": batch["supplierInvoiceNo"],
        "receivedAt": local_iso(batch["receivedAt"]), "status": batch["status"],
        "damageFlagReason": flag["reason"] if flag else None,
        "damageFlagQty": flag["quantity"] if flag else 0, "notes": batch["notes"],
    }


def _supplier_name(conn, tenant_id: str, supplier_id) -> str | None:
    row = find(conn, "pharmacy_suppliers", tenant_id, supplier_id) if supplier_id else None
    return row["name"] if row else None


def _damage_flags(conn, tenant_id: str, batch_ids: list) -> dict:
    """Pending damage or recall write-offs: flagged stock that still counts as sellable."""
    rows = repo.damage_flag_rows(conn, tenant_id, batch_ids)
    flags: dict = {}
    for row in rows:
        key = str(row["batchId"])
        old = flags.get(key)
        recall = row["reason"] == "Recall" or (old and old["reason"] == "Recall")
        flags[key] = {
            "reason": "Recall" if recall else (old["reason"] if old else row["reason"]),
            "quantity": (old["quantity"] if old else 0) + num(row["quantity"])}
    return flags


def _item_batches(conn, tenant_id: str, medicine_id) -> list:
    return repo.item_batches(conn, tenant_id, medicine_id)


def list_batches(conn, tenant_id: str, medicine_id: str, query: dict) -> list:
    medicine = find_with_supplier(conn, tenant_id, medicine_id)
    location = stock.stock_scope(conn, tenant_id, query.get("warehouseId"), query.get("pharmacyId"))
    batches = _item_batches(conn, tenant_id, medicine_id)
    ids = [str(b["id"]) for b in batches]
    held = stock.batch_balances(conn, tenant_id, ids, location) if location else None
    flags = _damage_flags(conn, tenant_id, ids)
    out = []
    for batch in sorted(batches, key=stock.fefo_key):
        key = str(batch["id"])
        available = held.get(key, 0) if held is not None else num(batch["stockQty"])
        if query.get("status") and batch["status"] != query["status"]:
            continue
        if query.get("sellableOnly") and not stock.sellable(batch, available):
            continue
        row = _response(batch, available, medicine,
                        _supplier_name(conn, tenant_id, batch["supplierId"]), flags.get(key))
        if held is not None:
            row["atLocation"] = key in held
        out.append(row)
    return out


def register(conn, tenant_id: str, query: dict) -> dict:
    location = stock.stock_scope(conn, tenant_id, query.get("warehouseId"), query.get("pharmacyId"))
    batches = repo.register_batches(conn, tenant_id, query)
    held = stock.batch_balances(conn, tenant_id, [b["id"] for b in batches], location) \
        if location else None
    stocked_only = query.get("withStockOnly") is not False and not query.get("negativeStock")

    rows = []
    for b in batches:
        quantity = held.get(str(b["id"]), 0) if held is not None else num(b["stockQty"])
        if stocked_only and quantity <= 0:
            continue
        days = stock.days_until(b["expiryDate"])
        bucket = _bucket(days)
        if query.get("bucket") and bucket != query["bucket"]:
            continue
        cost = num(b["purchasePrice"])
        rows.append({
            "id": str(b["id"]), "medicineId": str(b["medicineId"]),
            "medicineName": b["medicineName"], "medicineCode": b["medicineCode"],
            "strength": b["strength"], "category": b["category"], "batchNo": b["batchNo"],
            "expiryDate": str(b["expiryDate"]), "daysToExpiry": days, "bucket": bucket,
            "status": b["status"], "stockQty": quantity,
            "salesUnitLabel": b["salesUnitLabel"] or None,
            "purchaseUnitLabel": b["purchaseUnitLabel"] or None,
            "unitsPerPurchaseUnit": max(1, int(b["unitsPerPurchaseUnit"] or 1)),
            "stockValue": round2(quantity * cost), "mrp": num(b["mrp"]), "purchasePrice": cost,
            "supplierId": str(b["supplierId"]) if b["supplierId"] else None,
            "supplierName": b["supplierName"], "supplierInvoiceNo": b["supplierInvoiceNo"],
            "receivedAt": local_iso(b["receivedAt"]), "updatedAt": iso_utc(b["updatedAt"])})

    totals = {k: {"bucket": k, "batchCount": 0, "stockQty": 0, "stockValue": 0} for k in BUCKETS}
    for row in rows:
        entry = totals[row["bucket"]]
        entry["batchCount"] += 1
        entry["stockQty"] += row["stockQty"]
        entry["stockValue"] = round2(entry["stockValue"] + row["stockValue"])
    limit = int(min(max(query.get("limit") or 500, 1), 2000))
    page = max(int(query.get("page") or 1), 1)
    shown = rows[(page - 1) * limit:page * limit]
    return {"rows": shown, "summary": list(totals.values()), "totalCount": len(rows),
            "truncated": len(shown) < len(rows), "page": page, "pageSize": limit}


def create_batch(conn, user, medicine_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    medicine = find(conn, _MEDICINES, tenant, medicine_id)
    if not medicine:
        raise not_found("Medicine not found")
    supplier_id = dto.get("supplierId")
    if supplier_id:
        supplier = find(conn, "pharmacy_suppliers", tenant, supplier_id)
        if not supplier or not supplier["isActive"]:
            raise bad_request("Supplier does not exist in tenant scope.")
    existing = stock.batch_by_number(conn, tenant, medicine_id, dto["batchNo"].strip())
    if existing:
        raise bad_request(
            f"Batch {existing['batchNo']} already exists for this item ({medicine['name']})."
            " Receive stock into that batch instead. The same batch number can still be used on a"
            " different item.")
    fields = ("batchNo", "expiryDate", "mfgDate", "mrp", "purchasePrice", "sellingPrice",
              "supplierId", "supplierInvoiceNo")
    batch = stock.get_or_create_batch(
        conn, tenant, medicine,
        {key: dto.get(key) for key in fields} | {"receivedAt": datetime.now()})
    if dto.get("notes"):
        update(conn, _BATCHES, batch, {"notes": dto["notes"]})
    opening = max(0, int(dto.get("openingQty") or 0))
    if opening > 0:
        location = None
        if stock.pos_settings(conn, tenant)["enableMultiplePharmacies"]:
            location = stock.receiving_location(conn, user, dto.get("warehouseId"),
                                                dto.get("pharmacyId"))
        stock.receive_into_batch(conn, user, dict(medicine), dict(batch), opening, {
            "referenceType": "Manual", "referenceId": batch["id"],
            "referenceCode": medicine["code"], "reason": "Opening stock for new batch",
            "notes": dto.get("notes"), "unitPrice": dto.get("purchasePrice"),
            "location": location})
        # adoptBatchPrices: the item takes the new batch's prices.
        stored = find(conn, _MEDICINES, tenant, medicine_id)
        prices = {key: batch[key] for key in ("mrp", "purchasePrice", "sellingPrice")
                  if num(batch[key]) > 0 and num(batch[key]) != num(medicine[key])}
        update(conn, _MEDICINES, stored, prices)
    saved = find(conn, _BATCHES, tenant, batch["id"])
    return _response(saved, num(saved["stockQty"]), medicine,
                     _supplier_name(conn, tenant, saved["supplierId"]))


def update_batch(conn, request, user, medicine_id: str, batch_id: str, dto: dict) -> dict:
    tenant = user.tenant_id
    batch = find(conn, _BATCHES, tenant, batch_id, lock=True)
    if not batch or str(batch["medicineId"]) != medicine_id.lower():
        raise not_found("Batch not found")

    def prices(row):
        return {"batchNo": row["batchNo"], "mrp": num(row["mrp"]),
                "sellingPrice": num(row["sellingPrice"]),
                "purchasePrice": num(row["purchasePrice"])}

    before = prices(batch)
    for key in ("expiryDate", "mfgDate"):
        if key in dto and (dto[key] or None) != (str(batch[key]) if batch[key] else None):
            raise bad_request("Expiry and manufacture date are changed through a batch correction,"
                              " which another user approves.")
    patch = {k: dto[k] for k in ("mrp", "purchasePrice", "sellingPrice", "notes") if k in dto}
    if "status" in dto:
        if dto["status"] == "Active" and stock.batch_expired(batch["expiryDate"]):
            raise bad_request(f"Batch {batch['batchNo']} has expired and cannot be returned to"
                              " active stock.")
        patch["status"] = dto["status"]
    after = prices({**batch, **patch})
    if after["mrp"] > 0 and after["sellingPrice"] > after["mrp"] + 0.001:
        raise bad_request(f"Selling price ₹{after['sellingPrice']:.2f} is above the MRP"
                          f" ₹{after['mrp']:.2f} of batch {batch['batchNo']}.")
    update(conn, _BATCHES, batch, patch)
    if before != after:
        journal(conn, request, user, "UPDATE", "medicine_batch", batch["id"], before, after)
    stock.sync_mirror(conn, tenant, medicine_id)
    saved = find(conn, _BATCHES, tenant, batch_id)
    medicine = find(conn, _MEDICINES, tenant, medicine_id)
    return _response(saved, num(saved["stockQty"]), medicine,
                     _supplier_name(conn, tenant, saved["supplierId"]))


# ------------------------------------------------------------------ insights

def sale_insight(conn, tenant_id: str, medicine_id: str, patient_id: str | None) -> dict:
    medicine = find_with_supplier(conn, tenant_id, medicine_id)

    def last_sale(patient=None):
        row = repo.last_sale(conn, tenant_id, medicine_id, patient)
        if not row:
            return None
        # A raw read: the stored wall clock is taken as local time.
        return {"invoiceNumber": row["invoiceNumber"], "code": str(row["code"]),
                "soldAt": local_iso(row["soldAt"]), "customerName": row["customerName"],
                "unitPrice": num(row["unitPrice"]),
                "discountPercent": num(row["discountPercent"])}

    receipt = repo.last_receipt(conn, tenant_id, medicine_id)
    purchase = None
    if receipt:
        rate = num(receipt["billRate"])
        rate = rate if rate > 0 else num(receipt["unitPrice"])
        purchase = {
            "receiptDate": _raw_date(receipt["receiptDate"]),
            "supplierName": receipt["supplierName"],
            "unitCost": round2(rate / max(1, int(medicine["unitsPerPurchaseUnit"] or 1)))}
    return {"lastSale": last_sale(),
            "lastSaleToPatient": last_sale(patient_id) if patient_id else None,
            "lastPurchase": purchase}


def purchase_insight(conn, tenant_id: str, medicine_id: str) -> dict:
    medicine = find_with_supplier(conn, tenant_id, medicine_id)
    receipts = repo.recent_receipts(conn, tenant_id, medicine_id)

    def maybe(value):
        return None if value is None else num(value)

    purchases = [{
        "receiptId": str(r["receiptId"]), "receiptCode": str(r["receiptCode"]),
        "receiptDate": _raw_date(r["receiptDate"]),
        "supplierId": str(r["supplierId"]) if r["supplierId"] else None,
        "supplierName": r["supplierName"], "supplierInvoiceNo": r["supplierInvoiceNo"],
        "batchNo": r["batchNo"], "expiryDate": _raw_date(r["expiryDate"]),
        "chargedQty": num(r["chargedQty"]), "freeQty": num(r["freeQty"]),
        "billRate": maybe(r["billRate"]), "unitPrice": num(r["unitPrice"]),
        "discountPercent": maybe(r["discountPercent"]),
        "schemePercent": maybe(r["schemePercent"]), "mrp": maybe(r["mrp"])} for r in receipts]
    pending = repo.pending_order_qty(conn, tenant_id, medicine_id)
    settings = repo.near_expiry_settings(conn, tenant_id)
    window = 90 if not settings or settings["days"] is None else int(settings["days"])
    today = datetime.now(UTC).date()
    horizon = str(today + timedelta(days=window))
    batches = []
    for b in _item_batches(conn, tenant_id, medicine_id):
        if num(b["stockQty"]) <= 0:
            continue
        expiry = str(b["expiryDate"])
        expired = expiry <= str(today)
        batches.append({"batchNo": b["batchNo"], "expiryDate": expiry,
                        "stockQty": num(b["stockQty"]), "status": b["status"],
                        "expired": expired, "nearExpiry": not expired and expiry <= horizon})
    batches.sort(key=lambda b: b["expiryDate"])

    change = None
    if len(purchases) > 1:
        latest, previous = (p["billRate"] if p["billRate"] and p["billRate"] > 0
                            else p["unitPrice"] for p in purchases[:2])
        if previous > 0:
            change = num(math.floor((latest - previous) / previous * 100 * 10 + 0.5) / 10)
    on_hand, minimum = num(medicine["stockQty"]), num(medicine["minStockLevel"])
    return {
        "medicineId": str(medicine["id"]), "medicineName": medicine["name"],
        "salesUnitLabel": medicine["salesUnitLabel"],
        "purchaseUnitLabel": medicine["purchaseUnitLabel"],
        "unitsPerPurchaseUnit": max(1, int(medicine["unitsPerPurchaseUnit"] or 1)),
        "lastPurchases": purchases, "rateChangePercent": change,
        "stock": {"onHand": on_hand, "minStockLevel": minimum,
                  "maxStockLevel": num(medicine["maxStockLevel"]),
                  "reorderLevel": num(medicine["reorderLevel"]),
                  "pendingOrderQty": max(0, num(pending)),
                  "belowMinimum": minimum > 0 and on_hand < minimum},
        "batches": batches, "nearExpiryDays": window,
        "nearExpiryQty": sum(b["stockQty"] for b in batches if b["nearExpiry"])}


# ------------------------------------------------------------------ FEFO preview

_COURSE = re.compile(r"(\d+(?:\.\d+)?)\s*(days|day|d|weeks|week|wks|wk|w|months|month|mon|mo|m"
                     r"|years|year|yrs|yr|y)?\b", re.ASCII)


def _course_days(duration) -> int | None:
    match = _COURSE.search((duration or "").strip().lower())
    if not match or float(match[1]) <= 0:
        return None
    unit = match[2] or "d"
    factor = {"w": 7, "m": 30, "y": 365}.get(unit[0], 1)
    return math.floor(float(match[1]) * factor + 0.5)


def fefo_preview(conn, tenant_id: str, medicine_id: str, query: dict) -> dict:
    find_with_supplier(conn, tenant_id, medicine_id)
    location = stock.stock_scope(conn, tenant_id, query.get("warehouseId"), query.get("pharmacyId"))
    batches = _item_batches(conn, tenant_id, medicine_id)
    ids = [str(b["id"]) for b in batches]
    held, reserved = None, {}
    if location:
        held = stock.batch_balances(conn, tenant_id, ids, location)
    elif ids:
        rows = repo.reserved_by_batch(conn, tenant_id, ids)
        reserved = {str(r["batchId"]): num(r["qty"]) for r in rows}
    wanted = max(0, int(query["qty"]))
    remaining, allocations, skipped = wanted, [], []
    for batch in sorted(batches, key=stock.fefo_key):
        key = str(batch["id"])
        available = held.get(key, 0) if held is not None \
            else max(0, num(batch["stockQty"]) - reserved.get(key, 0))
        reason = {"Quarantined": "quarantined", "WrittenOff": "written-off"}.get(batch["status"])
        if not reason:
            reason = "expired" if stock.batch_expired(batch["expiryDate"]) \
                else "empty" if available <= 0 else None
        if reason:
            skipped.append({"batchId": key, "batchNo": batch["batchNo"], "reason": reason})
            continue
        take = min(remaining, int(available))
        if take <= 0:
            continue
        allocations.append({"batchId": key, "batchNo": batch["batchNo"],
                            "expiryDate": str(batch["expiryDate"]), "qty": take,
                            "daysToExpiry": stock.days_until(batch["expiryDate"])})
        remaining -= take
    course = _course_days(query.get("courseDuration"))
    warning = None
    if course is not None and allocations:
        last = allocations[-1]
        short = course - last["daysToExpiry"]
        if short > 0:
            warning = {"shortfallDays": short, "batchNo": last["batchNo"],
                       "expiryDate": last["expiryDate"]}
    return {"medicineId": medicine_id, "requestedQty": wanted, "allocations": allocations,
            "allocatedQty": wanted - remaining, "shortfallQty": remaining, "skipped": skipped,
            "courseDays": course, "courseWarning": warning}


# ------------------------------------------------------------------ picking sheet

def picking_sheet(conn, tenant_id: str, query: dict) -> dict:
    days = query.get("withinDays")
    within = min(max(int(90 if days is None else days), 1), 730)
    rows = register(conn, tenant_id, {
        "pharmacyId": query.get("pharmacyId"), "warehouseId": query.get("warehouseId"),
        "withStockOnly": True, "limit": 2000})["rows"]
    ids = list(dict.fromkeys(r["medicineId"] for r in rows))
    medicines = repo.shelf_medicines(conn, tenant_id, ids)
    branch = None
    if query.get("pharmacyId"):
        counter = find(conn, "pharmacy_locations", tenant_id, query["pharmacyId"], deleted=True)
        branch = counter["branchId"] if counter else None
    branch = str(branch or query.get("branchId") or "") or None
    placements = repo.placements(conn, tenant_id, branch, ids)
    locations = {str(r["id"]): r for r in repo.storage_locations(conn, tenant_id)}
    primary: dict = {}
    for row in sorted(placements, key=lambda r: (not r["isPrimary"], r["createdAt"])):
        primary.setdefault(str(row["medicineId"]), str(row["storageLocationId"]))

    shelves = {}
    for medicine in medicines:
        key = str(medicine["id"])
        own = locations.get(str(medicine["storageLocationId"])) \
            if medicine["storageLocationId"] else None
        shelf = locations.get(primary.get(key))
        if not shelf and own and (not branch or str(own["branchId"]) == branch):
            shelf = own
        if shelf:
            shelves[key] = (shelf["fullCode"], shelf["name"], shelf["isRefrigerated"])
        elif not own and (medicine["rackLocation"] or "").strip():
            shelves[key] = (medicine["rackLocation"], None, False)

    picked = []
    for row in rows:
        if row["daysToExpiry"] > within or row["status"] == "WrittenOff":
            continue
        code, name, cold = shelves.get(row["medicineId"], (None, None, False))
        picked.append({**row, "storageFullCode": code, "storageName": name, "isRefrigerated": cold})
    picked.sort(key=lambda r: sort_key(r["storageFullCode"]))
    return {"withinDays": within, "generatedAt": iso_utc(datetime.now(UTC)), "rows": picked,
            "totals": {"lineCount": len(picked), "stockQty": sum(r["stockQty"] for r in picked),
                       "stockValue": round2(sum(r["stockValue"] for r in picked)),
                       "unplaced": sum(1 for r in picked if r["storageFullCode"] is None)}}
