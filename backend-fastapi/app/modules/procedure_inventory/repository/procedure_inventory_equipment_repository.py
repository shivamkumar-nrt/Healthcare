"""All SQL for equipment and its maintenance logs."""

from sqlalchemy import text

from app.common.pipes.pagination import paginate
from app.modules.procedure_inventory.entity.procedure_inventory_entity import LIVE
from app.modules.procedure_inventory.entity.procedure_inventory_equipment_entity import (
    LOG_COLUMNS, LOG_TABLE, PAGINATION, SELECT, SOURCE, TABLE, WHERE)


def find(conn, tenant_id: str, equipment_id: str):
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE e.id = :id AND " + " AND ".join(WHERE)),
        {"id": equipment_id, "tenant": tenant_id},
    ).mappings().first()


def paginate_all(conn, query: dict, tenant_id: str):
    return paginate(conn, query, PAGINATION, select=SELECT, source=SOURCE,
                    where=WHERE, params={"tenant": tenant_id})


def statuses(conn, tenant_id: str) -> list:
    return list(conn.execute(
        text(f'SELECT status::text FROM {TABLE} WHERE "tenantId" = :tenant AND {LIVE}'),
        {"tenant": tenant_id}).scalars())


def lookup(conn, tenant_id: str, search: str, limit: int) -> list:
    condition = (" AND (LOWER(name) LIKE :search OR LOWER(code) LIKE :search)" if search else "")
    return conn.execute(
        text(f'SELECT id::text, name FROM {TABLE} WHERE "tenantId" = :tenant'
             f" AND {LIVE}{condition} ORDER BY name ASC LIMIT :limit"),
        {"tenant": tenant_id, "search": f"%{search}%", "limit": limit}).all()


def in_tenant(conn, table: str, row_id, tenant_id: str):
    """`table` is a name from code."""
    return conn.execute(
        text(f'SELECT 1 FROM {table} WHERE id = :id AND "tenantId" = :tenant AND {LIVE}'),
        {"id": row_id, "tenant": tenant_id}).first()


def logs(conn, tenant_id: str, equipment_id: str) -> list:
    return conn.execute(
        text(f"SELECT {LOG_COLUMNS} FROM {LOG_TABLE}"
             f' WHERE "equipmentId" = :id AND "tenantId" = :tenant AND {LIVE}'
             ' ORDER BY "serviceDate" DESC, "createdAt" DESC'),
        {"id": equipment_id, "tenant": tenant_id}).mappings().all()


def log_created_at(conn, log_id):
    return conn.execute(
        text(f'SELECT "createdAt" FROM {LOG_TABLE} WHERE id = :id'),
        {"id": log_id}).scalar_one()
