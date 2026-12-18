"""An expired clinic is read-only. Mirrors SubscriptionReadOnlyService."""

import json
import uuid

from fastapi import Request
from sqlalchemy import text

from app.common.filters.errors import forbidden
from app.common.guards.permissions import is_lapsed, latest_subscription
from app.core.tenants import find_tenant, is_operator

MUTATING = {"POST", "PUT", "PATCH", "DELETE"}
RENEWAL_PREFIXES = ("/billing/subscription", "/onboarding/payment/session")


def assert_write_allowed(request: Request, user) -> None:
    path = request.url.path.removeprefix("/api/v1") or "/"
    if request.method not in MUTATING or path.startswith(RENEWAL_PREFIXES):
        return

    with request.app.state.engine.begin() as conn:
        reason = None
        tenant = find_tenant(conn, user.tenant_id)
        billing_id = user.tenant_id
        if is_operator(tenant):
            if tenant["status"] == "suspended":
                reason = "operator_suspended"
            billing_id = tenant["hostTenantId"]
        if reason is None:
            sub = latest_subscription(conn, billing_id)
            if sub and is_lapsed(sub):
                reason = "subscription_expired"
        if reason is None:
            return
        conn.execute(
            text(
                'INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace",'
                ' action, "entityType", "entityId", "newData", "requestId", ip, "userAgent")'
                " VALUES (:tenant, :user, 'tenant', 'STATUS_CHANGE',"
                " 'subscription_read_only_block', :entity, CAST(:data AS jsonb),"
                " :request_id, :ip, :agent)"
            ),
            {
                "tenant": user.tenant_id,
                "user": user.id,
                "entity": user.tenant_id,
                "data": json.dumps({"method": request.method, "path": path, "reason": reason}),
                "request_id": request.headers.get("x-request-id") or str(uuid.uuid4()),
                "ip": request.client.host if request.client else None,
                "agent": request.headers.get("user-agent"),
            },
        )
    # Raised after the block so the audit row is committed, not rolled back.
    raise forbidden(
        "This pharmacy has been suspended by the hospital. It is read-only so its data can be exported."
        if reason == "operator_suspended"
        else "Subscription expired. Tenant access is read-only until renewal."
    )
