"""Subscriptions, their invoices and the daily expiry run.

Ports subscriptions.service.ts and subscription-expiry.service.ts.
"""

import json
import logging
import random
from datetime import UTC, datetime, timedelta

from sqlalchemy.engine import Connection, Engine

from app.core import pdf, staff_notice
from app.common.guards.auth import User, is_uuid
from app.common.filters.errors import ApiError, forbidden, not_found
from app.core.jsnum import local_iso, number
from app.common.interceptors.response import iso_utc
from app.modules.subscriptions.repository import subscriptions_repository as repo
from app.modules.tenants.service.tenants_service import capture_entitlements

logger = logging.getLogger("klinivate")


def require_uuid(value: str) -> None:
    """NestJS passes a bad id to Postgres, which refuses it: a 500."""
    if not is_uuid(value):
        raise ApiError(500, "Internal server error")


def _scope(user: User) -> str | None:
    """The clinic a caller is limited to; None for a platform admin."""
    if user.type == "ADMIN":
        return None
    if not user.tenant_id:
        raise forbidden("Tenant context mismatch")
    return user.tenant_id


def _find(conn: Connection, user: User, subscription_id: str) -> dict:
    require_uuid(subscription_id)
    row = repo.find(conn, _scope(user), subscription_id)
    if not row:
        raise not_found("Subscription not found")
    return dict(row)


def _item(row: dict) -> dict:
    return {
        "id": str(row["id"]), "subscriptionId": row["subscriptionId"],
        "tenantId": str(row["tenantId"]),
        "tenantName": "Unknown Tenant" if row["tenantName"] is None else row["tenantName"],
        "planId": str(row["planId"]),
        "planName": "Unknown Plan" if row["planName"] is None else row["planName"],
        "planColor": row["planColor"] or "#915287",
        "startDate": local_iso(row["startDate"]), "endDate": local_iso(row["endDate"]),
        "status": row["status"], "amount": number(row["subtotalAmount"]),
        "currency": row["currency"] or "INR", "durationMonths": row["durationMonths"],
        "billingCycle": row["billingCycle"], "paymentStatus": row["paymentStatus"],
        "autoRenew": row["autoRenew"], "createdDate": iso_utc(row["createdAt"]),
        "nextBillingDate": local_iso(row["nextBillingDate"]),
    }


def _notify(engine: Engine, event: str, row: dict, reminder_days: int = 0) -> None:
    staff_notice.subscription_lifecycle(
        engine, event, str(row["tenantId"]), row["subscriptionId"], str(row["id"]),
        float(row["totalAmount"] or 0), row["currency"], row["endDate"], reminder_days)


def _notify_overdue(engine: Engine, row: dict) -> None:
    if row["status"] != "cancelled" and row["nextBillingDate"] < datetime.now() \
            and row["paymentStatus"] != "paid":
        _notify(engine, "overdue", row)


def _invoices(conn: Connection, user: User, subscription_id) -> list[dict]:
    return repo.invoices(conn, subscription_id, user.tenant_id, user.type == "ADMIN")


def _invoice_response(row: dict) -> dict:
    return {"id": str(row["id"]), "invoiceNumber": row["invoiceNumber"],
            "invoiceDate": local_iso(row["invoiceDate"]), "description": row["description"],
            "amount": number(row["amount"]), "currency": row["currency"], "status": row["status"],
            "gatewayOrderId": row["gatewayOrderId"], "gatewayPaymentId": row["gatewayPaymentId"]}


def list_subscriptions(engine: Engine, user: User, query: dict):
    tenant = _scope(user)
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_subscriptions(conn, tenant, query)
    for row in rows:
        _notify_overdue(engine, row)
    return [_item(row) for row in rows], meta, links


def get_subscription(engine: Engine, user: User, subscription_id: str) -> dict:
    with engine.connect() as conn:
        row = _find(conn, user, subscription_id)
        invoices = _invoices(conn, user, row["id"])
    _notify_overdue(engine, row)
    paid = 0.0
    for invoice in invoices:
        if invoice["status"] == "paid":
            paid += float(invoice["amount"] or 0)
    return _item(row) | {"billingSummary": {"totalPaid": number(paid),
                                            "invoiceCount": len(invoices)}}


def list_invoices(engine: Engine, user: User, subscription_id: str) -> list[dict]:
    with engine.connect() as conn:
        row = _find(conn, user, subscription_id)
        invoices = _invoices(conn, user, row["id"])
    _notify_overdue(engine, row)
    return [_invoice_response(i) for i in invoices]


def cancel_subscription(engine: Engine, user: User, subscription_id: str) -> dict:
    with engine.begin() as conn:
        row = _find(conn, user, subscription_id)
        repo.cancel(conn, row["id"])
    key = str(row["id"])
    if row["status"] != "cancelled":
        staff_notice.notify_directors(
            engine, str(row["tenantId"]), "tenant_account_changed", user.id,
            title="Subscription cancelled",
            message=f"Subscription {row['subscriptionId']} was cancelled and will not renew.",
            entityType="tenant_subscription", entityId=key, actionLabel="Open subscription",
            actionUrl="/subscription/management", type="warning")
    return {"id": key, "status": "cancelled", "autoRenew": False}


def invoice_pdf(engine: Engine, user: User, subscription_id: str, invoice_id: str):
    """(filename, bytes)."""
    with engine.connect() as conn:
        row = _find(conn, user, subscription_id)
        require_uuid(invoice_id)
        invoice = next((i for i in _invoices(conn, user, row["id"])
                        if str(i["id"]) == invoice_id.lower()), None)
    if not invoice:
        raise not_found("Invoice not found")
    amount = f"{invoice['currency']} {float(invoice['amount'] or 0):.2f}"
    day = f"{invoice['invoiceDate'].astimezone(UTC):%Y-%m-%d}"
    content = pdf.plain_invoice(
        "Invoice",
        [f"Invoice Number: {invoice['invoiceNumber']}", f"Invoice Date: {day}",
         f"Subscription ID: {row['subscriptionId']}", f"Status: {invoice['status'].upper()}"],
        invoice["description"], amount)
    return f"{invoice['invoiceNumber']}.pdf", content


def create_onboarding_subscription(engine: Engine, data: dict) -> dict:
    """For the onboarding module: records a paid gateway subscription once per payment id."""
    with engine.begin() as conn:
        latest = repo.latest_for_tenant(conn, data["tenantId"])
        found = repo.find_by_payment(conn, data["gatewayPaymentId"])
        if found:
            return dict(found)
        months = data["durationMonths"]
        cycle = "monthly" if months == 1 else f"{months} months"
        snapshot = capture_entitlements(conn, data["planId"])
        held = latest and latest["entitlementSnapshot"]
        if snapshot and held and str(latest["planId"]) == str(data["planId"]) \
                and isinstance(held.get("featureSlugs"), list):
            # A renewal of the same plan never takes back what the last one held.
            snapshot["featureSlugs"] = sorted({*held["featureSlugs"], *snapshot["featureSlugs"]})
            for key in ("usersLimit", "branchesLimit", "storageLimitGb"):
                old, new = held.get(key, 0), snapshot[key]
                snapshot[key] = -1 if -1 in (old, new) else max(old, new)
            snapshot["aiCreditsIncluded"] = max(held.get("aiCreditsIncluded", 0),
                                                snapshot["aiCreditsIncluded"])
        values = {k: data[k] for k in (
            "tenantId", "planId", "durationMonths", "currency", "paymentProvider", "paymentMethod",
            "gatewayOrderId", "gatewayPaymentId", "gatewaySignature", "startDate", "endDate",
            "nextBillingDate")}
        values |= {k: f"{data[k]:.2f}" for k in (
            "pricePerMonth", "subtotalAmount", "taxAmount", "totalAmount")}
        values |= {"subscriptionId": f"SUB-{datetime.now().year}-{random.randint(100000, 999999)}",
                   "status": "active", "paymentStatus": "paid", "autoRenew": True,
                   "billingCycle": cycle,
                   "entitlementSnapshot": None if snapshot is None else json.dumps(snapshot)}
        saved = repo.insert_subscription(conn, values)
        plan_name = (repo.plan_name(conn, data["planId"]) or "").strip()
        created = saved["createdAt"].replace(tzinfo=UTC).astimezone().replace(tzinfo=None)
        repo.insert_invoice(conn, {
            "t": saved["tenantId"], "s": saved["id"], "d": created,
            "n": f"INV-{created.year}-{random.randint(100000, 999999)}",
            "x": f"{plan_name} Plan - {cycle}" if plan_name else f"Subscription Plan - {cycle}",
            "a": saved["totalAmount"], "c": saved["currency"], "o": saved["gatewayOrderId"],
            "p": saved["gatewayPaymentId"]})
    _notify(engine, "renewed" if latest else "invoice_paid", saved)
    return saved


# ---------------------------------------------------------------- daily expiry run

def _is_latest(conn: Connection, row) -> bool:
    latest = repo.latest_id(conn, row["tenantId"])
    return latest == row["id"]


def _log_once(conn: Connection, row, event: str, days: int) -> bool:
    params = {"t": row["tenantId"], "s": row["id"], "e": event, "d": days}
    if repo.log_exists(conn, params):
        return False
    repo.insert_log(conn, params)
    return True


def send_expiry_reminders(engine: Engine, days: int, now: datetime | None = None) -> int:
    now = (now or datetime.now()).astimezone(UTC)
    day = (now + timedelta(days=days)).replace(hour=0, minute=0, second=0, microsecond=0)
    # The window is a UTC day; the column holds local time.
    start, end = (d.astimezone().replace(tzinfo=None) for d in (day, day + timedelta(days=1)))
    with engine.connect() as conn:
        rows = repo.expiring_between(conn, start, end)
    sent = 0
    for row in rows:
        with engine.begin() as conn:
            if not (_is_latest(conn, row) and _log_once(conn, row, "expiring_soon", days)):
                continue
        _notify(engine, "expiring_soon", row, days)
        sent += 1
    return sent


def expire_lapsed(engine: Engine, now: datetime | None = None) -> int:
    """Lapsed subscriptions turn read-only, once each."""
    with engine.connect() as conn:
        rows = repo.lapsed_before(conn, now or datetime.now())
    expired = 0
    for row in rows:
        with engine.begin() as conn:
            if not (_is_latest(conn, row) and _log_once(conn, row, "expired", 0)):
                continue
        with engine.begin() as conn:
            repo.mark_expired(conn, row["id"], row["tenantId"])
        _notify(engine, "expired", row)
        expired += 1
    return expired


def run_daily(engine: Engine) -> None:
    for days in (7, 3, 1):
        send_expiry_reminders(engine, days)
    expire_lapsed(engine)
