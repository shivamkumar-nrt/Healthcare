"""All SQL for the staff profile, its onboarding lists, consents and slot rules."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def update_columns(conn: Connection, table: str, changed: dict, row_id) -> None:
    """Writes the given columns and moves updatedAt. Column names come from this package."""
    assignments = ", ".join(f'"{key}" = :{key}' for key in changed)
    conn.execute(
        text(f'UPDATE {table} SET {assignments}, "updatedAt" = now() WHERE id = :_id'),
        {**changed, "_id": row_id},
    )


def employee_codes(conn: Connection, tenant_id: str):
    return conn.execute(
        text(
            'SELECT p."employeeCode" FROM user_profiles p JOIN users u ON u.id = p."userId"'
            ' WHERE u."tenantId" = :t AND u."deletedAt" IS NULL AND p."deletedAt" IS NULL'
            " AND p.\"employeeCode\" LIKE 'EMP-%'"
        ),
        {"t": tenant_id},
    ).scalars()


def manager_exists(conn: Connection, tenant_id: str, manager_id) -> bool:
    return bool(conn.execute(
        text('SELECT 1 FROM users WHERE id = :id AND "tenantId" = :t AND "deletedAt" IS NULL'),
        {"id": manager_id, "t": tenant_id},
    ).first())


def insert_row(conn: Connection, table: str, values: dict) -> None:
    columns = ", ".join(f'"{key}"' for key in values)
    binds = ", ".join(f":{key}" for key in values)
    conn.execute(text(f"INSERT INTO {table} ({columns}) VALUES ({binds})"), values)


def delete_owned(conn: Connection, table: str, tenant_id: str, user_id: str) -> None:
    conn.execute(text(f'DELETE FROM {table} WHERE "tenantId" = :t AND "userId" = :u'),
                 {"t": tenant_id, "u": user_id})


def find_tax_rate(conn: Connection, tenant_id: str, tax_rate_id):
    return conn.execute(
        text('SELECT id, "ratePercent", "isExempt", "isActive" FROM tax_rates'
             ' WHERE id = :id AND "tenantId" = :t AND "deletedAt" IS NULL'),
        {"id": tax_rate_id, "t": tenant_id},
    ).mappings().first()


def locked_rule_keys(conn: Connection, tenant_id: str) -> set:
    return set(conn.execute(
        text('SELECT "ruleKey" FROM booking_slot_rules WHERE "tenantId" = :t'
             ' AND "userId" IS NULL AND "isLocked" AND "deletedAt" IS NULL'), {"t": tenant_id},
    ).scalars())


def delete_slot_rules(conn: Connection, tenant_id: str, user_id: str) -> None:
    conn.execute(text('DELETE FROM booking_slot_rules WHERE "tenantId" = :t AND "userId" = :u'),
                 {"t": tenant_id, "u": user_id})


def consents_by_key(conn: Connection, tenant_id: str, user_id: str) -> dict:
    return {
        row["consentKey"]: dict(row) for row in conn.execute(
            text('SELECT id, "consentKey", "isGranted" FROM staff_publish_consents'
                 ' WHERE "tenantId" = :t AND "userId" = :u AND "deletedAt" IS NULL'),
            {"t": tenant_id, "u": user_id},
        ).mappings()
    }


def update_consultation_fee(conn: Connection, params: dict) -> None:
    conn.execute(
        text('UPDATE user_profiles SET "consultationFee" = :fee, "feeTaxRateId" = :rate,'
             ' "feeGstPercent" = :gst, "feeTaxTreatment" = :treatment,'
             ' "updatedAt" = now() WHERE "userId" = :u AND "deletedAt" IS NULL'),
        params,
    )


def list_rows(conn: Connection, table: str, columns: tuple, tenant_id: str,
              user_id: str) -> list:
    selected = ", ".join(f'"{c}"' for c in columns)
    return [dict(row) for row in conn.execute(
        text(f'SELECT id, {selected} FROM {table} WHERE "tenantId" = :t AND "userId" = :u'
             ' AND "deletedAt" IS NULL ORDER BY "sortOrder" ASC'),
        {"t": tenant_id, "u": user_id},
    ).mappings()]


def list_rules(conn: Connection, tenant_id: str, user_id: str | None) -> list:
    owner = '"userId" = :u' if user_id else '"userId" IS NULL'
    return [dict(row) for row in conn.execute(
        text('SELECT "ruleKey", "numericValue", unit, "textValue", "isLocked"'
             f' FROM booking_slot_rules WHERE "tenantId" = :t AND {owner}'
             ' AND "deletedAt" IS NULL'), {"t": tenant_id, "u": user_id},
    ).mappings()]


def list_consents(conn: Connection, tenant_id: str, user_id: str):
    return conn.execute(
        text('SELECT "consentKey", "isGranted", "updatedAt" FROM staff_publish_consents'
             ' WHERE "tenantId" = :t AND "userId" = :u AND "deletedAt" IS NULL'),
        {"t": tenant_id, "u": user_id},
    ).mappings()
