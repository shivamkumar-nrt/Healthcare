"""All SQL for godowns and pharmacy counters. Receives an open connection."""

from app.core.pharmacy_common import fetch_all, fetch_one, scalar


def stock_quantities(conn, tenant, column, location_id):
    return fetch_all(conn, f'SELECT "stockQty" FROM pharmacy_stock_balances WHERE "tenantId" = :t'
                           f' AND "{column}" = :id AND "deletedAt" IS NULL',
                     t=tenant, id=location_id)


def name_of(conn, table, tenant, row_id):
    return scalar(conn, f'SELECT name FROM {table} WHERE id = :id AND "tenantId" = :t'
                        ' AND "deletedAt" IS NULL', id=row_id, t=tenant)


def location_rows(conn, table, tenant, include_inactive) -> list:
    active = "" if include_inactive else ' AND "isActive" = true'
    return fetch_all(conn, f'SELECT * FROM {table} WHERE "tenantId" = :t AND "deletedAt" IS NULL'
                           f'{active} ORDER BY "isDefault" DESC, name ASC', t=tenant)


def find_by_name(conn, table, tenant, name):
    return fetch_one(conn, f'SELECT id FROM {table} WHERE "tenantId" = :t AND LOWER(name) = :n'
                           ' AND "deletedAt" IS NULL LIMIT 1', t=tenant, n=name)


def find_by_code(conn, table, tenant, code):
    return fetch_one(conn, f'SELECT id FROM {table} WHERE "tenantId" = :t AND code = :c'
                           ' AND "deletedAt" IS NULL LIMIT 1', t=tenant, c=code)


def default_rows(conn, table, tenant):
    return fetch_all(conn, f'SELECT * FROM {table} WHERE "tenantId" = :t'
                           ' AND "isDefault" = true', t=tenant)


def active_row(conn, table, tenant, row_id):
    return fetch_one(conn, f'SELECT * FROM {table} WHERE id = :id AND "tenantId" = :t'
                           ' AND "isActive" = true AND "deletedAt" IS NULL', id=row_id, t=tenant)


def held_anywhere(conn, tenant, batch_id) -> bool:
    return bool(scalar(
        conn, 'SELECT EXISTS (SELECT 1 FROM pharmacy_stock_balances WHERE "tenantId" = :t'
              ' AND "batchId" = :b AND "stockQty" > 0 AND "deletedAt" IS NULL)'
              ' OR COALESCE((SELECT SUM(i.quantity) FROM pharmacy_dispatch_note_items i'
              ' JOIN pharmacy_dispatch_notes n ON n.id = i."dispatchNoteId"'
              ' AND n."deletedAt" IS NULL WHERE i."tenantId" = :t AND i."batchId" = :b'
              " AND n.status = 'In Transit' AND i.\"deletedAt\" IS NULL), 0)"
              ' + COALESCE((SELECT SUM(quantity) FROM pharmacy_stock_transfers'
              ' WHERE "tenantId" = :t AND "batchId" = :b AND status = \'In Transit\''
              ' AND "deletedAt" IS NULL), 0) > 0', t=tenant, b=batch_id))


def active_medicine_batches(conn, tenant):
    return fetch_all(
        conn, 'SELECT b.id, b."medicineId", b."stockQty" FROM pharmacy_medicine_batches b'
              ' JOIN pharmacy_medicines m ON m.id = b."medicineId" AND m."isActive" = true'
              ' AND m."deletedAt" IS NULL AND m."tenantId" = :t'
              ' WHERE b."tenantId" = :t AND b."deletedAt" IS NULL', t=tenant)


def count_all(conn, table, tenant):
    return scalar(conn, f'SELECT COUNT(*) FROM {table} WHERE "tenantId" = :t'
                        ' AND "deletedAt" IS NULL', t=tenant)


def warehouse_uses(conn, tenant, warehouse_id):
    return scalar(
        conn, 'SELECT (SELECT COUNT(*) FROM pharmacy_locations WHERE "tenantId" = :t'
              ' AND "warehouseId" = :w AND "isActive" = true AND "deletedAt" IS NULL)'
              ' + (SELECT COUNT(*) FROM pharmacy_pos_settings WHERE "tenantId" = :t'
              ' AND "defaultWarehouseId" = :w AND "deletedAt" IS NULL)', t=tenant, w=warehouse_id)


def pharmacy_branch(conn, pharmacy_id, tenant):
    return scalar(conn, 'SELECT "branchId" FROM pharmacy_locations WHERE id = :id'
                        ' AND "tenantId" = :t', id=pharmacy_id, t=tenant)


def posted_rows(conn, tenant, user_id):
    return fetch_all(
        conn, 'SELECT "pharmacyId" FROM pharmacy_user_locations WHERE "tenantId" = :t'
              ' AND "userId" = :u AND "deletedAt" IS NULL', t=tenant, u=user_id)


def branch_modes(conn, tenant):
    return fetch_all(
        conn, 'SELECT b.id, COALESCE(NULLIF(CAST(b."pharmacyMode" AS text), \'\'),'
              ' CAST(t."pharmacyMode" AS text)) AS mode FROM branches b'
              ' JOIN tenants t ON t.id = b."tenantId" AND t."deletedAt" IS NULL'
              ' WHERE b."tenantId" = :t AND b."deletedAt" IS NULL', t=tenant)


def count_where(conn, table, where, **params):
    return scalar(conn, f'SELECT COUNT(*) FROM {table} WHERE "tenantId" = :t'
                        f' AND "deletedAt" IS NULL AND {where}', **params)
