"""All SQL for the pharmacy catalogue masters. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core import pharmacy_common as common
from app.core.pharmacy_common import fetch_all, fetch_one
from app.modules.pharmacy_core_masters.entity.pharmacy_core_masters_entity import ITEM_COLUMNS, TABLE


def usage_counts(conn: Connection, tenant_id: str, kind: str, ids: list[str]) -> dict:
    counts: dict = {}
    if not ids:
        return counts
    columns = ITEM_COLUMNS[kind]
    if not columns:  # a division is used by the brands beneath it
        queries = ['SELECT "parentId" AS id, count(*) AS total FROM pharmacy_master_records'
                   ' WHERE "tenantId" = :t AND "deletedAt" IS NULL AND "mergedIntoId" IS NULL'
                   ' AND "parentId" = ANY(CAST(:ids AS uuid[])) GROUP BY 1']
    else:
        queries = [f'SELECT "{c}" AS id, count(*) AS total FROM pharmacy_medicines'
                   ' WHERE "tenantId" = :t AND "deletedAt" IS NULL'
                   f' AND "{c}" = ANY(CAST(:ids AS uuid[])) GROUP BY 1' for c in columns]
    for query in queries:
        for row in fetch_all(conn, query, t=tenant_id, ids=ids):
            counts[str(row["id"])] = counts.get(str(row["id"]), 0) + row["total"]
    return counts


def has_units(conn: Connection, tenant_id: str):
    return fetch_one(conn, f'SELECT 1 AS x FROM {TABLE} WHERE "tenantId" = :t AND kind = \'unit\''
                           ' AND "deletedAt" IS NULL LIMIT 1', t=tenant_id)


def insert_unit(conn: Connection, params: dict) -> None:
    conn.execute(text(
        f'INSERT INTO {TABLE} ("tenantId", kind, name, code, "unitMeasure", "sortOrder",'
        ' "isSystem") VALUES (:t, \'unit\', :n, :c, :m, :o, true) ON CONFLICT DO NOTHING'),
        params)


def list_page(conn: Connection, tenant_id: str, kind: str, *, include_retired, parent_id, search,
              limit: int, offset: int) -> tuple[int, list]:
    where = 'record."tenantId" = :t AND record.kind = :kind AND record."deletedAt" IS NULL'
    params = {"t": tenant_id, "kind": kind}
    if not include_retired:
        where += ' AND record."isActive" = true AND record."mergedIntoId" IS NULL'
    if parent_id:
        where += ' AND record."parentId" = :parent'
        params["parent"] = parent_id
    if search:
        where += (" AND (LOWER(record.name) LIKE :search"
                  " OR LOWER(COALESCE(record.code, '')) LIKE :search)")
        params["search"] = f"%{search}%"
    joins, names = "", ""
    for alias, column in (("parent", "parentId"), ("manufacturer", "manufacturerId"),
                          ("baseUnit", "baseUnitId"), ("mergedInto", "mergedIntoId")):
        joins += (f' LEFT JOIN {TABLE} "{alias}" ON "{alias}".id = record."{column}"'
                  f' AND "{alias}"."deletedAt" IS NULL')
        names += f', "{alias}".name AS "{alias}Name"'
    total = fetch_one(conn, f"SELECT count(*) AS n FROM {TABLE} record WHERE {where}", **params)["n"]
    records = fetch_all(conn, f"SELECT record.*{names} FROM {TABLE} record{joins} WHERE {where}"
                              ' ORDER BY record."sortOrder", record.name LIMIT :lim OFFSET :off',
                        **params, lim=limit, off=offset)
    return total, records


def summary_rows(conn: Connection, tenant_id: str) -> list:
    return fetch_all(conn, f'SELECT kind, count(*) AS total FROM {TABLE} WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL AND "isActive" = true AND "mergedIntoId" IS NULL'
                           " GROUP BY kind", t=tenant_id)


def all_units(conn: Connection, tenant_id: str) -> list:
    return fetch_all(conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND kind = \'unit\''
                           ' AND "deletedAt" IS NULL', t=tenant_id)


def count_references(conn: Connection, tenant_id: str, table: str, column: str, record_id: str,
                     extra: str = "") -> int:
    return fetch_one(conn, f'SELECT count(*) AS n FROM {table} WHERE "tenantId" = :t'
                           f' AND "deletedAt" IS NULL{extra} AND "{column}" = :id',
                     t=tenant_id, id=record_id)["n"]


def find_record(conn: Connection, tenant_id: str, record_id):
    return common.find(conn, TABLE, tenant_id, record_id)


def insert_record(conn: Connection, values: dict) -> dict:
    return common.insert(conn, TABLE, values)


def update_record(conn: Connection, record: dict, patch: dict) -> dict:
    return common.update(conn, TABLE, record, patch)


def soft_delete_record(conn: Connection, tenant_id: str, record_id: str) -> None:
    common.soft_delete(conn, TABLE, tenant_id, record_id)


def propagate_name(conn: Connection, tenant_id: str, id_column: str, text_column: str,
                   record_id, name: str) -> None:
    conn.execute(text(f'UPDATE pharmacy_medicines SET "{text_column}" = :n'
                      f' WHERE "tenantId" = :t AND "{id_column}" = :id'),
                 {"n": name, "t": tenant_id, "id": record_id})


def move_items(conn: Connection, column: str, params: dict) -> int:
    return conn.execute(text(
        f'UPDATE pharmacy_medicines SET "{column}" = :w WHERE "tenantId" = :t'
        f' AND "{column}" = :l'), params).rowcount


def reparent_children(conn: Connection, params: dict) -> None:
    conn.execute(text(f'UPDATE {TABLE} SET "parentId" = :w WHERE "tenantId" = :t'
                      ' AND "parentId" = :l'), params)
