"""All SQL for the pharmacy storage stock. Receives an open connection."""

from app.core.pharmacy_common import fetch_all, fetch_one, find
from app.modules.pharmacy_storage_stock.entity.pharmacy_storage_stock_entity import HAS_PLACEMENTS, MEDICINE_COLUMNS, NODES


def pos_settings(conn, tenant: str):
    return fetch_one(conn, 'SELECT "enableMultiplePharmacies" FROM pharmacy_pos_settings'
                           ' WHERE "tenantId" = :t AND "deletedAt" IS NULL', t=tenant)


def first_node(conn, tenant: str):
    return fetch_one(conn, f'SELECT "branchId" FROM {NODES} WHERE "tenantId" = :t AND'
                           ' "deletedAt" IS NULL ORDER BY "createdAt" LIMIT 1', t=tenant)


def shelf_balances(conn, tenant: str, shelf_branch) -> list:
    return fetch_all(
        conn, f'SELECT b."medicineId", b.id AS "batchId", b."stockQty",'
              f' NULL AS "pharmacyId", NULL AS "departmentStoreId", CAST(:sb AS text) AS'
              f' "warehouseBranchId", b."purchasePrice", {MEDICINE_COLUMNS}, {HAS_PLACEMENTS}'
              ' FROM pharmacy_medicine_batches b JOIN pharmacy_medicines m ON'
              ' m.id = b."medicineId" AND m."deletedAt" IS NULL WHERE b."tenantId" = :t'
              ' AND b."stockQty" > 0 AND b."deletedAt" IS NULL', t=tenant, sb=shelf_branch)


def stock_balances(conn, tenant: str, branch) -> list:
    if branch:
        scope = (' AND (s."pharmacyId" IN (SELECT pl.id FROM pharmacy_locations pl WHERE'
                 ' pl."tenantId" = :t AND pl."branchId" = :b AND pl."deletedAt" IS NULL)'
                 ' OR (s."pharmacyId" IS NULL AND s."departmentStoreId" IS NULL'
                 ' AND s."warehouseBranchId" = :b))')
    else:
        scope = (' AND (s."pharmacyId" IS NOT NULL OR (s."departmentStoreId" IS NULL'
                 ' AND s."warehouseBranchId" IS NOT NULL))')
    return fetch_all(
        conn, f'SELECT s."medicineId", s."batchId", s."stockQty", s."pharmacyId",'
              f' s."departmentStoreId", s."warehouseBranchId", b."purchasePrice",'
              f' {MEDICINE_COLUMNS}, {HAS_PLACEMENTS} FROM pharmacy_stock_balances s'
              ' JOIN pharmacy_medicine_batches b ON b.id = s."batchId" AND b."deletedAt" IS NULL'
              ' JOIN pharmacy_medicines m ON m.id = s."medicineId" AND m."deletedAt" IS NULL'
              f' WHERE s."tenantId" = :t AND s."stockQty" > 0 AND s."deletedAt" IS NULL{scope}',
        t=tenant, **({"b": branch} if branch else {}))


def medicines_by_id(conn, tenant: str, ids: list) -> list:
    return fetch_all(conn, f'SELECT {MEDICINE_COLUMNS} FROM pharmacy_medicines m WHERE'
                           ' m."tenantId" = :t AND m."deletedAt" IS NULL AND m.id = ANY(CAST(:ids'
                           ' AS uuid[]))', t=tenant, ids=ids) if ids else []


def find_node(conn, tenant: str, node_id):
    return find(conn, NODES, tenant, node_id)


def nodes(conn, tenant: str, where: str, extra: dict) -> list:
    return fetch_all(conn, f'SELECT * FROM {NODES} WHERE "tenantId" = :t AND'
                           f' "deletedAt" IS NULL{where}', t=tenant, **extra)


def counters(conn, tenant: str, where: str, extra: dict) -> list:
    return fetch_all(
        conn, f'SELECT id, "branchId" FROM pharmacy_locations WHERE "tenantId" = :t{where}',
        t=tenant, **extra)


def placements(conn, tenant: str, where: str, extra: dict) -> list:
    return fetch_all(
        conn, f'SELECT "medicineId", "branchId", "storageLocationId", "isPrimary" FROM'
              f' pharmacy_medicine_placements WHERE "tenantId" = :t{where}', t=tenant, **extra)


def medicines_in_locations(conn, tenant: str, location_ids: list) -> list:
    return fetch_all(conn, f'SELECT {MEDICINE_COLUMNS} FROM pharmacy_medicines m WHERE'
                           ' m."tenantId" = :t AND m."deletedAt" IS NULL AND'
                           ' m."storageLocationId" = ANY(CAST(:ids AS uuid[]))',
                     t=tenant, ids=location_ids)
