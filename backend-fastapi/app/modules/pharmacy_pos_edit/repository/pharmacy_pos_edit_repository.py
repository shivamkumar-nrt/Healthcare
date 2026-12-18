"""All SQL for POS bill edits, POS settings and the supply-mode switch."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all, fetch_one, insert


# -- bill edit ---------------------------------------------------------------
def sale_items(conn: Connection, sale_id) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_pos_sale_items WHERE "saleId" = :s'
                           ' AND "deletedAt" IS NULL', s=sale_id)


def sale_tenders(conn: Connection, tenant: str, sale_id) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_pos_sale_payments WHERE "tenantId" ='
                           ' :t AND "saleId" = :s AND "deletedAt" IS NULL', t=tenant, s=sale_id)


def has_corrections(conn: Connection, tenant: str, sale_id):
    return fetch_one(conn, 'SELECT 1 FROM pharmacy_pos_sales WHERE "tenantId" = :t AND'
                           ' "parentSaleId" = :s AND "deletedAt" IS NULL', t=tenant, s=sale_id)


def has_credit_notes(conn: Connection, tenant: str, sale_id):
    return fetch_one(conn, 'SELECT 1 FROM pharmacy_credit_notes WHERE "tenantId" = :t AND "saleId"'
                           ' = :s AND "deletedAt" IS NULL', t=tenant, s=sale_id)


def medicines_by_ids(conn: Connection, tenant: str, ids: list) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_medicines WHERE "tenantId" = :t AND id ='
                           ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
                     t=tenant, ids=ids)


def delete_sale_items(conn: Connection, sale_id) -> None:
    conn.execute(text('DELETE FROM pharmacy_pos_sale_items WHERE "saleId" = :s'),
                 {"s": sale_id})


def insert_sale_item(conn: Connection, row: dict) -> dict:
    return insert(conn, "pharmacy_pos_sale_items", row)


# -- settings ----------------------------------------------------------------
def save_alerts(conn: Connection, stored: dict, settings_id, tenant: str) -> None:
    conn.execute(text('UPDATE pharmacy_pos_settings SET "alertSettings" = CAST(:s AS jsonb),'
                      ' "updatedAt" = now() WHERE id = :i AND "tenantId" = :t'),
                 {"s": json.dumps(stored), "i": settings_id, "t": tenant})


def active_branches(conn: Connection, tenant: str) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM branches WHERE "tenantId" = :t AND "isActive"'
                           ' AND "deletedAt" IS NULL ORDER BY "isPrimary" DESC,'
                           ' "createdAt"', t=tenant)


def count_main_pharmacies(conn: Connection, tenant: str) -> int:
    return fetch_one(conn, 'SELECT COUNT(*) AS n FROM pharmacy_locations WHERE "tenantId" = :t'
                           " AND name = 'Main Pharmacy'", t=tenant)["n"]


def insert_location(conn: Connection, row: dict) -> dict:
    return insert(conn, "pharmacy_locations", row)


def assign_unplaced(conn: Connection, tenant: str, default_pharmacy) -> None:
    for table in ("pharmacy_pos_sales", "pharmacy_pos_held_bills", "pharmacy_cash_closures"):
        conn.execute(text(
            f'UPDATE {table} d SET "pharmacyId" = COALESCE((SELECT l.id FROM pharmacy_locations l'
            ' WHERE l."tenantId" = d."tenantId" AND l."branchId" = d."branchId" AND l."isActive"'
            ' = true ORDER BY l."isDefault" DESC, l."createdAt" ASC LIMIT 1),'
            ' CAST(:p AS uuid)) WHERE d."tenantId" = :t AND d."pharmacyId" IS NULL'),
            {"t": tenant, "p": default_pharmacy})
    if not default_pharmacy:
        return
    for table in ("pharmacy_write_offs", "pharmacy_stock_takes"):
        conn.execute(text(
            f'UPDATE {table} SET "pharmacyId" = CAST(:p AS uuid) WHERE "tenantId" = :t AND'
            ' "pharmacyId" IS NULL AND "warehouseId" IS NULL'), {"t": tenant, "p": default_pharmacy})


def in_transit_rows(conn: Connection, tenant: str, batch_ids: list | None = None):
    """Batch quantities on the road: dispatch cartons first, then stock transfers."""
    scope = ' AND "batchId" = ANY(CAST(:ids AS uuid[]))' if batch_ids else ""
    params = {"t": tenant, "ids": batch_ids}
    for sql in (
            'SELECT i."batchId", SUM(i.quantity) AS qty FROM pharmacy_dispatch_note_items i JOIN'
            ' pharmacy_dispatch_notes n ON n.id = i."dispatchNoteId" AND n."deletedAt" IS NULL'
            " WHERE i.\"tenantId\" = :t AND n.status = 'In Transit' AND i.\"deletedAt\" IS NULL"
            + scope.replace('"batchId"', 'i."batchId"') + ' GROUP BY i."batchId"',
            'SELECT "batchId", SUM(quantity) AS qty FROM pharmacy_stock_transfers WHERE'
            " \"tenantId\" = :t AND status = 'In Transit' AND \"batchId\" IS NOT NULL AND"
            ' "deletedAt" IS NULL' + scope + ' GROUP BY "batchId"'):
        yield from fetch_all(conn, sql, **params)


def batch_has_balance(conn: Connection, tenant: str, batch_id):
    return fetch_one(conn, 'SELECT 1 FROM pharmacy_stock_balances WHERE "tenantId" = :t AND'
                           ' "batchId" = :b AND "stockQty" > 0 AND "deletedAt" IS NULL',
                     t=tenant, b=batch_id)


def active_medicine_ids(conn: Connection, tenant: str) -> list[dict]:
    return fetch_all(conn, 'SELECT id FROM pharmacy_medicines WHERE "tenantId" = :t'
                           ' AND "isActive" AND "deletedAt" IS NULL', t=tenant)


def batches_of_medicine(conn: Connection, tenant: str, medicine_id) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_medicine_batches WHERE'
                           ' "tenantId" = :t AND "medicineId" = :m AND'
                           ' "deletedAt" IS NULL', t=tenant, m=medicine_id)


def all_batches(conn: Connection, tenant: str) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_medicine_batches WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL', t=tenant)


def balances_of_batch(conn: Connection, tenant: str, batch_id) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_stock_balances WHERE "tenantId" = :t'
                           ' AND "batchId" = :b AND "deletedAt" IS NULL', t=tenant, b=batch_id)


def any_active_location(conn: Connection, tenant: str):
    return fetch_one(conn, 'SELECT 1 FROM pharmacy_locations WHERE "tenantId" = :t AND'
                           ' "isActive" AND "deletedAt" IS NULL', t=tenant)


def default_location(conn: Connection, tenant: str):
    return fetch_one(conn, 'SELECT id FROM pharmacy_locations WHERE "tenantId" = :t AND'
                           ' "isActive" AND "isDefault" AND "deletedAt" IS NULL LIMIT 1',
                     t=tenant)


# -- supply mode -------------------------------------------------------------
def active_hub(conn: Connection, tenant: str, hub_id):
    return fetch_one(conn, 'SELECT * FROM pharmacy_locations WHERE id = :i AND "tenantId" = :t'
                           ' AND "isActive" AND "deletedAt" IS NULL', i=hub_id, t=tenant)


def hub_balances(conn: Connection, tenant: str, hub_id, batch_ids: list) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_stock_balances WHERE "tenantId" = :t AND'
                           ' "batchId" = ANY(CAST(:ids AS uuid[])) AND "locationType" = \'pharmacy\''
                           ' AND "pharmacyId" = :h AND "warehouseId" IS NULL AND'
                           ' "departmentStoreId" IS NULL AND "deletedAt" IS NULL'
                           ' ORDER BY "createdAt" ASC', t=tenant, ids=batch_ids, h=hub_id)


def godown_holdings(conn: Connection, tenant: str) -> list[dict]:
    return fetch_all(
        conn, 'SELECT b.*, m."purchasePrice" AS "unitCost", t."batchNo" AS "batchLabel"'
              ' FROM pharmacy_stock_balances b'
              ' LEFT JOIN pharmacy_medicines m ON m.id = b."medicineId" AND m."deletedAt" IS NULL'
              ' LEFT JOIN pharmacy_medicine_batches t ON t.id = b."batchId"'
              ' AND t."deletedAt" IS NULL WHERE b."tenantId" = :t AND b."locationType" ='
              " 'warehouse' AND b.\"pharmacyId\" IS NULL AND b.\"stockQty\" > 0 AND"
              ' b."deletedAt" IS NULL ORDER BY b."warehouseId" ASC, b."medicineId" ASC,'
              ' b."batchId" ASC', t=tenant)


def insert_row(conn: Connection, table: str, row: dict) -> dict:
    return insert(conn, table, row)


def zero_balance(conn: Connection, balance_id) -> None:
    conn.execute(text('UPDATE pharmacy_stock_balances SET "stockQty" = 0, "updatedAt" = now()'
                      " WHERE id = :i"), {"i": balance_id})


def set_balance(conn: Connection, balance_id, quantity) -> None:
    conn.execute(text('UPDATE pharmacy_stock_balances SET "stockQty" = :q, "updatedAt" = now()'
                      " WHERE id = :i"), {"q": quantity, "i": balance_id})


def count_open_requisitions(conn: Connection, tenant: str, open_states: list, *,
                            source_pharmacy=None, godowns: bool = False) -> int:
    if godowns:
        sql = ('SELECT COUNT(*) AS n FROM pharmacy_requisitions WHERE "tenantId" = :t'
               ' AND "sourceWarehouseId" IS NOT NULL AND "deletedAt" IS NULL AND'
               " status = ANY(CAST(:open AS text[]))")
        params = {}
    else:
        sql = ('SELECT COUNT(*) AS n FROM pharmacy_requisitions WHERE "tenantId" = :t'
               ' AND "sourcePharmacyId" = :p AND "deletedAt" IS NULL AND'
               " status = ANY(CAST(:open AS text[]))")
        params = {"p": source_pharmacy}
    return fetch_one(conn, sql, t=tenant, open=open_states, **params)["n"]


def count_open_dispatches(conn: Connection, tenant: str, *, source_pharmacy=None,
                          godowns: bool = False) -> int:
    if godowns:
        sql = ('SELECT COUNT(*) AS n FROM pharmacy_dispatch_notes WHERE "tenantId" = :t'
               " AND status = 'In Transit' AND (\"sourceWarehouseId\" IS NOT NULL OR"
               ' "destinationWarehouseId" IS NOT NULL) AND "deletedAt" IS NULL')
        params = {}
    else:
        sql = ('SELECT COUNT(*) AS n FROM pharmacy_dispatch_notes WHERE "tenantId" = :t'
               " AND status = 'In Transit' AND (\"sourcePharmacyId\" = :p OR"
               " (\"destinationPharmacyId\" = :p AND kind = 'return')) AND"
               ' "deletedAt" IS NULL')
        params = {"p": source_pharmacy}
    return fetch_one(conn, sql, t=tenant, **params)["n"]


def godown_stock_totals(conn: Connection, tenant: str) -> list[dict]:
    return fetch_all(
        conn, 'SELECT w.name AS name, SUM(b."stockQty") AS qty FROM pharmacy_stock_balances b'
              ' JOIN pharmacy_warehouses w ON w.id = b."warehouseId" AND w."deletedAt" IS NULL'
              ' WHERE b."tenantId" = :t AND b."locationType" = \'warehouse\' AND'
              ' b."pharmacyId" IS NULL AND b."deletedAt" IS NULL GROUP BY w.name'
              ' HAVING SUM(b."stockQty") > 0', t=tenant)


def count_godown_transfers_on_road(conn: Connection, tenant: str) -> int:
    return fetch_one(conn, 'SELECT COUNT(*) AS n FROM pharmacy_stock_transfers WHERE'
                           ' "tenantId" = :t AND status = \'In Transit\' AND'
                           ' "sourcePharmacyId" IS NULL AND "deletedAt" IS NULL', t=tenant)["n"]


def count_main_godowns(conn: Connection, tenant: str) -> int:
    return fetch_one(conn, 'SELECT COUNT(*) AS n FROM pharmacy_warehouses WHERE "tenantId" = :t'
                           " AND name = 'Main Godown'", t=tenant)["n"]


def relocate(conn: Connection, tenant: str, location_id, values: dict) -> None:
    sets = ", ".join(f'"{k}" = :{k}' for k in values)
    conn.execute(text(f'UPDATE pharmacy_locations SET {sets}, "updatedAt" = now()'
                      ' WHERE id = :i AND "tenantId" = :t'), {**values, "i": location_id,
                                                                "t": tenant})


def active_warehouse(conn: Connection, tenant: str, warehouse_id):
    return fetch_one(conn, 'SELECT 1 FROM pharmacy_warehouses WHERE id = :i AND "tenantId" = :t AND'
                           ' "isActive" AND "deletedAt" IS NULL', i=warehouse_id, t=tenant)


def first_warehouse(conn: Connection, tenant: str):
    return fetch_one(conn, 'SELECT id FROM pharmacy_warehouses WHERE "tenantId" = :t'
                           ' AND "isActive" AND "deletedAt" IS NULL ORDER BY'
                           ' "isDefault" DESC, "createdAt" ASC LIMIT 1', t=tenant)


def active_warehouse_ids(conn: Connection, tenant: str) -> list[dict]:
    return fetch_all(conn, 'SELECT id FROM pharmacy_warehouses WHERE "tenantId" = :t AND "isActive"'
                           ' AND "deletedAt" IS NULL', t=tenant)


def all_locations(conn: Connection, tenant: str) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_locations WHERE "tenantId" = :t', t=tenant)


def feed_from_hub(conn: Connection, tenant: str, hub_id) -> None:
    conn.execute(text('UPDATE pharmacy_locations SET "stockMode" = \'fed\','
                      ' "warehouseId" = NULL, "parentPharmacyId" = :h,'
                      ' "allowDirectPurchase" = false, "updatedAt" = now()'
                      ' WHERE "tenantId" = :t AND id <> :h'), {"t": tenant, "h": hub_id})


def make_all_independent(conn: Connection, tenant: str) -> None:
    conn.execute(text('UPDATE pharmacy_locations SET "stockMode" = \'independent\','
                      ' "warehouseId" = NULL, "parentPharmacyId" = NULL,'
                      ' "allowDirectPurchase" = false, "updatedAt" = now()'
                      ' WHERE "tenantId" = :t'), {"t": tenant})


def active_location(conn: Connection, tenant: str, location_id):
    return fetch_one(conn, 'SELECT 1 FROM pharmacy_locations WHERE id = :i AND "tenantId" = :t AND'
                           ' "isActive" AND "deletedAt" IS NULL', i=location_id, t=tenant)


def insert_warehouse(conn: Connection, row: dict) -> dict:
    return insert(conn, "pharmacy_warehouses", row)
