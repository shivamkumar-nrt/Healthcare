"""Shared by module tests: a full-access clinic, and a recorder that makes two runs comparable."""

import uuid

from sqlalchemy import text

from tests import scenario


def director_clinic(engine, feature: str, actions: tuple[str, ...],
                    plan: tuple[str, ...] = ("administration.settings",)) -> dict:
    """A clinic whose Director holds `tenant:<feature>:<action>`, with a main branch."""
    clinic = scenario.seed(engine, features=plan)
    tag = uuid.uuid4().hex[:8]
    with engine.begin() as c:
        role = scenario._one(c, "INSERT INTO roles (name, \"tenantId\") VALUES ('Director', :t)",
                             t=clinic["tenant"])
        for action in actions:
            slug = f"tenant:{feature}:{action}"
            permission = c.execute(text("SELECT id FROM permissions WHERE slug = :s"), {"s": slug}).scalar()
            if not permission:
                permission = scenario._one(
                    c, 'INSERT INTO permissions (slug, permission, "user", feature)'
                       " VALUES (:s, :a, 'tenant', :f)", s=slug, a=action, f=feature)
            c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId") VALUES (:r, :p)'),
                      {"r": role, "p": str(permission)})
        clinic["users"]["director"] = scenario._one(
            c, 'INSERT INTO users (email, password, "userType", "tenantId", "roleId")'
               " VALUES (:e, 'unused', 'TENANT', :t, :r)",
            e=f"director-{tag}@example.test", t=clinic["tenant"], r=role)
        clinic["branch"] = scenario._one(
            c, 'INSERT INTO branches ("tenantId", name, code, "isPrimary") VALUES'
               " (:t, 'Main', :code, true)", t=clinic["tenant"], code=tag)
    return clinic


class Recorder:
    """Calls one server and keeps (step, status, body) with ids and times replaced."""

    def __init__(self, client, base: str, clinic: dict, names: dict | None = None):
        self.client, self.base, self.clinic = client, base, clinic
        self.names, self.ids, self.log = names or {}, {}, []

    def _clean(self, value):
        if isinstance(value, dict):
            return {k: "<time>" if k in ("createdAt", "updatedAt") else self._clean(v)
                    for k, v in value.items()}
        if isinstance(value, list):
            return [self._clean(v) for v in value]
        if isinstance(value, str):
            for real, alias in {**self.names, **{v: f"<{k}>" for k, v in self.ids.items()}}.items():
                value = value.replace(real, alias)
        return value

    def __call__(self, step, method, path="", who="director", **kwargs):
        headers = scenario.headers(self.clinic, who) if isinstance(who, str) else who
        response = self.client.request(method, self.base + path, headers=headers, **kwargs)
        body = response.json()
        data = body.get("data")
        for item in data if isinstance(data, list) else [data]:
            if isinstance(item, dict) and "id" in item:
                name = item.get("name") or item.get("title") or "row"
                while self.ids.setdefault(name, item["id"]) != item["id"]:
                    name += "+"  # two rows may share a name
        self.log.append((step, response.status_code, self._clean(body)))
        return body


def _paths(a, b, at=""):
    """Only the places where two responses differ."""
    if isinstance(a, dict) and isinstance(b, dict):
        for key in sorted(a.keys() | b.keys()):
            yield from _paths(a.get(key, "<absent>"), b.get(key, "<absent>"), f"{at}.{key}")
    elif isinstance(a, list) and isinstance(b, list) and len(a) == len(b):
        for index, (x, y) in enumerate(zip(a, b)):
            yield from _paths(x, y, f"{at}[{index}]")
    elif a != b:
        yield f"{at}: nest={str(a)[:200]!r} fastapi={str(b)[:200]!r}"


def differences(theirs, ours: dict) -> str:
    return "\n".join(
        f"--- {step} {line}"
        for step, status, body in theirs
        for line in _paths([status, body], list(ours[step]))
    )
