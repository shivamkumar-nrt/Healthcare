"""A platform (SaaS) admin for tests: an `admin` tenant, a role and an ADMIN user."""

import re
import uuid

from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder


def seed_admin(engine, grants: dict[str, tuple[str, ...]]) -> dict:
    """`grants` maps a feature to its actions, e.g. {"tenant": ("read",)}."""
    tag = uuid.uuid4().hex[:10]
    with engine.begin() as c:
        tenant = scenario._one(
            c, "INSERT INTO tenants (name, type, slug, status) VALUES ('Platform', 'admin', :s, 'active')",
            s=f"platform-{tag}")
        users = {}
        for kind, given in (("director", grants), ("nobody", {})):
            role = scenario._one(c, 'INSERT INTO roles (name, "tenantId") VALUES (:n, :t)',
                                 n=f"Super {kind}", t=tenant)
            for feature, actions in given.items():
                for action in actions:
                    slug = f"admin:{feature}:{action}"
                    found = c.execute(text("SELECT id FROM permissions WHERE slug = :s"),
                                      {"s": slug}).scalar()
                    if not found:
                        found = scenario._one(
                            c, 'INSERT INTO permissions (slug, permission, "user", feature)'
                               " VALUES (:s, :a, 'admin', :f)", s=slug, a=action, f=feature)
                    c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId")'
                                   " VALUES (:r, :p)"), {"r": role, "p": str(found)})
            users[kind] = scenario._one(
                c, 'INSERT INTO users (email, password, "userType", "tenantId", "roleId")'
                   " VALUES (:e, 'unused', 'ADMIN', :t, :r)",
                e=f"{kind}-{tag}@platform.test", t=tenant, r=role)
    return {"tenant": tenant, "slug": "admin", "users": users}


class AdminRecorder(Recorder):
    """Signs requests as the platform admin."""

    def __call__(self, step, method, path="", who="director", **kwargs):
        if isinstance(who, str):
            who = scenario.headers(self.clinic, who, type="ADMIN")
        return super().__call__(step, method, path, who=who, **kwargs)


_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_STAMP = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z")
_NUMBER = re.compile(r"\b(SUB|INV)-\d{4}-\d{6}\b")


def scrub(value, names: dict):
    """Run-specific names, ids, times and numbers, replaced so two runs compare."""
    if isinstance(value, dict):
        return {scrub(k, names): scrub(v, names) for k, v in value.items()}
    if isinstance(value, list):
        return [scrub(v, names) for v in value]
    if isinstance(value, str):
        for real, alias in names.items():
            value = value.replace(real, alias)
        return _NUMBER.sub(r"\1-<n>", _STAMP.sub("<time>", _UUID.sub("<uuid>", value)))
    return value


def rows(engine, names: dict, sql: str, **params) -> list:
    with engine.connect() as c:
        return scrub([list(r) for r in c.execute(text(sql), params)], names)
