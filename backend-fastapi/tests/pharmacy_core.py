"""Shared by the pharmacy_core tests: a clinic with pharmacy rights and a two-server run."""

import json
import os
import re
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.config import Settings
from app.main import create_app
from tests import scenario
from tests.clinic_grants import clinic_with
from tests.harness import differences
from tests.tenant_grants import grant

BASE = "/api/v1/pharmacy"
SLUGS = tuple(f"tenant:pharmacy.{s}" for s in (
    "inventory:stock", "inventory:expiry", "inventory:purchase", "dispensing:issue", "costs:read",
    "accounting:read", "batches:update"))
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
_STAMP = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z")


def app_fixture():
    return create_app(Settings(os.environ["TEST_DATABASE_URL"], scenario.SECRET, "soft",
                               frozenset({"klinivate.com"})))


def clinic(engine, *slugs):
    """The director holds every pharmacy slug; `reader` holds stock but not costs."""
    made = clinic_with(engine, *SLUGS, *slugs)
    grant(engine, made, {"pharmacy.inventory": ("stock",)}, "reader")
    return made


def sql(engine, statement, **params):
    with engine.begin() as c:
        result = c.execute(text(statement), params)
        return result.scalar() if result.returns_rows else None


def add(engine, table, **values):
    columns = ", ".join(f'"{k}"' for k in values)
    marks = ", ".join(f":{k}" for k in values)
    return str(sql(engine, f"INSERT INTO {table} ({columns}) VALUES ({marks}) RETURNING id",
                   **{k: json.dumps(v) if isinstance(v, dict) else v for k, v in values.items()}))


class Calls:
    """Records (step, status, body), with ids and times replaced so two runs compare."""

    def __init__(self, client, clinic, names=None):
        self.client, self.clinic, self.log = client, clinic, []
        self.names = {clinic["tenant"]: "<tenant>", clinic["branch"]: "<main>", **(names or {})}

    def clean(self, value):
        if isinstance(value, dict):
            return {k: self.clean(v) for k, v in value.items()}
        if isinstance(value, list):
            return [self.clean(v) for v in value]
        if isinstance(value, str):
            value = _UUID.sub(lambda m: self.names.get(m[0], "<uuid>"), value)
            return _STAMP.sub("<time>", value)
        return value

    def __call__(self, step, method, path="", who="director", clinic=None, headers=None, **kwargs):
        sent = scenario.headers(clinic or self.clinic, who) | (headers or {})
        response = self.client.request(method, BASE + path, headers=sent, **kwargs)
        try:
            body = response.json()
        except ValueError:
            body = {"raw": response.text[:200]}
        self.log.append((step, response.status_code, self.clean(body)))
        return body.get("data") if isinstance(body, dict) else body

    def journal(self, engine, step="journal"):
        with engine.connect() as c:
            rows = c.execute(text(
                'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
                ' WHERE "tenantId" = :t ORDER BY "createdAt", id'),
                {"t": self.clinic["tenant"]}).all()
        self.log.append((step, 0, self.clean([list(r) for r in rows])))

    def rows(self, engine, step, statement):
        """Database state after the calls, scoped by :t."""
        with engine.connect() as c:
            found = c.execute(text(statement), {"t": self.clinic["tenant"]}).all()
        self.log.append((step, 0, self.clean([[str(v) for v in r] for r in found])))


def results_of(run, app):
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def compare(run, app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, ours)
    assert not report, report[:6000]


def new_id():
    return str(uuid.uuid4())
