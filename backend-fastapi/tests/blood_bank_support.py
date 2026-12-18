"""Shared by the blood bank tests: a clinic that may do everything, and a recorder
whose logs from two servers can be compared.

    def run(client, engine):
        clinic = bb.seed(engine)
        call = bb.Recorder(client, clinic)
        bank = call("create bank", "POST", "/banks", json={"name": "Main"})["data"]
        ...
        return call.log
"""

import re
import time
import uuid
from datetime import datetime

from sqlalchemy import text

from app.common.guards.permissions import PERMISSIONS
from tests import scenario

BASE = "/api/v1/blood-bank"
SLUGS = sorted(k for k in PERMISSIONS if k.startswith("tenant:blood_bank."))
FEATURES = sorted({PERMISSIONS[k]["requirement"]["slug"] for k in SLUGS
                   if PERMISSIONS[k]["requirement"].get("slug")})


def one(engine, sql: str, **params) -> str:
    """INSERT ... returning the new id."""
    with engine.begin() as c:
        return scenario._one(c, sql, **params)


def rows(engine, sql: str, **params) -> list[list]:
    with engine.connect() as c:
        return [list(r) for r in c.execute(text(sql), params).all()]


def seed_user(engine, clinic: dict, key: str, slugs=SLUGS, first: str | None = None) -> str:
    """A tenant user holding exactly `slugs`; added to clinic["users"][key]."""
    with engine.begin() as c:
        tag = uuid.uuid4().hex[:8]
        role = scenario._one(c, 'INSERT INTO roles (name, "tenantId") VALUES (:n, :t)',
                             n=f"{key}-{tag}", t=clinic["tenant"])
        if slugs:
            added = c.execute(text(
                'INSERT INTO role_permissions ("roleId", "permissionId")'
                " SELECT :r, id FROM permissions WHERE slug = ANY(:s)"),
                {"r": role, "s": list(slugs)}).rowcount
            assert added == len(slugs), "the database is missing blood bank permissions"
        user = scenario._one(
            c, 'INSERT INTO users (email, password, "userType", "tenantId", "roleId")'
               " VALUES (:e, 'unused', 'TENANT', :t, :r)",
            e=f"{key}-{tag}@example.test", t=clinic["tenant"], r=role)
        c.execute(text('INSERT INTO user_profiles ("userId", "firstName", "lastName")'
                       " VALUES (:u, :f, 'Staff')"), {"u": user, "f": first or key.title()})
    clinic["users"][key] = user
    return user


def seed(engine, features=None) -> dict:
    """A clinic with every blood bank feature. `director` and `checker` hold every
    blood bank permission (two, for maker/checker rules); `nobody` holds none."""
    clinic = scenario.seed(engine, features=tuple(FEATURES if features is None else features))
    seed_user(engine, clinic, "director")
    seed_user(engine, clinic, "checker")
    tag = uuid.uuid4().hex[:8]
    clinic["branch"] = one(
        engine, 'INSERT INTO branches ("tenantId", name, code, "isPrimary") VALUES'
                " (:t, 'Main', :code, true)", t=clinic["tenant"], code=tag)
    return clinic


def patient(engine, clinic: dict, name: str = "Pat Ient") -> str:
    number = f"P-{uuid.uuid4().hex[:10]}"
    found = one(engine, 'INSERT INTO patients ("fullName", "patientNumber") VALUES (:n, :no)',
                n=name, no=number)
    with engine.begin() as c:
        c.execute(text('INSERT INTO patient_tenant_links ("patientId", "tenantId")'
                       " VALUES (:p, :t)"), {"p": found, "t": clinic["tenant"]})
    return found


_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_STAMP = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)")
_TOKEN = re.compile(r"(?<![\w-])[A-Za-z0-9_-]{32}(?![\w-])")


def _stamp(match) -> str:
    """Server-made times differ between runs; times the test sent stay as they are, so a
    time-zone slip still shows."""
    value = datetime.fromisoformat(match[0].replace("Z", "+00:00"))
    hours = (value.timestamp() - time.time()) / 3600
    if abs(hours) < 0.2:
        return "<now>"
    return match[0] if value.microsecond == 0 else f"<now{hours:+.0f}h>"


class Recorder:
    """Calls one server under /api/v1/blood-bank, keeps (step, status, body) with ids,
    server times, QR tokens and the clinic's tag replaced. Returns the raw body."""

    def __init__(self, client, clinic: dict):
        self.client, self.clinic, self.log, self.ids = client, clinic, [], {}

    def alias(self, value, name: str) -> None:
        self.ids[str(value)] = f"<{name}>"

    def clean(self, value):
        if isinstance(value, dict):
            return {k: self.clean(value[k]) for k in sorted(value)}
        if isinstance(value, list):
            return [self.clean(v) for v in value]
        if not isinstance(value, str):
            return value
        value = value.replace(self.clinic["slug"].removeprefix("clinic-"), "<tag>")
        value = _UUID.sub(
            lambda m: self.ids.setdefault(m[0], f"<id{len(self.ids)}>"), value)
        value = _STAMP.sub(_stamp, value)
        return _TOKEN.sub(lambda m: "<token>" if any(c.isdigit() for c in m[0]) else m[0], value)

    def __call__(self, step, method, path="", who="director", **kwargs):
        headers = scenario.headers(self.clinic, who) if isinstance(who, str) else who
        response = self.client.request(method, BASE + path, headers=headers, **kwargs)
        if "json" in response.headers.get("content-type", ""):
            body = response.json()
        else:
            body = response.text
        assert all(step != s for s, _, _ in self.log), f"duplicate step {step}"
        self.log.append((step, response.status_code, self.clean(body)))
        return body
