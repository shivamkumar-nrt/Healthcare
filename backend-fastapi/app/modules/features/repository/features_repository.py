"""All SQL for features. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.features.entity.features_entity import COLUMNS, CONFIG, TABLE


def paginate_all(conn: Connection, query: dict):
    return paginate(conn, query, CONFIG, select=COLUMNS, source=TABLE,
                    where=['"deletedAt" IS NULL'], params={})


def distinct_categories(conn: Connection) -> list:
    return conn.execute(
        text('SELECT DISTINCT category FROM features WHERE "deletedAt" IS NULL')).scalars().all()


def find_by_id(conn: Connection, feature_id: str):
    return conn.execute(
        text(f'SELECT {COLUMNS} FROM features WHERE id = :id AND "deletedAt" IS NULL'),
        {"id": feature_id}).mappings().first()


def find_by_id_one(conn: Connection, feature_id: str):
    return conn.execute(
        text(f'SELECT {COLUMNS} FROM features WHERE id = :id AND "deletedAt" IS NULL'),
        {"id": feature_id}).mappings().one()


def update(conn: Connection, feature_id, changes: dict) -> None:
    assignments = ", ".join(f"{key} = :{key}" for key in changes)
    conn.execute(text(f'UPDATE features SET {assignments} WHERE id = :id'),
                 {**changes, "id": feature_id})
