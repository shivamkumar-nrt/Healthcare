"""Call center data access (all SQL for the module)."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.call_center.entity.call_center_entity import CONFIG, SCOPE, SELECT, SOURCE


def find(conn: Connection, tenant_id: str, call_id: str):
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE {' AND '.join(SCOPE)} AND id = :id"),
        {"tenant": tenant_id, "id": call_id},
    ).mappings().first()


def paginate_calls(conn: Connection, query: dict, tenant_id: str):
    return paginate(
        conn, query, CONFIG, select=SELECT, source=SOURCE, where=SCOPE,
        params={"tenant": tenant_id},
    )


def status_durations(conn: Connection, tenant_id: str):
    return conn.execute(
        text(f'SELECT status, "durationSeconds" FROM {SOURCE}'
             f" WHERE {' AND '.join(SCOPE)} LIMIT 1000"),
        {"tenant": tenant_id},
    ).all()


def insert(conn: Connection, values: dict):
    names = ", ".join(f'"{key}"' for key in values)
    return conn.execute(
        text(f"INSERT INTO {SOURCE} ({names}) VALUES"
             f" ({', '.join(':' + key for key in values)}) RETURNING id"), values,
    ).scalar_one()


def update_notes(conn: Connection, tenant_id: str, call_id: str, notes, outcome) -> None:
    conn.execute(
        text(f'UPDATE {SOURCE} SET notes = :notes, outcome = :outcome, "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {"notes": notes, "outcome": outcome, "id": call_id, "tenant": tenant_id},
    )


def export_rows(conn: Connection, tenant_id: str):
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE {' AND '.join(SCOPE)}"
             ' ORDER BY "startedAt" DESC LIMIT 5000'),
        {"tenant": tenant_id},
    ).mappings().all()
