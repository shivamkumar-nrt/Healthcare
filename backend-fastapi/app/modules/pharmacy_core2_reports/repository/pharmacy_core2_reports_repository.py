"""All SQL for the pharmacy reports. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one
from app.modules.pharmacy_core2_reports.entity.pharmacy_core2_reports_entity import AT_BRANCH, SALE_LINES


def departments(conn, ids: list) -> list:
    return fetch_all(conn, 'SELECT p."userId", p."departmentId", p.department, d.name'
                           ' FROM user_profiles p LEFT JOIN departments d ON d.id = p."departmentId"'
                           ' AND d."deletedAt" IS NULL WHERE p."userId" = ANY(CAST(:ids AS uuid[]))'
                           ' AND p."deletedAt" IS NULL', ids=ids)


def sale_lines(conn, tenant: str, date_from: str, date_to: str, branch_id=None) -> list:
    sql, params = SALE_LINES, {"t": tenant, "from": date_from, "to": date_to}
    if branch_id:
        sql += ' AND s."branchId" = :b'
        params["b"] = branch_id
    return fetch_all(conn, sql, **params)


def prescription_doctors(conn, tenant: str, rx_ids: list) -> list:
    return fetch_all(conn, 'SELECT id, "doctorId" FROM appointment_prescriptions WHERE'
                           ' "tenantId" = :t AND id = ANY(CAST(:ids AS uuid[]))'
                           ' AND "deletedAt" IS NULL', t=tenant, ids=rx_ids)


def outstanding_credit_notes(conn, tenant: str, query: dict) -> list:
    sql = ('SELECT * FROM pharmacy_credit_notes WHERE "tenantId" = :t AND "deletedAt" IS NULL'
           ' AND "totalAmount" > "refundedAmount" + "adjustedAgainstDueAmount"')
    params = {"t": tenant}
    if query.get("dateFrom"):
        sql += ' AND "noteDate" >= :from'
        params["from"] = query["dateFrom"]
    if query.get("dateTo"):
        sql += ' AND "noteDate" <= :to'
        params["to"] = query["dateTo"]
    return fetch_all(conn, sql + ' ORDER BY "noteDate" LIMIT 500', **params)


def unclaimed_write_offs(conn, tenant: str, query: dict) -> list:
    sql = ('''SELECT w.*, m."salesUnitLabel", m."purchaseUnitLabel", m."unitsPerPurchaseUnit",
                     b."supplierId" "batchSupplier", s.name "supplierName"
                FROM pharmacy_write_offs w
                LEFT JOIN pharmacy_medicine_batches b ON b.id = w."batchId" AND b."deletedAt" IS NULL
                LEFT JOIN pharmacy_suppliers s ON s.id = b."supplierId" AND s."deletedAt" IS NULL
                LEFT JOIN pharmacy_medicines m ON m.id = w."medicineId" AND m."deletedAt" IS NULL
               WHERE w."tenantId" = :t AND w."deletedAt" IS NULL AND w.status = 'Approved'
                 AND b."supplierId" IS NOT NULL AND NOT EXISTS (
                     SELECT 1 FROM pharmacy_purchase_return_items i
                      WHERE i."batchId" = b.id AND i."deletedAt" IS NULL)''')
    params = {"t": tenant}
    if query.get("dateFrom"):
        sql += ' AND DATE(w."approvedAt") >= :from'
        params["from"] = query["dateFrom"]
    if query.get("dateTo"):
        sql += ' AND DATE(w."approvedAt") <= :to'
        params["to"] = query["dateTo"]
    return fetch_all(conn, sql + ' ORDER BY w."totalCost" DESC LIMIT 500', **params)


def ageing_batches(conn, tenant: str) -> list:
    return fetch_all(conn, '''
        SELECT b.id, b."medicineId", m.name, m."salesUnitLabel", m."purchaseUnitLabel",
               m."unitsPerPurchaseUnit", b."batchNo", b."receivedAt", b."expiryDate", b."stockQty",
               b."purchasePrice"
          FROM pharmacy_medicine_batches b
          JOIN pharmacy_medicines m ON m.id = b."medicineId" AND m."deletedAt" IS NULL
         WHERE b."tenantId" = :t AND b."deletedAt" IS NULL AND b."stockQty" > 0''', t=tenant)


def warehouse_held(conn, tenant: str, warehouse_id) -> list:
    return fetch_all(
        conn, 'SELECT "batchId", SUM("stockQty") qty FROM pharmacy_stock_balances WHERE'
              ' "tenantId" = :t AND "deletedAt" IS NULL AND "warehouseId" = :w'
              ' GROUP BY "batchId"', t=tenant, w=warehouse_id)


def margin_rows(conn, tenant: str, date_from: str, date_to: str, branch_id=None) -> list:
    sql = '''
        SELECT i."medicineId", i."medicineName", m.category::text, m."salesUnitLabel",
               m."purchaseUnitLabel", m."unitsPerPurchaseUnit", i.qty, i."taxableValue",
               i.subtotal, b."purchasePrice" "unitCost"
          FROM pharmacy_pos_sale_items i
          JOIN pharmacy_pos_sales s ON s.id = i."saleId" AND s."deletedAt" IS NULL
          LEFT JOIN pharmacy_medicine_batches b ON b.id = i."batchId" AND b."deletedAt" IS NULL
          LEFT JOIN pharmacy_medicines m ON m.id = i."medicineId" AND m."deletedAt" IS NULL
         WHERE s."tenantId" = :t AND i."deletedAt" IS NULL
           AND COALESCE(s."invoiceDate", CAST(s."createdAt" AS date)) BETWEEN :from AND :to'''
    params = {"t": tenant, "from": date_from, "to": date_to}
    if branch_id:
        sql += ' AND s."branchId" = :b'
        params["b"] = branch_id
    return fetch_all(conn, sql, **params)


def find_sale(conn, tenant: str, sale_id) -> dict | None:
    return fetch_one(conn, 'SELECT * FROM pharmacy_pos_sales WHERE id = :id AND'
                           ' "tenantId" = :t AND "deletedAt" IS NULL', id=sale_id, t=tenant)


def sale_items(conn, sale_id) -> list:
    return fetch_all(conn, 'SELECT * FROM pharmacy_pos_sale_items WHERE "saleId" = :s'
                           ' AND "deletedAt" IS NULL', s=sale_id)


def counselling_medicines(conn, tenant: str, ids: list) -> list:
    return fetch_all(
        conn, 'SELECT id, "sideEffects", contraindications, "storageCondition",'
              ' "prescriptionRequired" FROM pharmacy_medicines WHERE "tenantId" = :t'
              ' AND id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
        t=tenant, ids=ids)


def prescription_items(conn, prescription_id) -> list:
    return fetch_all(conn, 'SELECT * FROM appointment_prescription_items WHERE'
                           ' "prescriptionId" = :p AND "deletedAt" IS NULL', p=prescription_id)


def prescriptions(conn, tenant: str, query: dict) -> list:
    sql = ('SELECT p.id, p."doctorId" FROM appointment_prescriptions p {join} WHERE p."tenantId" = :t'
           ' AND p."deletedAt" IS NULL AND DATE(p."createdAt") BETWEEN :from AND :to')
    params = {"t": tenant, "from": query["dateFrom"], "to": query["dateTo"]}
    join = ""
    if query.get("branchId"):
        join = ('JOIN appointments a ON a.id = p."appointmentId" AND a."deletedAt" IS NULL'
                ' AND a."branchId" = :b')
        params["b"] = query["branchId"]
    return fetch_all(conn, sql.format(join=join), **params)


def dispensed_prescriptions(conn, tenant: str, ids: list) -> list:
    return fetch_all(
        conn, 'SELECT DISTINCT "prescriptionId" FROM pharmacy_pos_sales WHERE "tenantId" = :t'
              ' AND "deletedAt" IS NULL AND kind = \'Sale\' AND "prescriptionId" ='
              ' ANY(CAST(:ids AS uuid[]))', t=tenant, ids=ids)


def location_balances(conn, tenant: str, branch=None) -> list:
    """Stock held per location; `branch` limits it to one branch's locations."""
    params = {"t": tenant}
    scoped = ""
    if branch:
        scoped = " AND " + AT_BRANCH
        params["b"] = branch
    return fetch_all(conn, 'SELECT x."medicineId", x."batchId", x."stockQty" FROM'
                           ' pharmacy_stock_balances x WHERE x."tenantId" = :t AND'
                           f' x."deletedAt" IS NULL{scoped}', **params)


def batch_balances(conn, tenant: str) -> list:
    return fetch_all(conn, 'SELECT "medicineId", id "batchId", "stockQty" FROM'
                           ' pharmacy_medicine_batches WHERE "tenantId" = :t AND'
                           ' "deletedAt" IS NULL', t=tenant)


def movements_after(conn, tenant: str, as_of: str, branch=None) -> list:
    params = {"t": tenant}
    scoped = ""
    if branch:
        scoped = " AND " + AT_BRANCH
        params["b"] = branch
    return fetch_all(conn, 'SELECT x.* FROM pharmacy_stock_transactions x WHERE'
                           ' x."tenantId" = :t AND x."deletedAt" IS NULL AND'
                           f' DATE(x."transactionDate") > :asof{scoped}',
                     asof=as_of, **params)


def medicines_by_id(conn, tenant: str, ids: list) -> list:
    return fetch_all(
        conn, 'SELECT *, category::text "categoryText" FROM pharmacy_medicines WHERE'
              ' "tenantId" = :t AND id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
        t=tenant, ids=ids)


def batch_numbers(conn, tenant: str, ids: list) -> list:
    return fetch_all(
        conn, 'SELECT id, "batchNo" FROM pharmacy_medicine_batches WHERE "tenantId" = :t AND id ='
              ' ANY(CAST(:ids AS uuid[]))', t=tenant, ids=ids)
