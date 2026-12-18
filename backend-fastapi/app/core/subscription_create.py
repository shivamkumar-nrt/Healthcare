"""The subscription signup buys. Port of SubscriptionsService.createOnboardingSubscription."""

import json
import random
from datetime import UTC, datetime

from sqlalchemy import text
from sqlalchemy.engine import Engine

from app.core import lifecycle_notifications
from app.core.clock import now_local


def _snapshot(conn, plan_id, previous) -> dict | None:
    """The plan's terms, never less than what a renewal of the same plan already held."""
    plan = conn.execute(
        text('SELECT * FROM plans WHERE id = :id AND "deletedAt" IS NULL'), {"id": str(plan_id)},
    ).mappings().first()
    if not plan:
        return None
    slugs = conn.execute(
        text(
            'SELECT f.slug FROM plan_features pf JOIN features f ON f.id = pf."featureId"'
            ' WHERE pf."planId" = :id AND f."isActive" AND f."deletedAt" IS NULL'
        ),
        {"id": str(plan_id)},
    ).scalars()
    now = datetime.now(UTC)
    current = {
        "version": 1,
        "planId": str(plan["id"]),
        "planName": plan["name"],
        "capturedAt": f"{now:%Y-%m-%dT%H:%M:%S}.{now.microsecond // 1000:03d}Z",
        "featureSlugs": sorted({s for s in slugs if s}),
        "usersLimit": plan["usersLimit"],
        "branchesLimit": plan["branchesLimit"],
        "storageLimitGb": plan["storageLimitGb"],
        "aiCreditsIncluded": float(plan["aiCreditsIncluded"] or 0),
    }
    if current["aiCreditsIncluded"].is_integer():
        current["aiCreditsIncluded"] = int(current["aiCreditsIncluded"])
    held = previous["entitlementSnapshot"] if previous and str(previous["planId"]) == str(
        plan_id) else None
    if not isinstance(held, dict) or not isinstance(held.get("featureSlugs"), list):
        return current

    def higher(a, b):
        return -1 if -1 in (a, b) else max(a, b)

    current["featureSlugs"] = sorted({*held["featureSlugs"], *current["featureSlugs"]})
    for key in ("usersLimit", "branchesLimit", "storageLimitGb"):
        current[key] = higher(held.get(key, 0), current[key])
    current["aiCreditsIncluded"] = max(held.get("aiCreditsIncluded", 0),
                                       current["aiCreditsIncluded"])
    return current


def create_onboarding_subscription(engine: Engine, values: dict) -> dict:
    """`values` are subscription columns. A repeated payment id returns the first row."""
    with engine.begin() as conn:
        def one(where, **params):
            return conn.execute(
                text(f'SELECT * FROM subscriptions WHERE {where} AND "deletedAt" IS NULL'
                     ' ORDER BY "createdAt" DESC LIMIT 1'), params,
            ).mappings().first()

        previous = one('"tenantId" = :t', t=values["tenantId"])
        existing = one('"gatewayPaymentId" = :p', p=values["gatewayPaymentId"])
        if existing:
            return dict(existing)

        months = values["durationMonths"]
        snapshot = _snapshot(conn, values["planId"], previous)
        row = {
            **values,
            "subscriptionId": f"SUB-{now_local().year}-{random.randint(100000, 999999)}",
            "status": "active", "paymentStatus": "paid", "autoRenew": True,
            "billingCycle": "monthly" if months == 1 else f"{months} months",
        }
        columns = ", ".join(f'"{key}"' for key in row)
        binds = ", ".join(f":{key}" for key in row)
        saved = dict(conn.execute(
            text(f'INSERT INTO subscriptions ({columns}, "entitlementSnapshot")'
                 f" VALUES ({binds}, CAST(:snapshot AS jsonb)) RETURNING *"),
            {**row, "snapshot": None if snapshot is None else json.dumps(snapshot)},
        ).mappings().one())
        plan_name = conn.execute(
            text('SELECT name FROM plans WHERE id = :id AND "deletedAt" IS NULL'),
            {"id": str(saved["planId"])},
        ).scalar()

    cycle = saved["billingCycle"]
    described = (f"{plan_name.strip()} Plan - {cycle}" if (plan_name or "").strip()
                 else f"Subscription Plan - {cycle}")
    today = now_local()
    with engine.begin() as conn:
        conn.execute(
            text(
                'INSERT INTO subscription_invoices ("tenantId", "subscriptionId", "invoiceNumber",'
                ' "invoiceDate", description, amount, currency, status, "gatewayOrderId",'
                ' "gatewayPaymentId") VALUES (:t, :s, :number, :date, :description, :amount,'
                " :currency, 'paid', :order, :payment)"
            ),
            {"t": str(saved["tenantId"]), "s": str(saved["id"]),
             "number": f"INV-{today.year}-{random.randint(100000, 999999)}", "date": today,
             "description": described, "amount": saved["totalAmount"],
             "currency": saved["currency"], "order": saved["gatewayOrderId"],
             "payment": saved["gatewayPaymentId"]},
        )
    lifecycle_notifications.subscription_paid(
        engine, event="renewed" if previous else "invoice_paid", tenant_id=saved["tenantId"],
        number=saved["subscriptionId"], entity_id=saved["id"],
        amount=float(saved["totalAmount"] or 0), currency=saved["currency"],
        end_date=saved["endDate"],
    )
    return saved
