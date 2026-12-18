"""settings/general and settings/branding: two views of one branding_settings row."""

from fastapi import Request

from app.core.activity import log_activity
from app.common.guards.auth import User
from app.common.interceptors.response import iso_utc
from app.core.storage import delete_file_by_url, save_base64_image
from app.modules.settings.entity.general import BRANDING_KEYS, TABLE
from app.modules.settings.repository import base as store
from app.modules.settings.service import base


def general_response(row) -> dict:
    return {
        "id": str(row["id"]),
        "tenantId": str(row["tenantId"]),
        "clinicName": row["appName"],
        "tagline": row["tagline"],
        "description": row["description"],
        "primaryColor": row["primaryColor"],
        "secondaryColor": row["secondaryColor"],
        "accentColor": row["accentColor"],
        "logoUrl": row["logoUrl"],
        "faviconUrl": row["faviconUrl"],
        "phoneNumber": row["phoneNumber"],
        "emailAddress": row["supportEmail"],
        "website": row["website"],
        "timezone": row["timezone"],
        "language": row["language"],
        "currency": row["currency"],
        "dateFormat": row["dateFormat"],
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def branding_response(row) -> dict:
    return {
        "id": str(row["id"]),
        "tenantId": str(row["tenantId"]),
        **{key: row[key] for key in BRANDING_KEYS},
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _general_changes(row, dto: dict, tenant_id: str) -> dict:
    changes = {}
    for key in ("logoUrl", "faviconUrl"):
        if key not in dto:
            continue
        value = dto[key]
        if value and value.startswith("data:image/"):
            delete_file_by_url(row[key], tenant_id)
            changes[key] = save_base64_image(value, tenant_id)
        elif value == "":
            delete_file_by_url(row[key], tenant_id)
            changes[key] = None
        else:
            changes[key] = value or None
    # NestJS calls trim() on an explicit null, which fails.
    if "clinicName" in dto:
        changes["appName"] = changes["metaTitle"] = dto["clinicName"].strip()
    if "tagline" in dto:
        changes["tagline"] = dto["tagline"].strip()
    if "description" in dto:
        changes["description"] = changes["metaDescription"] = dto["description"].strip() or None
    for key in ("primaryColor", "secondaryColor", "accentColor"):
        if key in dto:
            changes[key] = dto[key]
    if "phoneNumber" in dto:
        changes["phoneNumber"] = dto["phoneNumber"].strip() or None
    if "emailAddress" in dto:
        changes["supportEmail"] = dto["emailAddress"].strip().lower()
    if "website" in dto:
        changes["website"] = dto["website"].strip() or None
    for key in ("timezone", "language", "dateFormat"):
        if key in dto:
            changes[key] = dto[key].strip()
    if "currency" in dto:
        changes["currency"] = dto["currency"].strip().upper()
    return changes


def update_general(request: Request, user: User, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        base.assert_own(conn, user, "admin:setting:update", "tenant:settings.general:update")
        row = store.get_or_create(conn, TABLE, user.tenant_id)
        old = general_response(row)
        row = store.save_row(conn, TABLE, row, _general_changes(row, dto, user.tenant_id))
        new = general_response(row)
        log_activity(conn, request, user, "UPDATE", "general_setting", new["id"], old, new)
    return new


def update_branding(request: Request, user: User, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        base.assert_own(conn, user, "admin:setting:update", "tenant:settings.branding:update")
        row = store.get_or_create(conn, TABLE, user.tenant_id)
        old = branding_response(row)
        changes = dict(dto)
        for key in ("logoUrl", "faviconUrl"):
            value = changes.get(key)
            if value and value.startswith("data:image/"):
                delete_file_by_url(row[key], user.tenant_id)
                changes[key] = save_base64_image(value, user.tenant_id)
            elif value == "":
                delete_file_by_url(row[key], user.tenant_id)
        row = store.save_row(conn, TABLE, row, changes)
        # NestJS assigns the whole DTO instance over the entity, so a field that was not
        # sent is missing from the reply (the nullable ones read as null).
        nullable = ("description", "metaDescription", "logoUrl", "faviconUrl")
        full = branding_response(row)
        new = {k: v if k in changes or k not in BRANDING_KEYS else None
               for k, v in full.items()
               if k in changes or k in nullable or k not in BRANDING_KEYS}
        log_activity(conn, request, user, "UPDATE", "branding_setting", new["id"], old, new)
    return new


def current_general(engine, user: User) -> dict:
    with engine.begin() as conn:
        base.assert_own(conn, user, "admin:setting:read", "tenant:settings.general:read")
        return general_response(store.get_or_create(conn, TABLE, user.tenant_id))


def current_branding(engine, user: User) -> dict:
    with engine.begin() as conn:
        base.assert_own(conn, user, "admin:setting:read", "tenant:settings.branding:read")
        return branding_response(store.get_or_create(conn, TABLE, user.tenant_id))


def public_general(engine, slug: str):
    with engine.begin() as conn:
        tenant_id = store.tenant_id_by_slug(conn, slug)
        return tenant_id and general_response(store.get_or_create(conn, TABLE, tenant_id))


def public_branding(engine, slug: str):
    with engine.connect() as conn:
        tenant_id = store.tenant_id_by_slug(conn, slug)
        row = store.find_row(conn, TABLE, tenant_id) if tenant_id else None
    return branding_response(row) if row else None
