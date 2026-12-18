"""Clinic records and the pharmacy-operator rules shared by the guards."""

from datetime import datetime, timedelta

from sqlalchemy import text
from sqlalchemy.engine import Connection

OPERATOR_TYPE = "pharmacy_operator"
OPERATOR_EXPORT_WINDOW = timedelta(days=30)
OPEN_STATUSES = {"active", "pending_payment", "payment_review"}


def find_tenant(conn: Connection, tenant_id) -> dict | None:
    if tenant_id is None:
        return None
    row = conn.execute(
        text(
            'SELECT id, slug, type, status, "hostTenantId", "suspendedAt" FROM tenants'
            ' WHERE id = :id AND "deletedAt" IS NULL'
        ),
        {"id": str(tenant_id)},
    ).mappings().first()
    return dict(row) if row else None


def is_operator(tenant: dict | None) -> bool:
    return bool(tenant and tenant["type"] == OPERATOR_TYPE and tenant["hostTenantId"])


def in_export_window(tenant: dict | None) -> bool:
    # suspendedAt is app-written, so it is local wall-clock time.
    return bool(
        is_operator(tenant)
        and tenant["status"] == "suspended"
        and tenant["suspendedAt"]
        and datetime.now() < tenant["suspendedAt"] + OPERATOR_EXPORT_WINDOW
    )


def is_tenant_access_open(tenant: dict | None) -> bool:
    return bool(tenant) and (tenant["status"] in OPEN_STATUSES or in_export_window(tenant))


def is_operator_access_open(tenant: dict) -> bool:
    if not is_operator(tenant):
        return True
    return tenant["status"] == "active" or in_export_window(tenant)
