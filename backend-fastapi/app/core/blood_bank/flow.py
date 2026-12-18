"""Port of blood-bank-flow.shared.ts (request, reservation, issue, transfusion).

applyEquals / applyDateRange / paginateTenantList are `db` helpers, `utils.date_range`
and `http.list_page`.
"""

from datetime import datetime

from sqlalchemy.engine import Connection

from app.core.blood_bank import db
from app.common.filters.errors import ApiError, bad_request, not_found

# Unit states from which its components may be allocated to a patient.
ALLOCATABLE_UNIT_STATUSES = ("RELEASED", "PROCESSED")
# Request states in which stock may be matched, reserved and issued.
ALLOCATABLE_REQUEST_STATUSES = ("APPROVED", "PARTIALLY_FULFILLED")


def assert_active_tenant_user(conn: Connection, tenant_id: str, user_id: str, label: str) -> dict:
    user = db.find_one(conn, "users", tenant_id, id=user_id, userType="TENANT", isActive=True)
    if not user:
        raise bad_request(f"{label} is not an active user of this tenant")
    return user


def lock_request_row(conn: Connection, tenant_id: str, request_id: str) -> dict:
    found = db.find_one(conn, "blood_bank_requests", tenant_id, lock=True, id=request_id)
    if not found:
        raise not_found("Blood request not found")
    return found


def assert_request_allocatable(request_row: dict) -> None:
    if request_row["status"] not in ALLOCATABLE_REQUEST_STATUSES:
        raise ApiError(409, f"Blood request is {request_row['status']};"
                            " it must be APPROVED or PARTIALLY_FULFILLED")


def assert_component_not_expired(component: dict, now: datetime) -> None:
    if component["expiresAt"] <= now:
        raise ApiError(409, "Blood component has expired")


def assert_unit_allocatable(conn: Connection, tenant_id: str, unit_id: str) -> dict:
    """The parent unit must have been released through testing before any allocation."""
    unit = db.find_one(conn, "blood_bank_units", tenant_id, id=unit_id)
    if not unit:
        raise not_found("Blood unit not found")
    if unit["status"] not in ALLOCATABLE_UNIT_STATUSES:
        raise ApiError(409, f"Blood unit is {unit['status']}; only released units can be allocated")
    return unit
