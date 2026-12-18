"""Shared by the pharmacy_orders_* packages: units, money text, CSV export and staff notices."""

import base64
from datetime import UTC, datetime

from sqlalchemy.engine import Connection

from app.common.filters.errors import bad_request
from app.core.ipd_second import inr
from app.core.pharmacy_common import fetch_one
from app.core.staff_notify import notify_staff

PURCHASE_SLUG = "tenant:pharmacy.inventory:purchase"
STOCK_SLUG = "tenant:pharmacy.inventory:stock"
EXPORT_CAP = 10_000


def today() -> str:
    """new Date().toISOString().slice(0, 10)."""
    return datetime.now(UTC).date().isoformat()


def rupees(amount) -> str:
    """Intl en-IN currency INR, which always writes the two paise."""
    value = float(amount or 0)
    whole, _, fraction = inr(abs(value)).partition(".")
    return f"{'-' if value < 0 else ''}₹{whole}.{fraction.ljust(2, '0')}"


def units_per_pack(medicine: dict) -> int:
    value = medicine.get("unitsPerPurchaseUnit")
    parsed = int(float(1 if value is None else value))
    return parsed if parsed > 0 else 1


def plural(label: str | None, qty) -> str:
    word = (label or "").strip() or "unit"
    return word if abs(qty) == 1 else f"{word}s"


def charged_rate_problem(name: str, charged: int, unit_price) -> str | None:
    if not charged > 0 or float(unit_price or 0) > 0:
        return None
    return (f"Rate for {name} must be more than zero for the {charged} charged. Goods supplied"
            " free go in the free quantity, not at rate 0.")


def assert_charged_rate(name: str, charged: int, unit_price) -> None:
    problem = charged_rate_problem(name, charged, unit_price)
    if problem:
        raise bad_request(problem)


def active_supplier(conn: Connection, tenant_id: str, supplier_id) -> dict:
    """assertSupplierForTenant."""
    supplier = fetch_one(conn, 'SELECT * FROM pharmacy_suppliers WHERE id = :i AND "tenantId" = :t'
                               ' AND "isActive" AND "deletedAt" IS NULL',
                         i=supplier_id, t=tenant_id)
    if not supplier:
        raise bad_request("Supplier does not exist in tenant scope.")
    return supplier


def csv_value(value) -> str:
    text_ = "" if value is None else str(value)
    if any(c in text_ for c in ',"\n'):
        return '"' + text_.replace('"', '""') + '"'
    return text_


def csv_export(prefix: str, headers: list, rows: list) -> dict:
    lines = [",".join(headers)] + [",".join(csv_value(v) for v in row) for row in rows]
    return {"fileName": f"{prefix}-{today()}.csv", "contentType": "text/csv",
            "base64": base64.b64encode("\n".join(lines).encode()).decode()}


def tell_staff(engine, tenant_id: str, event: str, *, permission: str | None = None, **notice):
    """NotificationsService.notifyStaff, after the commit."""
    notify_staff(engine, tenant_id, event,
                 permission_slugs=[permission] if permission else (), **notice)
