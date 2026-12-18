"""All SQL for the goods receipt note and the supplier bill a delivery writes.
Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one, insert


def insert_receipt(conn, values: dict):
    return insert(conn, "pharmacy_goods_receipts", values)


def insert_receipt_item(conn, values: dict):
    return insert(conn, "pharmacy_goods_receipt_items", values)


def pos_settings(conn, tenant: str):
    return fetch_one(conn, 'SELECT * FROM pharmacy_pos_settings WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL', t=tenant)


def pharmacy_location(conn, pharmacy_id, tenant: str):
    return fetch_one(conn, 'SELECT "branchId" FROM pharmacy_locations WHERE id = :i'
                           ' AND "tenantId" = :t AND "deletedAt" IS NULL',
                     i=pharmacy_id, t=tenant)


def branch_by_id(conn, branch_id):
    return fetch_one(conn, 'SELECT code FROM branches WHERE id = :i'
                           ' AND "deletedAt" IS NULL', i=branch_id)


def lock_grn_counter(conn, tenant: str, branch_id, year):
    return fetch_one(
        conn, 'SELECT id, "lastNumber" FROM pharmacy_code_counters WHERE "tenantId" = :t'
              " AND scope = 'GRN' AND \"branchId\" IS NOT DISTINCT FROM CAST(:b AS uuid)"
              ' AND "financialYear" IS NOT DISTINCT FROM CAST(:y AS varchar)'
              ' AND "deletedAt" IS NULL FOR UPDATE', t=tenant, b=branch_id, y=year)


def set_counter(conn, counter_id, sequence: int) -> None:
    conn.exec_driver_sql(
        'UPDATE pharmacy_code_counters SET "lastNumber" = %(n)s, "updatedAt" = now()'
        ' WHERE id = %(i)s', {"n": sequence, "i": counter_id})


def insert_counter(conn, values: dict):
    return insert(conn, "pharmacy_code_counters", values)


def receipt_code_taken(conn, tenant: str, code: str):
    return fetch_one(conn, 'SELECT 1 AS x FROM pharmacy_goods_receipts WHERE "tenantId" = :t'
                           ' AND code = :c LIMIT 1', t=tenant, c=code)


def gst_profile(conn, tenant: str):
    base = ('SELECT * FROM pharmacy_gst_profiles WHERE "tenantId" = :t AND "isActive"'
            ' AND "deletedAt" IS NULL')
    return fetch_one(conn, base + ' AND "branchId" IS NULL LIMIT 1', t=tenant) \
        or fetch_one(conn, base + ' ORDER BY "createdAt" LIMIT 1', t=tenant)


def find_receipt(conn, receipt_id, tenant: str):
    return fetch_one(conn, 'SELECT * FROM pharmacy_goods_receipts WHERE id = :i'
                           ' AND "tenantId" = :t', i=receipt_id, t=tenant)


def supplier_bill_exists(conn, tenant: str, supplier_id, bill_no: str):
    return fetch_one(conn, 'SELECT 1 AS x FROM pharmacy_supplier_bills WHERE "tenantId" = :t'
                           ' AND "supplierId" = :s AND "supplierBillNo" = :n AND "deletedAt" IS NULL'
                           ' LIMIT 1', t=tenant, s=supplier_id, n=bill_no)


def order_item_rates(conn, tenant: str, order_id):
    return fetch_all(conn, 'SELECT "medicineId", "gstPercent" FROM'
                           ' pharmacy_purchase_order_items WHERE "tenantId" = :t'
                           ' AND "purchaseOrderId" = :o AND "deletedAt" IS NULL',
                     t=tenant, o=order_id)


def receipt_items_with_gst(conn, receipt_id):
    return fetch_all(
        conn, 'SELECT i.*, m."gstPercent" AS "itemGst" FROM pharmacy_goods_receipt_items i'
              ' LEFT JOIN pharmacy_medicines m ON m.id = i."medicineId" AND m."deletedAt" IS NULL'
              ' WHERE i."goodsReceiptId" = :r AND i."deletedAt" IS NULL', r=receipt_id)


def find_supplier(conn, supplier_id):
    return fetch_one(conn, 'SELECT * FROM pharmacy_suppliers WHERE id = :i'
                           ' AND "deletedAt" IS NULL', i=supplier_id)


def insert_supplier_bill(conn, values: dict):
    return insert(conn, "pharmacy_supplier_bills", values)


def set_against_due_date(conn, due_date, tenant: str, bill_id, party_id) -> None:
    conn.exec_driver_sql(
        'UPDATE pharmacy_voucher_lines l SET "againstDueDate" = %(d)s FROM pharmacy_vouchers v'
        ' WHERE l."voucherId" = v.id AND v."tenantId" = %(t)s AND v."sourceId" = %(i)s'
        ' AND v."sourceEvent" = %(e)s AND l."ledgerAccountId" = %(p)s',
        {"d": due_date, "t": tenant, "i": bill_id, "e": "created", "p": party_id})
