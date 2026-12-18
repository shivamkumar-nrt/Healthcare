"""Clinic holidays, alone and against NestJS. Setup: see test_tax_rates.py."""

import itertools
import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/clinic-holidays"
GRANTS = ("read", "create", "update", "delete")


def _setup(engine):
    """A clinic whose Director may do everything, with two branches and an appointment."""
    clinic = scenario.seed(engine)
    tag = uuid.uuid4().hex[:8]
    with engine.begin() as c:
        role = scenario._one(c, 'INSERT INTO roles (name, "tenantId") VALUES (\'Director\', :t)', t=clinic["tenant"])
        for action in GRANTS:
            slug = f"tenant:holidays:{action}"
            permission = c.execute(text("SELECT id FROM permissions WHERE slug = :s"), {"s": slug}).scalar()
            if not permission:
                permission = scenario._one(
                    c, 'INSERT INTO permissions (slug, permission, "user", feature)'
                       " VALUES (:s, :a, 'tenant', 'holidays')", s=slug, a=action)
            c.execute(text('INSERT INTO role_permissions ("roleId", "permissionId") VALUES (:r, :p)'),
                      {"r": role, "p": str(permission)})
        clinic["users"]["director"] = scenario._one(
            c, 'INSERT INTO users (email, password, "userType", "tenantId", "roleId")'
               " VALUES (:e, 'unused', 'TENANT', :t, :r)",
            e=f"director-{tag}@example.test", t=clinic["tenant"], r=role)
        clinic["branch"] = scenario._one(
            c, 'INSERT INTO branches ("tenantId", name, code, "isPrimary") VALUES'
               " (:t, 'Main', :s, true)", t=clinic["tenant"], s=tag)
    return clinic


def _stable(body):
    """Holidays starting the same day have no tie-break in NestJS, so order them by name."""
    data = body.get("data") if isinstance(body, dict) else None
    if isinstance(data, list) and all(isinstance(v, dict) and "startDate" in v for v in data):
        runs = itertools.groupby(data, key=lambda v: v["startDate"])
        data = [item for _, run_ in runs for item in sorted(run_, key=lambda v: v["name"])]
        return {**body, "data": data}
    return body


def run(client, engine):
    clinic, other = _setup(engine), _setup(engine)
    names = {clinic["branch"]: "<branch>", other["branch"]: "<other-branch>"}
    ids, log = {}, []

    def clean(value):
        if isinstance(value, dict):
            return {k: "<time>" if k in ("createdAt", "updatedAt") else clean(v) for k, v in value.items()}
        if isinstance(value, list):
            return [clean(v) for v in value]
        if isinstance(value, str):
            for real, alias in {**names, **{v: f"<{k}>" for k, v in ids.items()}}.items():
                value = value.replace(real, alias)
        return value

    def call(step, method, path="", who="director", **kwargs):
        headers = scenario.headers(clinic, who) if isinstance(who, str) else who
        response = client.request(method, BASE + path, headers=headers, **kwargs)
        body = response.json()
        data = body.get("data")
        for item in data if isinstance(data, list) else [data]:
            if isinstance(item, dict) and "id" in item:
                ids.setdefault(item["name"], item["id"])
        log.append((step, response.status_code, clean(body)))

    diwali = {"name": " Diwali ", "startDate": "2026-11-08", "endDate": "2026-11-10",
              "holidayType": "Festival", "description": " lights "}
    call("bad id and body 0", "PUT", "/abc", json={"zz": 1})
    call("empty list", "GET")
    call("create", "POST", json=diwali)
    call("create branch", "POST", json={**diwali, "name": "Paint", "branchId": clinic["branch"],
                                        "holidayType": "Maintenance", "repeatsAnnually": True})
    call("create foreign branch", "POST", json={**diwali, "branchId": other["branch"]})
    for label, body in {
        "empty": {}, "types": {**diwali, "name": 1, "startDate": 2, "isActive": "no", "branchId": "x"},
        "format": {**diwali, "startDate": "8/11/2026", "holidayType": "Party"},
        "short": {**diwali, "name": "a"}, "unknown": {**diwali, "tenantId": "z"},
        "backwards": {**diwali, "endDate": "2026-11-01"},
        "month 13": {**diwali, "startDate": "2026-13-01"},
        "feb 30": {**diwali, "startDate": "2026-02-30", "endDate": "2026-03-05"},
    }.items():
        call(f"validation {label}", "POST", json=body)
    call("list", "GET")
    call("list paged", "GET", "?limit=1&page=2&sortBy=name:ASC")
    call("list search", "GET", "?search=diw ali&searchBy=name")
    call("list filter", "GET", "?filter.holidayType=$in:Festival,Other&filter.isActive=true")
    call("list filter not allowed", "GET", "?filter.name=x&sortBy=tenantId:ASC")
    call("list branch filter", "GET", f"?filter.branchId=$eq:{clinic['branch']}")
    call("list bad branch", "GET", "?filter.branchId=abc")
    call("list foreign branch", "GET", f"?filter.branchId={other['branch']}")
    call("list count only", "GET", "?limit=0")
    call("list beyond", "GET", "?page=9&limit=500")
    holiday = ids["Diwali"]
    call("get", "GET", f"/{holiday}")
    call("get branch one", "GET", f"/{ids['Paint']}")
    call("get bad id", "GET", "/12")
    call("get foreign", "GET", f"/{holiday}", who=scenario.headers(other, "director"))
    call("impact", "GET", "/impact?startDate=2026-11-08&endDate=2026-11-10&repeatsAnnually=true")
    call("impact branch", "GET", f"/impact?startDate=2026-11-08&endDate=2026-11-08&branchId={clinic['branch']}")
    call("impact unknown", "GET", "/impact?startDate=2026-11-08&endDate=2026-11-08&x=1")
    call("impact missing", "GET", "/impact")
    call("update to branch", "PUT", f"/{holiday}", json={**diwali, "branchId": clinic["branch"]})
    call("get after update", "GET", f"/{holiday}")
    call("update to all", "PUT", f"/{holiday}", json={**diwali, "isActive": False, "branchId": None})
    call("update incomplete", "PUT", f"/{holiday}", json={"name": "only"})
    call("reader may not", "DELETE", f"/{holiday}", who="reader")
    call("delete", "DELETE", f"/{holiday}")
    call("delete again", "DELETE", f"/{holiday}")
    call("list after", "GET")
    return [(step, status, _stable(body)) for step, status, body in log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_holidays(results):
    assert results["create"][0] == 201 and results["create"][1]["data"]["totalDays"] == 3
    assert results["create foreign branch"][0] == 403
    assert results["get foreign"][0] == 404
    assert results["delete"][0] == 200 and results["delete again"][0] == 404


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    differences = [
        f"--- {step}\n  nest:    {status} {body}\n  fastapi: {results[step][0]} {results[step][1]}"
        for step, status, body in theirs
        if (status, body) != results[step]
    ]
    assert not differences, "\n".join(differences)
