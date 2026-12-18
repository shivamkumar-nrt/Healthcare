"""All SQL for compliance. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one
from app.modules.pharmacy_core_compliance.entity.pharmacy_core_compliance_entity import H1_REGISTER, POLICIES


def h1_register(conn, tenant_id: str, query: dict) -> list[dict]:
    where, params = ['e."tenantId" = :t', 'e."deletedAt" IS NULL'], {"t": tenant_id}
    for key, clause in (("dateFrom", 'e."entryDate" >= :dateFrom'),
                        ("dateTo", 'e."entryDate" <= :dateTo'),
                        ("medicineId", 'e."medicineId" = :medicineId')):
        if query.get(key):
            where.append(clause)
            params[key] = query[key]
    return fetch_all(
        conn, 'SELECT e.*, m."salesUnitLabel" AS s_unit, m."purchaseUnitLabel" AS p_unit,'
              f' m."unitsPerPurchaseUnit" AS per_unit FROM {H1_REGISTER} e'
              ' LEFT JOIN pharmacy_medicines m ON m.id = e."medicineId" AND m."deletedAt" IS NULL'
              f' WHERE {" AND ".join(where)} ORDER BY e."entryDate", e."serialNo"', **params)


def policies(conn, tenant_id: str, active_only: bool = False) -> list[dict]:
    extra = ' AND "isActive"' if active_only else ""
    return fetch_all(conn, f'SELECT * FROM {POLICIES} WHERE "tenantId" = :t'
                           f' AND "deletedAt" IS NULL{extra} ORDER BY "roleName"', t=tenant_id)


def role_names(conn, tenant_id: str) -> list[dict]:
    return fetch_all(conn, 'SELECT DISTINCT name FROM roles WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL ORDER BY name', t=tenant_id)


def policy_for_role(conn, tenant_id: str, role: str) -> dict | None:
    return fetch_one(conn, f'SELECT * FROM {POLICIES} WHERE "tenantId" = :t'
                           ' AND "roleName" = :r AND "deletedAt" IS NULL FOR UPDATE',
                     t=tenant_id, r=role)
