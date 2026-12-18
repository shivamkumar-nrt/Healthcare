"""All SQL for pharmacy tax. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one
from app.modules.pharmacy_core_tax.entity.pharmacy_core_tax_entity import PROFILES, RATES


def active_medicines(conn, tenant_id: str):
    return fetch_all(
        conn, 'SELECT id, name, code, category, "hsnCode", "gstPercent" FROM pharmacy_medicines'
              ' WHERE "tenantId" = :t AND "isActive" AND "deletedAt" IS NULL', t=tenant_id)


def stock_by_batch(conn, tenant_id: str, pharmacy, warehouse, branch):
    """Balances per batch at the named counter, godown or branch."""
    where, params = ['b."tenantId" = :t', 'b."deletedAt" IS NULL'], {"t": tenant_id}
    if pharmacy:
        where.append('b."pharmacyId" = :p')
        params["p"] = pharmacy
    if warehouse:
        where.append('b."warehouseId" = :w')
        params["w"] = warehouse
    if branch:
        counters = ('SELECT id FROM pharmacy_locations WHERE "tenantId" = :t AND "branchId" = :br')
        stores = ('SELECT id FROM pharmacy_department_stores WHERE "tenantId" = :t'
                  ' AND "branchId" = :br')
        godowns = ('SELECT id FROM pharmacy_warehouses WHERE "tenantId" = :t'
                   ' AND "branchId" = :br')
        where.append(
            f'(b."pharmacyId" IN ({counters}) OR (b."pharmacyId" IS NULL'
            f' AND b."departmentStoreId" IN ({stores})) OR (b."pharmacyId" IS NULL'
            ' AND b."departmentStoreId" IS NULL AND (b."warehouseBranchId" = :br'
            f' OR b."warehouseId" IN ({godowns}))))')
        params["br"] = branch
    return fetch_all(
        conn, 'SELECT b."batchId", SUM(b."stockQty") AS qty FROM pharmacy_stock_balances b'
              f' WHERE {" AND ".join(where)} GROUP BY b."batchId"', **params)


def valuation_batches(conn, tenant_id: str):
    return fetch_all(
        conn, 'SELECT b.id, b."batchNo", b."stockQty", b."purchasePrice", b."receivedAt",'
              ' m.id AS "medicineId", m.name, m.code, m.category, m."salesUnitLabel",'
              ' m."purchaseUnitLabel", m."unitsPerPurchaseUnit", m."purchasePrice" AS "current"'
              ' FROM pharmacy_medicine_batches b JOIN pharmacy_medicines m'
              ' ON m.id = b."medicineId" WHERE b."tenantId" = :t AND b."deletedAt" IS NULL'
              ' AND m."deletedAt" IS NULL AND b.status::text <> \'WrittenOff\'', t=tenant_id)


def tax_rates(conn, where: list[str], params: dict):
    return fetch_all(conn, f'SELECT * FROM {RATES} WHERE {" AND ".join(where)}'
                           ' ORDER BY "hsnCode", "effectiveFrom" DESC', **params)


def rate_exists(conn, tenant_id: str, code: str, effective):
    return fetch_one(conn, f'SELECT id FROM {RATES} WHERE "tenantId" = :t AND "hsnCode" = :h'
                           ' AND "effectiveFrom" = :e AND "deletedAt" IS NULL',
                     t=tenant_id, h=code, e=effective)


def find_profile(conn, tenant_id: str, where: str, **params):
    return fetch_one(conn, f'SELECT * FROM {PROFILES} WHERE "tenantId" = :t AND "isActive"'
                           f' AND "deletedAt" IS NULL AND {where} LIMIT 1', t=tenant_id, **params)


def profile_in_state(conn, tenant_id: str, state: str):
    return fetch_one(
        conn, f'SELECT p.* FROM {PROFILES} p LEFT JOIN branches o ON o.id = p."branchId"'
              ' AND o."deletedAt" IS NULL WHERE p."tenantId" = :t AND p."isActive"'
              ' AND p."deletedAt" IS NULL AND LOWER(TRIM(COALESCE(o.state, p.state, \'\'))) = :s'
              ' ORDER BY p."createdAt" LIMIT 1', t=tenant_id, s=state)


def profiles(conn, tenant_id: str):
    return fetch_all(conn, f'SELECT * FROM {PROFILES} WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL ORDER BY "branchId"', t=tenant_id)


def branches(conn, tenant_id: str):
    return fetch_all(
        conn, 'SELECT * FROM branches WHERE "tenantId" = :t AND "deletedAt" IS NULL', t=tenant_id)


def profile_for_update(conn, tenant_id: str, branch_id):
    return fetch_one(
        conn, f'SELECT * FROM {PROFILES} WHERE "tenantId" = :t AND "deletedAt" IS NULL AND '
              + ('"branchId" = :b' if branch_id else '"branchId" IS NULL') + " LIMIT 1 FOR UPDATE",
        t=tenant_id, **({"b": branch_id} if branch_id else {}))
