"""Batches, location balances and the stock ledger, as pharmacy.service.ts moves them.

Every write goes through `write_tx`, which raises the stock alerts after the commit.
"""

import logging
import math
import time
from contextlib import contextmanager
from datetime import date, datetime
from urllib.parse import quote

from sqlalchemy.engine import Connection, Engine

from app.core import staff_notice
from app.common.filters.errors import bad_request
from app.core.pharmacy_common import (fetch_all, fetch_one, find, find_or_404, insert, next_code,
                                      num, update)

logger = logging.getLogger("klinivate")

NEAR_EXPIRY_DAYS = 90
_SYNC_SECONDS = 600
_synced: dict[str, float] = {}
_EVENTS = {"Out of Stock": "pharmacy_out_of_stock", "Near Expiry": "pharmacy_near_expiry",
           "Expired": "pharmacy_expired", "Low Stock": "pharmacy_low_stock"}


# ------------------------------------------------------------------ transaction and alerts

@contextmanager
def write_tx(engine: Engine):
    with engine.begin() as conn:
        conn.info.pop("stock_alerts", None)
        yield conn
        alerts = conn.info.pop("stock_alerts", [])
    for alert in alerts:
        _send_alert(engine, alert)


def _alert(conn: Connection, medicine: dict, previous: str | None) -> None:
    status = medicine["status"]
    if status in _EVENTS and previous != status:
        conn.info.setdefault("stock_alerts", []).append(dict(medicine))


def _send_alert(engine: Engine, medicine: dict) -> None:
    status, tenant = medicine["status"], str(medicine["tenantId"])
    label = f"{medicine['name']} ({medicine['code']})"
    expiry = str(medicine["expiryDate"] or "")
    level = medicine["minStockLevel"]
    title, message, kind = {
        "Out of Stock": ("Medicine Out of Stock",
                         f"{label} is out of stock. Reorder level is {level}.", "error"),
        "Low Stock": ("Low Stock Alert", f"{label} stock is {medicine['stockQty']}, at or below"
                      f" reorder level {level}.", "warning"),
        "Expired": ("Medicine Expired", f"{label} expired on {expiry}. Remove it from dispensing"
                    " immediately.", "error"),
        "Near Expiry": ("Medicine Near Expiry", f"{label} expires on {expiry}. Review stock before"
                        " dispensing.", "warning"),
    }[status]
    try:
        with engine.connect() as conn:
            users = staff_notice.permission_user_ids(
                conn, tenant,
                ["tenant:pharmacy.inventory:stock", "tenant:pharmacy.inventory:expiry"])
        if not users:
            return
        staff_notice.deliver(engine, tenant, _EVENTS[status], users, {
            "title": title, "message": message, "type": kind,
            "entityType": "pharmacy_stock_alert", "entityId": str(medicine["id"]),
            "actionLabel": "Review Stock",
            "actionUrl": "/pharmacy/inventory?view=items&search="
                         f"{quote(medicine['code'], safe='-_.!~*()')}",
        }, reset_read=True)
    except Exception:
        logger.warning("Stock alert for tenant %s was not delivered", tenant, exc_info=True)


# ------------------------------------------------------------------ settings and places

def pos_settings(conn: Connection, tenant_id: str) -> dict:
    row = fetch_one(conn, 'SELECT * FROM pharmacy_pos_settings WHERE "tenantId" = :t'
                          ' AND "deletedAt" IS NULL', t=tenant_id)
    if row:
        return row
    return insert(conn, "pharmacy_pos_settings", {
        "tenantId": tenant_id, "invoicePrefix": "PSL", "receiptHeaderText": "Klinivate Pharmacy",
        "receiptFooterText": "Thank you for visiting.", "taxLabel": "GST", "defaultTaxPercent": 0,
        "defaultPaymentMethod": "Cash", "defaultDiscountPercent": 0, "holdBillExpiryMinutes": 120,
        "requireAdjustmentReason": True, "salesReturnWindowDays": 30,
        "allowNegativeStockWarningOnly": False, "allowWalkInDueBilling": False,
        "enableMultiplePharmacies": False,
    })


def multi_location(conn: Connection, tenant_id: str) -> bool:
    return pos_settings(conn, tenant_id)["enableMultiplePharmacies"] is True


def supply_mode(settings: dict) -> str:
    if not settings.get("enableMultiplePharmacies") or not settings.get("warehouseManagementEnabled"):
        return "off"
    mode = settings.get("warehouseMode")
    return mode if mode in ("hub", "godown") else "off"


def warehouse_or_404(conn: Connection, tenant_id: str, warehouse_id) -> dict:
    return find_or_404(conn, "pharmacy_warehouses", tenant_id, warehouse_id, "Warehouse not found")


def pharmacy_or_404(conn: Connection, tenant_id: str, pharmacy_id) -> dict:
    return find_or_404(conn, "pharmacy_locations", tenant_id, pharmacy_id, "Pharmacy not found")


def stock_scope(conn: Connection, tenant_id: str, warehouse_id=None, pharmacy_id=None) -> dict | None:
    """resolveMedicineStockScope: the one place a read is narrowed to, if it names one."""
    if warehouse_id and pharmacy_id:
        raise bad_request("Filter by either warehouse or pharmacy, not both.")
    if warehouse_id:
        warehouse = warehouse_or_404(conn, tenant_id, warehouse_id)
        if not warehouse["isActive"]:
            raise bad_request("Warehouse must be active.")
        return {"type": "warehouse", "warehouseId": str(warehouse["id"])}
    if pharmacy_id:
        pharmacy = pharmacy_or_404(conn, tenant_id, pharmacy_id)
        if not pharmacy["isActive"]:
            raise bad_request("Pharmacy must be active.")
        return {"type": "pharmacy", "pharmacyId": str(pharmacy["id"]),
                "warehouseId": str(pharmacy["warehouseId"]) if pharmacy["warehouseId"] else None}
    return None


def receiving_location(conn: Connection, user, warehouse_id=None, pharmacy_id=None) -> dict:
    """resolveReceivingLocation: where a delivery or opening stock lands."""
    from app.core.pharmacy_common import assert_record_branch

    warehouse_id = (warehouse_id or "").strip() or None
    pharmacy_id = (pharmacy_id or "").strip() or None
    tenant = user.tenant_id
    if warehouse_id and pharmacy_id:
        raise bad_request("Receive into a godown or a pharmacy, not both.")
    settings = pos_settings(conn, tenant)
    mode = supply_mode(settings)

    def receiving_pharmacy(wanted):
        pharmacy = pharmacy_or_404(conn, tenant, wanted)
        if not pharmacy["isActive"]:
            raise bad_request("Pharmacy must be active.")
        if pharmacy["stockMode"] == "fed" and pharmacy["allowDirectPurchase"] is not True:
            raise bad_request(
                f"{pharmacy['name']} is supplied by its godown or hub. Receive into the"
                " supplier's stock, or allow this pharmacy emergency purchases.")
        assert_record_branch(conn, user, pharmacy["branchId"])
        parent = pharmacy["warehouseId"]
        return {"type": "pharmacy", "pharmacyId": str(pharmacy["id"]),
                "warehouseId": str(parent) if parent else None}

    if mode == "godown":
        if pharmacy_id:
            raise bad_request("Warehouse management runs godowns: receive into a godown,"
                              " not a pharmacy.")
        wanted = warehouse_id or settings["defaultWarehouseId"]
        if not wanted:
            raise bad_request("Warehouse is required when multiple pharmacies are enabled.")
        warehouse = warehouse_or_404(conn, tenant, wanted)
        if not warehouse["isActive"]:
            raise bad_request("Warehouse must be active.")
        if warehouse_id:
            assert_record_branch(conn, user, warehouse["branchId"])
        return {"type": "warehouse", "warehouseId": str(warehouse["id"])}
    if warehouse_id:
        raise bad_request(
            "Warehouse management runs a hub: there is no godown to receive into." if mode == "hub"
            else "Warehouse management is off: receive into the pharmacy.")
    if mode == "hub":
        hub_id = str(settings["hubPharmacyId"]) if settings["hubPharmacyId"] else None
        if not hub_id:
            raise bad_request("No master pharmacy (hub) is set.")
        if pharmacy_id and pharmacy_id != hub_id:
            raise bad_request("Warehouse management runs a hub: stock is received only into the hub.")
        hub = pharmacy_or_404(conn, tenant, hub_id)
        if not hub["isActive"]:
            raise bad_request("The hub pharmacy is not active.")
        return {"type": "pharmacy", "pharmacyId": str(hub["id"]), "warehouseId": None}
    if pharmacy_id:
        return receiving_pharmacy(pharmacy_id)
    if settings["defaultPharmacyId"]:
        return receiving_pharmacy(str(settings["defaultPharmacyId"]))
    raise bad_request("Choose the pharmacy this stock is received into.")


def location_columns(location: dict | None) -> dict:
    kind = location["type"] if location else None
    return {
        "warehouseId": location["warehouseId"] if kind == "warehouse" else None,
        "pharmacyId": location["pharmacyId"] if kind == "pharmacy" else None,
        "departmentStoreId": location["departmentStoreId"] if kind == "department" else None,
    }


def location_where(location: dict) -> tuple[str, dict]:
    columns = location_columns(location)
    parts, params = [], {}
    for name, value in columns.items():
        if value is None:
            parts.append(f'"{name}" IS NULL')
        else:
            parts.append(f'"{name}" = :loc_{name}')
            params[f"loc_{name}"] = value
    return " AND ".join(parts), params


# ------------------------------------------------------------------ dates, status, FEFO

def days_until(value) -> float:
    """Whole days from today to a date (a `date` or YYYY-MM-DD); NaN when unreadable."""
    try:
        target = value if isinstance(value, date) else date.fromisoformat(str(value)[:10])
    except ValueError:
        return math.nan
    return (target - datetime.now().date()).days


def medicine_status(stock_qty, min_level, expiry) -> str:
    if stock_qty <= 0:
        return "Out of Stock"
    if expiry:
        days = days_until(expiry)
        if days <= 0:
            return "Expired"
        if days <= NEAR_EXPIRY_DAYS:
            return "Near Expiry"
    return "Low Stock" if stock_qty <= min_level else "In Stock"


def sync_derived_statuses(engine: Engine, tenant_id: str) -> None:
    """Statuses drift with the calendar; NestJS refreshes them every ten minutes a clinic."""
    if time.monotonic() - _synced.get(tenant_id, -_SYNC_SECONDS) < _SYNC_SECONDS:
        return
    _synced[tenant_id] = time.monotonic()
    with engine.begin() as conn:
        rows = fetch_all(conn, 'SELECT id, "stockQty", "minStockLevel", "expiryDate",'
                               ' status::text AS status FROM pharmacy_medicines'
                               ' WHERE "tenantId" = :t AND "isActive" AND "deletedAt" IS NULL',
                         t=tenant_id)
        for row in rows:
            computed = medicine_status(row["stockQty"], row["minStockLevel"], row["expiryDate"])
            if computed != row["status"]:
                conn.exec_driver_sql(
                    'UPDATE pharmacy_medicines SET status = %(s)s, "updatedAt" = now()'
                    ' WHERE id = %(i)s', {"s": computed, "i": row["id"]})


def fefo_key(batch: dict):
    received = batch.get("receivedAt")
    return (str(batch["expiryDate"]), received.timestamp() if received else 0, batch["batchNo"])


def batch_expired(expiry) -> bool:
    days = days_until(expiry)
    return False if days != days else days <= 0


def sellable(batch: dict, available) -> bool:
    return batch["status"] == "Active" and available > 0 and not batch_expired(batch["expiryDate"])


# ------------------------------------------------------------------ reads

def stock_summaries(conn: Connection, tenant_id: str, medicine_ids: list,
                    scope: dict | None = None) -> dict:
    """loadMedicineStockSummaryMap; empty for a single-pharmacy clinic."""
    ids = list(dict.fromkeys(str(i) for i in medicine_ids if i))
    if not ids or not multi_location(conn, tenant_id):
        return {}
    scoped, params = "", {}
    if scope:
        column = "warehouseId" if scope["type"] == "warehouse" else "pharmacyId"
        scoped = (f', SUM(CASE WHEN "locationType" = \'{scope["type"]}\' AND "{column}" = :place'
                  ' THEN "stockQty" ELSE 0 END) AS scoped')
        params["place"] = scope[column]
    rows = fetch_all(
        conn,
        'SELECT "medicineId",'
        ' SUM(CASE WHEN "locationType" = \'warehouse\' THEN "stockQty" ELSE 0 END) AS warehouse,'
        ' SUM(CASE WHEN "locationType" = \'pharmacy\' THEN "stockQty" ELSE 0 END) AS pharmacy,'
        f' SUM("stockQty") AS total{scoped} FROM pharmacy_stock_balances'
        ' WHERE "tenantId" = :t AND "deletedAt" IS NULL'
        ' AND "medicineId" = ANY(CAST(:ids AS uuid[])) GROUP BY "medicineId"',
        t=tenant_id, ids=ids, **params)
    return {str(r["medicineId"]): {
        "warehouse": num(r["warehouse"]), "pharmacy": num(r["pharmacy"]), "total": num(r["total"]),
        "scoped": num(r["scoped"]) if scope else None} for r in rows}


def batch_balances(conn: Connection, tenant_id: str, batch_ids: list, location: dict) -> dict:
    """What each batch holds at one location; batches never held there are absent."""
    if not batch_ids:
        return {}
    where, params = location_where(location)
    rows = fetch_all(
        conn, 'SELECT "batchId", SUM("stockQty") AS qty FROM pharmacy_stock_balances'
              ' WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              f' AND "batchId" = ANY(CAST(:ids AS uuid[])) AND {where} GROUP BY "batchId"',
        t=tenant_id, ids=[str(i) for i in batch_ids], **params)
    return {str(r["batchId"]): num(r["qty"]) for r in rows}


# ------------------------------------------------------------------ the ledger

def stock_transaction(conn: Connection, values: dict) -> dict:
    """createStockTransaction: the code, amount and time are filled in here."""
    price = values.get("unitPrice")
    return insert(conn, "pharmacy_stock_transactions", {
        **values,
        "code": next_code(conn, values["tenantId"], "STK"),
        "amount": None if price is None else float(price) * values["quantity"],
        "transactionDate": datetime.now(),
    })


def batch_by_number(conn: Connection, tenant_id: str, medicine_id, batch_no: str) -> dict | None:
    sql = ('SELECT * FROM pharmacy_medicine_batches WHERE "tenantId" = :t'
           ' AND "medicineId" = :m AND "deletedAt" IS NULL AND ')
    return (fetch_one(conn, sql + '"batchNo" = :no LIMIT 1', t=tenant_id, m=medicine_id, no=batch_no)
            or fetch_one(conn, sql + 'LOWER(TRIM("batchNo")) = LOWER(:no) LIMIT 1',
                         t=tenant_id, m=medicine_id, no=batch_no.strip()))


def get_or_create_batch(conn: Connection, tenant_id: str, medicine: dict, data: dict,
                        warnings: list | None = None) -> dict:
    batch_no = data["batchNo"].strip()
    if not batch_no:
        raise bad_request("Batch number is required.")
    if not data.get("expiryDate"):
        raise bad_request("Batch expiry date is required.")
    existing = batch_by_number(conn, tenant_id, medicine["id"], batch_no)
    if existing:
        changes = []
        old_expiry, new_expiry = str(existing["expiryDate"])[:10], str(data["expiryDate"])[:10]
        if old_expiry != new_expiry:
            changes.append(f"expiry changed from {old_expiry} to {new_expiry}")
        if data.get("mrp") is not None and abs(float(existing["mrp"] or 0) - float(data["mrp"])) >= 0.005:
            changes.append(f"MRP changed from {num(existing['mrp'])} to {num(data['mrp'])}")
        if changes and warnings is not None:
            warnings.append(
                f"Batch {existing['batchNo']} of {medicine['name']}: {' and '.join(changes)}. The"
                " whole batch now carries the new details; check them against the pack.")
        patch = {"expiryDate": data["expiryDate"]}
        if "mfgDate" in data:
            patch["mfgDate"] = data["mfgDate"]
        for key in ("mrp", "purchasePrice", "sellingPrice"):
            if data.get(key) is not None:
                patch[key] = data[key]
        for key in ("supplierId", "supplierInvoiceNo", "receivedAt"):
            if data.get(key):
                patch[key] = data[key]
        return update(conn, "pharmacy_medicine_batches", existing, patch)

    def pick(*values):
        return next((v for v in values if v is not None), 0)

    return insert(conn, "pharmacy_medicine_batches", {
        "tenantId": tenant_id, "medicineId": medicine["id"], "batchNo": batch_no,
        "expiryDate": data["expiryDate"], "mfgDate": data.get("mfgDate"), "stockQty": 0,
        "mrp": pick(data.get("mrp"), medicine["mrp"]),
        "purchasePrice": pick(data.get("purchasePrice"), medicine["purchasePrice"]),
        "sellingPrice": pick(data.get("sellingPrice"), data.get("mrp"), medicine["sellingPrice"]),
        "supplierId": data.get("supplierId") or medicine["supplierId"],
        "supplierInvoiceNo": data.get("supplierInvoiceNo"),
        "receivedAt": data.get("receivedAt") or datetime.now(), "status": "Active", "notes": None,
    })


def get_or_create_balance(conn: Connection, tenant_id: str, medicine_id, batch_id,
                          location: dict) -> dict:
    where, params = location_where(location)
    sql = ('SELECT * FROM pharmacy_stock_balances WHERE "tenantId" = :t AND "medicineId" = :m'
           ' AND "batchId" = :b AND "locationType" = :kind AND "deletedAt" IS NULL'
           f' AND {where}')
    params |= {"t": tenant_id, "m": medicine_id, "b": batch_id, "kind": location["type"]}
    found = (fetch_one(conn, sql + ' AND "warehouseBranchId" IS NULL LIMIT 1', **params)
             or fetch_one(conn, sql + ' ORDER BY "createdAt" LIMIT 1', **params))
    if found:
        return found
    return insert(conn, "pharmacy_stock_balances", {
        "tenantId": tenant_id, "medicineId": medicine_id, "batchId": batch_id,
        "locationType": location["type"], "warehouseBranchId": None,
        **location_columns(location), "stockQty": 0,
    })


def apply_batch_delta(conn: Connection, user, medicine: dict, batch_id, qty: int, options: dict) -> None:
    """applyBatchStockDelta: a positive `qty` takes stock out, a negative one puts it in."""
    if qty == 0:
        return
    tenant = user.tenant_id
    batch = find(conn, "pharmacy_medicine_batches", tenant, batch_id, lock=True)
    if not batch:
        raise bad_request("Batch not found for stock movement.")
    location = options.get("location")
    balance = get_or_create_balance(conn, tenant, medicine["id"], batch["id"], location) \
        if location else None
    previous = (balance or batch)["stockQty"] or 0
    after = previous - qty
    warning_only = pos_settings(conn, tenant)["allowNegativeStockWarningOnly"] is True
    if after < 0 and not warning_only:
        raise bad_request(f"Insufficient stock for medicine {medicine['name']}"
                          f" in batch {batch['batchNo']}.")
    notes = options.get("notes")
    if after < 0:
        notes = " ".join(filter(None, [
            notes, f"Stock went negative ({previous} on hand, {qty} taken). Allowed because"
                   " negative stock is set to warn rather than block."]))
    if balance:
        update(conn, "pharmacy_stock_balances", balance, {"stockQty": after})
    left = batch["stockQty"] - qty
    update(conn, "pharmacy_medicine_batches", batch,
           {"stockQty": left if warning_only else max(0, left)})
    price = options.get("unitPrice")
    if price is None:
        price = batch["sellingPrice"] if batch["sellingPrice"] is not None else medicine["sellingPrice"]
    stock_transaction(conn, {
        "tenantId": tenant, "medicineId": medicine["id"], "batchId": batch["id"],
        "batchNo": batch["batchNo"],
        "type": options.get("type") or ("Returned" if qty < 0 else "Stock Out"),
        "quantity": abs(qty), "previousStock": previous, "newStock": after,
        "unitPrice": float(price), "referenceType": options["referenceType"],
        "referenceId": str(options["referenceId"]), "referenceCode": options["referenceCode"],
        "reason": options["reason"], "notes": notes, "createdBy": user.id,
        **location_columns(location),
        "warehouseId": location.get("warehouseId") if location else None,
        "fefoOverrideReason": options.get("fefoOverrideReason"),
        "fefoOverrideNote": options.get("fefoOverrideNote"),
    })
    sync_mirror(conn, tenant, medicine["id"], restocked=qty < 0)


def receive_into_batch(conn: Connection, user, medicine: dict, batch: dict, qty: int,
                       options: dict) -> None:
    if qty <= 0:
        return
    price = options.get("unitPrice")
    apply_batch_delta(conn, user, medicine, batch["id"], -qty, {
        **options, "type": options.get("type") or "Stock In",
        "unitPrice": float(batch["purchasePrice"] or 0) if price is None else price})


def sync_mirror(conn: Connection, tenant_id: str, medicine_id, restocked: bool = False) -> dict:
    """Recomputes the item's stock, mirrored batch and status from its batches."""
    medicine = find_or_404(conn, "pharmacy_medicines", tenant_id, medicine_id, "Medicine not found",
                           lock=True)
    batches = fetch_all(conn, 'SELECT * FROM pharmacy_medicine_batches'
                              ' WHERE "tenantId" = :t AND "medicineId" = :m'
                              ' AND "deletedAt" IS NULL', t=tenant_id, m=medicine_id)
    total = sum(max(0, b["stockQty"]) for b in batches)
    ordered = sorted(batches, key=fefo_key)
    mirror = next((b for b in ordered if sellable(b, b["stockQty"])), None) \
        or next((b for b in ordered if b["status"] == "Active"), None) \
        or (ordered[0] if ordered else None)
    previous = medicine["status"]
    patch = {"stockQty": total}
    if mirror:
        patch |= {"batchNo": mirror["batchNo"], "expiryDate": mirror["expiryDate"],
                  "mfgDate": mirror["mfgDate"]}
    patch["status"] = medicine_status(total, medicine["minStockLevel"],
                                      patch.get("expiryDate", medicine["expiryDate"]))
    if restocked:
        patch["lastRestocked"] = datetime.now()
    update(conn, "pharmacy_medicines", medicine, patch)
    _alert(conn, medicine, previous)
    return medicine


def alert_if_needed(conn: Connection, medicine: dict, previous: str | None) -> None:
    _alert(conn, medicine, previous)
