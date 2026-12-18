"""AI usage recording data access (all SQL for recordUsage)."""

from sqlalchemy import text


def find_pricing(conn, provider: str, model: str, purpose: str):
    base = ('SELECT * FROM ai_model_pricing WHERE provider = :provider AND model = :model'
            ' AND "isActive" AND "deletedAt" IS NULL')
    params = {"provider": provider, "model": model, "purpose": purpose}
    for wanted in (purpose, "default", None):
        query = base if wanted is None else base + " AND purpose = :purpose"
        row = conn.execute(text(query + " LIMIT 1"),
                           {**params, "purpose": wanted}).mappings().first()
        if row:
            return row
    return None


def insert_event(conn, values: dict) -> str:
    names = ", ".join(f'"{c}"' for c in values)
    marks = ", ".join(f":{c}" for c in values)
    return str(conn.execute(text(
        f"INSERT INTO ai_usage_events ({names}) VALUES ({marks}) RETURNING id"),
        values).scalar_one())
