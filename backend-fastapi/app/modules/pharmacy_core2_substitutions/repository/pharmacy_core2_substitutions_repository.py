"""All SQL for the doctor-approved substitution list. Receives an open connection."""

from app.core.pharmacy_common import fetch_all, fetch_one
from app.modules.pharmacy_core2_substitutions.entity.pharmacy_core2_substitutions_entity import LIST_LIMIT, TABLE


def medicines_by_id(conn, tenant: str, ids, extra: str = "") -> list:
    return fetch_all(conn, 'SELECT * FROM pharmacy_medicines WHERE "tenantId" = :t AND id ='
                           f' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL{extra}',
                     t=tenant, ids=[str(i) for i in ids])


def list_substitutions(conn, tenant: str, medicine_id, include_inactive: bool) -> list:
    sql = f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND "deletedAt" IS NULL'
    params = {"t": tenant}
    if medicine_id:
        sql += ' AND "prescribedMedicineId" = :m'
        params["m"] = medicine_id
    if not include_inactive:
        sql += ' AND "isActive"'
    return fetch_all(conn, sql + f' ORDER BY "approvedAt" DESC LIMIT {LIST_LIMIT}', **params)


def user_name_parts(conn, user_id: str):
    return fetch_one(conn, 'SELECT "firstName", "lastName" FROM user_profiles WHERE'
                           ' "userId" = :u AND "deletedAt" IS NULL', u=user_id)


def find_pair(conn, tenant: str, prescribed: str, substitute: str):
    return fetch_one(conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND'
                           ' "prescribedMedicineId" = :p AND "substituteMedicineId" = :s'
                           ' AND "deletedAt" IS NULL',
                     t=tenant, p=prescribed, s=substitute)


def active_approvals_for(conn, tenant: str, prescribed: str) -> list:
    return fetch_all(conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND "isActive"'
                           ' AND "deletedAt" IS NULL AND ("prescribedMedicineId" = :m'
                           ' OR "substituteMedicineId" = :m)', t=tenant, m=prescribed)
