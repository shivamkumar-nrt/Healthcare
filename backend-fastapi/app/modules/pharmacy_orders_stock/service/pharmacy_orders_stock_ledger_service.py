"""The stock ledger, location balances, hand adjustments and the medicine file."""

from datetime import UTC, datetime

from sqlalchemy.engine import Connection

from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_allocate import resolve as allocate
from app.core.pharmacy_common import entity, num
from app.core.pharmacy_core2 import user_names
from app.core.pharmacy_orders import EXPORT_CAP, csv_export
from app.core.pharmacy_stock import (
    apply_batch_delta,
    get_or_create_batch,
    pos_settings,
    receive_into_batch,
    stock_scope,
)
from app.modules.pharmacy_core_medicines.service import pharmacy_core_medicines_service as medicines
from app.modules.pharmacy_orders_stock.repository import pharmacy_orders_stock_ledger_repository as repo
from app.modules.pharmacy_orders_stock.entity.pharmacy_orders_stock_entity import CONFIG
from app.modules.pharmacy_orders_stock.service.pharmacy_orders_stock_transfers_service import assert_godown_allowed


def response(row: dict) -> dict:
    """toStockTransactionResponse."""
    shown = entity(row)
    return {
        "id": shown["id"], "code": row["code"], "medicineId": shown["medicineId"],
        "medicineName": row.get("medicineName"),
        "salesUnitLabel": row.get("salesLabel") or None,
        "purchaseUnitLabel": row.get("purchaseLabel") or None,
        "unitsPerPurchaseUnit": max(1, num(row.get("pack")) or 1),
        "batchId": shown["batchId"], "batchNo": row["batchNo"],
        "fefoOverrideReason": row["fefoOverrideReason"],
        "fefoOverrideNote": row["fefoOverrideNote"], "pharmacyId": shown["pharmacyId"],
        "pharmacyName": row.get("pharmacyName"), "warehouseId": shown["warehouseId"],
        "warehouseName": row.get("warehouseName"), "type": row["type"],
        "quantity": row["quantity"], "previousStock": row["previousStock"],
        "newStock": row["newStock"],
        "unitPrice": None if row["unitPrice"] is None else num(row["unitPrice"]),
        "amount": None if row["amount"] is None else num(row["amount"]),
        "referenceType": row["referenceType"], "referenceId": shown["referenceId"],
        "referenceCode": row["referenceCode"], "reason": row["reason"], "notes": row["notes"],
        "transactionDate": shown["transactionDate"], "createdAt": shown["createdAt"]}


def medicine_or_404(conn, tenant: str, medicine_id) -> dict:
    row = repo.find_medicine(conn, tenant, medicine_id)
    if not row:
        raise not_found("Medicine not found")
    return row


def page(conn: Connection, tenant: str, query: dict, medicine_id=None):
    rows, meta, links = repo.page(conn, tenant, query, medicine_id)
    return [dict(r) for r in rows], meta, links


def _dispense_bills(conn, tenant: str, rows: list) -> dict:
    """The bill behind a prescription dispense recorded with the prescription id."""
    pending = [r for r in rows if r["referenceType"] == "Prescription" and r["referenceId"]
               and len(r["referenceCode"] or "") == 36 and r["referenceCode"].count("-") == 4]
    if not pending:
        return {}
    sales = repo.dispense_sales(conn, tenant, [str(r["referenceId"]) for r in pending])
    out = {}
    for tx in pending:
        at = tx["transactionDate"].astimezone(UTC)
        best = None
        for sale in sales:
            if str(sale["consultationId"]) != str(tx["referenceId"]) or (
                    sale["prescriptionId"] and str(sale["prescriptionId"]) != tx["referenceCode"]):
                continue
            made = sale["createdAt"]
            made = made if made.tzinfo else made.replace(tzinfo=UTC)
            gap = abs((made - at).total_seconds())
            if gap <= 300 and (best is None or gap < best[1]):
                best = (sale["invoiceNumber"] or sale["code"], gap)
        if best:
            out[str(tx["id"])] = best[0]
    return out


def tenant_page(conn: Connection, tenant: str, query: dict):
    """listStockTransactions: with who recorded each movement."""
    rows, meta, links = page(conn, tenant, query)
    names = user_names(conn, [r["createdBy"] for r in rows])
    bills = _dispense_bills(conn, tenant, rows)
    data = []
    for row in rows:
        item = {**response(row), "createdByName": names.get(str(row["createdBy"]))}
        if str(row["id"]) in bills:
            item["referenceCode"] = bills[str(row["id"])]
        data.append(item)
    return data, meta, links


def _scalar(value) -> str:
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return "" if value is None else str(value)


def export(conn: Connection, tenant: str, query: dict, costs: bool) -> dict:
    found, number = [], 1
    while len(found) < EXPORT_CAP:
        rows, meta, _ = tenant_page(conn, tenant,
                                    {**query, "page": number, "limit": CONFIG.max_limit})
        found += rows
        if len(rows) < CONFIG.max_limit or number >= meta["totalPages"]:
            break
        number += 1

    def override(x):
        if not x["fefoOverrideReason"]:
            return ""
        by = x["createdByName"]
        parts = [x["fefoOverrideReason"], (x["fefoOverrideNote"] or "").strip(),
                 f"by {by}" if by else None]
        return " — ".join(p for p in parts if p)

    columns = [
        ("Code", lambda x: x["code"]), ("Date", lambda x: x["transactionDate"]),
        ("Medicine", lambda x: x["medicineName"]),
        ("Type", lambda x: f"{x['type']} (below stock)"
         if x["previousStock"] >= 0 and x["newStock"] < 0 else x["type"]),
        ("Quantity", lambda x: x["quantity"]), ("Previous Stock", lambda x: x["previousStock"]),
        ("New Stock", lambda x: x["newStock"])]
    if costs:
        columns += [("Unit Price", lambda x: x["unitPrice"]), ("Amount", lambda x: x["amount"])]
    columns += [
        ("Reference Type", lambda x: x["referenceType"]),
        ("Reference Code", lambda x: x["referenceCode"]),
        ("Reference Id", lambda x: x["referenceId"]), ("Reason", lambda x: x["reason"]),
        ("Notes", lambda x: x["notes"]), ("Recorded By", lambda x: x["createdByName"]),
        ("FEFO Override", override)]
    return csv_export("pharmacy-stock-transactions", [name for name, _ in columns],
                      [[_scalar(value(item)) for _, value in columns]
                       for item in found[:EXPORT_CAP]])


def _movement_key(medicine_id, kind, warehouse_id, pharmacy_id, batch_id) -> tuple:
    return (str(medicine_id), kind, "" if kind == "pharmacy" else str(warehouse_id or ""),
            str(pharmacy_id or ""), str(batch_id or ""))


def balances(conn: Connection, tenant: str, query: dict) -> list:
    stock_scope(conn, tenant, query.get("warehouseId"), None)
    stock_scope(conn, tenant, None, query.get("pharmacyId"))
    if query.get("medicineId"):
        medicine_or_404(conn, tenant, query["medicineId"])
    where, params = ['b."tenantId" = :t', 'b."deletedAt" IS NULL'], {"t": tenant}
    for key in ("locationType", "medicineId", "warehouseId", "pharmacyId"):
        if query.get(key):
            column = f'b."{key}"' + ("::text" if key == "locationType" else "")
            where.append(f"{column} = :{key}")
            params[key] = query[key]
    rows = repo.balance_rows(conn, where, params)
    last: dict = {}
    if rows:
        keys = {_movement_key(r["medicineId"], r["locationType"], r["warehouseId"],
                              r["pharmacyId"], r["batchId"]) for r in rows}
        moves = repo.recent_moves(conn, tenant, list({str(r["medicineId"]) for r in rows}),
                                  max(100, len(rows) * 5))
        for move in moves:
            kind = "pharmacy" if move["pharmacyId"] else "warehouse"
            for batch_id in (move["batchId"], None):
                key = _movement_key(move["medicineId"], kind, move["warehouseId"],
                                    move["pharmacyId"], batch_id)
                if key in keys and key not in last:
                    last[key] = move
    out = []
    for r in rows:
        shown = entity(r)
        kind = r["locationType"]
        move = last.get(_movement_key(r["medicineId"], kind, r["warehouseId"], r["pharmacyId"],
                                      r["batchId"]))
        label = (r["warehouseName"] or "Warehouse") if kind == "warehouse" \
            else (r["pharmacyName"] or "Pharmacy")
        reorder = r["reorderLevel"] if r["reorderLevel"] is not None else r["medicineReorder"]
        out.append({
            "id": shown["id"], "medicineId": shown["medicineId"],
            "medicineName": r["medicineName"] or shown["medicineId"],
            "medicineCode": r["medicineCode"] or "", "salesUnitLabel": r["sales"] or None,
            "purchaseUnitLabel": r["purchase"] or None,
            "unitsPerPurchaseUnit": max(1, num(r["pack"]) or 1), "locationType": kind,
            "warehouseId": shown["warehouseId"], "warehouseName": r["warehouseName"],
            "pharmacyId": shown["pharmacyId"], "pharmacyName": r["pharmacyName"],
            "locationLabel": label, "batchId": shown["batchId"], "batchNo": r["batchNo"],
            "expiryDate": shown["expiryDate"],
            "mrp": None if r["mrp"] is None else num(r["mrp"]),
            "purchasePrice": None if r["purchasePrice"] is None else num(r["purchasePrice"]),
            "reorderLevel": reorder, "stockQty": r["stockQty"],
            "lastMovementAt": entity(move)["transactionDate"] if move else None,
            "lastMovementType": move["type"] if move else None,
            "lastMovementCode": move["code"] if move else None})
    return out


def _latest(conn, tenant: str, batch_id, medicine: dict) -> dict:
    row = repo.latest_transaction(conn, tenant, batch_id)
    if not row:
        raise not_found("Stock transaction not found after posting.")
    return response({**row, "salesLabel": medicine["salesUnitLabel"],
                     "purchaseLabel": medicine["purchaseUnitLabel"],
                     "pack": medicine["unitsPerPurchaseUnit"]})


def _inbound_batch(conn, tenant: str, medicine: dict, dto: dict) -> dict:
    if dto.get("batchId"):
        batch = repo.find_batch(conn, tenant, medicine["id"], dto["batchId"])
        if not batch:
            raise bad_request("Selected batch does not belong to this medicine.")
        if batch["status"] != "Active":
            raise bad_request(f"Batch {batch['batchNo']} is {batch['status'].lower()} and cannot"
                              " receive stock.")
        return batch
    if dto.get("batchNo"):
        if not dto.get("expiryDate"):
            raise bad_request("Expiry date is required when receiving stock into a new batch.")
        return get_or_create_batch(conn, tenant, medicine, {
            "batchNo": dto["batchNo"], "expiryDate": dto["expiryDate"],
            "mfgDate": dto.get("mfgDate"), "mrp": dto.get("mrp"),
            "purchasePrice": dto.get("unitPrice"), "sellingPrice": None,
            "supplierId": dto.get("supplierId"),
            "supplierInvoiceNo": dto.get("supplierInvoiceNo"), "receivedAt": datetime.now()})
    active = repo.active_batches(conn, tenant, medicine["id"])
    if len(active) == 1:
        return active[0]
    raise bad_request(
        f"{medicine['name']} has no batches. Provide a batch number and expiry date to open one."
        if not active else
        f"{medicine['name']} holds {len(active)} batches. Select which batch is receiving stock.")


def adjust(conn: Connection, user: User, medicine_id, dto: dict) -> dict:
    """createStockAdjustment, for every type but 'Adjustment', inside a `write_tx`."""
    tenant = user.tenant_id
    medicine = medicine_or_404(conn, tenant, medicine_id)
    quantity = int(dto["quantity"])
    if quantity <= 0:
        raise bad_request("Quantity must be greater than zero.")
    kind = dto["type"]
    if dto.get("direction"):
        raise bad_request(f"Direction may only be given on an Adjustment; {kind} moves one way.")
    location = None
    if pos_settings(conn, tenant)["enableMultiplePharmacies"]:
        warehouse, pharmacy = dto.get("warehouseId"), dto.get("pharmacyId")
        assert_godown_allowed(conn, tenant, warehouse)
        if bool(warehouse) == bool(pharmacy):
            raise bad_request("Stock adjustment requires either a warehouse or a pharmacy.")
        location = stock_scope(conn, tenant, warehouse, pharmacy)
    options = {
        "type": kind, "referenceType": dto.get("referenceType") or "Manual",
        "referenceId": dto.get("referenceId") if dto.get("referenceId") is not None
        else str(medicine["id"]),
        "referenceCode": dto.get("referenceCode"),
        "reason": dto.get("reason") if dto.get("reason") is not None else "Manual stock adjustment",
        "notes": dto.get("notes"), "unitPrice": dto.get("unitPrice"), "location": location}
    if kind in ("Stock In", "Returned"):
        batch = _inbound_batch(conn, tenant, medicine, dto)
        receive_into_batch(conn, user, medicine, batch, quantity, options)
        return _latest(conn, tenant, batch["id"], medicine)
    picked = allocate(conn, tenant, medicine, {
        "qty": quantity, "batchId": dto.get("batchId"),
        "fefoOverrideReason": dto.get("fefoOverrideReason"),
        "fefoOverrideNote": dto.get("reason")}, location)
    last = None
    for line in picked["allocations"]:
        apply_batch_delta(conn, user, medicine, line["batchId"], line["qty"], {
            **options, "fefoOverrideReason": picked["overrideReason"],
            "fefoOverrideNote": picked["overrideNote"]})
        last = line["batchId"]
    return _latest(conn, tenant, last, medicine)


def medicine_export(conn: Connection, tenant: str, query: dict, raw: dict, warehouse, pharmacy,
                    costs: bool) -> dict:
    found, number = [], 1
    while True:
        rows, meta, _ = medicines.list_medicines(
            conn, tenant, {**query, "page": number, "limit": 100}, raw, warehouse, pharmacy)
        found += rows
        if number >= meta["totalPages"]:
            break
        number += 1
    headers = ["Code", "Name", "Generic Name", "Category", "Manufacturer", "Batch No",
               "Purchase Unit", "Sales Unit", "Units Per Purchase Unit", "Stock Qty", "Min Stock",
               "Max Stock", "MRP", "Purchase Price", "Selling Price", "Expiry Date", "Status",
               "Supplier Name", "Barcode", "Rack Location"]
    keys = ("code", "name", "genericName", "category", "manufacturer", "batchNo",
            "purchaseUnitLabel", "salesUnitLabel", "unitsPerPurchaseUnit", "stockQty",
            "minStockLevel", "maxStockLevel", "mrp", "purchasePrice", "sellingPrice",
            "expiryDate", "status", "supplierName", "barcode", "rackLocation")
    return csv_export("medicines", headers, [
        [_scalar(row.get(k)) if costs or k != "purchasePrice" else "" for k in keys]
        for row in found])
