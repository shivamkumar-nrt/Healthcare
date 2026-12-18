"""All SQL for blood bank lookups. Receives an open connection; owns no transactions."""

from sqlalchemy.engine import Connection

from app.core.blood_bank import db
from app.core.blood_bank.utils import escape_like
from app.modules.blood_bank_lookups.entity.blood_bank_lookups_entity import DONOR_LIMIT, LOOKUP_LIMIT, STAFF_LIMIT


def active_banks(conn: Connection, tenant_id: str) -> list:
    return db.find(conn, "blood_banks", tenant_id, status="ACTIVE", order='"name" ASC',
                   limit=LOOKUP_LIMIT)


def active_masters(conn: Connection, tenant_id: str, master_type: str) -> list:
    return db.find(conn, "blood_bank_masters", tenant_id, type=master_type, isActive=True,
                   order='"sortOrder" ASC, "name" ASC', limit=LOOKUP_LIMIT)


def active_donors(conn: Connection, tenant_id: str, search: str | None) -> list:
    sql = ('SELECT id, "donorNumber", "fullName", "bloodGroup", "eligibilityStatus"'
           ' FROM blood_bank_donors WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'
           " AND status = 'ACTIVE'")
    params = {"tenant": tenant_id}
    if search:
        sql += ' AND ("donorNumber" ILIKE :term OR "fullName" ILIKE :term)'
        params["term"] = f"%{escape_like(search)}%"
    return db.rows(conn, f'{sql} ORDER BY "fullName" ASC LIMIT {DONOR_LIMIT}', **params)


def active_storage_locations(conn: Connection, tenant_id: str, bank_id: str) -> list:
    return db.find(conn, "blood_bank_storage_locations", tenant_id, bloodBankId=bank_id,
                   status="ACTIVE", order='"code" ASC', limit=LOOKUP_LIMIT)


def active_staff(conn: Connection, tenant_id: str, search: str | None) -> list:
    sql = ('SELECT u.id, p."firstName", p."lastName" FROM users u'
           ' JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
           ' WHERE u."tenantId" = :tenant AND u."userType" = \'TENANT\' AND u."isActive" = true'
           ' AND u."deletedAt" IS NULL')
    params = {"tenant": tenant_id}
    if search:
        sql += ' AND (p."firstName" ILIKE :term OR p."lastName" ILIKE :term)'
        params["term"] = f"%{escape_like(search)}%"
    return db.rows(conn, f'{sql} ORDER BY p."firstName" ASC LIMIT {STAFF_LIMIT}', **params)
