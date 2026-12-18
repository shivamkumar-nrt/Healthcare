"""All data access for blood bank returns. Receives an open connection."""

from app.core.blood_bank import db, http
from app.modules.blood_bank_returns.entity.blood_bank_returns_entity import (
    BLOCKING_TEST_RESULTS, CONFIG, ISSUES_TABLE, REQUESTS_TABLE, TABLE, TESTS_TABLE,
    TRANSFUSIONS_TABLE, UNITS_TABLE)


def page(conn, request, tenant_id: str, mapper, where: list, params: dict):
    return http.list_page(conn, request, CONFIG, TABLE, tenant_id, mapper,
                          where=where, params=params)


def find_return(conn, tenant_id: str, return_id: str, lock: bool = False):
    return db.find_one(conn, TABLE, tenant_id, lock=lock, id=return_id)


def find_issue(conn, tenant_id: str, issue_id: str, lock: bool = False):
    if lock:
        return db.find_one(conn, ISSUES_TABLE, tenant_id, lock=True, id=issue_id)
    return db.find_one(conn, ISSUES_TABLE, tenant_id, id=issue_id)


def find_transfusion(conn, tenant_id: str, issue_id):
    return db.find_one(conn, TRANSFUSIONS_TABLE, tenant_id, issueId=issue_id)


def insert_return(conn, values: dict):
    return db.insert(conn, TABLE, values)


def update_issue(conn, issue: dict, values: dict):
    return db.update(conn, ISSUES_TABLE, issue, values)


def update_request(conn, request_row: dict, values: dict):
    return db.update(conn, REQUESTS_TABLE, request_row, values)


def update_return(conn, found: dict, values: dict):
    return db.update(conn, TABLE, found, values)


def find_unit(conn, tenant_id: str, unit_id: str):
    return db.find_one(conn, UNITS_TABLE, tenant_id, id=unit_id)


def count_blocking_tests(conn, tenant_id: str, unit_id: str):
    return db.count(conn, TESTS_TABLE, tenant_id, unitId=unit_id,
                    resultStatus=BLOCKING_TEST_RESULTS)
