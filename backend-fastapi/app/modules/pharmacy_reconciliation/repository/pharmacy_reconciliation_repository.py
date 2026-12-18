"""All SQL for the payments register and the purchase three-way match."""

from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all
from app.modules.pharmacy_reconciliation.entity.pharmacy_reconciliation_entity import DOCUMENT_CAP, SUMMARY_ROW_CAP


def payments_sql(query: dict, period: dict, tenant: str) -> tuple:
    where = ['p."tenantId" = :tenant', 's."tenantId" = :tenant', 's."deletedAt" IS NULL',
             'COALESCE(p."collectedOn", s."invoiceDate") BETWEEN CAST(:dfrom AS date)'
             ' AND CAST(:dto AS date)']
    params = {"tenant": tenant, "dfrom": period["from"], "dto": period["to"]}
    if query.get("method"):
        where.append("p.method = :method")
        params["method"] = query["method"]
    if query.get("entryType"):
        where.append('p."entryType" = :entry')
        params["entry"] = query["entryType"]
    if query.get("operatorId"):
        where.append('COALESCE(p."createdByUserId", s."createdBy") = CAST(:operator AS uuid)')
        params["operator"] = query["operatorId"]
    if query.get("branchId"):
        where.append('s."branchId" = CAST(:branch AS uuid)')
        params["branch"] = query["branchId"]
    if query.get("pharmacyId"):
        where.append('s."pharmacyId" = CAST(:pharmacy AS uuid)')
        params["pharmacy"] = query["pharmacyId"]
    sql = f"""SELECT p.id::text AS "id", p."saleId"::text AS "saleId", s.code AS "saleCode",
        s."invoiceNumber" AS "invoiceNumber", TO_CHAR(s."invoiceDate", 'YYYY-MM-DD') AS "invoiceDate",
        TO_CHAR(p."collectedOn", 'YYYY-MM-DD') AS "collectedOn", p.method AS "method",
        p.amount AS "amount", p."entryType" AS "entryType", p."referenceNo" AS "referenceNo",
        s.kind AS "saleKind", s."branchId"::text AS "branchId", branch.name AS "branchName",
        s."pharmacyId"::text AS "pharmacyId", counter.name AS "pharmacyName",
        p."createdByUserId"::text AS "paymentCreatedBy", s."createdBy"::text AS "saleCreatedBy",
        s."customerName" AS "customerName"
      FROM pharmacy_pos_sale_payments p
      JOIN pharmacy_pos_sales s ON s.id = p."saleId" AND s."tenantId" = :tenant
      LEFT JOIN branches branch ON branch.id = s."branchId" AND branch."tenantId" = :tenant
      LEFT JOIN pharmacy_locations counter ON counter.id = s."pharmacyId"
           AND counter."tenantId" = :tenant
      WHERE {" AND ".join(where)}"""
    return sql, params


def payment_rows(conn: Connection, query: dict, period: dict, tenant: str, order: str,
                 limit: int) -> list:
    sql, params = payments_sql(query, period, tenant)
    return fetch_all(conn, f"{sql} ORDER BY {order} LIMIT {limit}", **params)


def refund_rows(conn: Connection, query: dict, period: dict, tenant: str, methods: list) -> list:
    """Refunds paid on returns, as register rows with negative amounts."""
    params = {"tenant": tenant, "dfrom": period["from"], "dto": period["to"],
              "methods": [m.lower() for m in methods]}
    scope = []
    if query.get("operatorId"):
        params["operator"] = query["operatorId"]
        scope.append('"paymentCreatedBy" = :operator')
    if query.get("branchId"):
        params["branch"] = query["branchId"]
        scope.append('"branchId" = :branch')
    if query.get("pharmacyId"):
        params["pharmacy"] = query["pharmacyId"]
        scope.append('"pharmacyId" = :pharmacy')
    sql = f"""SELECT * FROM (
         SELECT r."id"::text AS "id", note."saleId"::text AS "saleId",
                s."code" AS "saleCode", note."noteNumber" AS "invoiceNumber",
                TO_CHAR(note."noteDate", 'YYYY-MM-DD') AS "invoiceDate",
                TO_CHAR(r."refundedOn", 'YYYY-MM-DD') AS "collectedOn",
                r."method" AS "method", -r."amount" AS "amount",
                note."originalInvoiceNumber" AS "referenceNo",
                note."branchId"::text AS "branchId", branch."name" AS "branchName",
                s."pharmacyId"::text AS "pharmacyId", counter."name" AS "pharmacyName",
                COALESCE(r."createdByUserId", note."createdByUserId")::text AS "paymentCreatedBy",
                note."customerName" AS "customerName"
           FROM "pharmacy_credit_note_refunds" r
           JOIN "pharmacy_credit_notes" note ON note."id" = r."creditNoteId"
           LEFT JOIN "pharmacy_pos_sales" s ON s."id" = note."saleId"
           LEFT JOIN "branches" branch ON branch."id" = note."branchId"
           LEFT JOIN "pharmacy_locations" counter ON counter."id" = s."pharmacyId"
          WHERE r."tenantId" = :tenant AND r."refundedOn" BETWEEN CAST(:dfrom AS date)
                AND CAST(:dto AS date)
            AND r."deletedAt" IS NULL AND note."deletedAt" IS NULL
            AND LOWER(r."method") = ANY(:methods)
         UNION ALL
         SELECT note."id"::text, note."saleId"::text, s."code", note."noteNumber",
                TO_CHAR(note."noteDate", 'YYYY-MM-DD'),
                TO_CHAR(note."noteDate", 'YYYY-MM-DD'),
                note."refundMethod", -note."refundedAmount",
                note."originalInvoiceNumber",
                note."branchId"::text, branch."name",
                s."pharmacyId"::text, counter."name",
                note."createdByUserId"::text, note."customerName"
           FROM "pharmacy_credit_notes" note
           LEFT JOIN "pharmacy_pos_sales" s ON s."id" = note."saleId"
           LEFT JOIN "branches" branch ON branch."id" = note."branchId"
           LEFT JOIN "pharmacy_locations" counter ON counter."id" = s."pharmacyId"
          WHERE note."tenantId" = :tenant AND note."noteDate" BETWEEN CAST(:dfrom AS date)
                AND CAST(:dto AS date)
            AND note."deletedAt" IS NULL AND note."refundedAmount" > 0
            AND LOWER(note."refundMethod") = ANY(:methods)
            AND NOT EXISTS (
              SELECT 1 FROM "pharmacy_credit_note_refunds" r
               WHERE r."creditNoteId" = note."id" AND r."deletedAt" IS NULL
            )
       ) refund{" WHERE " + " AND ".join(scope) if scope else ""}
       LIMIT {SUMMARY_ROW_CAP}"""
    return fetch_all(conn, sql, **params)


def items(conn, table: str, parent: str, ids: list, tenant: str, medicines: bool) -> dict:
    """Live lines of each document, with the medicine's pack labels."""
    if not ids:
        return {}
    rows = fetch_all(
        conn, f'SELECT i.*, m."purchaseUnitLabel" AS "m_purchaseUnitLabel",'
              f' m."salesUnitLabel" AS "m_salesUnitLabel",'
              f' m."unitsPerPurchaseUnit" AS "m_unitsPerPurchaseUnit"'
              f' FROM {table} i LEFT JOIN pharmacy_medicines m ON m.id = i."medicineId"'
              f' AND m."deletedAt" IS NULL'
              f' WHERE i."{parent}" = ANY(CAST(:ids AS uuid[])) AND i."deletedAt" IS NULL'
              f' ORDER BY i."createdAt", i.id', ids=ids)
    out: dict = {}
    for row in rows:
        out.setdefault(str(row[parent]), []).append({
            **row, "purchaseUnitLabel": row["m_purchaseUnitLabel"],
            "salesUnitLabel": row["m_salesUnitLabel"] or None,
            "unitsPerPurchaseUnit": row["m_unitsPerPurchaseUnit"]})
    return out


def receipts(conn, tenant: str, where: str, params: dict, order: str = "",
              limit: int = DOCUMENT_CAP) -> list:
    rows = fetch_all(conn, f'SELECT * FROM pharmacy_goods_receipts g WHERE g."tenantId" = :tenant'
                           f' AND g."deletedAt" IS NULL AND {where} {order} LIMIT {limit}',
                     tenant=tenant, **params)
    lines = items(conn, "pharmacy_goods_receipt_items", "goodsReceiptId",
                  [str(r["id"]) for r in rows], tenant, True)
    for row in rows:
        row["items"] = lines.get(str(row["id"]), [])
    return rows


def bills(conn, tenant: str, where: str, params: dict, order: str = "") -> list:
    return fetch_all(conn, f'SELECT * FROM pharmacy_supplier_bills b WHERE b."tenantId" = :tenant'
                           f' AND b."deletedAt" IS NULL AND b.status <> \'Cancelled\''
                           f' AND {where} {order} LIMIT {DOCUMENT_CAP}', tenant=tenant, **params)


def orders(conn, tenant: str, order_ids: list) -> list:
    rows = fetch_all(conn, 'SELECT * FROM pharmacy_purchase_orders WHERE "tenantId" = :tenant'
                           ' AND "deletedAt" IS NULL AND id = ANY(CAST(:orders AS uuid[]))'
                           f' LIMIT {DOCUMENT_CAP}', tenant=tenant, orders=order_ids)
    lines = items(conn, "pharmacy_purchase_order_items", "purchaseOrderId",
                  [str(o["id"]) for o in rows], tenant, True)
    for order in rows:
        order["items"] = lines.get(str(order["id"]), [])
    return rows


def supplier_names(conn, tenant: str, supplier_ids: list) -> dict:
    return {str(r["id"]): r["name"] for r in fetch_all(
        conn, 'SELECT id, name FROM pharmacy_suppliers WHERE "tenantId" = :tenant'
              ' AND "deletedAt" IS NULL AND id = ANY(CAST(:ids AS uuid[]))',
        tenant=tenant, ids=supplier_ids)}
