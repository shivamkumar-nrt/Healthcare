"""Request validation schemas for announcements."""

import re

from app.core.dto import Field, boolean, one_of, string
from app.core.jsdate import is_iso8601

TYPES = ("info", "warning", "critical")
STATUSES = ("draft", "scheduled", "active", "archived")
AUDIENCES = ("all_users", "admins", "tenants", "specific_role")
SCOPES = ("all_tenants", "selected_tenants")


def _date(key: str) -> Field:
    return Field((is_iso8601, f"{key} must be a valid ISO 8601 date string"), optional=True)


FIELDS = {
    "title": Field(*string("title", 160)),
    "message": Field((lambda v: isinstance(v, str), "message must be a string")),
    "type": Field(*one_of("type", TYPES)),
    "status": Field(*one_of("status", STATUSES)),
    "audience": Field(*one_of("audience", AUDIENCES)),
    # NestJS ANDs its two opposite @ValidateIf conditions, so nothing is ever checked.
    "targetRoleIds": Field(),
    "startAt": _date("startAt"),
    "endAt": _date("endAt"),
    "isPriority": Field(*boolean("isPriority")),
    "showOnLogin": Field(*boolean("showOnLogin")),
    "allowDismiss": Field(*boolean("allowDismiss")),
}

_UUID4 = re.compile(
    r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}", re.IGNORECASE)


def _all_uuid4(value) -> bool:
    values = value if isinstance(value, list) else [value]
    return all(isinstance(v, str) and _UUID4.fullmatch(v) is not None for v in values)


def broadcast_fields(body) -> dict:
    selected = isinstance(body, dict) and body.get("deliveryScope") == "selected_tenants"
    tenant_ids = Field(
        (_all_uuid4, "each value in tenantIds must be a UUID"),
        (lambda v: v not in (None, "", []), "tenantIds should not be empty"),
        (lambda v: isinstance(v, list), "tenantIds must be an array"),
    ) if selected else Field()
    return {"deliveryScope": Field(*one_of("deliveryScope", SCOPES)), "tenantIds": tenant_ids,
            **FIELDS}
