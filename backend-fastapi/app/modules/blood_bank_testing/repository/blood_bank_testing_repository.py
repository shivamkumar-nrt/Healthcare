"""All data access for blood tests. Receives an open connection; owns no transactions."""

from sqlalchemy.engine import Connection

from app.core.blood_bank import db, http, utils
from app.modules.blood_bank_testing.entity.blood_bank_testing_entity import CONFIG, TABLE


def page_tests(conn: Connection, request, tenant_id: str, query: dict):
    """One page of tests, filtered by the query, as (rows, meta, links)."""
    where, params = [], {}
    for key, column in (("unitId", "unitId"), ("testType", "testType"),
                        ("resultStatus", "resultStatus"), ("performer", "performedByUserId")):
        if query.get(key):
            where.append(f't."{column}" = :{key}')
            params[key] = query[key]
    start, end = utils.to_timestamp_range(query.get("from"), query.get("to"))
    if start:
        where.append('t."createdAt" >= :from_at')
        params["from_at"] = start
    if end:
        where.append('t."createdAt" < :to_at')
        params["to_at"] = end
    source = f"{TABLE} t"
    if (query.get("search") or "").strip():
        source += (' LEFT JOIN blood_bank_units u ON u.id = t."unitId"'
                   ' AND u."deletedAt" IS NULL')
        where.append("(t.\"testType\" ILIKE :term ESCAPE '\\'"
                     " OR t.\"labReference\" ILIKE :term ESCAPE '\\'"
                     " OR u.\"unitNumber\" ILIKE :term ESCAPE '\\')")
        params["term"] = utils.like_pattern(query["search"])
    return http.list_page(conn, request, CONFIG, TABLE, tenant_id, where=where,
                          params=params, source=source)


def units_by_id(conn: Connection, tenant_id: str, unit_ids: list) -> dict:
    found = db.find(conn, "blood_bank_units", tenant_id, id=unit_ids)
    return {u["id"]: u for u in found}


def find_unit(conn: Connection, tenant_id: str, unit_id: str):
    return db.find_one(conn, "blood_bank_units", tenant_id, id=unit_id)


def locked_components_of_unit(conn: Connection, tenant_id: str, unit_id: str) -> list:
    return db.find(conn, "blood_bank_components", tenant_id, lock=True, unitId=unit_id)


def find_pending(conn: Connection, tenant_id: str, unit_id: str, test_type: str):
    return db.find_one(conn, TABLE, tenant_id, lock=True, order='"createdAt" ASC',
                       unitId=unit_id, testType=test_type, resultStatus="PENDING")


def tests_of_unit(conn: Connection, tenant_id: str, unit_id: str) -> list:
    return db.find(conn, TABLE, tenant_id, unitId=unit_id)


def find_test(conn: Connection, tenant_id: str, test_id: str, *, lock: bool = False):
    return db.find_one(conn, TABLE, tenant_id, lock=lock, id=test_id)


def insert_test(conn: Connection, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def update_test(conn: Connection, test: dict, changes: dict) -> dict:
    return db.update(conn, TABLE, test, changes)
