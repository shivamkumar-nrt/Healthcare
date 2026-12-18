"""All SQL for suppliers."""

from sqlalchemy import text

from app.common.pipes.pagination import paginate
from app.modules.procedure_inventory.entity.procedure_inventory_entity import LIVE
from app.modules.procedure_inventory.entity.procedure_inventory_suppliers_entity import PAGINATION, SELECT, TABLE, WHERE


def find(conn, tenant_id: str, supplier_id: str):
    return conn.execute(
        text(f"SELECT {SELECT} FROM {TABLE} WHERE id = :id AND " + " AND ".join(WHERE)),
        {"id": supplier_id, "tenant": tenant_id}).mappings().first()


def paginate_all(conn, query: dict, tenant_id: str):
    return paginate(conn, query, PAGINATION, select=SELECT, source=TABLE,
                    where=WHERE, params={"tenant": tenant_id})


def options(conn, tenant_id: str, search: str) -> list:
    condition = " AND LOWER(name) LIKE :search" if search else ""
    return conn.execute(
        text(f'SELECT id::text, name FROM {TABLE} WHERE "tenantId" = :tenant'
             f' AND "isActive" = true AND {LIVE}{condition} ORDER BY name ASC'
             " LIMIT 50"),
        {"tenant": tenant_id, "search": f"%{search}%"}).all()


def email_taken(conn, tenant_id, email, exclude=None):
    other = " AND id <> :exclude" if exclude else ""
    return conn.execute(
        text(f'SELECT 1 FROM {TABLE} WHERE "tenantId" = :tenant AND {LIVE}'
             f" AND LOWER(email) = LOWER(:email){other}"),
        {"tenant": tenant_id, "email": email, "exclude": exclude}).first()


def add_order(conn, supplier_id: str, today: str) -> None:
    conn.execute(
        text(f'UPDATE {TABLE} SET "totalOrders" = "totalOrders" + 1, "lastOrderDate" = :today,'
             f' "updatedAt" = now() WHERE id = :id AND {LIVE}'),
        {"id": supplier_id, "today": today})
