"""All SQL for the ops reports. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all


def goods_receipts(conn, tenant: str, start: str, to: str, supplier_id) -> list:
    params = {"t": tenant, "f": start, "to": to}
    supplier = ""
    if supplier_id:
        supplier = ' AND r."supplierId" = :s'
        params["s"] = supplier_id
    return fetch_all(
        conn, 'SELECT r.*, s.name AS supplier_name FROM pharmacy_goods_receipts r'
              ' LEFT JOIN pharmacy_suppliers s ON s.id = r."supplierId" AND s."deletedAt" IS NULL'
              ' WHERE r."tenantId" = :t AND r."deletedAt" IS NULL'
              f' AND r."receiptDate" BETWEEN :f AND :to{supplier}'
              ' ORDER BY r."receiptDate" DESC, r.code DESC LIMIT 1000', **params)


def receipt_unit_labels(conn, tenant: str, receipt_ids: list) -> list:
    return fetch_all(
        conn, 'SELECT i."goodsReceiptId" AS id, MIN(m."purchaseUnitLabel") AS label,'
              ' COUNT(DISTINCT LOWER(TRIM(m."purchaseUnitLabel"))) AS labels'
              ' FROM pharmacy_goods_receipt_items i'
              ' JOIN pharmacy_medicines m ON m.id = i."medicineId"'
              ' AND m."deletedAt" IS NULL'
              ' WHERE i."tenantId" = :t AND i."deletedAt" IS NULL'
              ' AND i."goodsReceiptId" = ANY(CAST(:ids AS uuid[])) GROUP BY 1',
        t=tenant, ids=receipt_ids)


def approved_write_offs(conn, tenant: str, start: str, to: str) -> list:
    return fetch_all(
        conn, 'SELECT w.quantity, w."unitCost", s.id AS supplier, s.name FROM'
              ' pharmacy_write_offs w LEFT JOIN pharmacy_medicine_batches b'
              ' ON b.id = w."batchId" AND b."deletedAt" IS NULL'
              ' LEFT JOIN pharmacy_suppliers s ON s.id = b."supplierId"'
              ' AND s."deletedAt" IS NULL'
              ' WHERE w."tenantId" = :t AND w."deletedAt" IS NULL AND w.status = \'Approved\''
              ' AND DATE(w."requestedAt") BETWEEN :f AND :to LIMIT 5000',
        t=tenant, f=start, to=to)


def purchase_returns(conn, tenant: str, start: str, to: str) -> list:
    return fetch_all(
        conn, 'SELECT n."supplierId", n."totalAmount", n."settledAmount", s.name FROM'
              ' pharmacy_purchase_returns n LEFT JOIN pharmacy_suppliers s'
              ' ON s.id = n."supplierId" AND s."deletedAt" IS NULL'
              ' WHERE n."tenantId" = :t AND n."deletedAt" IS NULL'
              ' AND n."noteDate" BETWEEN :f AND :to LIMIT 5000', t=tenant, f=start, to=to)


def activity_logs(conn, where: list, params: dict) -> list:
    return fetch_all(conn, f'SELECT * FROM activity_logs WHERE {" AND ".join(where)}'
                           ' ORDER BY "createdAt" DESC LIMIT :n', **params)


def actor_profiles(conn, actor_ids: list) -> list:
    return fetch_all(conn, 'SELECT "userId", "firstName", "lastName" FROM user_profiles'
                           ' WHERE "userId" = ANY(CAST(:ids AS uuid[]))'
                           ' AND "deletedAt" IS NULL', ids=actor_ids)


def active_medicines(conn, tenant: str) -> list:
    return fetch_all(conn, 'SELECT * FROM pharmacy_medicines WHERE "tenantId" = :t'
                           ' AND "isActive" = true AND "deletedAt" IS NULL', t=tenant)


def units_sold(conn, tenant: str, start: str, to: str) -> list:
    return fetch_all(
        conn, 'SELECT "medicineId" AS id, SUM(quantity) AS qty,'
              ' MAX("transactionDate") AS last FROM pharmacy_stock_transactions'
              ' WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              " AND type IN ('Stock Out', 'Dispensed')"
              ' AND "transactionDate" BETWEEN :f AND :to GROUP BY 1',
        t=tenant, f=start, to=to)
