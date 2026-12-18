"""settings/payment-gateway: the clinic's gateway, or the platform's for admins."""

import os

from app.common.guards.auth import User
from app.common.interceptors.response import iso_utc
from app.core.setup_guide_live import publish_for_tenant
from app.modules.settings.dto.payment import FIELDS
from app.modules.settings.entity.payment import KEYS, SECRETS, TABLE
from app.modules.settings.repository import base as store
from app.modules.settings.repository import payment as repo
from app.modules.settings.service import base


def tenant_row(conn, tenant_id: str):
    existing = store.find_row(conn, TABLE, tenant_id)
    if existing:
        return existing
    values = {"tenantId": tenant_id, "razorpayEnabled": True, "razorpayTestMode": True}
    public = os.environ.get("DEFAULT_TENANT_RAZORPAY_PUBLISHABLE_KEY", "").strip()
    private = os.environ.get("DEFAULT_TENANT_RAZORPAY_SECRET_KEY", "").strip()
    if public and private:
        values |= {"razorpayPublishableKey": public, "razorpaySecretKey": private}
    return store.insert_row(conn, TABLE, values)


def platform_row(conn):
    """The oldest row, as NestJS picks the platform's gateway."""
    row = repo.oldest_row(conn)
    return row or store.insert_row(conn, TABLE, {"tenantId": None})


def _row_for(conn, user: User):
    base.assert_own(conn, user, "admin:setting:read",
                    "tenant:settings.payment-gateway:read")
    if user.type == "ADMIN" or not user.tenant_id:
        return platform_row(conn)
    return tenant_row(conn, user.tenant_id)


def response(row) -> dict:
    return {
        "id": str(row["id"]),
        "razorpayEnabled": row["razorpayEnabled"],
        "razorpayTestMode": row["razorpayTestMode"],
        "razorpayPublishableKey": row["razorpayPublishableKey"],
        "razorpaySecretConfigured": bool(row["razorpaySecretKey"]),
        "razorpayWebhookSecretConfigured": bool(row["razorpayWebhookSecret"]),
        "stripeEnabled": row["stripeEnabled"],
        "stripeTestMode": row["stripeTestMode"],
        "stripePublishableKey": row["stripePublishableKey"],
        "stripeSecretConfigured": bool(row["stripeSecretKey"]),
        "stripeWebhookSecretConfigured": bool(row["stripeWebhookSecret"]),
        "defaultCurrency": row["defaultCurrency"],
        "statementDescriptor": row["statementDescriptor"],
        "supportPhone": row["supportPhone"],
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def get_gateway(engine, user: User) -> dict:
    with engine.begin() as conn:
        return response(_row_for(conn, user))


def update(engine, user: User, dto: dict) -> dict:
    changes = dict(dto)
    for key in ("statementDescriptor", "defaultCurrency"):
        if key in changes:  # NestJS calls toUpperCase() on an explicit null, which fails
            changes[key] = changes[key].upper().strip()
    for key in KEYS:
        if key in changes:
            changes[key] = changes[key].strip()
    kept = [key for key in SECRETS if changes.get(key) == ""]
    for key in kept:
        del changes[key]
    with engine.begin() as conn:
        base.assert_own(conn, user, "admin:setting:update",
                        "tenant:settings.payment-gateway:update")
        row = (platform_row(conn) if user.type == "ADMIN" or not user.tenant_id
               else tenant_row(conn, user.tenant_id))
        full = response(store.save_row(conn, TABLE, row, changes))
    if user.type != "ADMIN" and user.tenant_id:
        publish_for_tenant(user.tenant_id)
    # NestJS assigns the whole DTO instance over the row, so the reply holds only what
    # was sent, and a secret that was not sent reads as not configured. A secret sent
    # as "" is dropped from the DTO first and so still reports the stored one.
    for key in FIELDS:
        if key in changes or key in kept:
            continue
        if key in SECRETS:
            full[SECRETS[key]] = False
        elif key == "supportPhone":
            full[key] = None
        else:
            del full[key]
    return full
