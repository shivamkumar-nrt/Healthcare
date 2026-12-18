"""A Director holding several features' permissions, with the plan slugs they need."""

from sqlalchemy import text

from app.common.guards.permissions import PERMISSIONS
from tests import scenario
from tests.harness import director_clinic


def clinic_with(engine, *slugs: str) -> dict:
    plan = tuple({PERMISSIONS[s]["requirement"]["slug"] for s in slugs})
    clinic = director_clinic(engine, "settings.general", (), plan)
    with engine.begin() as c:
        role = c.execute(text('SELECT "roleId" FROM users WHERE id = :u'),
                         {"u": clinic["users"]["director"]}).scalar_one()
        for slug in slugs:
            _, feature, action = slug.split(":")
            permission = c.execute(
                text("SELECT id FROM permissions WHERE slug = :s"), {"s": slug}).scalar()
            if not permission:
                permission = scenario._one(
                    c, 'INSERT INTO permissions (slug, permission, "user", feature)'
                       " VALUES (:s, :a, 'tenant', :f)", s=slug, a=action, f=feature)
            c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId")'
                           " VALUES (:r, :p)"), {"r": role, "p": str(permission)})
    return clinic
