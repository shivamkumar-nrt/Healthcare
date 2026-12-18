"""All SQL for the clinic's own subscription page."""

import json

from sqlalchemy import text

from app.modules.appointments.repository import appointments_repository as db
from app.modules.billing.entity.billing_entity import LIVE, NIL_ACTOR
from app.modules.billing.entity.billing_entity import SUBSCRIPTION_METHODS as METHODS


def latest_subscription(conn, tenant: str) -> dict | None:
    return db.one(conn, f'SELECT * FROM subscriptions WHERE "tenantId" = :tenant AND {LIVE}'
                        ' ORDER BY "createdAt" DESC LIMIT 1', {"tenant": tenant})


def plan_by_id(conn, plan_id) -> dict | None:
    return db.one(conn, f"SELECT * FROM plans WHERE id = :id AND {LIVE}", {"id": plan_id})


def active_plan(conn, plan_id: str) -> dict | None:
    return db.one(conn, f'SELECT * FROM plans WHERE id = :id AND "isActive" = true AND {LIVE}',
                  {"id": plan_id})


def active_plans(conn) -> list[dict]:
    return db.rows(
        conn, f'SELECT * FROM plans WHERE "isActive" = true AND {LIVE} ORDER BY "basePrice"', {})


def platform_tenant_ids(conn) -> set:
    return {str(v) for v in conn.execute(text(
        "SELECT id FROM tenants WHERE type ILIKE 'admin'")).scalars()}


def plan_features(conn, plan_id) -> list[str]:
    return list(conn.execute(text(
        'SELECT f.title FROM plan_features pf JOIN features f ON f.id = pf."featureId" AND'
        ' f."deletedAt" IS NULL WHERE pf."planId" = :id'), {"id": plan_id}).scalars())


def subscription_stamps(conn, subscription_id):
    return conn.execute(text(
        'SELECT "startDate", "endDate", "nextBillingDate" FROM subscriptions WHERE id = :id'),
        {"id": subscription_id}).mappings().one()


# ── The billing profile ─────────────────────────────────────────────────────

def billing_profile(conn, tenant: str):
    sql = f'SELECT * FROM tenant_subscription_billing_profiles WHERE "tenantId" = :t AND {LIVE}'
    return conn.execute(text(sql), {"t": tenant}).mappings().first()


def tenant_name(conn, tenant: str):
    return conn.execute(text(f"SELECT name FROM tenants WHERE id = :t AND {LIVE}"),
                        {"t": tenant}).scalar()


def tenant_billing_email(conn, tenant: str):
    return conn.execute(text(
        f'SELECT "billingEmail" FROM tenant_profiles WHERE "tenantId" = :t AND {LIVE}'),
        {"t": tenant}).scalar()


def created_billing_profile(conn, tenant: str):
    sql = f'SELECT * FROM tenant_subscription_billing_profiles WHERE "tenantId" = :t AND {LIVE}'
    return conn.execute(text(sql), {"t": tenant}).mappings().one()


# ── The page ────────────────────────────────────────────────────────────────

def add_on_catalog(conn) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM subscription_add_on_catalog WHERE "isActive" = true AND'
              f' {LIVE} ORDER BY "sortOrder", name', {})


def payment_methods(conn, tenant: str) -> list[dict]:
    return db.rows(
        conn, f'SELECT * FROM {METHODS} WHERE "tenantId" = :t AND {LIVE} ORDER BY'
              ' "isDefault" DESC, "updatedAt" DESC', {"t": tenant})


def subscription_invoices(conn, tenant: str, subscription_id) -> list[dict]:
    """Rows with their timestamps as the driver gives them."""
    return [dict(r) for r in conn.execute(text(
        'SELECT * FROM subscription_invoices WHERE "tenantId" = :t AND'
        f' "subscriptionId" = :s AND {LIVE} ORDER BY "invoiceDate" DESC'),
        {"t": tenant, "s": subscription_id}).mappings()]


def subscription_invoice(conn, invoice_id: str, tenant: str) -> list[dict]:
    return [dict(r) for r in conn.execute(text(
        'SELECT * FROM subscription_invoices WHERE id = :id AND "tenantId" ='
        f" :t AND {LIVE}"), {"id": invoice_id, "t": tenant}).mappings()]


def user_count(conn, tenant: str) -> int:
    return conn.execute(text(
        f'SELECT count(*) FROM users WHERE "tenantId" = :t AND {LIVE}'),
        {"t": tenant}).scalar_one()


def latest_usage(conn, tenant: str) -> dict | None:
    return db.one(conn, 'SELECT * FROM tenant_subscription_usage_snapshots WHERE'
                        f' "tenantId" = :t AND {LIVE} ORDER BY "capturedAt" DESC LIMIT 1',
                  {"t": tenant})


def add_on_states(conn, tenant: str) -> list[dict]:
    return db.rows(
        conn, f'SELECT * FROM tenant_subscription_add_ons WHERE "tenantId" = :t AND {LIVE}',
        {"t": tenant})


# ── Writes ──────────────────────────────────────────────────────────────────

def stop_auto_renew(conn, subscription_id) -> None:
    conn.execute(text(
        'UPDATE subscriptions SET "autoRenew" = false, "updatedAt" = now()'
        " WHERE id = :id"), {"id": subscription_id})


def add_on_id(conn, slug: str):
    return conn.execute(text(
        'SELECT id FROM subscription_add_on_catalog WHERE slug = :slug AND "isActive" ='
        f" true AND {LIVE}"), {"slug": slug}).scalar()


def tenant_add_on(conn, tenant: str, add_on):
    return conn.execute(text(
        'SELECT * FROM tenant_subscription_add_ons WHERE "tenantId" = :t AND "addOnId" = :a'
        f" AND {LIVE}"), {"t": tenant, "a": add_on}).mappings().first()


def payment_already_used(conn, payment_id: str) -> bool:
    return bool(conn.execute(text(
        f'SELECT 1 FROM subscriptions WHERE "gatewayPaymentId" = :p AND {LIVE}'),
        {"p": payment_id}).first())


def previous_subscription(conn, tenant: str):
    return conn.execute(text(
        f'SELECT * FROM subscriptions WHERE "tenantId" = :t AND {LIVE}'
        ' ORDER BY "createdAt" DESC LIMIT 1'), {"t": tenant}).mappings().first()


def set_entitlement_snapshot(conn, subscription_id, snapshot_json: str | None) -> None:
    conn.execute(text('UPDATE subscriptions SET "entitlementSnapshot" = CAST(:s AS jsonb)'
                      " WHERE id = :id"), {"s": snapshot_json, "id": subscription_id})


def set_tenant_plan(conn, tenant: str, plan_id) -> None:
    conn.execute(text(
        'UPDATE tenants SET "planId" = :plan, status = \'active\', "updatedAt" = now()'
        " WHERE id = :t"), {"plan": plan_id, "t": tenant})


# ── Payment methods ─────────────────────────────────────────────────────────

def card_known(conn, tenant: str, payment_id: str) -> bool:
    return bool(conn.execute(text(
        f'SELECT 1 FROM {METHODS} WHERE "tenantId" = :t AND "providerPaymentId" = :p AND'
        f" {LIVE}"), {"t": tenant, "p": payment_id}).first())


def card_ever_used(conn, tenant: str, payment_id: str) -> bool:
    return bool(conn.execute(text(
        f'SELECT 1 FROM {METHODS} WHERE "tenantId" = :t AND "providerPaymentId" = :p'),
        {"t": tenant, "p": payment_id}).first())


def has_default_method(conn, tenant: str) -> bool:
    return bool(conn.execute(text(
        f'SELECT 1 FROM {METHODS} WHERE "tenantId" = :t AND "isDefault" = true AND'
        f" {LIVE}"), {"t": tenant}).first())


def payment_method(conn, tenant: str, method_id: str, lock: bool = False):
    return conn.execute(text(
        f'SELECT * FROM {METHODS} WHERE id = :id AND "tenantId" = :t AND {LIVE}'
        + (" FOR UPDATE" if lock else "")), {"id": method_id, "t": tenant}).mappings().first()


def clear_default_methods(conn, tenant: str) -> None:
    conn.execute(text(
        f'UPDATE {METHODS} SET "isDefault" = false, "updatedAt" = now() WHERE "tenantId" = :t'),
        {"t": tenant})


def make_default_method(conn, method_id) -> None:
    conn.execute(text(
        f'UPDATE {METHODS} SET "isDefault" = true, "updatedAt" = now() WHERE id = :id'),
        {"id": method_id})


def delete_method(conn, method_id) -> None:
    conn.execute(text(f'UPDATE {METHODS} SET "deletedAt" = now() WHERE id = :id'),
                 {"id": method_id})


def insert_method_activity(conn, tenant_id: str, user_id: str | None, method_id: str,
                           old: dict, new: dict) -> None:
    conn.execute(text(
        'INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace", action,'
        ' "entityType", "entityId", "oldData", "newData") VALUES (:t, :u, \'tenant\','
        " 'UPDATE', 'subscription_payment_method', :id, CAST(:old AS jsonb),"
        " CAST(:new AS jsonb))"),
        {"t": tenant_id, "u": user_id or NIL_ACTOR, "id": method_id,
         "old": json.dumps(old), "new": json.dumps(new)})
