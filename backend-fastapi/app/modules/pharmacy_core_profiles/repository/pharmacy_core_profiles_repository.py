"""Pharmacy core profiles SQL."""

import re

from app.core.pharmacy_common import fetch_all, fetch_one, find
from app.modules.appointments.entity.appointments_entity import DOCTOR_ROLE_SQL
from app.modules.pharmacy_core_profiles.entity.pharmacy_core_profiles_entity import SORTS, SUPPLIERS


def _grouped(tenant_id, branches, search, has_dues, since) -> tuple[str, dict]:
    """The per-patient sales rollup behind the customer register, and its parameters."""
    where = ['s."tenantId" = :t', 's."deletedAt" IS NULL', "s.kind::text = 'Sale'",
             's."patientId" IS NOT NULL']
    params: dict = {"t": tenant_id}
    if branches is not None:
        where.append('s."branchId" = ANY(CAST(:branches AS uuid[]))')
        params["branches"] = branches
    if search:
        digits = re.sub(r"[^0-9]", "", search)
        either = ['p."fullName" ILIKE :term', 'p."patientNumber" ILIKE :term']
        params["term"] = f"%{search}%"
        if len(digits) >= 3:
            either.append('p."normalizedPhone" LIKE :digits')
            params["digits"] = f"%{digits}%"
        where.append(f"({' OR '.join(either)})")
    having = []
    if has_dues:
        having.append('SUM(s."dueAmount") > 0')
    if since:
        having.append('MAX(s."invoiceDate") >= CAST(:since AS date)')
        params["since"] = since
    grouped = (
        'SELECT s."patientId", p."fullName" AS name, p."patientNumber", p.phone AS mobile,'
        ' COUNT(s.id) AS bills, COALESCE(SUM(s."totalAmount"), 0) AS bought,'
        ' COALESCE(SUM(s."dueAmount"), 0) AS outstanding, MIN(s."invoiceDate") AS "firstVisit",'
        ' MAX(s."invoiceDate") AS "lastVisit" FROM pharmacy_pos_sales s'
        ' JOIN patients p ON p.id = s."patientId" AND p."deletedAt" IS NULL'
        ' JOIN patient_tenant_links l ON l."patientId" = s."patientId"'
        ' AND l."tenantId" = s."tenantId" AND l."deletedAt" IS NULL'
        f" WHERE {' AND '.join(where)} GROUP BY s.\"patientId\", p.id"
        + (f" HAVING {' AND '.join(having)}" if having else ""))
    return grouped, params


def count_customers(conn, tenant_id, branches, search, has_dues, since) -> int:
    grouped, params = _grouped(tenant_id, branches, search, has_dues, since)
    return fetch_one(conn, f"SELECT COUNT(*) AS n FROM ({grouped}) c", **params)["n"]


def list_customers(conn, tenant_id, branches, search, has_dues, since, sort_by, direction,
                   skip, take) -> list[dict]:
    grouped, params = _grouped(tenant_id, branches, search, has_dues, since)
    return fetch_all(conn, f'{grouped} ORDER BY {SORTS[sort_by]} {direction} NULLS LAST,'
                           ' p."fullName" OFFSET :skip LIMIT :take',
                     **params, skip=skip, take=take)


def prescriber_rows(conn, tenant_id, doctor_id) -> list[dict]:
    """The doctors of this clinic who hold a registration number."""
    return fetch_all(
        conn, 'SELECT pr."userId", pr."firstName", pr."lastName", pr."licenseNo"'
              ' FROM user_profiles pr JOIN users u ON u.id = pr."userId" AND u."deletedAt" IS NULL'
              ' JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
              ' WHERE pr."deletedAt" IS NULL AND u."tenantId" = :t AND u."isActive"'
              " AND COALESCE(pr.\"licenseNo\", '') <> '' AND pr.\"userId\" = :d AND "
              + DOCTOR_ROLE_SQL, t=tenant_id, d=doctor_id)


def doctor_sales(conn, tenant_id, doctor_id) -> list[dict]:
    return fetch_all(
        conn, 'SELECT s.*, p."fullName" AS "patientName" FROM pharmacy_pos_sales s'
              ' LEFT JOIN patients p ON p.id = s."patientId" AND p."deletedAt" IS NULL'
              ' WHERE s."tenantId" = :t AND s."doctorId" = :d AND s.kind::text = \'Sale\''
              ' AND s."deletedAt" IS NULL ORDER BY s."invoiceDate" DESC, s."createdAt" DESC'
              " LIMIT 200", t=tenant_id, d=doctor_id)


def sale_items(conn, sale_id) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_pos_sale_items WHERE "saleId" = :s'
                           ' AND "deletedAt" IS NULL', s=sale_id)


def medicine_of_tenant(conn, tenant_id, medicine_id):
    return fetch_one(conn, 'SELECT * FROM pharmacy_medicines WHERE id = :i'
                           ' AND "tenantId" = :t', i=medicine_id, t=tenant_id)


def find_supplier(conn, tenant_id, supplier_id):
    return find(conn, SUPPLIERS, tenant_id, supplier_id)


def of_supplier(conn, table: str, tenant_id, supplier_id, tail: str, extra: str = "",
                **params) -> list:
    return fetch_all(conn, f'SELECT * FROM {table} WHERE "tenantId" = :t AND "supplierId" = :s'
                           f' AND "deletedAt" IS NULL{extra} {tail}',
                     t=tenant_id, s=supplier_id, **params)


def order_lines(conn, order_id) -> list:
    return fetch_all(conn, 'SELECT * FROM pharmacy_purchase_order_items WHERE'
                           ' "purchaseOrderId" = :o AND "deletedAt" IS NULL', o=order_id)


def outstanding_bills_total(conn, tenant_id, supplier_id):
    row = fetch_one(
        conn, 'SELECT COALESCE(SUM("totalAmount" - COALESCE("paidAmount", 0)), 0) AS n'
              ' FROM pharmacy_supplier_bills WHERE "tenantId" = :t AND "supplierId" = :s'
              ' AND "deletedAt" IS NULL AND status <> \'Cancelled\'', t=tenant_id, s=supplier_id)
    return row["n"]
