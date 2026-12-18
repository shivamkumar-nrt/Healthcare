"""All SQL for the stock ledger, balances and adjustments. Receives an open connection."""

from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all, fetch_one
from app.common.pipes.pagination import paginate
from app.modules.pharmacy_orders_stock.entity.pharmacy_orders_stock_entity import CONFIG, SELECT, SOURCE

_BATCHES = ('SELECT * FROM pharmacy_medicine_batches WHERE "tenantId" = :t AND "medicineId" = :m'
            ' AND "deletedAt" IS NULL')


def find_medicine(conn, tenant: str, medicine_id) -> dict | None:
    return fetch_one(conn, 'SELECT * FROM pharmacy_medicines WHERE id = :i AND "tenantId" = :t'
                           ' AND "deletedAt" IS NULL', i=medicine_id, t=tenant)


def page(conn: Connection, tenant: str, query: dict, medicine_id=None):
    where, params = ['tx."tenantId" = :tenant', 'tx."deletedAt" IS NULL'], {"tenant": tenant}
    if medicine_id:
        where.append('tx."medicineId" = :medicine')
        params["medicine"] = medicine_id
    return paginate(conn, query, CONFIG, select=SELECT, source=SOURCE, where=where,
                    params=params)


def dispense_sales(conn, tenant: str, consultation_ids: list) -> list:
    return fetch_all(
        conn, 'SELECT code, "invoiceNumber", "consultationId", "prescriptionId", "createdAt"'
              ' FROM pharmacy_pos_sales WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' AND CAST("consultationId" AS text) = ANY(:ids)',
        t=tenant, ids=consultation_ids)


def balance_rows(conn, where: list, params: dict) -> list:
    return fetch_all(
        conn, 'SELECT b.*, m.name AS "medicineName", m.code AS "medicineCode",'
              ' m."salesUnitLabel" AS sales, m."purchaseUnitLabel" AS purchase,'
              ' m."unitsPerPurchaseUnit" AS pack, m."reorderLevel" AS "medicineReorder",'
              ' x."batchNo", x."expiryDate", x.mrp, x."purchasePrice", w.name AS "warehouseName",'
              ' p.name AS "pharmacyName" FROM pharmacy_stock_balances b'
              ' LEFT JOIN pharmacy_medicines m ON m.id = b."medicineId" AND m."deletedAt" IS NULL'
              ' LEFT JOIN pharmacy_medicine_batches x ON x.id = b."batchId"'
              ' AND x."deletedAt" IS NULL LEFT JOIN pharmacy_warehouses w'
              ' ON w.id = b."warehouseId" AND w."deletedAt" IS NULL LEFT JOIN pharmacy_locations p'
              ' ON p.id = b."pharmacyId" AND p."deletedAt" IS NULL'
              f" WHERE {' AND '.join(where)}"
              ' ORDER BY m.name, b."locationType", x."expiryDate"', **params)


def recent_moves(conn, tenant: str, medicine_ids: list, limit: int) -> list:
    return fetch_all(
        conn, 'SELECT "medicineId", "warehouseId", "pharmacyId", "batchId", "transactionDate",'
              ' type, code FROM pharmacy_stock_transactions WHERE "tenantId" = :t'
              ' AND "deletedAt" IS NULL AND "medicineId" = ANY(CAST(:ids AS uuid[]))'
              ' ORDER BY "transactionDate" DESC, "createdAt" DESC LIMIT :n',
        t=tenant, ids=medicine_ids, n=limit)


def latest_transaction(conn, tenant: str, batch_id) -> dict | None:
    return fetch_one(conn, 'SELECT * FROM pharmacy_stock_transactions WHERE "tenantId" = :t'
                           ' AND "batchId" = :b AND "deletedAt" IS NULL'
                           ' ORDER BY "createdAt" DESC, code DESC LIMIT 1', t=tenant, b=batch_id)


def find_batch(conn, tenant: str, medicine_id, batch_id) -> dict | None:
    return fetch_one(conn, _BATCHES + " AND id = :b", t=tenant, m=medicine_id, b=batch_id)


def active_batches(conn, tenant: str, medicine_id) -> list:
    return fetch_all(conn, _BATCHES + " AND status::text = 'Active'", t=tenant, m=medicine_id)
