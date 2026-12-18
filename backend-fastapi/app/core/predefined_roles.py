"""The roles a new clinic starts with. Port of tenant-predefined-role-bootstrap.util.ts.

The matrix itself is generated from the NestJS constants
(scripts/export_onboarding_data.ts) into app/data/predefined_roles.json.
"""

import json
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.filters.errors import bad_request
from app.core.pharmacy_roles import is_pharmacy_role_permission

_DATA = json.loads(
    (Path(__file__).parents[1] / "data" / "predefined_roles.json").read_text(encoding="utf-8")
)
TENANT_ADMIN_ROLE_NAME = _DATA["tenantAdmin"]


def create_tenant_predefined_roles(conn: Connection, tenant_id, *, include_tenant_admin=True,
                                   pharmacy_only=False) -> list[dict]:
    permissions = {
        row.slug: row.id
        for row in conn.execute(text(
            'SELECT id, slug FROM permissions WHERE "user" = \'tenant\' AND "deletedAt" IS NULL'
        ))
    }
    if not permissions:
        raise bad_request("Tenant permissions are not configured in the system.")

    pharmacy_slugs = [s for s in permissions if is_pharmacy_role_permission(s)]
    configs = []
    for config in _DATA["roles"]:
        name = config["name"]
        if pharmacy_only and name != _DATA["pharmacyAdmin"]:
            continue
        if name == TENANT_ADMIN_ROLE_NAME:
            if not include_tenant_admin:
                continue
            slugs = list(permissions)
        elif name == _DATA["pharmacyAdmin"]:
            slugs = pharmacy_slugs
        else:
            slugs = [s for s in config["permissionSlugs"] if s in permissions]
        configs.append((config, slugs))

    roles = []
    for config, slugs in configs:
        role_id = conn.execute(
            text(
                'INSERT INTO roles (name, description, "tenantId", "isPrimary", scope)'
                " VALUES (:name, :description, :tenant, 1, :scope) RETURNING id"
            ),
            {"name": config["name"], "description": config["description"],
             "tenant": str(tenant_id), "scope": config["scope"]},
        ).scalar_one()
        if slugs:
            conn.execute(
                text('INSERT INTO role_permissions ("roleId", "permissionId") VALUES (:r, :p)'),
                [{"r": role_id, "p": permissions[slug]} for slug in slugs],
            )
        roles.append({"id": role_id, "name": config["name"]})
    return roles


def find_tenant_admin_role(roles: list[dict]) -> dict | None:
    return next((r for r in roles if r["name"] == TENANT_ADMIN_ROLE_NAME), None)


def find_branch_admin_role(roles: list[dict]) -> dict | None:
    for name in (_DATA["branchAdmin"], "Branch Admin", _DATA["admin"]):
        found = next((r for r in roles if r["name"].strip().lower() == name.lower()), None)
        if found:
            return found
    return None
