"""SQL for intake-form reading: AI settings, pricing and usage metering."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def reporting_toggles(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT "featureToggles" FROM ai_reporting_settings'
             ' WHERE "tenantId" = :t AND "deletedAt" IS NULL'), {"t": tenant_id}).first()


def insert_reporting_settings(conn: Connection, params: dict) -> None:
    conn.execute(
        text('INSERT INTO ai_reporting_settings ("tenantId", enabled, "dataScopes",'
             ' "featureToggles") VALUES (:t, true, CAST(:s AS jsonb),'
             " CAST(:f AS jsonb))"), params)


def provider_settings(conn: Connection):
    return conn.execute(
        text('SELECT * FROM ai_provider_settings WHERE "tenantId" IS NULL'
             ' AND "deletedAt" IS NULL LIMIT 1')).mappings().first()


def model_price(conn: Connection, params: dict, extra: str):
    return conn.execute(
        text('SELECT * FROM ai_model_pricing WHERE provider = :provider'
             ' AND model = :model AND "isActive" = true AND "deletedAt" IS NULL'
             f"{extra} LIMIT 1"), params).mappings().first()


def insert_usage_event(conn: Connection, values: dict) -> None:
    names = ", ".join(f'"{key}"' for key in values)
    binds = ", ".join(f":{key}" for key in values)
    conn.execute(text(f"INSERT INTO ai_usage_events ({names}) VALUES ({binds})"), values)
