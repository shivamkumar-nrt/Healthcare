"""All SQL for the reorder suggestions. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all


def on_order_rows(conn, tenant: str):
    return fetch_all(
        conn, 'SELECT i."medicineId", SUM(GREATEST(i.qty - COALESCE(i."receivedQty", 0), 0)) AS qty'
              ' FROM pharmacy_purchase_order_items i JOIN pharmacy_purchase_orders p'
              ' ON p.id = i."purchaseOrderId" AND p."deletedAt" IS NULL'
              ' WHERE p."tenantId" = :t AND i."deletedAt" IS NULL'
              " AND p.status::text IN ('Draft', 'Ordered', 'Partially Received')"
              ' GROUP BY i."medicineId"', t=tenant)


def outward_rows(conn, tenant: str, start: str, end: str):
    return fetch_all(
        conn, 'SELECT "medicineId", SUM(quantity) AS qty, MAX("transactionDate") AS last'
              ' FROM pharmacy_stock_transactions WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              " AND type::text IN ('Stock Out', 'Dispensed')"
              ' AND "transactionDate" BETWEEN CAST(:f AS timestamp) AND CAST(:u AS timestamp)'
              ' GROUP BY "medicineId"', t=tenant, f=f"{start} 00:00:00", u=f"{end} 23:59:59")


def sellable_stock_rows(conn, tenant: str, as_of: str):
    return fetch_all(
        conn, 'SELECT "medicineId", SUM("stockQty") AS qty FROM pharmacy_medicine_batches'
              ' WHERE "tenantId" = :t AND "deletedAt" IS NULL AND status::text = \'Active\''
              ' AND "stockQty" > 0 AND "expiryDate" > CAST(:d AS date) GROUP BY "medicineId"',
        t=tenant, d=as_of)


def moved_medicine_rows(conn, tenant: str):
    return fetch_all(
        conn, 'SELECT x."medicineId" FROM pharmacy_stock_transactions x'
              ' JOIN pharmacy_medicines m ON m.id = x."medicineId" AND m."deletedAt" IS NULL'
              ' WHERE x."tenantId" = :t AND x."deletedAt" IS NULL'
              ' AND m."lastRestocked" IS NULL AND m."stockQty" <= 0'
              ' GROUP BY x."medicineId"', t=tenant)


def shelf_rows(conn, tenant: str, as_of: str):
    held = ("SUM(CASE WHEN b.status::text = 'Active' AND b.\"expiryDate\" > CAST(:d AS date)"
            ' THEN s."stockQty" ELSE 0 END)')
    batch = ' JOIN pharmacy_medicine_batches b ON b.id = s."batchId" AND b."deletedAt" IS NULL'
    live = ' WHERE s."tenantId" = :t AND s."deletedAt" IS NULL'
    return fetch_all(
        conn, f'SELECT s."medicineId", s."pharmacyId", p.name, {held} AS qty,'
              ' MAX(s."reorderLevel") AS reorder, MAX(s."minStockLevel") AS minimum,'
              ' MAX(s."maxStockLevel") AS maximum FROM pharmacy_stock_balances s'
              ' JOIN pharmacy_locations p ON p.id = s."pharmacyId" AND p."deletedAt" IS NULL'
              f'{batch}{live} AND s."locationType"::text = \'pharmacy\' AND p."isActive"'
              ' GROUP BY s."medicineId", s."pharmacyId", p.name', t=tenant, d=as_of)


def pharmacy_sold_rows(conn, tenant: str, start: str, end: str):
    return fetch_all(
        conn, 'SELECT "medicineId", "pharmacyId", SUM(quantity) AS qty'
              ' FROM pharmacy_stock_transactions WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              " AND type::text IN ('Stock Out', 'Dispensed') AND \"pharmacyId\" IS NOT NULL"
              ' AND "destinationPharmacyId" IS NULL'
              ' AND "transactionDate" BETWEEN CAST(:f AS timestamp) AND CAST(:u AS timestamp)'
              ' GROUP BY "medicineId", "pharmacyId"',
        t=tenant, f=f"{start} 00:00:00", u=f"{end} 23:59:59")


def godown_rows(conn, tenant: str, as_of: str):
    held = ("SUM(CASE WHEN b.status::text = 'Active' AND b.\"expiryDate\" > CAST(:d AS date)"
            ' THEN s."stockQty" ELSE 0 END)')
    batch = ' JOIN pharmacy_medicine_batches b ON b.id = s."batchId" AND b."deletedAt" IS NULL'
    live = ' WHERE s."tenantId" = :t AND s."deletedAt" IS NULL'
    return fetch_all(
        conn, f'SELECT s."medicineId", {held} AS qty FROM pharmacy_stock_balances s{batch}{live}'
              ' AND s."locationType"::text = \'warehouse\' AND s."pharmacyId" IS NULL'
              ' GROUP BY s."medicineId"', t=tenant, d=as_of)


def active_medicines_with_supplier(conn, tenant: str):
    return fetch_all(
        conn, 'SELECT m.*, s.id AS "supId", s.name AS "supName" FROM pharmacy_medicines m'
              ' LEFT JOIN pharmacy_suppliers s ON s.id = m."supplierId" AND s."deletedAt" IS NULL'
              ' WHERE m."tenantId" = :t AND m."isActive" AND m."deletedAt" IS NULL', t=tenant)
