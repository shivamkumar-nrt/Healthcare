"""All SQL for batches. Receives an open connection; owns no transactions."""

from datetime import datetime, timedelta

from app.core.pharmacy_common import fetch_all, fetch_one, scalar
from app.modules.pharmacy_core_batches.entity.pharmacy_core_batches_entity import BATCHES, MEDICINES


def damage_flag_rows(conn, tenant_id: str, batch_ids: list) -> list:
    return fetch_all(
        conn, 'SELECT "batchId", reason::text AS reason, quantity FROM pharmacy_write_offs'
              ' WHERE "tenantId" = :t AND status::text = \'Pending\' AND "deletedAt" IS NULL'
              ' AND "batchId" = ANY(CAST(:ids AS uuid[]))'
              " AND reason::text IN ('Damaged', 'Breakage', 'Recall')",
        t=tenant_id, ids=batch_ids) if batch_ids else []


def item_batches(conn, tenant_id: str, medicine_id) -> list:
    return fetch_all(conn, f'SELECT * FROM {BATCHES} WHERE "tenantId" = :t AND "medicineId" = :m'
                           ' AND "deletedAt" IS NULL', t=tenant_id, m=medicine_id)


def register_batches(conn, tenant_id: str, query: dict) -> list:
    where = ['b."tenantId" = :t', 'b."deletedAt" IS NULL', 'm."deletedAt" IS NULL']
    params: dict = {"t": tenant_id}

    def add(clause: str, **values):
        where.append(clause)
        params.update(values)

    def trimmed(key):
        return (query.get(key) or "").strip()

    if query.get("medicineId"):
        add('b."medicineId" = :medicine', medicine=query["medicineId"])
    if query.get("status"):
        add("b.status::text = :status", status=query["status"])
    if trimmed("category"):
        add("m.category::text = :category", category=trimmed("category"))
    if trimmed("manufacturer"):
        add("LOWER(m.manufacturer) = :maker", maker=trimmed("manufacturer").lower())
    if query.get("gstPercent") is not None:
        add('m."gstPercent" = :gst', gst=query["gstPercent"])
    if query.get("unit"):
        add('(LOWER(m."salesUnitLabel") = :unit OR LOWER(m."purchaseUnitLabel") = :unit)',
            unit=query["unit"].lower())
    if query.get("conversionMin") is not None:
        add('m."unitsPerPurchaseUnit" >= :low', low=query["conversionMin"])
    if query.get("conversionMax") is not None:
        add('m."unitsPerPurchaseUnit" <= :high', high=query["conversionMax"])
    if query.get("negativeStock"):
        add('b."stockQty" < 0')
    if query.get("dumpDays"):
        add('m."stockQty" > 0 AND NOT EXISTS (SELECT 1 FROM pharmacy_stock_transactions x'
            ' WHERE x."medicineId" = m.id AND x."deletedAt" IS NULL'
            " AND x.type::text IN ('Stock Out', 'Dispensed') AND x.\"transactionDate\" >= :since)",
            since=datetime.now() - timedelta(days=min(int(query["dumpDays"]), 36500)))
    if trimmed("schedule"):
        add("UPPER(m.schedule::text) = :schedule", schedule=trimmed("schedule").upper())
    if trimmed("itemCategory"):
        add('m."itemCategory"::text = :item', item=trimmed("itemCategory"))
    if trimmed("rack"):
        add('LOWER(m."rackLocation") LIKE :rack', rack=f"%{trimmed('rack').lower()}%")
    if query.get("narcotic") is not None:
        add('m."isNarcotic" = :narcotic', narcotic=query["narcotic"])
    if query.get("supplierId"):
        add('b."supplierId" = :supplier', supplier=query["supplierId"])
    if trimmed("search"):
        add('(LOWER(m.name) LIKE :search OR LOWER(m.code) LIKE :search'
            ' OR LOWER(b."batchNo") LIKE :search)', search=f"%{trimmed('search').lower()}%")

    return fetch_all(
        conn,
        'SELECT b.*, m.name AS "medicineName", m.code AS "medicineCode", m.strength, m.category,'
        ' m."salesUnitLabel", m."purchaseUnitLabel", m."unitsPerPurchaseUnit",'
        f' s.name AS "supplierName" FROM {BATCHES} b JOIN {MEDICINES} m ON m.id = b."medicineId"'
        ' LEFT JOIN pharmacy_suppliers s ON s.id = b."supplierId" AND s."deletedAt" IS NULL'
        f' WHERE {" AND ".join(where)} ORDER BY b."expiryDate"', **params)


def last_sale(conn, tenant_id: str, medicine_id: str, patient=None):
    return fetch_one(
        conn,
        'SELECT s."invoiceNumber", s.code, s."createdAt" AS "soldAt", s."customerName",'
        ' i."unitPrice", i."discountPercent" FROM pharmacy_pos_sale_items i'
        ' JOIN pharmacy_pos_sales s ON s.id = i."saleId" AND s."deletedAt" IS NULL'
        ' WHERE s."tenantId" = :t AND i."medicineId" = :m AND i."deletedAt" IS NULL'
        " AND s.kind::text = 'Sale' AND s.\"cancelledAt\" IS NULL"
        + (' AND s."patientId" = :p' if patient else "")
        + ' ORDER BY s."createdAt" DESC LIMIT 1',
        t=tenant_id, m=medicine_id, **({"p": patient} if patient else {}))


def last_receipt(conn, tenant_id: str, medicine_id: str):
    return fetch_one(
        conn,
        'SELECT r."receiptDate", s.name AS "supplierName", i."billRate", i."unitPrice"'
        ' FROM pharmacy_goods_receipt_items i JOIN pharmacy_goods_receipts r'
        ' ON r.id = i."goodsReceiptId" AND r."deletedAt" IS NULL'
        ' LEFT JOIN pharmacy_suppliers s ON s.id = r."supplierId" AND s."deletedAt" IS NULL'
        ' WHERE i."tenantId" = :t AND i."medicineId" = :m AND i."deletedAt" IS NULL'
        ' ORDER BY r."receiptDate" DESC, r."createdAt" DESC LIMIT 1', t=tenant_id, m=medicine_id)


def recent_receipts(conn, tenant_id: str, medicine_id: str) -> list:
    return fetch_all(
        conn,
        'SELECT r.id AS "receiptId", r.code AS "receiptCode", r."receiptDate", r."supplierId",'
        ' s.name AS "supplierName", r."supplierInvoiceNo", i."batchNo", i."expiryDate",'
        ' i."chargedQty", i."freeQty", i."billRate", i."unitPrice", i."discountPercent",'
        ' i."schemePercent", i.mrp FROM pharmacy_goods_receipt_items i'
        ' JOIN pharmacy_goods_receipts r ON r.id = i."goodsReceiptId" AND r."deletedAt" IS NULL'
        ' LEFT JOIN pharmacy_suppliers s ON s.id = r."supplierId" AND s."deletedAt" IS NULL'
        ' WHERE i."tenantId" = :t AND i."medicineId" = :m AND i."deletedAt" IS NULL'
        ' ORDER BY r."receiptDate" DESC, r."createdAt" DESC LIMIT 5', t=tenant_id, m=medicine_id)


def pending_order_qty(conn, tenant_id: str, medicine_id: str):
    return scalar(
        conn,
        'SELECT COALESCE(SUM(GREATEST(i.qty - i."receivedQty", 0)), 0)'
        ' FROM pharmacy_purchase_order_items i JOIN pharmacy_purchase_orders o'
        ' ON o.id = i."purchaseOrderId" AND o."deletedAt" IS NULL'
        ' WHERE i."tenantId" = :t AND i."medicineId" = :m AND i."deletedAt" IS NULL'
        " AND o.status::text IN ('Ordered', 'Partially Received')", t=tenant_id, m=medicine_id)


def near_expiry_settings(conn, tenant_id: str):
    return fetch_one(conn, 'SELECT "nearExpiryDaysMedicine" AS days FROM pharmacy_pos_settings'
                           ' WHERE "tenantId" = :t AND "deletedAt" IS NULL LIMIT 1',
                     t=tenant_id)


def reserved_by_batch(conn, tenant_id: str, ids: list) -> list:
    return fetch_all(
        conn, 'SELECT i."batchId", COALESCE(SUM(i.qty), 0) AS qty'
              ' FROM pharmacy_stock_reservation_items i JOIN pharmacy_stock_reservations r'
              ' ON r.id = i."reservationId" WHERE i."tenantId" = :t AND i."deletedAt" IS NULL'
              ' AND i."batchId" = ANY(CAST(:ids AS uuid[]))'
              " AND r.status::text IN ('Held', 'Paid') GROUP BY i.\"batchId\"",
        t=tenant_id, ids=ids)


def shelf_medicines(conn, tenant_id: str, ids: list) -> list:
    return fetch_all(
        conn, f'SELECT id, "storageLocationId", "rackLocation" FROM {MEDICINES}'
              ' WHERE "tenantId" = :t AND id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
        t=tenant_id, ids=ids) if ids else []


def placements(conn, tenant_id: str, branch, ids: list) -> list:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_medicine_placements WHERE "tenantId" = :t'
              ' AND "branchId" = :b AND "medicineId" = ANY(CAST(:ids AS uuid[]))',
        t=tenant_id, b=branch, ids=ids) if branch and ids else []


def storage_locations(conn, tenant_id: str) -> list:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_storage_locations WHERE "tenantId" = :t'
              ' AND "deletedAt" IS NULL', t=tenant_id)
