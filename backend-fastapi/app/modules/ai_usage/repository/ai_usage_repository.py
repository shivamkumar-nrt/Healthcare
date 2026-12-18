"""AI usage reports and pricing data access (all SQL for the module)."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.ai_usage.entity.ai_usage_entity import PRICING, SUM_COLUMNS


def plan_credits_row(conn: Connection, tenant_id: str):
    return conn.execute(text(
        'SELECT s."entitlementSnapshot" AS snapshot, p."aiCreditsIncluded" AS credits'
        ' FROM subscriptions s LEFT JOIN plans p ON p.id = s."planId" AND p."deletedAt" IS NULL'
        ' WHERE s."tenantId" = :t AND s."deletedAt" IS NULL'
        ' ORDER BY s."createdAt" DESC LIMIT 1'), {"t": tenant_id}).mappings().first()


def tenant_plan_credits(conn: Connection, tenant_id: str):
    return conn.execute(text(
        'SELECT p."aiCreditsIncluded" FROM tenants t JOIN plans p ON p.id = t."planId"'
        ' AND p."deletedAt" IS NULL WHERE t.id = :t AND t."deletedAt" IS NULL'),
        {"t": tenant_id}).scalar()


def tenant_exists(conn: Connection, tenant_id: str):
    return conn.execute(text('SELECT 1 FROM tenants WHERE id = :t AND "deletedAt" IS NULL'),
                        {"t": tenant_id}).first()


def usage_totals(conn: Connection, where: str, params: dict):
    sums = ", ".join(f'COALESCE(SUM(e."{c}"), 0) AS "{c}"' for c in SUM_COLUMNS)
    return conn.execute(text(f"SELECT {sums} FROM ai_usage_events e WHERE {where}"),
                        params).mappings().one()


def usage_breakdown(conn: Connection, key_sql: str, order: str, where: str, params: dict):
    return conn.execute(text(
        f'SELECT {key_sql} AS key, SUM(e."requestCount") AS requests,'
        f' SUM(e."totalTokens") AS tokens, SUM(e."totalCharge") AS charge,'
        f' SUM(e."creditUnits") AS credits FROM ai_usage_events e WHERE {where}'
        f" GROUP BY 1 ORDER BY 1 {order} LIMIT 30"), params).mappings()


def event_rows(conn: Connection, columns: str, where: str, params: dict, skip: int, take: int):
    return conn.execute(text(
        f'SELECT {columns}, t.name AS "tenantName" FROM ai_usage_events e'
        ' LEFT JOIN tenants t ON t.id = e."tenantId" AND t."deletedAt" IS NULL'
        f' WHERE {where} ORDER BY e."createdAt" DESC OFFSET :skip LIMIT :take'),
        {**params, "skip": skip, "take": take}).mappings().all()


def count_events(conn: Connection, where: str, params: dict):
    return conn.execute(text(
        f"SELECT count(*) FROM ai_usage_events e WHERE {where}"), params).scalar_one()


def pricing_rows(conn: Connection):
    return conn.execute(text(
        f'SELECT {PRICING} FROM ai_model_pricing WHERE "deletedAt" IS NULL'
        " ORDER BY provider, model, purpose")).mappings().all()


def pricing_siblings(conn: Connection, provider: str, model: str) -> list[dict]:
    return [dict(r) for r in conn.execute(text(
        f"SELECT {PRICING} FROM ai_model_pricing WHERE provider = :provider"
        ' AND model = :model AND "deletedAt" IS NULL'),
        {"provider": provider, "model": model}).mappings()]


def insert_pricing(conn: Connection, values: dict, names: tuple) -> dict:
    columns = ", ".join(f'"{n}"' for n in names)
    marks = ", ".join(f":{n}" for n in names)
    row = conn.execute(text(
        f"INSERT INTO ai_model_pricing ({columns}) VALUES ({marks}) RETURNING {PRICING}"),
        {n: values[n] for n in names}).mappings().one()
    return dict(row)


def update_pricing_fields(conn: Connection, pricing_id, values: dict) -> None:
    sets = ", ".join(f'"{k}" = :{k}' for k in values)
    conn.execute(text(f"UPDATE ai_model_pricing SET {sets} WHERE id = :id"),
                 {**values, "id": pricing_id})


def find_pricing_id(conn: Connection, scope: dict):
    return conn.execute(text(
        "SELECT id FROM ai_model_pricing WHERE provider = :provider AND model = :model"
        ' AND purpose = :purpose AND "deletedAt" IS NULL'), scope).scalar()


def find_pricing(conn: Connection, pricing_id: str):
    return conn.execute(text(
        f'SELECT {PRICING} FROM ai_model_pricing WHERE id = :id AND "deletedAt" IS NULL'),
        {"id": pricing_id}).mappings().first()
