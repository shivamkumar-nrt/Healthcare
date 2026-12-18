"""All SQL for staff onboarding profile details. Receives an open connection."""

from sqlalchemy import bindparam, text
from sqlalchemy.engine import Connection


def employee_codes(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT p."employeeCode" FROM user_profiles p JOIN users u ON u.id = p."userId"'
             ' AND u."deletedAt" IS NULL WHERE u."tenantId" = :tenant AND p."deletedAt" IS NULL'
             ' AND p."employeeCode" IS NOT NULL'), {"tenant": tenant_id},
    ).scalars()


def find_user_id(conn: Connection, tenant_id: str, user_id):
    return conn.execute(
        text('SELECT id FROM users WHERE id = :id AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'), {"id": user_id, "tenant": tenant_id},
    ).scalar()


def delete_rows(conn: Connection, table: str, tenant_id: str, user_id: str) -> None:
    conn.execute(text(f'DELETE FROM {table} WHERE "tenantId" = :tenant AND "userId" = :user'),
                 {"tenant": tenant_id, "user": user_id})


def insert_row(conn: Connection, table: str, tenant_id: str, user_id: str, row: dict) -> None:
    row = {"tenantId": tenant_id, "userId": user_id, **row}
    names = ", ".join(f'"{key}"' for key in row)
    values = ", ".join(f":{key}" for key in row)
    conn.execute(text(f"INSERT INTO {table} ({names}) VALUES ({values})"), row)


def find_tax_rate(conn: Connection, tenant_id: str, rate_id: str):
    return conn.execute(
        text('SELECT * FROM tax_rates WHERE id = :id AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'), {"id": rate_id, "tenant": tenant_id},
    ).mappings().first()


def set_consultation_fee(conn: Connection, user_id: str, fee, rate, gst, treatment) -> None:
    conn.execute(
        text('UPDATE user_profiles SET "consultationFee" = :fee, "feeTaxRateId" = :rate,'
             ' "feeGstPercent" = :gst, "feeTaxTreatment" = :treatment,'
             ' "updatedAt" = now() WHERE "userId" = :user AND "deletedAt" IS NULL'),
        {"fee": fee, "rate": rate, "gst": gst, "treatment": treatment, "user": user_id})


def locked_rule_keys(conn: Connection, tenant_id: str) -> set:
    return set(conn.execute(
        text('SELECT "ruleKey" FROM booking_slot_rules WHERE "tenantId" = :tenant'
             ' AND "userId" IS NULL AND "isLocked" = true AND "deletedAt" IS NULL'),
        {"tenant": tenant_id}).scalars())


def find_consents(conn: Connection, tenant_id: str, user_id: str, keys: list) -> list:
    return conn.execute(
        text('SELECT id, "consentKey", "isGranted" FROM staff_publish_consents'
             ' WHERE "tenantId" = :tenant AND "userId" = :user AND "consentKey" IN :keys'
             ' AND "deletedAt" IS NULL').bindparams(bindparam("keys", expanding=True)),
        {"tenant": tenant_id, "user": user_id, "keys": keys},
    ).mappings().all()


def set_consent(conn: Connection, consent_id, granted) -> None:
    conn.execute(
        text('UPDATE staff_publish_consents SET "isGranted" = :granted,'
             ' "updatedAt" = now() WHERE id = :id'),
        {"granted": granted, "id": consent_id})
