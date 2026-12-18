"""The item master: list, counter catalogue, summaries and create / update / retire."""

import math
from datetime import UTC, datetime

from sqlalchemy.engine import Connection

from app.core import pharmacy_stock as stock
from app.common.filters.errors import bad_request, not_found
from app.core.jsnum import local_iso
from app.core.pharmacy_common import journal, next_code, num, num_or_none, plain
from app.core.pharmacy_hsn import check_hsn
from app.common.interceptors.response import iso_utc
from app.core.tabular import build_template
from app.modules.pharmacy_core_medicines.repository import pharmacy_core_medicines_repository as repo
from app.modules.pharmacy_core_medicines.entity.pharmacy_core_medicines_entity import (BATCH_KEYS as _BATCH_KEYS, SAMPLE,
                                                        STATUS_KEYS as _STATUS_KEYS)


def find_with_supplier(conn: Connection, tenant_id: str, medicine_id) -> dict:
    """findMedicineOrThrow: the raw row plus `supplierName`."""
    row = repo.find_with_supplier(conn, tenant_id, medicine_id)
    if not row:
        raise not_found("Medicine not found")
    return row


def response(medicine: dict, summary: dict | None = None) -> dict:
    """toMedicineResponse."""
    m = medicine
    total = summary["total"] if summary else m["stockQty"]
    scoped = summary.get("scoped") if summary else None
    keys = ("id", "tenantId", "code", "name", "genericName", "category", "manufacturer", "batchNo",
            "hsnCode", "schedule", "composition", "strength", "packSize")
    out = {k: plain(k, m[k]) for k in keys}
    out |= {
        "caseUnitLabel": m["caseUnitLabel"] or "",
        "purchaseUnitsPerCase": max(1, int(m["purchaseUnitsPerCase"] or 1)),
        "purchaseUnitLabel": m["purchaseUnitLabel"] if m["purchaseUnitLabel"] is not None else "unit",
        "salesUnitLabel": m["salesUnitLabel"] if m["salesUnitLabel"] is not None else "unit",
        "unitsPerPurchaseUnit": max(1, int(m["unitsPerPurchaseUnit"] or 1)),
        **{k: num(m[k]) for k in ("mrp", "purchasePrice", "sellingPrice", "gstPercent")},
        "stockQty": total if scoped is None else scoped,
        "totalStockQty": total,
        "warehouseStockQty": summary["warehouse"] if summary else 0,
        "pharmacyStockQty": summary["pharmacy"] if summary else 0,
        **{k: plain(k, m[k]) for k in (
            "minStockLevel", "maxStockLevel", "reorderLevel", "expiryDate", "mfgDate",
            "rackLocation", "supplierId")},
        "supplierName": m.get("supplierName"),
        **{k: plain(k, m[k]) for k in (
            "status", "isActive", "barcode", "prescriptionRequired", "storageCondition",
            "sideEffects", "contraindications", "marketer", "dosageForm", "therapeuticClass",
            "itemCategory", "taxType")},
        "ptr": num_or_none(m["ptr"]), "pts": num_or_none(m["pts"]),
        "discountCapPercent": num_or_none(m["discountCapPercent"]),
        "reorderQuantity": num(m["reorderQuantity"]),
        "isAntibiotic": m["isAntibiotic"] is True, "isNarcotic": m["isNarcotic"] is True,
        "isRefrigerated": m["isRefrigerated"] is True, "isHighRisk": m["isHighRisk"] is True,
        "looseSaleAllowed": m["looseSaleAllowed"] is not False,
        "lastRestocked": local_iso(m["lastRestocked"]),
        "createdAt": iso_utc(m["createdAt"]), "updatedAt": iso_utc(m["updatedAt"]),
    }
    return out


def _journalled(mapped: dict) -> dict:
    """A Date in a masked record is journalled as {}."""
    return mapped if mapped["lastRestocked"] is None else mapped | {"lastRestocked": {}}


# ------------------------------------------------------------------ the list



def list_medicines(conn: Connection, tenant_id: str, query: dict, raw: dict,
                   warehouse_id, pharmacy_id) -> tuple[list, dict, dict]:
    scope = stock.stock_scope(conn, tenant_id, warehouse_id, pharmacy_id)
    params: dict = {"tenant": tenant_id}
    where = ['medicine."tenantId" = :tenant', 'medicine."deletedAt" IS NULL',
             'medicine."isActive" = true']
    repo.stock_filters(raw, where, params)
    order_first: tuple = ()
    term = (query["search"] or "").strip().lower()
    if term:
        order_first = repo.search_rank(term, params)
    rows, meta, links = repo.paginate_medicines(conn, query, where, params, order_first)
    summaries = stock.stock_summaries(conn, tenant_id, [r["id"] for r in rows], scope)
    return [response(dict(r), summaries.get(str(r["id"]))) for r in rows], meta, links


def pos_catalogue(conn: Connection, tenant_id: str, pharmacy_id) -> dict:
    scope = stock.stock_scope(conn, tenant_id, None, pharmacy_id)
    rows = repo.active_medicines(conn, tenant_id)
    generated = iso_utc(datetime.now(UTC))
    summaries = stock.stock_summaries(conn, tenant_id, [r["id"] for r in rows], scope)

    def trimmed(value):
        return (str(value).strip() or None) if value is not None else None

    items = []
    for m in rows:
        summary = summaries.get(str(m["id"]))
        held = m["stockQty"]
        if summary:
            held = summary["scoped"] if summary["scoped"] is not None else summary["total"]
        items.append({
            "id": str(m["id"]), "code": m["code"], "name": m["name"],
            **{k: trimmed(m[k]) for k in (
                "strength", "genericName", "composition", "manufacturer", "barcode", "batchNo",
                "packSize")},
            "salesUnitLabel": trimmed(m["salesUnitLabel"]) or "unit",
            "purchaseUnitLabel": trimmed(m["purchaseUnitLabel"]),
            "unitsPerPurchaseUnit": max(1, num(m["unitsPerPurchaseUnit"]) or 1),
            "hsnCode": trimmed(m["hsnCode"]), "rackLocation": trimmed(m["rackLocation"]),
            "expiryDate": plain("expiryDate", m["expiryDate"]),
            "mrp": num(m["mrp"]), "sellingPrice": num(m["sellingPrice"]),
            "purchasePrice": num_or_none(m["purchasePrice"]), "gstPercent": num(m["gstPercent"]),
            "taxType": trimmed(m["taxType"]), "schedule": trimmed(m["schedule"]),
            "prescriptionRequired": bool(m["prescriptionRequired"]), "stockQty": held,
        })
    return {"generatedAt": generated, "items": items}


# ------------------------------------------------------------------ summaries

def summary(conn: Connection, tenant_id: str, branch_id: str | None) -> dict:
    medicines = repo.active_medicines_unordered(conn, tenant_id)
    counts = dict.fromkeys(_STATUS_KEYS.values(), 0)
    # A clinic with no counter, godown or store keeps its stock on the batches alone.
    if branch_id and any(
            repo.has_location(conn, tenant_id, table)
            for table in ("pharmacy_locations", "pharmacy_warehouses", "pharmacy_department_stores")):
        return _branch_summary(conn, tenant_id, branch_id, medicines, counts)
    summaries = stock.stock_summaries(conn, tenant_id, [m["id"] for m in medicines])
    total = value = 0
    for m in medicines:
        found = summaries.get(str(m["id"]))
        qty = found["total"] if found else m["stockQty"]
        total += qty
        value += float(m["purchasePrice"]) * qty
        counts[_STATUS_KEYS[m["status"]]] += 1
    return {"total": len(medicines), **counts, "inventoryValue": num(value), "totalStockQty": total,
            "warehouseStockQty": sum(s["warehouse"] for s in summaries.values()),
            "pharmacyStockQty": sum(s["pharmacy"] for s in summaries.values()), "branchId": None}


def _branch_summary(conn, tenant_id, branch_id, medicines, counts) -> dict:
    """What sits in this branch's counters, its own godowns and its department stores."""
    rows = repo.branch_balances(conn, tenant_id, branch_id)
    held: dict = {}
    for row in rows:
        qty = num(row["qty"])
        entry = held.setdefault(str(row["medicineId"]),
                                {"qty": 0, "warehouse": 0, "pharmacy": 0, "earliest": None})
        entry["qty"] += qty
        if row["locationType"] in ("warehouse", "pharmacy"):
            entry[row["locationType"]] += qty
        expiry = plain("expiryDate", row["expiryDate"])
        if qty > 0 and expiry and (not entry["earliest"] or expiry < entry["earliest"]):
            entry["earliest"] = expiry
    value = total = warehouse = pharmacy = 0
    for m in medicines:
        entry = held.get(str(m["id"]))
        if not entry:  # never held here: not judged "out of stock"
            continue
        total += entry["qty"]
        warehouse += entry["warehouse"]
        pharmacy += entry["pharmacy"]
        value += float(m["purchasePrice"] or 0) * entry["qty"]
        status = stock.medicine_status(entry["qty"], m["minStockLevel"] or 0, entry["earliest"])
        counts[_STATUS_KEYS[status]] += 1
    return {"total": len(medicines), **counts, "inventoryValue": num(value), "totalStockQty": total,
            "warehouseStockQty": warehouse, "pharmacyStockQty": pharmacy, "branchId": branch_id}


def import_template(file_format: str | None) -> dict:
    return build_template(file_format or "csv", "medicine-import-template", "Medicines", SAMPLE)


def facets(conn: Connection, tenant_id: str) -> dict:
    rows = repo.facet_rows(conn, tenant_id)

    def tally(key):
        counts: dict = {}
        for row in rows:
            value = (row[key] or "").strip()
            if value:
                counts[value] = counts.get(value, 0) + row["count"]
        return [{"value": v, "count": c} for v, c in sorted(
            counts.items(), key=lambda i: (i[0].casefold(), i[0].swapcase()))]

    def blank(key):
        return sum(r["count"] for r in rows if not (r[key] or "").strip())

    return {"categories": tally("category"), "manufacturers": tally("manufacturer"),
            "salts": tally("composition"), "uncategorisedCount": blank("category"),
            "unattributedCount": blank("manufacturer"), "unsaltedCount": blank("composition")}


def round2(value) -> float:
    return num(math.floor(float(value) * 100 + 0.5) / 100)


def company_wise(conn: Connection, tenant_id: str, search) -> dict:
    rows = repo.company_rows(conn, tenant_id)
    term = (search or "").strip().lower()
    companies = [{
        "manufacturer": (r["manufacturer"] or "").strip() or "Not attributed",
        "itemCount": r["items"], "stockQty": num(r["qty"]), "stockValue": round2(r["value"] or 0),
        "retailValue": round2(r["retail"] or 0), "outOfStockCount": num(r["out"]),
        "lowStockCount": num(r["low"]),
    } for r in rows]
    companies = [c for c in companies if not term or term in c["manufacturer"].lower()]
    companies.sort(key=lambda c: -c["stockValue"])
    return {"companies": companies, "totalCompanies": len(companies),
            "totalItems": sum(c["itemCount"] for c in companies),
            "totalStockValue": round2(sum(c["stockValue"] for c in companies)),
            "totalRetailValue": round2(sum(c["retailValue"] for c in companies))}


# ------------------------------------------------------------------ create / update / delete

def _text(value) -> str:
    """scalarToString."""
    if isinstance(value, str):
        return value
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(num(value))
    return ""


def _required(value, label: str) -> str:
    out = _text(value).strip()
    if not out:
        raise bad_request(f"{label} is required.")
    return out


def _nullable(value) -> str | None:
    return _text(value).strip() or None


def _integer(value, fallback: int) -> int:
    if value is None or value == "":
        return fallback
    return max(0, int(float(value)))


def _decimal(value, label: str):
    parsed = float(value or 0)
    if not (math.isfinite(parsed) and parsed >= 0):
        raise bad_request(f"{label} must be a valid non-negative number.")
    return num(parsed)


def resolve_master(conn: Connection, tenant_id: str, kind: str, raw_name: str, *, create: bool,
                   user_id=None) -> dict | None:
    """resolveMasterByName: a merged name resolves to its survivor."""
    name = " ".join((raw_name or "").split())
    if not name:
        return None
    existing = repo.find_master_by_name(conn, tenant_id, kind, name.lower())
    if existing and existing["mergedIntoId"]:
        return repo.find_master(conn, tenant_id, existing["mergedIntoId"])
    if existing or not create:
        return existing
    return repo.insert_master(conn, {
        "tenantId": tenant_id, "kind": kind, "name": name, "createdByUserId": user_id,
        "unitMeasure": "count" if kind == "unit" else None})


def _masters(conn, data: dict, user) -> dict:
    wanted = (
        ("categoryId", "category", data.get("category") or ""),
        ("manufacturerId", "manufacturer", _required(data.get("manufacturer"), "Manufacturer")),
        ("saltId", "salt", data.get("genericName") or ""),
        ("dosageFormId", "dosage-form", data.get("dosageForm") or ""),
        ("therapeuticClassId", "therapeutic-class", data.get("therapeuticClass") or ""),
        ("baseUnitId", "unit", data.get("salesUnitLabel") or ""),
        ("purchaseUnitId", "unit", data.get("purchaseUnitLabel") or ""),
        ("caseUnitId", "unit", data.get("caseUnitLabel") or ""),
    )
    resolved = {}
    for column, kind, value in wanted:
        record = None
        if value.strip():
            record = resolve_master(conn, user.tenant_id, kind, value.strip(), create=True,
                                    user_id=user.id)
        resolved[column] = str(record["id"]) if record else None
    return resolved


def normalize(conn: Connection, data: dict, user) -> dict:
    """normalizeMedicineInput. `data` is the request (or the stored item overlaid with it)."""
    supplier_id = str(data.get("supplierId") or "").strip() or None
    if supplier_id and not repo.active_supplier(conn, user.tenant_id, supplier_id):
        raise bad_request("Supplier must belong to tenant and be active.")
    stock_qty = _integer(data.get("stockQty"), 0)
    min_level = _integer(data.get("minStockLevel"), 0)
    per_unit = _integer(data.get("unitsPerPurchaseUnit"), 1)
    if per_unit < 1:
        raise bad_request("Units per purchase unit must be greater than zero.")
    per_case = _integer(data.get("purchaseUnitsPerCase"), 1)
    if per_case < 1:
        raise bad_request("Purchase units per case must be greater than zero.")
    hsn = (data.get("hsnCode") or "3004").strip()
    checked = check_hsn(hsn)
    if checked["problem"] in ("missing", "not-numeric", "bad-length"):
        raise bad_request(checked["message"])

    def first(key, default):
        return default if data.get(key) is None else data[key]

    out = {
        "name": _required(data.get("name"), "Medicine name"),
        "genericName": (data.get("genericName") or "").strip(),
        "category": (data.get("category") or "").strip(),
        "manufacturer": _required(data.get("manufacturer"), "Manufacturer"),
    }
    out |= _masters(conn, data, user)
    out |= {
        "batchNo": _nullable(data.get("batchNo")), "hsnCode": hsn,
        "schedule": (data.get("schedule") or "OTC").strip(),
        "composition": _nullable(data.get("composition")),
        "strength": (data.get("strength") or "").strip(),
        "packSize": (data.get("packSize") or "").strip(),
        "caseUnitLabel": _nullable(data.get("caseUnitLabel")) or "",
        "purchaseUnitsPerCase": per_case,
        "purchaseUnitLabel": _nullable(data.get("purchaseUnitLabel")) or "unit",
        "salesUnitLabel": _nullable(data.get("salesUnitLabel")) or "unit",
        "unitsPerPurchaseUnit": per_unit,
        "mrp": _decimal(first("mrp", 0), "MRP"),
        "purchasePrice": _decimal(first("purchasePrice", 0), "Purchase price"),
        "sellingPrice": _decimal(first("sellingPrice", first("mrp", 0)), "Selling price"),
        "gstPercent": _decimal(first("gstPercent", 0), "GST percent"),
        "stockQty": stock_qty, "minStockLevel": min_level,
        "maxStockLevel": _integer(data.get("maxStockLevel"), 0),
        "reorderLevel": _integer(data.get("reorderLevel"), 0),
    }
    batch_no, expiry, mfg = (_nullable(data.get(k)) for k in ("batchNo", "expiryDate", "mfgDate"))
    if stock_qty > 0 and not batch_no:
        raise bad_request("Opening stock needs a batch number. Leave the quantity at 0 to add the"
                          " item without stock.")
    if batch_no and not expiry:
        raise bad_request("Expiry date is required for the batch.")
    if not batch_no and expiry:
        raise bad_request("An expiry date needs the batch number it belongs to.")
    if mfg and expiry and mfg >= expiry:
        raise bad_request("Manufacturing date must be earlier than the expiry date.")
    out |= {
        "expiryDate": expiry, "mfgDate": mfg,
        "rackLocation": _nullable(data.get("rackLocation")), "supplierId": supplier_id,
        "isActive": first("isActive", True), "barcode": _nullable(data.get("barcode")),
        "prescriptionRequired": first("prescriptionRequired", False),
        **{k: _nullable(data.get(k)) for k in (
            "storageCondition", "sideEffects", "contraindications", "marketer", "dosageForm",
            "therapeuticClass")},
        **{k: data.get(k) for k in ("brandId", "subCategoryId", "saltGroupId", "substituteGroupId")},
        **{k: first(k, False) for k in (
            "isAntibiotic", "isHighRisk", "isNarcotic", "isRefrigerated")},
        "looseSaleAllowed": first("looseSaleAllowed", True),
        "itemCategory": first("itemCategory", "Rx medicine").strip(),
        "taxType": first("taxType", "Exclusive").strip(),
        "ptr": None if "ptr" not in data else _decimal(data["ptr"], "PTR"),
        "pts": None if "pts" not in data else _decimal(data["pts"], "PTS"),
        "discountCapPercent": None if "discountCapPercent" not in data
        else _decimal(data["discountCapPercent"], "Discount cap"),
        "reorderQuantity": _integer(data.get("reorderQuantity"), 0),
    }
    return out


def _unique(conn: Connection, tenant_id: str, data: dict, exclude=None) -> None:
    found = repo.find_by_identity(conn, tenant_id, data["name"], data["strength"], data["packSize"])
    if found and str(found["id"]) != exclude:
        raise bad_request("Medicine with same name, strength and pack size already exists. Add a"
                          " batch to it instead of creating a second item.")
    if data["barcode"]:
        found = repo.find_by_barcode(conn, tenant_id, data["barcode"])
        if found and str(found["id"]) != exclude:
            raise bad_request("Barcode already exists in this tenant.")



def create(conn: Connection, request, user, body: dict) -> dict:
    tenant = user.tenant_id
    data = normalize(conn, body, user)
    _unique(conn, tenant, data)
    saved = repo.insert_medicine(conn, {
        **data, "code": next_code(conn, tenant, "MED"), "tenantId": tenant,
        "status": stock.medicine_status(data["stockQty"], data["minStockLevel"], data["expiryDate"]),
        "lastRestocked": datetime.now() if data["stockQty"] > 0 else None,
    })
    batch = None
    if data["batchNo"] and data["expiryDate"]:
        batch = stock.get_or_create_batch(conn, tenant, saved, {
            **{k: data[k] for k in _BATCH_KEYS}, "receivedAt": datetime.now()})
    if batch and data["stockQty"] > 0:
        location = None
        if stock.multi_location(conn, tenant):
            location = stock.receiving_location(conn, user, body.get("warehouseId"),
                                                body.get("pharmacyId"))
        # The batch is the authority now: the receipt below puts the quantity there.
        repo.update_medicine(conn, saved, {"stockQty": 0})
        stock.receive_into_batch(conn, user, saved, batch, data["stockQty"], {
            "referenceType": "Manual", "referenceId": saved["id"], "referenceCode": saved["code"],
            "reason": "Opening stock during medicine creation", "notes": None,
            "unitPrice": data["purchasePrice"], "location": location})
    mapped = response(find_with_supplier(conn, tenant, saved["id"]))
    journal(conn, request, user, "CREATE", "medicine", saved["id"], None, _journalled(mapped))
    stock.alert_if_needed(conn, saved, None)
    return mapped


def update_medicine(conn: Connection, request, user, medicine_id: str, body: dict) -> dict:
    tenant = user.tenant_id
    medicine = find_with_supplier(conn, tenant, medicine_id)
    old = response(medicine)
    stored = {k: plain(k, v) for k, v in medicine.items()}
    supplier = body.get("supplierId")
    merged = {**stored, **body,
              "supplierId": stored["supplierId"] if supplier is None else supplier}
    data = normalize(conn, merged, user)
    _unique(conn, tenant, data, medicine_id)
    stock.pos_settings(conn, tenant)
    medicine.pop("supplierName")
    # NestJS: a loaded supplier relation wins over a new supplierId on save.
    skipped = {"stockQty"} | ({"supplierId"} if old["supplierName"] is not None else set())
    repo.update_medicine(conn, medicine,
                         {k: v for k, v in data.items() if k not in skipped})
    # A plain edit names no batch and must not touch one.
    if (body.get("batchNo") or "").strip() and data["batchNo"] and data["expiryDate"]:
        stock.get_or_create_batch(conn, tenant, medicine, {k: data[k] for k in _BATCH_KEYS})
    stock.sync_mirror(conn, tenant, medicine_id)
    updated = find_with_supplier(conn, tenant, medicine_id)
    mapped = response(updated)
    journal(conn, request, user, "UPDATE", "medicine", medicine_id, _journalled(old),
            _journalled(mapped))
    stock.alert_if_needed(conn, updated, old["status"])
    return mapped


def delete(conn: Connection, user, medicine_id: str) -> dict:
    medicine = find_with_supplier(conn, user.tenant_id, medicine_id)
    on_hand = num(repo.on_hand_quantity(conn, user.tenant_id, medicine_id))
    if on_hand > 0:
        raise bad_request(
            f"{medicine['name']} still holds {on_hand} unit(s) of stock. Sell, transfer or write"
            " the stock off first — retiring the item now would leave that stock in the valuation"
            " with no way to reach it.")
    name = medicine.pop("supplierName")
    repo.update_medicine(conn, medicine, {"isActive": False})
    return response(medicine | {"supplierName": name})
