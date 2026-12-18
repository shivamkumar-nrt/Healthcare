"""All data access for transfusions. Receives an open connection; owns no transactions."""

from app.core.blood_bank import db
from app.modules.blood_bank_transfusions.entity.blood_bank_transfusions_entity import ISSUES_TABLE, TABLE


def find_transfusion(conn, tenant_id: str, transfusion_id: str, *, lock: bool = False):
    return db.find_one(conn, TABLE, tenant_id, lock=lock, id=transfusion_id)


def find_issue(conn, tenant_id: str, issue_id: str, *, lock: bool = False):
    return db.find_one(conn, ISSUES_TABLE, tenant_id, lock=lock, id=issue_id)


def find_request(conn, tenant_id: str, request_id: str):
    return db.find_one(conn, "blood_bank_requests", tenant_id, id=request_id)


def find_component(conn, tenant_id: str, component_id: str):
    return db.find_one(conn, "blood_bank_components", tenant_id, id=component_id)


def count_for_issue(conn, tenant_id: str, issue_id: str) -> int:
    return db.count(conn, TABLE, tenant_id, issueId=issue_id)


def insert_transfusion(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def update_transfusion(conn, transfusion: dict, changes: dict) -> dict:
    return db.update(conn, TABLE, transfusion, changes)


def update_issue(conn, issue: dict, changes: dict) -> dict:
    return db.update(conn, ISSUES_TABLE, issue, changes)
