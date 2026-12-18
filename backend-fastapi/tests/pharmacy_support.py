"""Shared by the pharmacy parity tests: a clinic with every pharmacy grant and a normaliser."""

import json
import re
import uuid

from sqlalchemy import text

from tests import scenario

PERMISSIONS = json.load(open("app/data/permissions.json", encoding="utf-8"))["permissions"]
SLUGS = tuple(k for k in PERMISSIONS if k.startswith("tenant:pharmacy"))
PLAN = tuple({PERMISSIONS[k]["requirement"]["slug"] for k in SLUGS
              if PERMISSIONS[k]["requirement"]["type"] == "feature"})
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
EMAIL = re.compile(r"-[0-9a-f]{8}@")


def insert(engine, table: str, **values) -> str:
    """One row; returns its id. Table and column names come from the test itself."""
    columns = ", ".join(f'"{k}"' for k in values)
    marks = ", ".join(f":{k}" for k in values)
    params = {k: json.dumps(v) if isinstance(v, dict) else v for k, v in values.items()}
    with engine.begin() as c:
        return str(c.execute(text(f"INSERT INTO {table} ({columns}) VALUES ({marks}) RETURNING id"),
                             params).scalar_one())


def _user(engine, clinic, role_name: str, kind: str, slugs) -> str:
    tenant = clinic["tenant"]
    role = insert(engine, "roles", name=role_name, tenantId=tenant)
    for slug in slugs:
        with engine.connect() as c:
            permission = c.execute(text("SELECT id FROM permissions WHERE slug = :s"),
                                   {"s": slug}).scalar()
        if not permission:
            permission = insert(engine, "permissions", slug=slug, permission=slug.split(":")[-1],
                                user="tenant", feature=slug.split(":")[1])
        with engine.begin() as c:
            c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId")'
                           " VALUES (:r, :p)"), {"r": role, "p": str(permission)})
    clinic["users"][kind] = insert(
        engine, "users", email=f"{kind}-{uuid.uuid4().hex[:8]}@example.test", password="unused",
        userType="TENANT", tenantId=tenant, roleId=role)
    return clinic["users"][kind]


def clinic(engine, plan=PLAN) -> dict:
    """Users: director (tenant wide), checker (a second director), clerk (posted to `north`)."""
    found = scenario.seed(engine, features=plan)
    tenant = found["tenant"]
    found["branch"] = insert(engine, "branches", tenantId=tenant, name="Main",
                             code=uuid.uuid4().hex[:8], isPrimary=True)
    found["north"] = insert(engine, "branches", tenantId=tenant, name="North", code="NTH")
    _user(engine, found, "Director", "director", SLUGS)
    _user(engine, found, "Director", "checker", SLUGS)
    clerk = _user(engine, found, "Clerk", "clerk", SLUGS)
    insert(engine, "user_branch_assignments", tenantId=tenant, userId=clerk,
           branchId=found["north"], isPrimary=True)
    return found


class Recorder:
    """Calls one server and keeps (step, status, body); `log` normalises ids and times."""

    def __init__(self, client, base: str, clinic_: dict, names: dict | None = None):
        self.client, self.base, self.clinic = client, base, clinic_
        self.names = dict(names or {})
        self.names |= {clinic_["tenant"]: "<tenant>", clinic_["branch"]: "<main>",
                       clinic_["north"]: "<north>"}
        self.names |= {v: f"<{k}>" for k, v in clinic_["users"].items()}
        self.raw = []

    def __call__(self, step, method, path="", who="director", **kwargs):
        headers = scenario.headers(self.clinic, who) if isinstance(who, str) else who
        response = self.client.request(method, self.base + path, headers=headers, **kwargs)
        content = response.headers.get("content-type", "")
        body = response.json() if "json" in content else {"content-type": content}
        self.raw.append((step, response.status_code, body))
        return body

    def note(self, step, value):
        """Something read from the database, compared like a response."""
        self.raw.append((step, 0, value))

    @property
    def log(self):
        aliases: dict[str, str] = {}

        def text_(value: str) -> str:
            def alias(match):
                found = match[0]
                if found in self.names:
                    return self.names[found]
                return aliases.setdefault(found, f"<id{len(aliases) + 1}>")
            return EMAIL.sub("-x@", UUID.sub(alias, value))

        def clean(value):
            if isinstance(value, dict):
                return {text_(k): "<time>" if (k.endswith("At") or k == "transactionDate") and value[k] else clean(value[k])
                        for k in sorted(value)}
            if isinstance(value, list):
                return [clean(v) for v in value]
            return text_(value) if isinstance(value, str) else value

        return [(step, status, clean(body)) for step, status, body in self.raw]


def medicine(engine, tenant: str, name: str, code: str, **values) -> str:
    base = {"genericName": name, "category": "Tablet", "manufacturer": "M", "mrp": 20,
            "purchasePrice": 10, "sellingPrice": 18}
    return insert(engine, "pharmacy_medicines", tenantId=tenant, name=name, code=code,
                  **(base | values))
