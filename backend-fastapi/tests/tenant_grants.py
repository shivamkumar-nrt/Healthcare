"""Gives a scenario.seed clinic's users further tenant permissions."""

from sqlalchemy import text

from tests import scenario


def grant(engine, clinic: dict, features: dict, kind: str = "editor") -> None:
    """`features` maps a feature to its actions, e.g. {"settings.security": ("read",)}."""
    with engine.begin() as c:
        for feature, actions in features.items():
            for action in actions:
                slug = f"tenant:{feature}:{action}"
                found = c.execute(text("SELECT id FROM permissions WHERE slug = :s"),
                                  {"s": slug}).scalar()
                if not found:
                    found = scenario._one(
                        c, 'INSERT INTO permissions (slug, permission, "user", feature)'
                           " VALUES (:s, :a, 'tenant', :f)", s=slug, a=action, f=feature)
                c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId")'
                               ' SELECT "roleId", :p FROM users WHERE id = :u'
                               " ON CONFLICT DO NOTHING"),
                          {"p": str(found), "u": clinic["users"][kind]})
