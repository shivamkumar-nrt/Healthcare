"""All data access for blood bank issues. Receives an open connection; owns no transactions."""

from app.core.blood_bank import codes, core, db, flow, http
from app.modules.blood_bank_issues.entity.blood_bank_issues_entity import CONFIG, TABLE


def list_page(conn, request, tenant_id: str, response, where: tuple, params: dict):
    return http.list_page(conn, request, CONFIG, TABLE, tenant_id, response,
                          where=where, params=params)


def find_issue(conn, tenant_id: str, issue_id: str):
    return db.find_one(conn, TABLE, tenant_id, id=issue_id)


def find_by_key(conn, tenant_id: str, key: str):
    return db.find_one(conn, TABLE, tenant_id, idempotencyKey=key)


def find_reservation(conn, tenant_id: str, reservation_id: str, lock: bool = False):
    if lock:
        return db.find_one(conn, "blood_bank_reservations", tenant_id, lock=True,
                           id=reservation_id)
    return db.find_one(conn, "blood_bank_reservations", tenant_id, id=reservation_id)


def find_cross_match(conn, tenant_id: str, match_id):
    return match_id and db.find_one(conn, "blood_bank_cross_matches", tenant_id, id=match_id)


def find_department(conn, tenant_id: str, department_id: str):
    return db.find_one(conn, "departments", tenant_id, id=department_id)


def lock_component(conn, tenant_id: str, component_id):
    return core.lock_component(conn, tenant_id, component_id)


def lock_request(conn, tenant_id: str, request_id):
    return flow.lock_request_row(conn, tenant_id, request_id)


def next_number(conn, tenant_id: str) -> str:
    return codes.next_number(conn, tenant_id, "ISSUE", "ISS")


def insert_issue(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def consume_reservation(conn, reservation: dict) -> None:
    db.update(conn, "blood_bank_reservations", reservation, {"status": "CONSUMED"})


def update_request(conn, request: dict, changes: dict) -> None:
    db.update(conn, "blood_bank_requests", request, changes)
