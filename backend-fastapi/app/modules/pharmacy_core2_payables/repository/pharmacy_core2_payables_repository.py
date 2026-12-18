"""All SQL for supplier bills, payables reports and unbilled deliveries. Owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one

_BILLS = '''SELECT b.*, s.name "supplierName" FROM pharmacy_supplier_bills b
  LEFT JOIN pharmacy_suppliers s ON s.id = b."supplierId" AND s."deletedAt" IS NULL
 WHERE b."tenantId" = :t AND b."deletedAt" IS NULL'''


def bills(conn, tenant: str, extra: str = "", **params) -> list:
    return fetch_all(conn, _BILLS + extra, t=tenant, **params)


def sent_returns(conn, tenant: str, supplier_id) -> list:
    sql = ('SELECT r.*, s.name "supplierName" FROM pharmacy_purchase_returns r LEFT JOIN'
           ' pharmacy_suppliers s ON s.id = r."supplierId" AND s."deletedAt" IS NULL'
           ' WHERE r."tenantId" = :t AND r."deletedAt" IS NULL AND r.status = \'Sent\'')
    params = {"t": tenant}
    if supplier_id:
        sql += ' AND r."supplierId" = :s'
        params["s"] = supplier_id
    return fetch_all(conn, sql, **params)


def supplier(conn, tenant: str, supplier_id: str) -> dict | None:
    return fetch_one(
        conn, 'SELECT * FROM pharmacy_suppliers WHERE id = :id AND "tenantId" = :t'
              ' AND "deletedAt" IS NULL', id=supplier_id, t=tenant)


_OWN = 'WHERE "tenantId" = :t AND "supplierId" = :s AND "deletedAt" IS NULL'


def supplier_bills(conn, tenant: str, supplier_id: str) -> list:
    return fetch_all(conn, f"SELECT * FROM pharmacy_supplier_bills {_OWN}",
                     t=tenant, s=supplier_id)


def supplier_payments(conn, tenant: str, supplier_id: str) -> list:
    return fetch_all(conn, f"SELECT * FROM pharmacy_supplier_payments {_OWN}",
                     t=tenant, s=supplier_id)


def supplier_returns(conn, tenant: str, supplier_id: str) -> list:
    return fetch_all(conn, f"SELECT * FROM pharmacy_purchase_returns {_OWN}"
                           " AND status IN ('Sent', 'Settled')", t=tenant, s=supplier_id)


def rate_variance(conn, tenant: str) -> list:
    return fetch_all(conn, '''
        SELECT s.id "supplierId", s.name "supplierName", m.id "medicineId", m.name "medicineName",
               m."purchaseUnitLabel", m."salesUnitLabel", m."unitsPerPurchaseUnit",
               MAX(o."orderDate") "lastPurchasedOn", SUM(i.qty) "quantityPurchased",
               (ARRAY_AGG(i."unitPrice" ORDER BY o."orderDate" DESC))[1] "lastRate"
          FROM pharmacy_purchase_order_items i
          JOIN pharmacy_purchase_orders o ON o.id = i."purchaseOrderId" AND o."deletedAt" IS NULL
          JOIN pharmacy_suppliers s ON s.id = o."supplierId" AND s."deletedAt" IS NULL
          JOIN pharmacy_medicines m ON m.id = i."medicineId" AND m."deletedAt" IS NULL
         WHERE i."deletedAt" IS NULL AND o."tenantId" = :t
           AND o.status NOT IN ('Draft', 'Cancelled')
         GROUP BY s.id, s.name, m.id, m.name, m."purchaseUnitLabel", m."salesUnitLabel",
                  m."unitsPerPurchaseUnit"''', t=tenant)


def clinic_gst_profile(conn, tenant: str) -> dict | None:
    base = ('SELECT * FROM pharmacy_gst_profiles WHERE "tenantId" = :t AND "isActive"'
            ' AND "deletedAt" IS NULL')
    return fetch_one(conn, base + ' AND "branchId" IS NULL', t=tenant) \
        or fetch_one(conn, base + ' ORDER BY "createdAt"', t=tenant)


def receipts(conn, tenant: str) -> list:
    return fetch_all(conn, '''
        SELECT r.*, s.name "supplierName", s.gstin "supplierGstin" FROM pharmacy_goods_receipts r
          LEFT JOIN pharmacy_suppliers s ON s.id = r."supplierId" AND s."deletedAt" IS NULL
         WHERE r."tenantId" = :t AND r."deletedAt" IS NULL
         ORDER BY r."receiptDate" DESC LIMIT 500''', t=tenant)


def order_items_of(conn, order_ids: list) -> list:
    return fetch_all(conn, 'SELECT * FROM pharmacy_purchase_order_items WHERE'
                           ' "purchaseOrderId" = ANY(CAST(:ids AS uuid[]))'
                           ' AND "deletedAt" IS NULL', ids=order_ids)


def receipt_items(conn, receipt_id) -> list:
    return fetch_all(conn, '''
        SELECT i.amount, i."medicineId", m."gstPercent" FROM pharmacy_goods_receipt_items i
          LEFT JOIN pharmacy_medicines m ON m.id = i."medicineId" AND m."deletedAt" IS NULL
         WHERE i."goodsReceiptId" = :r AND i."deletedAt" IS NULL''', r=receipt_id)


def received_orders(conn, tenant: str) -> list:
    return fetch_all(conn, '''
        SELECT o.*, s.name "supplierName", s.gstin "supplierGstin" FROM pharmacy_purchase_orders o
          LEFT JOIN pharmacy_suppliers s ON s.id = o."supplierId" AND s."deletedAt" IS NULL
         WHERE o."tenantId" = :t AND o."deletedAt" IS NULL AND o.status = 'Received'
         ORDER BY o."receivedDate" DESC LIMIT 500''', t=tenant)


def order_items(conn, order_id) -> list:
    return fetch_all(conn, 'SELECT * FROM pharmacy_purchase_order_items WHERE'
                           ' "purchaseOrderId" = :o AND "deletedAt" IS NULL', o=order_id)
