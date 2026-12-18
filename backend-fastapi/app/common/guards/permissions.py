"""RBAC and plan entitlement. Mirrors PermissionEnforcementService.

The catalogue in data/permissions.json is generated from the NestJS source by
scripts/export_constants.ts; do not edit it by hand.
"""

import json
from datetime import datetime
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.filters.errors import ApiError, forbidden
from app.core.tenants import find_tenant, is_operator

_DATA = json.loads(
    (Path(__file__).parents[2] / "data" / "permissions.json").read_text("utf-8")
)
PERMISSIONS: dict = _DATA["permissions"]
FEATURE_TITLES: dict = _DATA["featureTitles"]
DENIED = "Permission denied"


def latest_subscription(conn: Connection, tenant_id) -> dict | None:
    row = conn.execute(
        text(
            'SELECT status, "paymentStatus", "startDate", "endDate", "planId",'
            ' "entitlementSnapshot" FROM subscriptions'
            ' WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'
            ' ORDER BY "createdAt" DESC LIMIT 1'
        ),
        {"tenant": str(tenant_id)},
    ).mappings().first()
    return dict(row) if row else None


def is_lapsed(sub: dict) -> bool:
    """Expired: readable, not writable. Dates are app-written local wall-clock."""
    return sub["status"] in ("expired", "overdue") or (
        sub["status"] == "active"
        and sub["paymentStatus"] == "paid"
        and sub["endDate"] < datetime.now()
    )


def _enabled_features(conn: Connection, tenant_id) -> set[str]:
    tenant = find_tenant(conn, tenant_id)
    billing_id = tenant["hostTenantId"] if is_operator(tenant) else tenant_id
    sub = latest_subscription(conn, billing_id)
    if not sub:
        return set()
    active = (
        sub["status"] == "active"
        and sub["paymentStatus"] == "paid"
        and sub["startDate"] <= datetime.now() <= sub["endDate"]
    )
    if not (active or is_lapsed(sub)):
        return set()

    snapshot = sub["entitlementSnapshot"]
    if isinstance(snapshot, dict) and isinstance(snapshot.get("featureSlugs"), list):
        slugs = {s for s in snapshot["featureSlugs"] if isinstance(s, str) and s}
    else:
        slugs = set(
            conn.execute(
                text(
                    "SELECT f.slug FROM plans p"
                    ' JOIN plan_features pf ON pf."planId" = p.id'
                    ' JOIN features f ON f.id = pf."featureId"'
                    ' WHERE p.id = :plan AND p."deletedAt" IS NULL'
                    ' AND f."deletedAt" IS NULL AND f."isActive" IS NOT FALSE'
                ),
                {"plan": str(sub["planId"])},
            ).scalars()
        )
    if not slugs:
        return set()
    # The platform-wide kill switch applies even to a bought snapshot.
    switched_off = set(
        conn.execute(
            text('SELECT slug FROM features WHERE "isActive" = false AND "deletedAt" IS NULL')
        ).scalars()
    )
    return slugs - switched_off


def assert_permission(conn: Connection, user_id, user_type: str, key: str, tenant_id) -> None:
    required = PERMISSIONS[key]
    if user_type != ("ADMIN" if required["user"] == "admin" else "TENANT"):
        raise forbidden(DENIED)

    row = conn.execute(
        text(
            'SELECT "userType"::text AS "userType", "isActive", "tenantId", "roleId" FROM users'
            ' WHERE id = :id AND "deletedAt" IS NULL'
        ),
        {"id": user_id},
    ).mappings().first()
    if not row or row["userType"] != user_type or not row["isActive"]:
        raise forbidden(DENIED)
    if user_type == "TENANT" and (
        not row["tenantId"] or not tenant_id or str(row["tenantId"]) != tenant_id
    ):
        raise forbidden(DENIED)

    granted = conn.execute(
        text(
            "SELECT 1 FROM roles r"
            ' JOIN role_permissions rp ON rp."roleId" = r.id'
            ' JOIN permissions p ON p.id = rp."permissionId"'
            ' WHERE r.id = :role AND r."deletedAt" IS NULL AND p."deletedAt" IS NULL'
            ' AND p."user"::text = :actor AND p.feature::text = :feature'
            " AND p.permission::text = :permission LIMIT 1"
        ),
        {
            "role": row["roleId"],
            "actor": required["user"],
            "feature": required["feature"],
            "permission": required["permission"],
        },
    ).first()
    if not granted:
        raise forbidden(DENIED)

    if user_type != "TENANT":
        return
    requirement = required["requirement"]
    if requirement["type"] == "essential":
        return
    if requirement["type"] == "denied" or not tenant_id:
        raise forbidden(DENIED)
    slug = requirement["slug"]
    if slug not in _enabled_features(conn, tenant_id):
        raise forbidden(
            f"{FEATURE_TITLES.get(slug, slug)} is not included in your current plan."
            " Ask your administrator to enable it."
        )


def assert_any_permission(conn: Connection, user, keys: tuple[str, ...]) -> None:
    """OR semantics. A plan refusal keeps its own reason after "Permission denied"."""
    allowed, plan_reason = False, None
    for key in keys:
        try:
            assert_permission(conn, user.id, user.type, key, user.tenant_id)
            allowed = True
        except ApiError as error:
            if error.message != DENIED:
                plan_reason = plan_reason or error.message
    if not allowed:
        raise forbidden(f"{DENIED}. {plan_reason}" if plan_reason else DENIED)
