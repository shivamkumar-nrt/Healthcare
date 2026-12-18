"""All SQL for subscriptions, invoices and the expiry run. Receives an open connection."""

from datetime import datetime

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.subscriptions.entity.subscriptions_entity import PAGINATION, SELECT, SOURCE


def _scope(tenant_id: str | None) -> tuple[list[str], dict]:
    """Soft-delete filter, plus the clinic filter unless `tenant_id` is None (platform admin)."""
    where = ['s."deletedAt" IS NULL']
    if tenant_id is None:
        return where, {}
    return [*where, 's."tenantId" = :tenant'], {"tenant": tenant_id}


def paginate_subscriptions(conn: Connection, tenant_id: str | None, query: dict):
    where, params = _scope(tenant_id)
    return paginate(conn, query, PAGINATION, select=SELECT, source=SOURCE,
                    where=where, params=params)


def find(conn: Connection, tenant_id: str | None, subscription_id: str):
    where, params = _scope(tenant_id)
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE {' AND '.join(where)} AND s.id = :id"),
        {**params, "id": subscription_id}).mappings().first()


def invoices(conn: Connection, subscription_id, tenant_id, admin: bool) -> list[dict]:
    params = {"s": subscription_id, "t": tenant_id}
    scope = "" if admin else ' AND "tenantId" = :t'
    return [dict(r) for r in conn.execute(text(
        'SELECT * FROM subscription_invoices WHERE "subscriptionId" = :s AND "deletedAt" IS NULL'
        f'{scope} ORDER BY "invoiceDate" DESC'), params).mappings()]


def cancel(conn: Connection, subscription_id) -> None:
    conn.execute(text(
        "UPDATE subscriptions SET status = 'cancelled', \"autoRenew\" = false"
        ' WHERE id = :id AND (status <> \'cancelled\' OR "autoRenew")'),
        {"id": subscription_id})


# ------------------------------------------------------------------ onboarding subscription

def latest_for_tenant(conn: Connection, tenant_id):
    return conn.execute(text(
        'SELECT "planId", "entitlementSnapshot" FROM subscriptions WHERE "tenantId" = :t'
        ' AND "deletedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 1'),
        {"t": tenant_id}).mappings().first()


def find_by_payment(conn: Connection, payment_id):
    return conn.execute(text(
        'SELECT * FROM subscriptions WHERE "gatewayPaymentId" = :p AND "deletedAt" IS NULL'),
        {"p": payment_id}).mappings().first()


def insert_subscription(conn: Connection, values: dict) -> dict:
    columns = ", ".join(f'"{k}"' for k in values)
    binds = ", ".join(f":{k}" for k in values)
    return dict(conn.execute(
        text(f"INSERT INTO subscriptions ({columns}) VALUES ({binds}) RETURNING *"),
        values).mappings().one())


def plan_name(conn: Connection, plan_id):
    return conn.execute(text("SELECT name FROM plans WHERE id = :p"), {"p": plan_id}).scalar()


def insert_invoice(conn: Connection, params: dict) -> None:
    conn.execute(text(
        'INSERT INTO subscription_invoices ("tenantId", "subscriptionId", "invoiceNumber",'
        ' "invoiceDate", description, amount, currency, status, "gatewayOrderId",'
        ' "gatewayPaymentId") VALUES (:t, :s, :n, :d, :x, :a, :c, \'paid\', :o, :p)'),
        params)


# ------------------------------------------------------------------ daily expiry run

def latest_id(conn: Connection, tenant_id):
    return conn.execute(text(
        'SELECT id FROM subscriptions WHERE "tenantId" = :t AND "deletedAt" IS NULL'
        ' ORDER BY "createdAt" DESC LIMIT 1'), {"t": tenant_id}).scalar()


def log_exists(conn: Connection, params: dict):
    return conn.execute(text(
        'SELECT 1 FROM subscription_lifecycle_logs WHERE "subscriptionId" = :s'
        ' AND "eventType" = :e AND "reminderDays" = :d AND "deletedAt" IS NULL'), params).first()


def insert_log(conn: Connection, params: dict) -> None:
    conn.execute(text(
        'INSERT INTO subscription_lifecycle_logs ("tenantId", "subscriptionId", "eventType",'
        ' "reminderDays") VALUES (:t, :s, :e, :d)'), params)


def expiring_between(conn: Connection, start: datetime, end: datetime):
    return conn.execute(text(
        "SELECT * FROM subscriptions WHERE status = 'active' AND \"paymentStatus\" = 'paid'"
        ' AND "endDate" >= :a AND "endDate" < :b AND "deletedAt" IS NULL ORDER BY "endDate"'),
        {"a": start, "b": end}).mappings().all()


def lapsed_before(conn: Connection, now: datetime):
    return conn.execute(text(
        "SELECT * FROM subscriptions WHERE status = 'active' AND \"paymentStatus\" = 'paid'"
        ' AND "endDate" < :now AND "deletedAt" IS NULL ORDER BY "endDate"'),
        {"now": now}).mappings().all()


def mark_expired(conn: Connection, subscription_id, tenant_id) -> None:
    conn.execute(text("UPDATE subscriptions SET status = 'expired', \"autoRenew\" = false,"
                      ' "updatedAt" = now() WHERE id = :id'), {"id": subscription_id})
    conn.execute(text("UPDATE tenants SET status = 'expired', \"updatedAt\" = now()"
                      " WHERE id = :id"), {"id": tenant_id})
