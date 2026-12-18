"""All SQL for pharmacy replacements, deliveries and rate rules. Owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one
from app.modules.pharmacy_operations.entity.pharmacy_operations_entity import RULES

_REPLACEMENT_SQL = """SELECT r.*, m.name AS m_name, m.code AS m_code, rm.name AS rm_name,
    s.name AS s_name FROM pharmacy_replacements r
    LEFT JOIN pharmacy_medicines m ON m.id = r."medicineId" AND m."deletedAt" IS NULL
    LEFT JOIN pharmacy_medicines rm ON rm.id = r."replacementMedicineId" AND rm."deletedAt" IS NULL
    LEFT JOIN pharmacy_suppliers s ON s.id = r."supplierId" AND s."deletedAt" IS NULL
    WHERE r."tenantId" = :tenant AND r."deletedAt" IS NULL"""

_RULE_SQL = """SELECT r.*, m.name AS m_name, s.name AS s_name FROM pharmacy_rate_schemes r
    LEFT JOIN pharmacy_medicines m ON m.id = r."medicineId" AND m."deletedAt" IS NULL
    LEFT JOIN pharmacy_suppliers s ON s.id = r."supplierId" AND s."deletedAt" IS NULL
    WHERE r."tenantId" = :tenant AND r."deletedAt" IS NULL"""


# ------------------------------------------------------------------ replacements

def list_replacements(conn, tenant, filters) -> list[dict]:
    sql, params = _REPLACEMENT_SQL, {"tenant": tenant}
    for key, clause in (("direction", "r.direction = :direction"),
                        ("status", "r.status = :status"),
                        ("from", 'r."replacementDate" >= :from'),
                        ("to", 'r."replacementDate" <= :to')):
        if filters.get(key):
            sql += f" AND {clause}"
            params[key] = filters[key]
    term = (filters.get("search") or "").strip()
    if term:
        sql += (' AND (r.code ILIKE :term OR r."counterpartyName" ILIKE :term'
                ' OR r."againstReference" ILIKE :term OR m.name ILIKE :term)')
        params["term"] = f"%{term}%"
    sql += ' ORDER BY r."replacementDate" DESC, r."createdAt" DESC LIMIT 500'
    return fetch_all(conn, sql, **params)


def get_replacement(conn, tenant, row_id) -> dict | None:
    return fetch_one(conn, _REPLACEMENT_SQL + " AND r.id = :id", tenant=tenant, id=row_id)


# ------------------------------------------------------------------ deliveries

def list_deliveries(conn, tenant, filters) -> list[dict]:
    sql = 'SELECT d.* FROM pharmacy_deliveries d WHERE d."tenantId" = :tenant' \
          ' AND d."deletedAt" IS NULL'
    params = {"tenant": tenant}
    for key, clause in (("branchId", 'd."branchId" = :branchId'),
                        ("status", "d.status = :status"),
                        ("from", 'd."scheduledFor" >= :from'),
                        ("to", 'd."scheduledFor" <= :to')):
        if filters.get(key):
            sql += f" AND {clause}"
            params[key] = filters[key]
    term = (filters.get("search") or "").strip()
    if term:
        sql += (' AND (d.code ILIKE :term OR d."recipientName" ILIKE :term OR d."recipientPhone"'
                ' ILIKE :term OR d.address ILIKE :term OR d."trackingRef" ILIKE :term OR EXISTS'
                ' (SELECT 1 FROM pharmacy_pos_sale_items i WHERE i."saleId" = d."saleId"'
                ' AND i."medicineName" ILIKE :term))')
        params["term"] = f"%{term}%"
    return fetch_all(conn, sql + ' ORDER BY d."scheduledFor" ASC NULLS LAST, d."createdAt" DESC'
                                 " LIMIT 500", **params)


def sale_items(conn, sale_ids: list) -> list[dict]:
    return fetch_all(
        conn, 'SELECT "saleId", "medicineName", qty FROM pharmacy_pos_sale_items'
              ' WHERE "saleId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
        ids=sale_ids)


def open_delivery(conn, tenant, sale_id) -> dict | None:
    return fetch_one(conn, 'SELECT id FROM pharmacy_deliveries WHERE "tenantId" = :t AND "saleId" = :s'
                           " AND status IN ('Pending', 'Dispatched') AND \"deletedAt\" IS NULL",
                     t=tenant, s=sale_id)


# ------------------------------------------------------------------ rate rules

def list_rules(conn, tenant, filters) -> list[dict]:
    sql, params = _RULE_SQL, {"tenant": tenant}
    if filters.get("ruleType"):
        sql += ' AND r."ruleType" = :kind'
        params["kind"] = filters["ruleType"]
    if not filters.get("includeInactive"):
        sql += ' AND r."isActive" = true'
    if filters.get("activeOn"):
        sql += ' AND r."validFrom" <= :on AND r."validTo" >= :on'
        params["on"] = filters["activeOn"]
    term = (filters.get("search") or "").strip()
    if term:
        sql += (" AND (r.name ILIKE :term OR r.manufacturer ILIKE :term"
                " OR r.category ILIKE :term OR m.name ILIKE :term)")
        params["term"] = f"%{term}%"
    return fetch_all(conn, sql + ' ORDER BY r."validTo" DESC, r.name ASC', **params)


def medicines_by_ids(conn, tenant, ids: list) -> list[dict]:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_medicines WHERE "tenantId" = :t AND id = ANY(CAST(:ids AS'
              ' uuid[])) AND "deletedAt" IS NULL', t=tenant, ids=ids)


def supplier_rules(conn, tenant, supplier) -> list[dict]:
    return fetch_all(
        conn, f'SELECT * FROM {RULES} WHERE "tenantId" = :t AND "isActive" AND "supplierId" = :s'
              ' AND "deletedAt" IS NULL', t=tenant, s=supplier)


def active_rules(conn, tenant) -> list[dict]:
    return fetch_all(
        conn, f'SELECT * FROM {RULES} WHERE "tenantId" = :t AND "isActive"'
              ' AND "deletedAt" IS NULL', t=tenant)
