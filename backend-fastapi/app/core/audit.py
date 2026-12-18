"""ActivityLogService.log for callers that have no signed-in request user yet
(sign-in, password flows, sessions)."""

import json
import uuid
from dataclasses import dataclass

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.activity import mask

NIL_USER_ID = "00000000-0000-0000-0000-000000000000"


@dataclass(frozen=True)
class AuditContext:
    request_id: str | None = None
    ip: str | None = None
    user_agent: str | None = None
    trusted_device_token: str | None = None


def audit_context(request: Request) -> AuditContext:
    """buildAuditRequestContext."""
    headers = request.headers
    return AuditContext(
        request_id=headers.get("x-request-id"),
        ip=request.client.host if request.client else None,
        user_agent=headers.get("user-agent"),
        trusted_device_token=headers.get("x-trusted-device-token"),
    )


def namespace(user_type: str | None) -> str:
    return {"ADMIN": "admin", "PATIENT": "patient", None: "system"}.get(user_type, "tenant")


def record(conn: Connection, context: AuditContext | None, *, tenant_id, actor_id,
           actor_type: str | None, action: str, entity_type: str, entity_id,
           old=None, new=None) -> None:
    """`actor_type` None records the SYSTEM namespace (nobody was identified)."""
    context = context or AuditContext()
    conn.execute(
        text(
            'INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace", action,'
            ' "entityType", "entityId", "oldData", "newData", "requestId", ip, "userAgent")'
            " VALUES (:tenant, :user, :namespace, :action, :type, :entity,"
            " CAST(:old AS jsonb), CAST(:new AS jsonb), :request_id, :ip, :agent)"
        ),
        {
            "tenant": None if tenant_id is None else str(tenant_id),
            "user": str(actor_id),
            "namespace": namespace(actor_type),
            "action": action,
            "type": entity_type,
            "entity": None if entity_id is None else str(entity_id),
            "old": None if old is None else json.dumps(mask(old)),
            "new": None if new is None else json.dumps(mask(new)),
            "request_id": context.request_id
            if context.request_id is not None else str(uuid.uuid4()),
            "ip": context.ip,
            "agent": context.user_agent,
        },
    )
