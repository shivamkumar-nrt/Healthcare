"""All SQL for consumable purchase orders."""

from sqlalchemy import text

from app.common.pipes.pagination import paginate
from app.modules.procedure_inventory.entity.procedure_inventory_orders_entity import (
    ITEMS, PAGINATION, SELECT, SOURCE, WHERE)


def items(conn, order_id: str) -> list:
    return conn.execute(
        text('SELECT i.id::text AS id, i."consumableId"::text AS "consumableId",'
             ' i."consumableName", c.unit, i.qty, i."receivedQty", i."unitPrice",'
             f' i."gstPercent", i.amount FROM {ITEMS} i LEFT JOIN procedure_consumables c'
             ' ON c.id = i."consumableId" AND c."deletedAt" IS NULL'
             ' WHERE i."purchaseOrderId" = :id AND i."deletedAt" IS NULL'),
        {"id": order_id}).mappings().all()


def find(conn, tenant_id: str, order_id: str):
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE o.id = :id AND " + " AND ".join(WHERE)),
        {"id": order_id, "tenant": tenant_id}).mappings().first()


def paginate_all(conn, query: dict, tenant_id: str):
    return paginate(conn, query, PAGINATION, select=SELECT, source=SOURCE,
                    where=WHERE, params={"tenant": tenant_id})


def delete_items(conn, order_id) -> None:
    conn.execute(text(f'DELETE FROM {ITEMS} WHERE "purchaseOrderId" = :id'), {"id": order_id})
