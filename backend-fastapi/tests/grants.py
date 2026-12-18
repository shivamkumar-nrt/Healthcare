"""Extra helpers for module tests that need several permission features."""

import uuid

from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder


def grant(engine, clinic: dict, who: str, *keys: str) -> None:
    """Gives the user's role each `tenant:<feature>:<action>` key."""
    with engine.begin() as c:
        role = c.execute(text('SELECT "roleId" FROM users WHERE id = :u'),
                         {"u": clinic["users"][who]}).scalar_one()
        for slug in keys:
            _, feature, action = slug.split(":")
            permission = c.execute(text("SELECT id FROM permissions WHERE slug = :s"),
                                   {"s": slug}).scalar()
            if not permission:
                permission = scenario._one(
                    c, 'INSERT INTO permissions (slug, permission, "user", feature)'
                       " VALUES (:s, :a, 'tenant', :f)", s=slug, a=action, f=feature)
            c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId")'
                           " VALUES (:r, :p)"), {"r": str(role), "p": str(permission)})


def _is_uuid(value) -> bool:
    try:
        return isinstance(value, str) and len(value) == 36 and bool(uuid.UUID(value))
    except ValueError:
        return False


class DeepRecorder(Recorder):
    """Also aliases ids nested anywhere in a response, in the order they appear."""

    def _clean(self, value):
        if isinstance(value, dict):
            for key, item in value.items():
                if (key == "id" or key.endswith("Id")) and _is_uuid(item) \
                        and item not in self.names and item not in self.ids.values():
                    self.ids[f"{key}{len(self.ids)}"] = item
        return super()._clean(value)
