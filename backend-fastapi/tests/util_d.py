"""Helpers for scenarios whose answers carry nested generated ids."""

import os
import re
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder, differences

_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")

_TAG = re.compile(r"-[0-9a-f]{8}@example\.test")


class Rec(Recorder):
    """Every id the scenario did not name becomes <uuid>."""

    def _clean(self, value):
        value = super()._clean(value)
        if not isinstance(value, str):
            return value
        return _TAG.sub("-<tag>@example.test", _UUID.sub("<uuid>", value))

    def rows(self, engine, step, sql, **params):
        """A database side effect, logged like a response."""
        with engine.connect() as c:
            found = [[self._clean(v if v is None or isinstance(v, (bool, int, str, dict, list))
                                  else str(v)) for v in row]
                     for row in c.execute(text(sql), params)]
        self.log.append((step, 0, found))
        return found


def one(engine, sql, **params) -> str:
    with engine.begin() as c:
        return scenario._one(c, sql, **params)


def run_sql(engine, sql, **params) -> None:
    with engine.begin() as c:
        c.execute(text(sql), params)


def member(engine, clinic, key, role, branch=None, permissions=(), first=None, last="Test",
           **profile) -> str:
    """A staff user with a role of this name; `key` is its name in `clinic['users']`."""
    tag = uuid.uuid4().hex[:8]
    with engine.begin() as c:
        t = clinic["tenant"]
        role_id = c.execute(text('SELECT id FROM roles WHERE "tenantId" = :t AND name = :n'
                                 ' AND "deletedAt" IS NULL'), {"t": t, "n": role}).scalar()
        if not role_id:
            role_id = scenario._one(c, 'INSERT INTO roles (name, "tenantId") VALUES (:n, :t)',
                                    n=role, t=t)
        for slug in permissions:
            found = c.execute(text("SELECT id FROM permissions WHERE slug = :s"), {"s": slug}).scalar()
            if not found:
                feature, action = slug.split(":")[1:]
                found = scenario._one(
                    c, 'INSERT INTO permissions (slug, permission, "user", feature)'
                       " VALUES (:s, :a, 'tenant', :f)", s=slug, a=action, f=feature)
            c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId") VALUES (:r, :p)'
                           " ON CONFLICT DO NOTHING"), {"r": str(role_id), "p": str(found)})
        user = scenario._one(
            c, 'INSERT INTO users (email, password, "userType", "tenantId", "roleId") VALUES'
               " (:e, 'unused', 'TENANT', :t, :r)", e=f"{key}-{tag}@example.test", t=t, r=str(role_id))
        fields = {"userId": user, "firstName": first or key.title(), "lastName": last,
                  "branchId": branch, **profile}
        names = ", ".join(f'"{k}"' for k in fields)
        c.execute(text(f"INSERT INTO user_profiles ({names}) VALUES"
                       f" ({', '.join(':' + k for k in fields)})"), fields)
    clinic["users"][key] = user
    return user


def both(app, run):
    """(our results by step, function comparing them with NestJS)."""
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def assert_same_as_nest(app, run, results):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
