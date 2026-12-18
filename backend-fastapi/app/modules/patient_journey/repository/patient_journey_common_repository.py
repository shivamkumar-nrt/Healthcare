"""SQL shared by the patient journey repositories."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.patient_journey.entity.patient_journey_entity import PATIENT


def rows(conn: Connection, sql: str, **params) -> list[dict]:
    return [dict(r) for r in conn.execute(text(sql), params).mappings()]


def insert(conn: Connection, table: str, values: dict) -> dict:
    """Inserts and returns the stored row. Column names come from code only."""
    names = ", ".join(f'"{k}"' for k in values)
    binds = ", ".join(f":{k}" for k in values)
    return rows(conn, f"INSERT INTO {table} ({names}) VALUES ({binds}) RETURNING *", **values)[0]


def find_patient(conn: Connection, patient_id: str, tenant_id: str) -> list[dict]:
    return rows(conn, PATIENT, patient=patient_id, tenant=tenant_id)


def profile_names(conn: Connection, user_id: str) -> list[dict]:
    return rows(conn, 'SELECT "firstName", "lastName" FROM user_profiles'
                      ' WHERE "userId" = :u AND "deletedAt" IS NULL LIMIT 1', u=user_id)
