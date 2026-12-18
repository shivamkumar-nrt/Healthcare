"""Shared set-up for the biomedical comparison tests."""

from app.common.guards.permissions import PERMISSIONS
from tests.ipd_l_seed import Ipd

GRANTS = tuple(k for k in PERMISSIONS if k.startswith("tenant:biomedical."))
BASE = "/api/v1/biomedical"


def clinic(client, engine, grants=GRANTS) -> Ipd:
    return Ipd(client, engine, base=BASE, grants=grants)


def refusals(s: Ipd, routes) -> None:
    """No token, and a user without any grant, on each (label, method, path)."""
    s("no token", "GET", "/categories", who={"x-tenant-subdomain": s.clinic["slug"]})
    for label, method, path in routes:
        s(f"no permission {label}", method, path, who=s.headers("nobody"), json={})


def person(s: Ipd, key: str, first: str, last: str, *slugs: str) -> str:
    """A staff member of the clinic holding only these permissions, usable as `who=key`."""
    from sqlalchemy import text

    from tests.ipd_l_seed import insert
    with s.engine.begin() as c:
        role = insert(c, "roles", name=f"Role {key}", tenantId=s.tenant)
        for slug in slugs:
            found = c.execute(text("SELECT id FROM permissions WHERE slug = :s"),
                              {"s": slug}).scalar_one()
            c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId")'
                           " VALUES (:r, :p)"), {"r": role, "p": str(found)})
        user = insert(c, "users", email=f"{key}-{role[:8]}@example.test", password="unused",
                      userType="TENANT", tenantId=s.tenant, roleId=role)
        insert(c, "user_profiles", userId=user, firstName=first, lastName=last,
               branchId=s.ids["branch"])
    s.clinic["users"][key] = user
    s.name(key, user)
    return user
