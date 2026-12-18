"""The audit trail. Port of ActivityLogService.log for tenant mutations."""

import json
import uuid

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.engine import Connection

# activity-log.util.ts
SENSITIVE = frozenset((
    "password",
    "passwordHash",
    "token",
    "accessToken",
    "refreshToken",
    "secret",
    "privateKey",
    "apiKey",
    "emailPassword",
    "smsAuthToken",
    "whatsappAccessToken",
    "whatsappWebhookVerifyToken",
    "pushServerKey",
    "pushServiceAccountJson",
    "authToken",
    "serverKey",
    "serviceAccountJson",
    "webhookVerifyToken",
    "customerMobile",
    "deliveryAddress",
    "dateOfBirth",
    "governmentPhotoId",
    "indemnityInsurer",
    "indemnityValidTill",
    "emergencyContactName",
    "emergencyContactPhone",
    "emergencyContactRelation",
    "declarationSignedName",
    "policyNumber",
))


# NestJS masks a response holding Date objects, which journals each of them as {}.
DATES = ("createdAt", "updatedAt")


def log_activity(conn: Connection, request: Request, user, action: str, entity_type: str,
                 entity_id: str, old, new) -> None:
    """Written in the caller's transaction, so a failed change leaves no entry."""
    conn.execute(
        text(
            'INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace", action,'
            ' "entityType", "entityId", "oldData", "newData", "requestId", ip, "userAgent")'
            " VALUES (:tenant, :user, :namespace, :action, :type, :entity,"
            " CAST(:old AS jsonb), CAST(:new AS jsonb), :request_id, :ip, :agent)"
        ),
        {
            "tenant": user.tenant_id,
            "user": user.id,
            "namespace": {"ADMIN": "admin", "PATIENT": "patient"}.get(user.type, "tenant"),
            "action": action,
            "type": entity_type,
            "entity": entity_id,
            "old": None if old is None else json.dumps(mask(old)),
            "new": None if new is None else json.dumps(mask(new)),
            "request_id": request.headers.get("x-request-id") or str(uuid.uuid4()),
            "ip": request.client.host if request.client else None,
            "agent": request.headers.get("user-agent"),
        },
    )


def mask(value):
    if isinstance(value, dict):
        return {k: "[REDACTED]" if k in SENSITIVE else {} if k in DATES else mask(v)
                for k, v in value.items()}
    if isinstance(value, list):
        return [mask(v) for v in value]
    return value
