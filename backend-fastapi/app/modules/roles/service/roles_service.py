"""Clinic roles. Port of roles.service.ts, shared with the pharmacy's own administration
(`realm="pharmacy"`), which sees and shapes pharmacy roles only."""

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core.activity import log_activity
from app.common.guards.auth import User
from app.core.branches import TENANT_ADMIN_ROLES
from app.common.filters.errors import bad_request, not_found
from app.core.setup_guide_live import publish_for_tenant
from app.common.guards.permissions import assert_permission
from app.core.pharmacy_roles import (PHARMACY_ADMIN_ROLE_NAME, is_pharmacy_role_permission,
                                     role_scope)
from app.common.interceptors.response import iso_utc
from app.modules.roles.repository import roles_repository as repo
from app.modules.roles.entity.roles_entity import ADMIN_ONLY, HIDDEN_IN_BRANCH, ROLE_SCOPED


def _realm_is_pharmacy(user: User, realm: str | None) -> bool:
    return realm == "pharmacy" and user.type != "ADMIN"


def _authorize(conn: Connection, user: User, action: str, realm: str | None) -> None:
    if user.type == "ADMIN":
        key = f"admin:role:{action}"
    elif _realm_is_pharmacy(user, realm):
        key = f"tenant:pharmacy.roles:{action}"
    else:
        key = f"tenant:role:{action}"
    assert_permission(conn, user.id, user.type, key, user.tenant_id)


def _namespace(user: User) -> str:
    return "admin" if user.type == "ADMIN" else "tenant"


def _branch_workspace(request: Request) -> bool:
    return bool(request.headers.get("x-tenant-branch-slug"))


def _hidden(slug: str) -> bool:
    return slug.startswith(HIDDEN_IN_BRANCH)


def _permission(row) -> dict:
    return {"id": str(row["id"]), "slug": row["slug"], "user": row["user"],
            "feature": row["feature"], "permission": row["permission"],
            "description": row["description"]}


def _permissions_of(conn: Connection, role_ids: list[str]) -> dict[str, list]:
    return repo.permissions_of(conn, role_ids)


def _response(row, permissions: list) -> dict:
    return {
        "id": str(row["id"]), "name": row["name"], "description": row["description"],
        "isPrimary": row["isPrimary"], "scope": role_scope(row["scope"]),
        "tenantId": str(row["tenantId"]) if row["tenantId"] else None,
        "createdAt": iso_utc(row["createdAt"]), "updatedAt": iso_utc(row["updatedAt"]),
        "userCount": row["userCount"], "permissions": [_permission(p) for p in permissions],
    }


def _find(conn: Connection, user: User, role_id: str, realm: str | None):
    row = repo.find_role(conn, role_id, user.tenant_id)
    # A hospital role is "not found" to the pharmacy, rather than "forbidden".
    if not row or (_realm_is_pharmacy(user, realm) and role_scope(row["scope"]) != "pharmacy"):
        raise not_found("Role not found")
    return row


def list_roles(request: Request, user: User, query: dict, realm: str | None = None):
    with request.app.state.engine.connect() as conn:
        _authorize(conn, user, "read", realm)
        where, params = [ROLE_SCOPED], {"tenant": user.tenant_id}
        if _realm_is_pharmacy(user, realm):
            where.append("r.scope = 'pharmacy'")
        rows, meta, links = repo.paginate_roles(conn, query, where, params)
        permissions = _permissions_of(conn, [str(r["id"]) for r in rows])
    data = [_response(r, permissions.get(str(r["id"]), [])) for r in rows]
    if _branch_workspace(request):
        kept = [r for r in data if (r["name"] or "").strip().lower() not in TENANT_ADMIN_ROLES]
        for role in kept:
            role["permissions"] = [p for p in role["permissions"] if not _hidden(p["slug"])]
        meta["totalItems"] = max(0, meta["totalItems"] - (len(data) - len(kept)))
        meta["itemCount"] = len(kept)
        data = kept
    return data, meta, links


def get_role(request: Request, user: User, role_id: str, realm: str | None = None) -> dict:
    with request.app.state.engine.connect() as conn:
        _authorize(conn, user, "read", realm)
        row = _find(conn, user, role_id, realm)
        return _response(row, _permissions_of(conn, [role_id]).get(str(row["id"]), []))


def _assert_name_unique(conn: Connection, name: str, tenant_id: str, exclude=None) -> None:
    found = repo.name_owner(conn, name, tenant_id)
    if found and str(found) != str(exclude):
        raise bad_request("Role name already exists in this tenant.")


def _resolve_permissions(conn: Connection, request: Request, user: User, slugs: list,
                         scope: str, realm: str | None) -> list:
    namespace = _namespace(user)
    unique = [s for s in dict.fromkeys(slug.strip() for slug in slugs) if s]
    if not unique:
        raise bad_request("At least one permission must be selected.")
    if namespace == "tenant":
        def refuse(found: list, reason: str) -> None:
            if found:
                raise bad_request(f"{reason}: {', '.join(found)}")

        refuse([s for s in unique if s in ADMIN_ONLY],
               "Tenant Admin only permissions cannot be assigned to custom roles")
        if _branch_workspace(request):
            refuse([s for s in unique if _hidden(s)],
                   "Branch workspace permissions cannot be assigned to custom roles")
        if scope == "pharmacy":
            refuse([s for s in unique if not is_pharmacy_role_permission(s)],
                   "Pharmacy roles can only hold pharmacy permissions")
        if _realm_is_pharmacy(user, realm):
            held = repo.held_slugs(conn, user.id, user.tenant_id)
            refuse([s for s in unique if s not in held],
                   "You cannot grant permissions you do not hold")
    rows = repo.permissions_by_slugs(conn, unique, namespace)
    if len(rows) != len(unique):
        found = {r["slug"] for r in rows}
        invalid = ", ".join(s for s in unique if s not in found)
        raise bad_request(f"Invalid permission slugs for {namespace} namespace: {invalid}")
    return rows


def _link(conn: Connection, role_id: str, permissions: list) -> None:
    for permission in permissions:
        repo.link_permission(conn, role_id, str(permission["id"]))


def _reload(conn: Connection, user: User, role_id: str) -> dict:
    row = repo.find_role(conn, role_id, user.tenant_id)
    if not row:
        raise not_found("Role not found")
    return _response(row, _permissions_of(conn, [role_id]).get(str(row["id"]), []))


def create_role(request: Request, user: User, body: dict, realm: str | None = None) -> dict:
    with request.app.state.engine.begin() as conn:
        _authorize(conn, user, "create", realm)
        _assert_name_unique(conn, body["name"], user.tenant_id)
        scope = "pharmacy" if _realm_is_pharmacy(user, realm) else "emr"
        permissions = _resolve_permissions(conn, request, user, body["permissionSlugs"], scope,
                                           realm)
        role_id = repo.insert_role(conn, body["name"].strip(),
                                   (body.get("description") or "").strip() or None,
                                   user.tenant_id, scope)
        _link(conn, role_id, permissions)
        created = _reload(conn, user, role_id)
        log_activity(conn, request, user, "CREATE", "role", role_id, None, created)
    publish_for_tenant(user.tenant_id)
    return created


def update_role(request: Request, user: User, role_id: str, body: dict,
                realm: str | None = None) -> dict:
    with request.app.state.engine.begin() as conn:
        _authorize(conn, user, "update", realm)
        row = _find(conn, user, role_id, realm)
        admin_name = (row["name"] or "").strip().lower()
        if user.type == "ADMIN" and row["isPrimary"] == 1:
            raise bad_request("Predefined roles are locked and cannot be edited or deleted.")
        if row["isPrimary"] == 1 and admin_name in TENANT_ADMIN_ROLES:
            raise bad_request("The owner super admin role is locked and cannot be edited.")
        if row["isPrimary"] == 1 and admin_name == PHARMACY_ADMIN_ROLE_NAME.lower():
            raise bad_request("The Pharmacy Admin role is locked and cannot be edited.")

        role_id = str(row["id"])
        held = _permissions_of(conn, [role_id]).get(role_id, [])
        previous = {
            key: str(value) if key in ("id", "tenantId") and value else value
            for key, value in row.items() if key != "userCount"
        } | {"deletedAt": None, "permissions": [
            {**_permission(p), "createdAt": None, "updatedAt": None, "deletedAt": None}
            for p in held
        ]}

        name, description = row["name"], row["description"]
        if body.get("name") and body["name"].strip().lower() != name.lower():
            _assert_name_unique(conn, body["name"], row["tenantId"], role_id)
            name = body["name"].strip()
        if "description" in body:
            description = (body["description"] or "").strip() or None
        slugs = body.get("permissionSlugs")
        if slugs is not None:
            permissions = _resolve_permissions(conn, request, user, slugs,
                                               role_scope(row["scope"]), realm)
            repo.unlink_except(conn, role_id, [str(p["id"]) for p in permissions])
            _link(conn, role_id, permissions)
        if (name, description) != (row["name"], row["description"]):
            repo.update_role(conn, role_id, user.tenant_id, name, description)
        updated = _reload(conn, user, role_id)
        log_activity(conn, request, user, "UPDATE", "role", role_id, previous, updated)
    publish_for_tenant(user.tenant_id)
    return updated


def delete_role(request: Request, user: User, role_id: str, realm: str | None = None) -> dict:
    with request.app.state.engine.begin() as conn:
        _authorize(conn, user, "delete", realm)
        row = _find(conn, user, role_id, realm)
        if row["isPrimary"] == 1:
            raise bad_request("Predefined roles are locked and cannot be edited or deleted.")
        if row["userCount"] > 0:
            raise bad_request("Cannot delete role while users are assigned to it.")
        role_id = str(row["id"])
        repo.delete_role(conn, role_id, user.tenant_id)
        # TypeORM's remove() clears the id before the journal reads it.
        log_activity(conn, request, user, "DELETE", "role", None, {
            "name": row["name"], "description": row["description"]}, None)
    publish_for_tenant(user.tenant_id)
    return {"deleted": True}


def list_permissions(request: Request, user: User, realm: str | None = None) -> dict:
    with request.app.state.engine.connect() as conn:
        _authorize(conn, user, "read", realm)
        namespace = _namespace(user)
        rows = repo.list_permissions(conn, namespace)
    if namespace == "tenant":
        pharmacy, branch = _realm_is_pharmacy(user, realm), _branch_workspace(request)
        rows = [r for r in rows if r["slug"] not in ADMIN_ONLY
                and (not pharmacy or is_pharmacy_role_permission(r["slug"]))
                and (not branch or not _hidden(r["slug"]))]
    return {"namespace": namespace, "permissions": [_permission(r) for r in rows]}
