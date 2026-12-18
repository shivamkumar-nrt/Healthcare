"""All SQL for POS billing. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_one, find, insert, next_code, update
from app.modules.pharmacy_pos_billing.entity.pharmacy_pos_billing_entity import (
    SALE_CODE_PREFIX, SALE_ITEMS, SALE_PAYMENTS, SALES,
)


def insert_tender(conn, values: dict):
    return insert(conn, SALE_PAYMENTS, values)


def insert_sale(conn, values: dict):
    return insert(conn, SALES, values)


def insert_sale_item(conn, values: dict):
    return insert(conn, SALE_ITEMS, values)


def next_sale_code(conn, tenant: str):
    return next_code(conn, tenant, SALE_CODE_PREFIX)


def find_sale(conn, tenant: str, sale_id, *, lock: bool = False):
    return find(conn, SALES, tenant, sale_id, lock=lock)


def update_sale(conn, sale: dict, values: dict):
    return update(conn, SALES, sale, values)


def by_client_request(conn, tenant: str, client_request_id):
    return fetch_one(conn, 'SELECT * FROM pharmacy_pos_sales WHERE "tenantId" = :t AND'
                           ' "clientRequestId" = :c AND "deletedAt" IS NULL',
                     t=tenant, c=client_request_id)
