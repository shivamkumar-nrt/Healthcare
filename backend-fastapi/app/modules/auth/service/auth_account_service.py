"""The signed-in user's own profile and sessions. Port of the rest of AuthService."""

import base64
import hashlib
import logging
import os
import re
from datetime import datetime
from pathlib import Path

from app.core import sessions
from app.core.clock import iso
from app.common.filters.errors import bad_request, forbidden, not_found
from app.common.guards.permissions import _enabled_features, is_lapsed, latest_subscription
from app.common.interceptors.response import iso_utc
from app.common.pipes.upload_check import check_known_upload
from app.core.tenants import OPERATOR_TYPE, find_tenant, is_operator
from app.modules.auth.repository import auth_repository as repo
from app.modules.auth.entity.auth_entity import PROFILE_FIELDS
from app.modules.auth.service.auth_tokens_service import sign_in_slug

logger = logging.getLogger("klinivate")


def _check_avatar(data_url: str) -> None:
    """UPLOAD_SNIFF: the bytes must be the image type the data URL declares."""
    match = re.fullmatch(r"data:(image/[A-Za-z+]+);base64,(.+)", data_url, re.DOTALL)
    if match:
        from app.core.storage import _decode
        check_known_upload(_decode(match[2]), match[1])


def _subscription_state(conn, tenant_id) -> tuple[bool, bool]:
    """(active, read only) of the subscription the clinic runs on."""
    tenant = find_tenant(conn, tenant_id)
    sub = latest_subscription(conn, tenant["hostTenantId"] if is_operator(tenant) else tenant_id)
    if not sub:
        return False, False
    active = (sub["status"] == "active" and sub["paymentStatus"] == "paid"
              and sub["startDate"] <= datetime.now() <= sub["endDate"])
    return active, is_lapsed(sub)


def profile(engine, user_id) -> dict:
    with engine.connect() as conn:
        user = repo.user_by_id(conn, user_id)
        if not user:
            raise bad_request("User not found")
        details = repo.profile_row(conn, user["id"])
        permissions = []
        if user["role"]:
            permissions = repo.role_permission_slugs(conn, user["role"]["id"])
        features, active, read_only = set(), True, False
        if user["userType"] == "TENANT" and user["tenantId"]:
            features = _enabled_features(conn, user["tenantId"])
            active, read_only = _subscription_state(conn, user["tenantId"])

    tenant, role = user["tenant"], user["role"]
    operator = bool(tenant and tenant["type"] == OPERATOR_TYPE and tenant["hostTenantId"])
    status = tenant["status"] if tenant else None
    return {
        "id": user["id"],
        "email": user["email"],
        "userType": user["userType"],
        "isActive": user["isActive"],
        "tenantId": user["tenantId"],
        "roleId": None if user["roleId"] is None else str(user["roleId"]),
        "tenant": None if not tenant else {
            "id": tenant["id"],
            "slug": sign_in_slug(tenant) or tenant["slug"],
            "name": tenant["name"],
            "status": status,
            "isPharmacyOperator": operator,
            "hostTenantName": tenant["hostName"] if operator else None,
        },
        "appScope": "pharmacy" if role and role["scope"] == "pharmacy" else "emr",
        "tenantStatus": status,
        "requiresPaymentGate": user["userType"] == "TENANT"
        and status in ("pending_payment", "payment_review"),
        "subscriptionActive": active,
        "subscriptionReadOnlyMode": read_only,
        "role": {"id": role["id"], "name": role["name"]} if role else None,
        "permissionSlugs": sorted(permissions),
        "planFeatureSlugs": sorted(features),
        "profile": None if not details else {key: details[key] for key in PROFILE_FIELDS},
        "passwordChangedAt": iso(user["passwordChangedAt"]),
        "lastLoginAt": iso(user["lastLoginAt"]),
        "createdAt": iso_utc(user["createdAt"]),
        "updatedAt": iso_utc(user["updatedAt"]),
        "deletedAt": iso_utc(user["deletedAt"]),
    }


def _uploads(tenant_id: str) -> Path:
    return Path(os.getcwd()) / "public" / tenant_id / "uploads"


def save_base64_image(data: str, tenant_id: str) -> str:
    """Writes a data: URL under the clinic's folder; returns its public path."""
    match = re.fullmatch(r"data:image/([A-Za-z+]+);base64,(.+)", data)
    if not match:
        raise ValueError("Invalid base64 data")
    extension = "svg" if match[1] == "svg+xml" else match[1]
    # Buffer.from(..., 'base64'): stops at '=', skips anything else unknown.
    encoded = re.sub(r"[^A-Za-z0-9+/]", "", match[2].split("=")[0].translate(
        str.maketrans("-_", "+/")))
    if len(encoded) % 4 == 1:
        encoded = encoded[:-1]
    content = base64.b64decode(encoded + "=" * (-len(encoded) % 4))
    name = f"{hashlib.sha256(content).hexdigest()[:16]}.{extension}"
    folder = _uploads(tenant_id)
    folder.mkdir(parents=True, exist_ok=True)
    (folder / name).write_bytes(content)
    return f"/public/uploads/{name}"


def delete_upload(url: str, tenant_id: str) -> None:
    """Deletes only inside the clinic's own uploads folder: the stored URL is client text."""
    relative = url.removeprefix("/public/uploads/")
    if relative == url or not relative:
        return
    try:
        folder = _uploads(tenant_id).resolve()
        path = (folder / relative).resolve()
        if path.is_relative_to(folder) and path.is_file():
            path.unlink()
    except (OSError, ValueError):
        logger.warning("Failed to delete an old upload for tenant %s", tenant_id)


def update_profile(engine, user_id, changes: dict) -> dict:
    with engine.connect() as conn:
        user = repo.user_by_id(conn, user_id)
        if not user:
            raise bad_request("User not found")
        current = repo.profile_row(conn, user["id"])
    tenant_id = user["tenantId"] or "admin"
    changes = dict(changes)
    avatar = changes.get("avatar")
    if avatar and avatar.startswith("data:image/"):
        _check_avatar(avatar)
        old = (current or {}).get("avatar")
        if old and old.startswith("/public/"):
            delete_upload(old, tenant_id)
        changes["avatar"] = save_base64_image(avatar, tenant_id)

    with engine.begin() as conn:
        if not current:
            values = {key: changes.get(key) for key in PROFILE_FIELDS}
            values["firstName"] = values["firstName"] or ""
            values["lastName"] = values["lastName"] or ""
            repo.insert_profile(conn, user["id"], values)
        else:
            # Keys are the DTO's own field names; only changed values are written.
            values = {k: v for k, v in changes.items() if current[k] != v}
            if values:
                repo.update_profile(conn, current["id"], values)
    return profile(engine, user_id)


def _session_owner(conn, user_id) -> dict:
    user = repo.user_by_id(conn, user_id)
    if not user or user["userType"] == "PATIENT":
        raise forbidden("Session management is not available for this account.")
    return user


def list_sessions(engine, user_id, query: dict, current_id):
    with engine.connect() as conn:
        user = _session_owner(conn, user_id)
    return sessions.list_active(engine, query, user["id"], current_id)


def revoke_session(engine, user_id, session_id: str, current_id, context) -> dict:
    if current_id and session_id == current_id:
        raise bad_request("This is the session you are using. Sign out to end it.")
    with engine.begin() as conn:
        user = _session_owner(conn, user_id)
        count = sessions.revoke_session(
            conn, session_id=session_id, owner_id=user["id"], reason="self_revoked",
            actor=user, context=context,
        )
    if not count:
        raise not_found("Session not found or already ended.")
    return {"revokedCount": count}


def revoke_others(engine, user_id, current_id, context) -> dict:
    with engine.begin() as conn:
        user = _session_owner(conn, user_id)
        count = sessions.revoke_all(
            conn, user_id=user["id"], reason="self_revoked_others", actor=user,
            context=context, except_id=current_id,
        )
    return {"revokedCount": count}
