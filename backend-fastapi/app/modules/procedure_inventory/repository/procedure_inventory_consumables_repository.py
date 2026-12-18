"""All SQL for consumables and their stock ledger."""

from sqlalchemy import text

from app.common.pipes.pagination import paginate
from app.modules.procedure_inventory.entity.procedure_inventory_entity import LIVE
from app.modules.procedure_inventory.entity.procedure_inventory_consumables_entity import (
    PAGINATION, SELECT, SOURCE, TABLE, TX_PAGINATION, TX_SELECT, TX_TABLE, WHERE)


def reserved_quantities(conn, tenant_id: str, ids: list) -> list:
    return conn.execute(
        text('SELECT "consumableId"::text, COALESCE(SUM(quantity), 0)'
             ' FROM procedure_resource_reservations WHERE "tenantId" = :tenant'
             " AND \"resourceType\" = 'Consumable' AND status = 'Active'"
             f' AND "consumableId" = ANY(CAST(:ids AS uuid[])) AND {LIVE}'
             ' GROUP BY "consumableId"'),
        {"tenant": tenant_id, "ids": ids}).all()


def find(conn, tenant_id: str, consumable_id: str):
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE c.id = :id AND " + " AND ".join(WHERE)),
        {"id": consumable_id, "tenant": tenant_id}).mappings().first()


def status_rows(conn, tenant_id: str) -> list:
    return conn.execute(
        text(f'SELECT id, status, "stockQty", "minStockLevel",'
             f' "expiryDate"::text AS "expiryDate", "purchasePrice" FROM {TABLE}'
             f' WHERE "tenantId" = :tenant AND {LIVE}'),
        {"tenant": tenant_id}).mappings().all()


def paginate_all(conn, query: dict, tenant_id: str):
    return paginate(conn, query, PAGINATION, select=SELECT, source=SOURCE,
                    where=WHERE, params={"tenant": tenant_id})


def lookup(conn, tenant_id: str, search: str, limit: int) -> list:
    condition = (" AND (LOWER(c.name) LIKE :search OR LOWER(c.code) LIKE :search)"
                 if search else "")
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE " + " AND ".join(WHERE)
             + f"{condition} ORDER BY c.name ASC LIMIT :limit"),
        {"tenant": tenant_id, "search": f"%{search}%", "limit": limit}).mappings().all()


def transaction_created_at(conn, transaction_id):
    return conn.execute(text(f'SELECT "createdAt" FROM {TX_TABLE} WHERE id = :id'),
                        {"id": transaction_id}).scalar_one()


def paginate_transactions(conn, query: dict, tenant_id: str, consumable_id: str):
    return paginate(
        conn, query, TX_PAGINATION, select=TX_SELECT,
        source=(f'{TX_TABLE} t LEFT JOIN {TABLE} c ON c.id = t."consumableId"'
                ' AND c."deletedAt" IS NULL'),
        where=['t."tenantId" = :tenant', 't."consumableId" = :consumable',
               't."deletedAt" IS NULL'],
        params={"tenant": tenant_id, "consumable": consumable_id})
