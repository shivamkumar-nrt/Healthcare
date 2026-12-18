"""settings/security."""

from fastapi import Request

from app.core.activity import log_activity
from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.common.interceptors.response import iso_utc
from app.modules.settings.entity.security import KEYS, TABLE
from app.modules.settings.repository import base as store
from app.modules.settings.service import base


def response(row) -> dict:
    return {
        "id": str(row["id"]),
        "tenantId": str(row["tenantId"]),
        **{key: row[key] for key in KEYS},
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def get_settings(request: Request, user: User) -> dict:
    with request.app.state.engine.begin() as conn:
        base.assert_own(conn, user, "admin:setting:read", "tenant:settings.security:read")
        return response(store.get_or_create(conn, TABLE, user.tenant_id))


def update(request: Request, user: User, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        base.assert_own(conn, user, "admin:setting:update", "tenant:settings.security:update")
        row = store.get_or_create(conn, TABLE, user.tenant_id)
        old = response(row)
        # NestJS merges the whole DTO instance over the row, so these two rules only see
        # what this request sent.
        if dto.get("require2FA") and not (
                dto.get("allow2FAApp") or dto.get("allow2FASMS") or dto.get("allow2FAEmail")):
            raise bad_request("At least one two-factor authentication method must be enabled"
                              " when 2FA is required.")
        if dto.get("requireSpecialChars") and not (dto.get("allowedSpecialChars") or "").strip():
            raise bad_request(
                "Allowed special characters are required when special characters are enforced.")
        row = store.save_row(conn, TABLE, row, dto)
        full = response(row)
        # Likewise the reply holds only what was sent (and the one nullable column).
        new = {k: v for k, v in full.items() if k not in KEYS or k in dto}
        new["passwordExpirationDays"] = dto.get("passwordExpirationDays")
        log_activity(conn, request, user, "UPDATE", "security_setting", new["id"], old, new)
    return new
