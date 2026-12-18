"""All SQL for the pharmacy reports. Receives an open connection."""

from app.core.pharmacy_common import fetch_all, fetch_one


def _scope(query: dict, alias: str, params: dict, sale_alias: str | None = None) -> str:
    sql = ""
    if query.get("branchId"):
        params["branch"] = query["branchId"]
        sql += f' AND {alias}."branchId" = :branch'
    if query.get("pharmacyId"):
        params["pharmacy"] = query["pharmacyId"]
        sql += f' AND {sale_alias or alias}."pharmacyId" = :pharmacy'
    return sql


def credit_note_refunds(conn, tenant: str, day: str, query: dict) -> list:
    """Refunds paid on returns that day, by tender; a note with no refund rows is read as is."""
    params = {"t": tenant, "d": day}
    scope = ""
    if query.get("branchId"):
        params["branch"] = query["branchId"]
        scope += ' AND note."branchId" = :branch'
    if query.get("pharmacyId"):
        params["pharmacy"] = query["pharmacyId"]
        scope += ' AND s."pharmacyId" = :pharmacy'
    return fetch_all(
        conn,
        'SELECT r."method" AS method, r."amount" AS amount FROM pharmacy_credit_note_refunds r'
        ' JOIN pharmacy_credit_notes note ON note.id = r."creditNoteId"'
        ' LEFT JOIN pharmacy_pos_sales s ON s.id = note."saleId"'
        ' WHERE r."tenantId" = :t AND r."refundedOn" = CAST(:d AS date)'
        ' AND r."deletedAt" IS NULL AND note."deletedAt" IS NULL' + scope +
        ' UNION ALL SELECT note."refundMethod", note."refundedAmount" FROM pharmacy_credit_notes'
        ' note LEFT JOIN pharmacy_pos_sales s ON s.id = note."saleId"'
        ' WHERE note."tenantId" = :t AND note."noteDate" = CAST(:d AS date)'
        ' AND note."deletedAt" IS NULL AND note."refundedAmount" > 0'
        ' AND note."refundMethod" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM'
        ' pharmacy_credit_note_refunds r WHERE r."creditNoteId" = note.id'
        ' AND r."deletedAt" IS NULL)' + scope, **params)


def day_sales(conn, tenant: str, day: str, query: dict) -> list:
    params = {"t": tenant, "d": day}
    return fetch_all(
        conn, 'SELECT id, kind::text AS kind, "walletAmount", "totalAmount", "dueAmount"'
              ' FROM pharmacy_pos_sales s WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' AND "invoiceDate" = CAST(:d AS date)' + _scope(query, "s", params) +
              ' LIMIT 20000', **params)


def day_tenders(conn, tenant: str, day: str, query: dict) -> list:
    params = {"t": tenant, "d": day}
    return fetch_all(
        conn, 'SELECT p.method, p.amount, p."entryType" AS "entryType", s.kind::text AS kind'
              ' FROM pharmacy_pos_sale_payments p JOIN pharmacy_pos_sales s ON s.id = p."saleId"'
              ' WHERE p."tenantId" = :t AND p."deletedAt" IS NULL AND s."tenantId" = :t'
              ' AND s."deletedAt" IS NULL AND COALESCE(p."collectedOn", s."invoiceDate")'
              ' = CAST(:d AS date)' + _scope(query, "s", params) + ' LIMIT 40000', **params)


def later_payments(conn, tenant: str, ids: list, day: str):
    return fetch_one(
        conn, 'SELECT COALESCE(SUM(p.amount), 0) AS amount FROM pharmacy_pos_sale_payments p'
              ' JOIN pharmacy_pos_sales s ON s.id = p."saleId" WHERE p."tenantId" = :t'
              ' AND p."deletedAt" IS NULL AND CAST(p."saleId" AS text) = ANY(:ids)'
              ' AND COALESCE(p."collectedOn", s."invoiceDate") > CAST(:d AS date)',
        t=tenant, ids=ids, d=day)


def later_credit_adjustments(conn, tenant: str, ids: list, day: str):
    return fetch_one(
        conn, 'SELECT COALESCE(SUM("adjustedAgainstDueAmount"), 0) AS amount FROM'
              ' pharmacy_credit_notes WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' AND CAST("saleId" AS text) = ANY(:ids) AND "noteDate" > CAST(:d AS date)',
        t=tenant, ids=ids, d=day)


def unpaid_sales(conn, tenant: str, query: dict) -> list:
    params = {"t": tenant}
    return fetch_all(
        conn, 'SELECT id, "patientId", "customerMobile", "customerName", "invoiceDate"::text AS'
              ' "invoiceDate", "invoiceNumber", code, "totalAmount", "paidAmount", "dueAmount"'
              ' FROM pharmacy_pos_sales s WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' AND kind::text = \'Sale\' AND "paymentStatus"::text IN (\'Partial\', \'Pending\')'
              + _scope(query, "s", params) +
              ' ORDER BY "invoiceDate", "createdAt", id LIMIT 10000', **params)


def period_sales(conn, tenant: str, start: str, end: str, query: dict) -> list:
    params = {"t": tenant, "f": start, "to": end}
    return fetch_all(
        conn, 'SELECT "totalAmount", "itemCount", "prescriptionId", "patientId",'
              ' "invoiceDate"::text AS "invoiceDate" FROM pharmacy_pos_sales s WHERE'
              ' "tenantId" = :t AND "deletedAt" IS NULL AND kind::text = \'Sale\' AND'
              ' "invoiceDate" BETWEEN CAST(:f AS date) AND CAST(:to AS date)'
              + _scope(query, "s", params) + ' LIMIT 20000', **params)


def refill_reminders(conn, tenant: str, start: str, end: str) -> list:
    return fetch_all(
        conn, 'SELECT "patientId", "occurredAt" FROM patient_communications WHERE "tenantId" = :t'
              ' AND "templateKey" = \'pharmacy_refill_reminder\' AND "deletedAt" IS NULL'
              ' AND DATE("occurredAt") BETWEEN CAST(:f AS date) AND CAST(:to AS date)'
              ' LIMIT 20000', t=tenant, f=start, to=end)


def stock_out_count(conn, tenant: str):
    return fetch_one(
        conn, 'SELECT count(*) AS n FROM pharmacy_medicines WHERE "tenantId" = :t AND "deletedAt"'
              ' IS NULL AND "isActive" AND status::text = \'Out of Stock\'', t=tenant)["n"]


def near_expiry_settings(conn, tenant: str):
    return fetch_one(conn, 'SELECT "nearExpiryDaysMedicine" AS days FROM pharmacy_pos_settings'
                           ' WHERE "tenantId" = :t AND "deletedAt" IS NULL LIMIT 1', t=tenant)


def value_at_risk(conn, tenant: str, end: str, horizon: str):
    return fetch_one(
        conn, 'SELECT COALESCE(SUM("stockQty" * COALESCE("purchasePrice", 0)), 0) AS v FROM'
              ' pharmacy_medicine_batches WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' AND status::text = \'Active\' AND "expiryDate" BETWEEN CAST(:a AS date)'
              ' AND CAST(:h AS date)', t=tenant, a=end[:10], h=horizon)["v"]
