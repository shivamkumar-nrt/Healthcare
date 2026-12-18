"""Tenant email templates: one active template per identifier."""

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core.activity import log_activity
from app.common.guards.auth import User
from app.common.filters.errors import forbidden, not_found
from app.core.jsnum import number
from app.common.guards.permissions import assert_permission
from app.common.interceptors.response import iso_utc
from app.modules.email_templates.repository import email_templates_repository as repo
from app.modules.email_templates.entity.email_templates_entity import BRANDING_LIMITS, DATA, FIELDS, OPTIONAL
from app.modules.email_templates.service.email_templates_render_service import normalize_text, render


def _response(row) -> dict:
    return {
        "id": str(row["id"]),
        **{key: row[key] for key in FIELDS},
        "sentCount": row["sentCount"],
        "openRate": number(row["openRate"]),
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _assert_permission(conn: Connection, user: User, action: str) -> None:
    space = "admin" if user.type == "ADMIN" else "tenant"
    assert_permission(conn, user.id, user.type, f"{space}:email_template:{action}",
                      user.tenant_id)
    if not user.tenant_id:
        raise forbidden("Authenticated user does not have tenant scope.")


def _find(conn: Connection, user: User, template_id: str) -> dict:
    row = repo.find_row(conn, user.tenant_id, template_id)
    if not row:
        raise not_found("Email template not found")
    return _response(row)


def list_templates(engine: Engine, user: User, query: dict):
    with engine.connect() as conn:
        _assert_permission(conn, user, "read")
        rows, meta, links = repo.paginate_templates(conn, query, user.tenant_id)
    return [_response(row) for row in rows], meta, links


def get_template(engine: Engine, user: User, template_id: str) -> dict:
    with engine.connect() as conn:
        _assert_permission(conn, user, "read")
        return _find(conn, user, template_id)


def _deactivate(conn: Connection, user: User, identifier: str) -> None:
    repo.deactivate(conn, user.tenant_id, identifier)


def create_template(request: Request, user: User, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        _assert_permission(conn, user, "create")
        values = {key: dto.get(key) for key in FIELDS}
        for key in ("name", "subject", "category", "status", *OPTIONAL):
            if values[key] is not None:
                values[key] = values[key].strip()
        for key in OPTIONAL:
            values[key] = values[key] or None
        if values["isActive"]:
            _deactivate(conn, user, values["identifier"])
        values["tenantId"] = user.tenant_id
        template_id = repo.insert(conn, values)
        created = _find(conn, user, str(template_id))
        log_activity(conn, request, user, "CREATE", "email_template", created["id"], None,
                     created)
    return created


def _save(conn: Connection, user: User, new: dict, stamp) -> dict:
    """As save() does it: the entity is compared with the row as it is now, after the blanket
    deactivation, and the updatedAt it was loaded with is written back."""
    current = _find(conn, user, new["id"])
    changed = [k for k in FIELDS if new[k] != current[k]]
    if changed:
        repo.update(conn, new["id"], {k: new[k] for k in changed}, stamp)
    return new


def update_template(request: Request, user: User, template_id: str, dto: dict) -> dict:
    with request.app.state.engine.begin() as conn:
        _assert_permission(conn, user, "update")
        old = _find(conn, user, template_id)
        stamp = repo.loaded_stamp(conn, template_id)
        new = dict(old)
        for key in FIELDS:
            if key not in dto:
                continue
            value = dto[key]
            if key in ("name", "subject", "category", "status", *OPTIONAL):
                value = value.strip()  # null fails here, as it does in NestJS
            new[key] = (value or None) if key in OPTIONAL else value
        if new["isActive"]:
            _deactivate(conn, user, new["identifier"])
        saved = _save(conn, user, new, stamp)
        log_activity(conn, request, user, "UPDATE", "email_template", saved["id"], old, saved)
    return saved


def activate_template(request: Request, user: User, template_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        _assert_permission(conn, user, "update")
        old = _find(conn, user, template_id)
        stamp = repo.loaded_stamp(conn, template_id)
        _deactivate(conn, user, old["identifier"])
        saved = _save(conn, user, {**old, "isActive": True, "status": "active"}, stamp)
        log_activity(conn, request, user, "STATUS_CHANGE", "email_template", saved["id"], old,
                     saved)
    return saved


def delete_template(request: Request, user: User, template_id: str) -> dict:
    with request.app.state.engine.begin() as conn:
        _assert_permission(conn, user, "delete")
        old = _find(conn, user, template_id)
        repo.soft_delete(conn, template_id)
        log_activity(conn, request, user, "DELETE", "email_template", template_id, old, None)
    return {"deleted": True}


def list_identifiers(engine: Engine, user: User) -> list[dict]:
    with engine.connect() as conn:
        _assert_permission(conn, user, "read")
    return [
        {**item, "variables": [*DATA["commonVariables"],
                               *DATA["identifierVariables"].get(item["identifier"], [])]}
        for item in DATA["metadata"].values()
    ]


def list_layout_presets(engine: Engine, user: User) -> list[dict]:
    with engine.connect() as conn:
        _assert_permission(conn, user, "read")
    return [{k: preset[k] for k in ("key", "label", "description")}
            for preset in DATA["layouts"].values()]


def _branding(conn: Connection, tenant_id: str) -> dict:
    row = repo.branding_row(conn, tenant_id)
    limits = BRANDING_LIMITS
    result = {}
    for key, limit in limits.items():
        value = row[key] or DATA["defaultBranding"][key]
        result[key] = None if value is None else normalize_text(value, limit)
    return result


def preview_template(engine: Engine, user: User, dto: dict) -> dict:
    with engine.begin() as conn:
        _assert_permission(conn, user, "read")
        branding = _branding(conn, user.tenant_id)
    return render(dto, branding)
