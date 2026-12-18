"""All SQL for goods receipts. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one
from app.modules.pharmacy_core_receipts.entity.pharmacy_core_receipts_entity import RECEIPTS


def related(conn, table: str, row_id) -> dict | None:
    return fetch_one(conn, f'SELECT * FROM {table} WHERE id = :i AND "deletedAt" IS NULL',
                     i=row_id) if row_id else None


def purchase_unit_labels(conn, receipt_id) -> dict:
    return fetch_one(
        conn, 'SELECT MIN(m."purchaseUnitLabel") AS label,'
              ' COUNT(DISTINCT LOWER(TRIM(m."purchaseUnitLabel"))) AS labels'
              ' FROM pharmacy_goods_receipt_items i JOIN pharmacy_medicines m'
              ' ON m.id = i."medicineId" AND m."deletedAt" IS NULL'
              ' WHERE i."goodsReceiptId" = :r AND i."deletedAt" IS NULL', r=receipt_id)


def list_receipts(conn, tenant_id: str, query: dict) -> tuple[list[dict], int]:
    """The newest receipts (up to the limit) and how many match in all."""
    where, params = ['g."tenantId" = :t', 'g."deletedAt" IS NULL'], {"t": tenant_id}
    for key, clause in (("supplierId", 'g."supplierId" = :supplierId'),
                        ("dateFrom", 'g."receiptDate" >= CAST(:dateFrom AS date)'),
                        ("dateTo", 'g."receiptDate" <= CAST(:dateTo AS date)')):
        if query.get(key):
            where.append(clause)
            params[key] = query[key]
    search = (query.get("search") or "").strip().lower()
    if search:
        where.append('(LOWER(g.code) LIKE :q OR LOWER(g."supplierInvoiceNo") LIKE :q OR'
                     ' LOWER(s.name) LIKE :q OR LOWER(o.code) LIKE :q)')
        params["q"] = f"%{search}%"
    base = (f"FROM {RECEIPTS} g LEFT JOIN pharmacy_suppliers s ON s.id = g.\"supplierId\""
            ' AND s."deletedAt" IS NULL LEFT JOIN pharmacy_purchase_orders o'
            ' ON o.id = g."purchaseOrderId" AND o."deletedAt" IS NULL'
            f" WHERE {' AND '.join(where)}")
    limit = min(max(int(query.get("limit") or 200), 1), 1000)
    receipts = fetch_all(
        conn, f'SELECT g.*, s.name AS "supplierName", o.code AS "orderCode" {base}'
              ' ORDER BY g."receiptDate" DESC, g.code DESC LIMIT :take', **params, take=limit)
    total = fetch_one(conn, f"SELECT COUNT(*) AS n {base}", **params)["n"]
    return receipts, total


def earliest_receipt_date(conn, tenant_id: str):
    return fetch_one(conn, f'SELECT MIN("receiptDate") AS d FROM {RECEIPTS}'
                           ' WHERE "tenantId" = :t AND "deletedAt" IS NULL', t=tenant_id)["d"]


def receipt_items(conn, receipt_id) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_goods_receipt_items WHERE'
                           ' "goodsReceiptId" = :r AND "deletedAt" IS NULL', r=receipt_id)


def pos_settings(conn, tenant_id: str) -> dict | None:
    return fetch_one(conn, 'SELECT * FROM pharmacy_pos_settings WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL', t=tenant_id)


def grn_counter(conn, tenant_id: str, branch_id, year) -> dict | None:
    return fetch_one(
        conn, 'SELECT "lastNumber" FROM pharmacy_code_counters WHERE "tenantId" = :t'
              ' AND scope = \'GRN\' AND "branchId" IS NOT DISTINCT FROM CAST(:b AS uuid)'
              ' AND "financialYear" IS NOT DISTINCT FROM CAST(:y AS varchar)'
              ' AND "deletedAt" IS NULL', t=tenant_id, b=branch_id, y=year)
