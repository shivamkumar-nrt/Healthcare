"""All SQL for the POS register. Receives an open connection; owns no transactions."""

from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all, fetch_one, find
from app.modules.pharmacy_pos_register.entity.pharmacy_pos_register_entity import SALES


def find_sales(conn: Connection, tenant: str, query: dict) -> list:
    """buildPosSalesQuery, newest first."""
    where = ['"tenantId" = :t', '"deletedAt" IS NULL']
    params: dict = {}
    for key, column in (("branchId", '"branchId"'), ("pharmacyId", '"pharmacyId"'),
                        ("patientId", '"patientId"'), ("customerType", '"customerType"::text'),
                        ("paymentMethod", '"paymentMethod"::text'), ("kind", "kind::text"),
                        ("paymentStatus", '"paymentStatus"::text')):
        if query.get(key):
            where.append(f"{column} = :{key}")
            params[key] = query[key]
    for key, operator in (("dateFrom", ">="), ("dateTo", "<=")):
        if query.get(key):
            where.append(f'DATE("createdAt") {operator} CAST(:{key} AS date)')
            params[key] = query[key]
    if query.get("dueOnly") is True:
        where.append('"dueAmount" > 0')
    if query.get("linkedPrescription") is not None:
        where.append('"prescriptionId" IS '
                     + ("NOT NULL" if query["linkedPrescription"] else "NULL"))
    search = (query.get("search") or "").strip().lower()
    if search:
        where.append('(LOWER(code) LIKE :search OR LOWER(COALESCE("invoiceNumber", \'\'))'
                     ' LIKE :search OR LOWER("customerName") LIKE :search'
                     ' OR LOWER(COALESCE("customerMobile", \'\')) LIKE :search)')
        params["search"] = f"%{search}%"
    limit = f" LIMIT {int(query['limit'])}" if query.get("limit") else ""
    return fetch_all(conn, f"SELECT * FROM {SALES} WHERE {' AND '.join(where)}"
                           f' ORDER BY "createdAt" DESC{limit}', t=tenant, **params)


def return_totals(conn: Connection, tenant: str, ids: list) -> list:
    return fetch_all(
        conn, 'SELECT "saleId", SUM("totalAmount") AS returned, SUM("refundedAmount") AS refunded,'
              ' SUM("adjustedAgainstDueAmount") AS adjusted FROM pharmacy_credit_notes'
              ' WHERE "tenantId" = :t AND "saleId" = ANY(CAST(:ids AS uuid[]))'
              ' AND "deletedAt" IS NULL GROUP BY "saleId"', t=tenant, ids=ids)


def returned_item_rows(conn: Connection, tenant: str, ids: list) -> list:
    return fetch_all(
        conn, 'SELECT n."saleId", i."medicineName", SUM(i.qty) AS qty FROM'
              ' pharmacy_credit_note_items i JOIN pharmacy_credit_notes n ON'
              ' n.id = i."creditNoteId" AND n."deletedAt" IS NULL WHERE i."tenantId" = :t'
              ' AND n."saleId" = ANY(CAST(:ids AS uuid[])) AND i."deletedAt" IS NULL'
              ' GROUP BY n."saleId", i."medicineName" ORDER BY i."medicineName"',
        t=tenant, ids=ids)


def return_rows(conn: Connection, tenant: str, query: dict) -> list:
    where, params = ['n."tenantId" = :t', 'n."deletedAt" IS NULL'], {}
    if query.get("branchId"):
        where.append('n."branchId" = :branch')
        params["branch"] = query["branchId"]
    join = ""
    if query.get("pharmacyId"):
        join = (' JOIN pharmacy_pos_sales rs ON rs.id = n."saleId" AND rs."deletedAt" IS NULL'
                ' AND rs."pharmacyId" = :counter')
        params["counter"] = query["pharmacyId"]
    for key, operator in (("dateFrom", ">="), ("dateTo", "<=")):
        if query.get(key):
            where.append(f'n."noteDate" {operator} CAST(:{key} AS date)')
            params[key] = query[key]
    return fetch_all(
        conn, 'SELECT n.id, CAST(n."noteDate" AS text) AS "noteDate", n."totalAmount",'
              ' n."refundedAmount", l.qty, l."taxableValue", m."purchasePrice",'
              ' s.qty AS "soldQty", s.subtotal AS "soldSubtotal",'
              ' s."discountAmount" AS "soldDiscount" FROM pharmacy_credit_notes n'
              ' LEFT JOIN pharmacy_credit_note_items l ON l."creditNoteId" = n.id'
              ' AND l."deletedAt" IS NULL LEFT JOIN pharmacy_medicines m ON m.id = l."medicineId"'
              ' AND m."deletedAt" IS NULL LEFT JOIN pharmacy_pos_sale_items s'
              f' ON s.id = l."saleItemId" AND s."deletedAt" IS NULL{join}'
              f" WHERE {' AND '.join(where)}", t=tenant, **params)


def held_bill_count(conn: Connection, tenant: str, query: dict):
    held_where = ['"tenantId" = :t', "status = 'Held'", '"deletedAt" IS NULL']
    held_params = {}
    for key in ("branchId", "pharmacyId"):
        if query.get(key):
            held_where.append(f'"{key}" = :{key}')
            held_params[key] = query[key]
    return fetch_one(conn, "SELECT COUNT(*) AS n FROM pharmacy_pos_held_bills WHERE "
                           + " AND ".join(held_where), t=tenant, **held_params)["n"]


def find_sale(conn: Connection, tenant: str, sale_id):
    return find(conn, SALES, tenant, sale_id)


def find_row(conn: Connection, table: str, tenant: str, row_id):
    return find(conn, table, tenant, row_id)


def branding_of(conn: Connection, tenant: str) -> dict | None:
    return fetch_one(conn, 'SELECT * FROM branding_settings WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL LIMIT 1', t=tenant)
