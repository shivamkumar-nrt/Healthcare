"""All SQL for internal supply. Receives an open connection; owns no transactions."""

from app.core.pharmacy_supply_stock import insert, row, rows, update  # noqa: F401  (re-exported)
from app.modules.pharmacy_stock_supply.entity.pharmacy_stock_supply_entity import (
    ITEM_TABLES, MOVES, NOTE_JOINS, RECORD_TABLES,
)


# --- Loading ------------------------------------------------------------------------------------

def find_by_ids(conn, table: str, ids: list) -> list[dict]:
    """A joined relation: soft-deleted rows do not join."""
    return rows(
        conn, f'SELECT * FROM {table} WHERE id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
        ids=ids)


def find_items(conn, kind: str, parent_ids: list) -> list[dict]:
    table, column = ITEM_TABLES[kind]
    return rows(conn, f'SELECT * FROM {table} WHERE "{column}" = ANY(CAST(:ids AS uuid[]))'
                      ' AND "deletedAt" IS NULL', ids=parent_ids)


def find_record(conn, tenant: str, kind: str, record_id, lock: bool = False) -> dict | None:
    table = RECORD_TABLES[kind]
    return row(conn, f'SELECT * FROM {table} WHERE id = :i AND "tenantId" = :t'
                     f' AND "deletedAt" IS NULL{" FOR UPDATE" if lock else ""}',
               i=record_id, t=tenant)


def find_stored(conn, table: str, record_id) -> dict:
    return row(conn, f"SELECT * FROM {table} WHERE id = :i", i=record_id)


def find_pharmacy(conn, tenant: str, place) -> dict | None:
    return row(conn, 'SELECT * FROM pharmacy_locations WHERE id = :i AND "tenantId" = :t'
                     ' AND "deletedAt" IS NULL', i=place, t=tenant)


def find_warehouse(conn, tenant: str, place) -> dict | None:
    return row(conn, 'SELECT * FROM pharmacy_warehouses WHERE id = :i AND "tenantId" = :t'
                     ' AND "deletedAt" IS NULL', i=place, t=tenant)


def find_active_medicines(conn, tenant: str, ids: list) -> list[dict]:
    return rows(conn, 'SELECT id FROM pharmacy_medicines WHERE "tenantId" = :t'
                      ' AND id = ANY(CAST(:ids AS uuid[])) AND "isActive" = true'
                      ' AND "deletedAt" IS NULL', t=tenant, ids=ids)


# --- Staff and audiences ------------------------------------------------------------------------

def posted_warehouses(conn, tenant: str, user_id) -> list[dict]:
    return rows(
        conn, 'SELECT "warehouseId" FROM pharmacy_warehouse_users WHERE "tenantId" = :t'
              ' AND "userId" = :u AND "deletedAt" IS NULL', t=tenant, u=user_id)


def warehouse_staff(conn, tenant: str, warehouse_id) -> list[dict]:
    return rows(
        conn, 'SELECT "userId" FROM pharmacy_warehouse_users WHERE "tenantId" = :t'
              ' AND "warehouseId" = :w AND "deletedAt" IS NULL', t=tenant, w=warehouse_id)


def warehouse_staff_ordered(conn, tenant: str, warehouse_id) -> list[dict]:
    return rows(
        conn, 'SELECT "userId" FROM pharmacy_warehouse_users WHERE "tenantId" = :t'
              ' AND "warehouseId" = :w AND "deletedAt" IS NULL ORDER BY "createdAt" ASC',
        t=tenant, w=warehouse_id)


def all_warehouse_staff(conn, tenant: str) -> list[dict]:
    return rows(conn, 'SELECT "warehouseId", "userId" FROM pharmacy_warehouse_users'
                      ' WHERE "tenantId" = :t AND "deletedAt" IS NULL', t=tenant)


def place_branch(conn, tenant: str, table: str, place, deleted: str) -> dict | None:
    return row(conn, f'SELECT "branchId" FROM {table} WHERE id = :i AND "tenantId" = :t{deleted}',
               i=place, t=tenant)


def user_emails(conn, tenant: str, ids: list) -> list[dict]:
    return rows(conn, 'SELECT id, email FROM users WHERE id = ANY(CAST(:ids AS uuid[]))'
                      ' AND "tenantId" = :t AND "deletedAt" IS NULL', ids=ids, t=tenant)


def user_names(conn, ids: list) -> list[dict]:
    return rows(conn, 'SELECT "userId", "firstName", "lastName" FROM user_profiles WHERE "userId" ='
                      ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL', ids=ids)


def users_in_clinic(conn, tenant: str, ids: list) -> list[dict]:
    return rows(conn, 'SELECT id FROM users WHERE id = ANY(CAST(:ids AS uuid[]))'
                      ' AND "tenantId" = :t AND "deletedAt" IS NULL', ids=ids, t=tenant)


def clear_warehouse_staff(conn, tenant: str, warehouse_id) -> list[dict]:
    return rows(
        conn, 'DELETE FROM pharmacy_warehouse_users WHERE "tenantId" = :t'
              ' AND "warehouseId" = :w RETURNING "userId", "deletedAt"', t=tenant, w=warehouse_id)


# --- Requisitions -------------------------------------------------------------------------------

def list_requisitions(conn, tenant: str, query: dict, visibility: dict, limit: int) -> list[dict]:
    where = ['r."tenantId" = :tenant', 'r."deletedAt" IS NULL']
    params: dict = {"tenant": tenant, "limit": limit}
    for key in ("status", "pharmacyId", "sourceWarehouseId", "sourcePharmacyId"):
        if query.get(key):
            where.append(f'r."{key}" = :{key}')
            params[key] = query[key]
    if query.get("branchId"):
        where.append('(p."branchId" = :active OR sp."branchId" = :active OR sw."branchId" ='
                     ' :active OR r."sourceWarehouseId" = ANY(CAST(:posted AS uuid[])))')
        params |= {"active": query["branchId"], "posted": visibility["posted"]}
    if not visibility["all"]:
        where.append('(p."branchId" = ANY(CAST(:branches AS uuid[])) OR sp."branchId" ='
                     ' ANY(CAST(:branches AS uuid[])) OR sw."branchId" ='
                     ' ANY(CAST(:branches AS uuid[])) OR r."sourceWarehouseId" ='
                     ' ANY(CAST(:posted AS uuid[])))')
        params |= {"branches": visibility["branches"], "posted": visibility["posted"]}
    return rows(
        conn, 'SELECT r.* FROM pharmacy_requisitions r'
              ' LEFT JOIN pharmacy_locations p ON p.id = r."pharmacyId" AND p."deletedAt" IS NULL'
              ' LEFT JOIN pharmacy_locations sp ON sp.id = r."sourcePharmacyId"'
              ' AND sp."deletedAt" IS NULL'
              ' LEFT JOIN pharmacy_warehouses sw ON sw.id = r."sourceWarehouseId"'
              ' AND sw."deletedAt" IS NULL WHERE ' + " AND ".join(where)
              + ' ORDER BY r."createdAt" DESC LIMIT :limit', **params)


def delete_requisition_items(conn, tenant: str, requisition_id) -> None:
    rows(conn, 'DELETE FROM pharmacy_requisition_items WHERE "tenantId" = :t'
               ' AND "requisitionId" = :r RETURNING id', t=tenant, r=requisition_id)


def in_transit_against(conn, tenant: str, requisition_id) -> dict | None:
    return row(conn, 'SELECT 1 FROM pharmacy_dispatch_notes WHERE "tenantId" = :t'
                     ' AND "requisitionId" = :r AND status = \'In Transit\''
                     ' AND "deletedAt" IS NULL LIMIT 1', t=tenant, r=requisition_id)


def stock_balances(conn, tenant: str, kind: str, place) -> list[dict]:
    column = "warehouseId" if kind == "warehouse" else "pharmacyId"
    return rows(conn, f'SELECT * FROM pharmacy_stock_balances WHERE "tenantId" = :t'
                      f' AND "locationType" = :k AND "{column}" = :p AND "deletedAt" IS NULL',
                t=tenant, k=kind, p=place)


def active_medicines(conn, tenant: str, ids: list) -> list[dict]:
    return rows(conn, 'SELECT * FROM pharmacy_medicines WHERE "tenantId" = :t'
                      ' AND id = ANY(CAST(:ids AS uuid[])) AND "isActive" = true'
                      ' AND "deletedAt" IS NULL', t=tenant, ids=ids)


def in_transit_quantities(conn, tenant: str, kind: str, place) -> list[dict]:
    destination = "destinationWarehouseId" if kind == "warehouse" else "destinationPharmacyId"
    return rows(
        conn, 'SELECT i."medicineId", SUM(i.quantity) AS qty FROM pharmacy_dispatch_note_items i'
              ' JOIN pharmacy_dispatch_notes n ON n.id = i."dispatchNoteId" AND n."deletedAt" IS'
              ' NULL WHERE i."tenantId" = :t AND i."deletedAt" IS NULL AND n.status = \'In Transit\''
              f' AND n."{destination}" = :p GROUP BY i."medicineId"', t=tenant, p=place)


def open_requisition_lines(conn, tenant: str, place) -> list[dict]:
    return rows(
        conn, 'SELECT i.* FROM pharmacy_requisition_items i JOIN pharmacy_requisitions r'
              ' ON r.id = i."requisitionId" WHERE r."tenantId" = :t AND r."pharmacyId" = :p'
              " AND r.status IN ('Draft', 'Submitted', 'Approved', 'Partially Dispatched')"
              ' AND r."deletedAt" IS NULL AND i."deletedAt" IS NULL', t=tenant, p=place)


# --- Dispatch notes -----------------------------------------------------------------------------

def _branch_clause(name: str) -> str:
    return " OR ".join(f'{alias}."branchId" = ANY(CAST(:{name} AS uuid[]))'
                       for alias in ("sp", "dp", "sw", "dw"))


def list_dispatch_notes(conn, tenant: str, query: dict, visibility: dict,
                        limit: int) -> list[dict]:
    where = ['n."tenantId" = :tenant', 'n."deletedAt" IS NULL']
    params: dict = {"tenant": tenant, "limit": limit}
    for key in ("status", "requisitionId"):
        if query.get(key):
            where.append(f'n."{key}" = :{key}')
            params[key] = query[key]
    for key, columns in (("warehouseId", ("sourceWarehouseId", "destinationWarehouseId")),
                         ("pharmacyId", ("sourcePharmacyId", "destinationPharmacyId"))):
        if query.get(key):
            where.append(f'(n."{columns[0]}" = :{key} OR n."{columns[1]}" = :{key})')
            params[key] = query[key]
    posted = ('n."sourceWarehouseId" = ANY(CAST(:posted AS uuid[])) OR'
              ' n."destinationWarehouseId" = ANY(CAST(:posted AS uuid[]))')
    if query.get("branchId"):
        where.append(f"({_branch_clause('active')} OR {posted})")
        params |= {"active": [query["branchId"]], "posted": visibility["posted"]}
    if not visibility["all"]:
        where.append(f"({_branch_clause('branches')} OR {posted})")
        params |= {"branches": visibility["branches"], "posted": visibility["posted"]}
    return rows(conn, "SELECT n.* FROM pharmacy_dispatch_notes n" + NOTE_JOINS + " WHERE "
                + " AND ".join(where) + ' ORDER BY n."createdAt" DESC LIMIT :limit', **params)


def challan_profile(conn, tenant: str) -> dict | None:
    return row(conn, 'SELECT * FROM pharmacy_gst_profiles WHERE "tenantId" = :t'
                     ' AND "branchId" IS NULL AND "isActive" = true AND "deletedAt" IS NULL'
                     " LIMIT 1", t=tenant)


# --- Batch history ------------------------------------------------------------------------------

def find_batch(conn, tenant: str, batch_id) -> dict | None:
    return row(conn, 'SELECT * FROM pharmacy_medicine_batches WHERE id = :i'
                     ' AND "tenantId" = :t AND "deletedAt" IS NULL', i=batch_id, t=tenant)


def move_totals(conn, base: dict) -> list[dict]:
    return rows(conn, "SELECT m.kind, COALESCE(SUM(m.delta), 0) AS total, COUNT(*) AS n"
                      f" FROM ({MOVES}) m GROUP BY m.kind", **base)


def first_move(conn, base: dict) -> dict | None:
    return row(conn, 'SELECT m."previousStock", MIN(m."transactionDate") OVER () AS "firstAt",'
                     f' MAX(m."transactionDate") OVER () AS "lastAt" FROM ({MOVES}) m'
                     ' ORDER BY m."transactionDate" ASC, m.code ASC LIMIT 1', **base)


def held_balance(conn, base: dict) -> dict | None:
    return row(conn, 'SELECT "stockQty" FROM pharmacy_stock_balances WHERE "tenantId" = :tenant'
                     ' AND "locationType" = \'warehouse\' AND "warehouseId" = :warehouse'
                     ' AND "batchId" = :batch AND "deletedAt" IS NULL LIMIT 1', **base)


def move_page(conn, base: dict, query: dict, order: str, limit: int, page: int):
    """(count, rows) of the filtered movements."""
    params, where = dict(base), []
    if query.get("kind"):
        where.append("m.kind = :kind")
        params["kind"] = query["kind"]
    if query.get("dateFrom"):
        where.append('m."transactionDate" >= CAST(:from AS date)')
        params["from"] = query["dateFrom"]
    if query.get("dateTo"):
        where.append("m.\"transactionDate\" < (CAST(:to AS date) + INTERVAL '1 day')")
        params["to"] = query["dateTo"]
    filtered = f"SELECT * FROM ({MOVES}) m" + (f" WHERE {' AND '.join(where)}" if where else "")
    count = int(row(conn, f"SELECT COUNT(*) AS n FROM ({filtered}) f", **params)["n"])
    found = rows(conn, f'{filtered} ORDER BY m."transactionDate" {order}, m.code {order}'
                       " LIMIT :limit OFFSET :offset", **params, limit=limit,
                 offset=(page - 1) * limit)
    return count, found


# --- Sources and dashboard ----------------------------------------------------------------------

def list_godowns(conn, tenant: str) -> list[dict]:
    return rows(conn, 'SELECT id, name, "branchId" FROM pharmacy_warehouses WHERE'
                      ' "tenantId" = :t AND "isActive" = true AND "deletedAt" IS NULL'
                      ' ORDER BY "isDefault" DESC, name ASC', t=tenant)


def list_hubs(conn, tenant: str) -> list[dict]:
    return rows(conn, 'SELECT id, name, "branchId" FROM pharmacy_locations WHERE'
                      ' "tenantId" = :t AND "isActive" = true AND "stockMode" = \'hub\''
                      ' AND "deletedAt" IS NULL ORDER BY name ASC', t=tenant)


def dashboard_balances(conn, tenant: str, column: str, place, kind: str) -> list[dict]:
    return rows(
        conn, 'SELECT b."stockQty" AS qty, b."medicineId", b."batchId", x."batchNo",'
              ' x."expiryDate", x."purchasePrice", m.name, m."salesUnitLabel",'
              ' m."purchaseUnitLabel", m."unitsPerPurchaseUnit" FROM pharmacy_stock_balances b'
              ' JOIN pharmacy_medicine_batches x ON x.id = b."batchId" AND x."deletedAt" IS NULL'
              ' JOIN pharmacy_medicines m ON m.id = b."medicineId" AND m."deletedAt" IS NULL'
              f' WHERE b."tenantId" = :t AND b."{column}" = :p AND b."locationType" = :k'
              ' AND b."stockQty" > 0 AND b."deletedAt" IS NULL', t=tenant, p=place, k=kind)


def open_requisitions(conn, tenant: str, source_column: str, place) -> list[dict]:
    return rows(
        conn, f'SELECT * FROM pharmacy_requisitions WHERE "tenantId" = :t'
              f' AND "{source_column}" = :p AND status IN'
              " ('Submitted', 'Approved', 'Partially Dispatched')"
              ' AND "deletedAt" IS NULL ORDER BY "createdAt" ASC LIMIT 50', t=tenant, p=place)


def notes_in_transit(conn, tenant: str, ends: tuple, place) -> list[dict]:
    return rows(
        conn, 'SELECT * FROM pharmacy_dispatch_notes WHERE "tenantId" = :t AND status ='
              f' \'In Transit\' AND ("{ends[0]}" = :p OR "{ends[1]}" = :p) AND "deletedAt" IS'
              ' NULL ORDER BY "dispatchedAt" ASC LIMIT 50', t=tenant, p=place)


def fed_pharmacies(conn, tenant: str, parent_column: str, place) -> list[dict]:
    return rows(conn, 'SELECT id, name FROM pharmacy_locations WHERE "tenantId" = :t'
                      ' AND "isActive" = true AND "stockMode" = \'fed\''
                      f' AND "{parent_column}" = :p AND "deletedAt" IS NULL'
                      " ORDER BY name ASC", t=tenant, p=place)
