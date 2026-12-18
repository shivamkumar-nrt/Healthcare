"""activity_logs rows whose tenant differs from the caller's (platform-admin actions)."""

import json
import uuid

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.activity import mask

_NAMESPACE = {"ADMIN": "admin", "PATIENT": "patient"}


def write_log(conn: Connection, request: Request, user, tenant_id, action: str,
              entity_type: str, entity_id, old, new) -> None:
    """`old` / `new` are stored as given: run `mask` over raw rows first."""
    conn.execute(
        text(
            'INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace", action,'
            ' "entityType", "entityId", "oldData", "newData", "requestId", ip, "userAgent")'
            " VALUES (:tenant, :user, :namespace, :action, :type, :entity,"
            " CAST(:old AS jsonb), CAST(:new AS jsonb), :request_id, :ip, :agent)"
        ),
        {
            "tenant": tenant_id,
            "user": user.id,
            "namespace": _NAMESPACE.get(user.type, "tenant"),
            "action": action,
            "type": entity_type,
            "entity": entity_id,
            "old": None if old is None else json.dumps(old),
            "new": None if new is None else json.dumps(new),
            "request_id": request.headers.get("x-request-id") or str(uuid.uuid4()),
            "ip": request.client.host if request.client else None,
            "agent": request.headers.get("user-agent"),
        },
    )


__all__ = ["mask", "write_log"]
