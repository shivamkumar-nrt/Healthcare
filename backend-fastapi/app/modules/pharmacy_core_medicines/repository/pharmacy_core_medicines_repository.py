"""All SQL for medicines. Receives an open connection; owns no transactions."""

import math

from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all, fetch_one, find, insert, update
from app.common.pipes.pagination import paginate
from app.modules.pharmacy_core_medicines.entity.pharmacy_core_medicines_entity import CONFIG, WITH_SUPPLIER


def find_with_supplier(conn: Connection, tenant_id: str, medicine_id):
    select, source = WITH_SUPPLIER
    return fetch_one(conn, f'SELECT {select} FROM {source} WHERE medicine.id = :id'
                           ' AND medicine."tenantId" = :t AND medicine."deletedAt" IS NULL',
                     id=medicine_id, t=tenant_id)


def stock_filters(raw: dict, where: list, params: dict) -> None:
    """parseStockExtraFilters and applyStockExtraFilters."""
    def number(key):
        value = raw.get(key)
        if value in (None, "") or isinstance(value, list):
            return None
        try:
            parsed = float(value.strip() or 0)
        except ValueError:
            return None
        return parsed if math.isfinite(parsed) else None

    gst = number("gstPercent")
    if gst is not None and 0 <= gst <= 100:
        where.append('medicine."gstPercent" = :x_gst')
        params["x_gst"] = gst
    unit = raw.get("unit")
    if isinstance(unit, str) and unit.strip():
        where.append('(LOWER(medicine."salesUnitLabel") = :x_unit'
                     ' OR LOWER(medicine."purchaseUnitLabel") = :x_unit)')
        params["x_unit"] = unit.strip()[:60].lower()
    for key, sign in (("conversionMin", ">="), ("conversionMax", "<=")):
        value = number(key)
        if value is not None and value >= 0:
            where.append(f'medicine."unitsPerPurchaseUnit" {sign} :x_{key}')
            params[f"x_{key}"] = value
    if raw.get("negativeStock") == "true":
        where.append('medicine."stockQty" < 0')
    days = number("dumpDays")
    if days is not None and days.is_integer() and 1 <= days <= 3650:
        where.append(
            'medicine."stockQty" > 0 AND NOT EXISTS (SELECT 1 FROM pharmacy_stock_transactions x'
            ' WHERE x."medicineId" = medicine.id AND x.type IN (\'Stock Out\', \'Dispensed\')'
            ' AND x."deletedAt" IS NULL'
            ' AND x."transactionDate" >= localtimestamp - make_interval(days => :x_days))')
        params["x_days"] = int(days)


def search_rank(term: str, params: dict) -> tuple:
    """ORDER BY ranking for a typed search term (adds its bind parameters)."""
    # LIKE treats % and _ as wildcards; a typed one is meant literally.
    like = "".join(f"\\{c}" if c in "\\%_" else c for c in term)
    params |= {"rank_prefix": f"{like}%", "rank_word": f"% {like}%", "rank_exact": term}
    return (
        'CASE WHEN LOWER(medicine."name") LIKE :rank_prefix THEN 0'
        ' WHEN LOWER(medicine."code") = :rank_exact'
        " OR LOWER(COALESCE(medicine.\"barcode\", '')) = :rank_exact THEN 1"
        ' WHEN LOWER(medicine."name") LIKE :rank_word THEN 2'
        " WHEN LOWER(COALESCE(medicine.\"genericName\", '')) LIKE :rank_prefix"
        " OR LOWER(COALESCE(medicine.\"composition\", '')) LIKE :rank_prefix THEN 3"
        " ELSE 4 END",)


def paginate_medicines(conn: Connection, query: dict, where: list, params: dict, order_first: tuple):
    select, source = WITH_SUPPLIER
    return paginate(conn, query, CONFIG, select=select, source=source, where=where,
                    params=params, order_first=order_first)


def active_medicines(conn: Connection, tenant_id: str) -> list:
    return fetch_all(conn, 'SELECT * FROM pharmacy_medicines WHERE "tenantId" = :t AND "isActive"'
                           ' AND "deletedAt" IS NULL ORDER BY name', t=tenant_id)


def active_medicines_unordered(conn: Connection, tenant_id: str) -> list:
    return fetch_all(conn, 'SELECT * FROM pharmacy_medicines WHERE "tenantId" = :t'
                           ' AND "isActive" AND "deletedAt" IS NULL', t=tenant_id)


def has_location(conn: Connection, tenant_id: str, table: str):
    return fetch_one(conn, f'SELECT 1 AS x FROM {table} WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL LIMIT 1', t=tenant_id)


def branch_balances(conn: Connection, tenant_id: str, branch_id: str) -> list:
    return fetch_all(conn, """
        SELECT balance."medicineId", balance."locationType", batch."expiryDate",
               SUM(balance."stockQty") AS qty
          FROM pharmacy_stock_balances balance
          JOIN pharmacy_medicine_batches batch
            ON batch.id = balance."batchId" AND batch."deletedAt" IS NULL
         WHERE balance."tenantId" = :t AND balance."deletedAt" IS NULL AND (
              (balance."locationType" = 'pharmacy' AND balance."pharmacyId" IN (
                 SELECT id FROM pharmacy_locations WHERE "tenantId" = :t AND "branchId" = :b))
           OR (balance."locationType" = 'warehouse' AND balance."pharmacyId" IS NULL
               AND balance."warehouseId" IN (
                 SELECT id FROM pharmacy_warehouses WHERE "tenantId" = :t AND "branchId" = :b))
           OR (balance."locationType" = 'department' AND balance."departmentStoreId" IN (
                 SELECT id FROM pharmacy_department_stores
                  WHERE "tenantId" = :t AND "branchId" = :b)))
         GROUP BY balance."medicineId", balance."locationType", batch.id, batch."expiryDate"
    """, t=tenant_id, b=branch_id)


def facet_rows(conn: Connection, tenant_id: str) -> list:
    return fetch_all(conn, 'SELECT category, manufacturer, composition, COUNT(*) AS count'
                           ' FROM pharmacy_medicines WHERE "tenantId" = :t AND "deletedAt" IS NULL'
                           ' AND "isActive" GROUP BY category, manufacturer, composition',
                     t=tenant_id)


def company_rows(conn: Connection, tenant_id: str) -> list:
    return fetch_all(conn, """
        SELECT manufacturer, COUNT(*) AS items, SUM("stockQty") AS qty,
               SUM("stockQty" * "purchasePrice") AS value,
               SUM("stockQty" * "sellingPrice") AS retail,
               SUM(CASE WHEN "stockQty" <= 0 THEN 1 ELSE 0 END) AS out,
               SUM(CASE WHEN "stockQty" > 0 AND "stockQty" <= "minStockLevel" THEN 1 ELSE 0 END) AS low
          FROM pharmacy_medicines
         WHERE "tenantId" = :t AND "deletedAt" IS NULL AND "isActive"
         GROUP BY manufacturer""", t=tenant_id)


def find_master_by_name(conn: Connection, tenant_id: str, kind: str, key: str):
    return fetch_one(
        conn, 'SELECT * FROM pharmacy_master_records WHERE "tenantId" = :t AND kind = :k'
              ' AND "deletedAt" IS NULL AND LOWER(BTRIM(name)) = :key'
              ' ORDER BY "mergedIntoId" ASC NULLS FIRST LIMIT 1',
        t=tenant_id, k=kind, key=key)


def find_master(conn: Connection, tenant_id: str, master_id):
    return find(conn, "pharmacy_master_records", tenant_id, master_id)


def insert_master(conn: Connection, values: dict):
    return insert(conn, "pharmacy_master_records", values)


def active_supplier(conn: Connection, tenant_id: str, supplier_id: str):
    return fetch_one(
        conn, 'SELECT 1 AS x FROM pharmacy_suppliers WHERE id = :id AND "tenantId" = :t'
              ' AND "isActive" AND "deletedAt" IS NULL', id=supplier_id, t=tenant_id)


_LIVE = 'SELECT id FROM pharmacy_medicines WHERE "tenantId" = :t AND "deletedAt" IS NULL AND '


def find_by_identity(conn: Connection, tenant_id: str, name, strength, pack_size):
    return fetch_one(conn, _LIVE + 'name = :n AND strength = :s AND "packSize" = :p LIMIT 1',
                     t=tenant_id, n=name, s=strength, p=pack_size)


def find_by_barcode(conn: Connection, tenant_id: str, barcode):
    return fetch_one(conn, _LIVE + "barcode = :b LIMIT 1", t=tenant_id, b=barcode)


def insert_medicine(conn: Connection, values: dict):
    return insert(conn, "pharmacy_medicines", values)


def update_medicine(conn: Connection, medicine, values: dict) -> None:
    update(conn, "pharmacy_medicines", medicine, values)


def on_hand_quantity(conn: Connection, tenant_id: str, medicine_id):
    return fetch_one(
        conn, 'SELECT COALESCE(SUM("stockQty"), 0) AS qty FROM pharmacy_stock_balances'
              ' WHERE "tenantId" = :t AND "medicineId" = :m AND "deletedAt" IS NULL',
        t=tenant_id, m=medicine_id)["qty"]
