"""All SQL for purchase indents. Receives an open connection; owns no transactions."""

from sqlalchemy import text

from app.core.pharmacy_common import fetch_all, fetch_one
from app.common.pipes.pagination import paginate
from app.modules.pharmacy_purchase_indent.entity.pharmacy_purchase_indent_entity import (INDENT_PAGE, ITEMS, QUOTE_PAGE,
                                                         QUOTES, QUOTE_ITEMS)


def rows(conn, table, tenant, column, value, order="") -> list:
    """`table`, `column` and `order` are literals of this module."""
    return fetch_all(conn, f'SELECT * FROM {table} WHERE "tenantId" = :t AND "{column}" = :v'
                           f' AND "deletedAt" IS NULL{order}', t=tenant, v=value)


def by_ids(conn, table, tenant, ids) -> dict:
    if not ids:
        return {}
    return {str(r["id"]): r for r in fetch_all(
        conn, f'SELECT * FROM {table} WHERE "tenantId" = :t AND id = ANY(CAST(:ids AS uuid[]))'
              ' AND "deletedAt" IS NULL', t=tenant, ids=[str(i) for i in ids])}


def counts_for(conn, tenant, ids) -> dict:
    if not ids:
        return {}
    live = ('(SELECT count(*) FROM {table} x WHERE x."indentId" = i.id'
            ' AND x."deletedAt" IS NULL{more})')
    found = fetch_all(conn, f"""SELECT i.id,
        {live.format(table=ITEMS, more="")} AS "itemCount",
        {live.format(table=ITEMS, more=' AND x."purchaseOrderId" IS NOT NULL')} AS "orderedCount",
        {live.format(table=QUOTES, more="")} AS "supplierCount",
        {live.format(table=QUOTES, more=" AND x.status = 'Received'")} AS "quotedCount",
        (SELECT array_agg(po.code ORDER BY po.code) FROM pharmacy_purchase_orders po
          WHERE po."purchaseIndentId" = i.id AND po."deletedAt" IS NULL) AS "purchaseOrderCodes"
        FROM pharmacy_purchase_indents i
        WHERE i."tenantId" = :t AND i.id = ANY(CAST(:ids AS uuid[]))""",
        t=tenant, ids=[str(i) for i in ids])
    return {str(r["id"]): {**r, "purchaseOrderCodes": r["purchaseOrderCodes"] or []}
            for r in found}


def paginate_indents(conn, query: dict, page_query: dict, tenant: str):
    where = ['i."tenantId" = :tenant', 'i."deletedAt" IS NULL']
    params = {"tenant": tenant}
    if query.get("status"):
        where.append("i.status = :status")
        params["status"] = query["status"]
    if query.get("from"):
        where.append('i."createdAt" >= CAST(:from AS date)')
        params["from"] = query["from"][:10]
    if query.get("to"):
        where.append('i."createdAt" < CAST(:to AS date) + INTERVAL \'1 day\'')
        params["to"] = query["to"][:10]
    return paginate(conn, page_query, INDENT_PAGE, select="i.*",
                    source="pharmacy_purchase_indents i", where=where, params=params)


def paginate_quotations(conn, query: dict, page_query: dict, tenant: str):
    where = ['q."tenantId" = :tenant', 'q."deletedAt" IS NULL']
    params = {"tenant": tenant}
    if query.get("status"):
        where.append("q.status = :status")
        params["status"] = query["status"]
    if query.get("supplierId"):
        where.append('q."supplierId" = :supplier')
        params["supplier"] = query["supplierId"]
    return paginate(
        conn, page_query, QUOTE_PAGE,
        select="q.*, i.code AS indent_code, s.name AS s_name, s.phone AS s_phone,"
               " s.email AS s_email",
        source='pharmacy_purchase_quotations q'
               ' LEFT JOIN pharmacy_suppliers s ON s.id = q."supplierId"'
               ' AND s."deletedAt" IS NULL'
               ' LEFT JOIN pharmacy_purchase_indents i ON i.id = q."indentId"'
               ' AND i."deletedAt" IS NULL', where=where, params=params)


def quotation_lines(conn, tenant, ids) -> list:
    if not ids:
        return []
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_purchase_quotation_items WHERE "tenantId" = :t AND'
              ' "quotationId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
        t=tenant, ids=ids)


def find_quotation(conn, tenant, indent_id, quotation_id):
    return fetch_one(conn, f'SELECT * FROM {QUOTES} WHERE id = :id AND "tenantId" = :t'
                           ' AND "indentId" = :i AND "deletedAt" IS NULL',
                     id=quotation_id, t=tenant, i=indent_id)


def active(conn, table, tenant, ids) -> list:
    return fetch_all(conn, f'SELECT * FROM {table} WHERE "tenantId" = :t AND "isActive"'
                           ' AND id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
                     t=tenant, ids=ids)


def find_active_supplier(conn, tenant, supplier_id):
    return fetch_one(conn, 'SELECT * FROM pharmacy_suppliers WHERE id = :id AND "tenantId" = :t'
                           ' AND "isActive" AND "deletedAt" IS NULL',
                     id=supplier_id, t=tenant)


def delete_items(conn, tenant, indent_id) -> None:
    conn.execute(text(f'DELETE FROM {ITEMS} WHERE "tenantId" = :t AND "indentId" = :i'),
                 {"t": tenant, "i": indent_id})


def delete_quote_items(conn, tenant, quotation_id) -> None:
    conn.execute(text(f'DELETE FROM {QUOTE_ITEMS} WHERE "tenantId" = :t AND "quotationId" = :q'),
                 {"t": tenant, "q": quotation_id})
