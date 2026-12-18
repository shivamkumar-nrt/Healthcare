"""All SQL for reservations. Receives an open connection; owns no transactions."""

from sqlalchemy import text

from app.core.pharmacy_common import fetch_all, fetch_one
from app.core.pharmacy_common import find as _find, insert as _insert, update as _update
from app.modules.pharmacy_core_reservations.entity.pharmacy_core_reservations_entity import (
    ITEMS_TABLE, LINKS_TABLE, LIST_LIMIT, TABLE)


def find(conn, tenant_id: str, reservation_id, lock: bool = False):
    if lock:
        return _find(conn, TABLE, tenant_id, reservation_id, lock=True)
    return _find(conn, TABLE, tenant_id, reservation_id)


def update(conn, table: str, row: dict, values: dict) -> dict:
    return _update(conn, table, row, values)


def items(conn, reservation_id) -> list:
    return fetch_all(conn, f'SELECT * FROM {ITEMS_TABLE}'
                           ' WHERE "reservationId" = :r AND "deletedAt" IS NULL',
                     r=reservation_id)


def delivery_orders(conn, tenant_id: str, reservation_id) -> list:
    return fetch_all(conn, 'SELECT "deliveryCharge" FROM pharmacy_online_orders'
                           ' WHERE "tenantId" = :t AND "reservationId" = :r'
                           ' AND "deletedAt" IS NULL', t=tenant_id, r=reservation_id)


def find_medicine(conn, tenant_id: str, medicine_id):
    return fetch_one(conn, 'SELECT * FROM pharmacy_medicines WHERE id = :i AND "tenantId" = :t',
                     i=medicine_id, t=tenant_id)


def list_reservations(conn, where: list, params: dict) -> list:
    return fetch_all(conn, f"SELECT * FROM {TABLE} WHERE {' AND '.join(where)}"
                           f' ORDER BY "createdAt" DESC LIMIT {LIST_LIMIT}', **params)


def created_links(conn, tenant_id: str, reservation_id) -> list:
    return fetch_all(conn, f'SELECT * FROM {LINKS_TABLE} WHERE "tenantId" = :t'
                           ' AND "subjectType" = \'reservation\' AND "subjectId" = :r'
                           ' AND status = \'created\' AND "deletedAt" IS NULL',
                     t=tenant_id, r=reservation_id)


def default_currency(conn, tenant_id: str):
    return fetch_one(conn, 'SELECT "defaultCurrency" FROM payment_gateway_settings'
                           ' WHERE "tenantId" = :t AND "deletedAt" IS NULL LIMIT 1',
                     t=tenant_id)


def supersede_created_links(conn, user_id, tenant_id: str, reservation_id) -> None:
    conn.execute(text(
        f'UPDATE {LINKS_TABLE} SET status = \'superseded\', "updatedBy" = :u,'
        ' "updatedAt" = now() WHERE "tenantId" = :t AND "subjectType" = \'reservation\''
        ' AND "subjectId" = :s AND status = \'created\''),
        {"u": user_id, "t": tenant_id, "s": reservation_id})


def insert_link(conn, values: dict) -> dict:
    return _insert(conn, LINKS_TABLE, values)
