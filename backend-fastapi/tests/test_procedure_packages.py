"""Procedure packages, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder, differences, director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = ("read", "create", "update", "delete", "status")
PLAN = ("clinical.procedures.read", "clinical.procedures.update")


def run(client, engine):
    clinic = director_clinic(engine, "procedure.packages", GRANTS, PLAN)
    other = director_clinic(engine, "procedure.packages", GRANTS, PLAN)
    t = clinic["tenant"]
    with engine.begin() as c:
        add = lambda sql, **p: scenario._one(c, sql, t=t, **p)
        department = add("INSERT INTO departments (\"tenantId\", name, type) VALUES (:t, 'Skin', 'Clinical')")
        second = add("INSERT INTO departments (\"tenantId\", name, type) VALUES (:t, 'Hair', 'Clinical')")
        procedure = add(
            'INSERT INTO procedure_catalog ("tenantId", code, name, category,'
            ' "estimatedDurationMinutes", "baseCost", "gstPercent") VALUES (:t, \'P1\', \'Peel\','
            " 'Minor', 30, 1000.5, 18)")
        off = add(
            'INSERT INTO procedure_catalog ("tenantId", code, name, category,'
            ' "estimatedDurationMinutes", "baseCost", "isActive") VALUES (:t, \'P2\', \'Off\','
            " 'Minor', 30, 1, false)")
        branch2 = add('INSERT INTO branches ("tenantId", name) VALUES (:t, \'North\')')
        tax = add('INSERT INTO tax_rates ("tenantId", name, "ratePercent") VALUES (:t, \'GST\', 5)')
    branch = clinic["branch"]
    nothing = str(uuid.uuid4())
    call = Recorder(client, "/api/v1/procedures/packages", clinic, names={
        department: "<dept>", second: "<dept2>", procedure: "<peel>", branch: "<main>",
        branch2: "<north>", tax: "<tax>"})
    base = {"code": " pk-1 ", "name": " Glow ", "departmentId": department, "description": " d ",
            "procedureIds": [procedure], "roomCharges": "50", "packagePrice": 900.25,
            "gstPercent": 18, "validityDays": "30", "branchId": branch}
    call("bad id and body 0", "PUT", "/abc", json={"zz": 1})
    call("bad id and body 1", "PATCH", "/abc/status", json={"zz": 1})
    call("empty", "GET")
    call("empty summary", "GET", "/summary")
    call("create", "POST", json=base)
    call("create plain", "POST", json={**base, "code": "PK-2", "name": "Plain", "gstPercent": None,
                                       "departmentId": None, "branchId": branch2})
    call("create taxed", "POST", json={**base, "code": "PK-3", "name": "Taxed", "taxRateId": tax})
    for label, body in {
        "empty": {}, "types": {"code": 1, "name": 2, "procedureIds": "x", "roomCharges": "a",
                               "packagePrice": -1, "validityDays": 1.5, "isActive": "y",
                               "branchId": "z", "gstPercent": 101},
        "no ids": {**base, "procedureIds": []}, "twice": {**base, "procedureIds": [procedure] * 2},
        "unknown": {**base, "x": 1},
    }.items():
        call(f"validation {label}", "POST", json=body)
    call("inactive procedure", "POST", json={**base, "code": "Z1", "name": "Z1", "procedureIds": [off]})
    call("foreign department", "POST", json={**base, "code": "Z2", "name": "Z2", "departmentId": nothing})
    call("foreign branch", "POST", json={**base, "code": "Z3", "name": "Z3", "branchId": other["branch"]})
    call("duplicate code", "POST", json={**base, "code": "PK-1", "name": "Z4"})
    call("duplicate name", "POST", json={**base, "code": "Z5", "name": "GLOW"})
    call("list", "GET")
    call("list filtered", "GET", f"?filter.departmentId={department}&search=glow&sortBy=packagePrice:ASC")
    call("list at branch", "GET", f"?branchId={branch2}")
    call("list bad branch", "GET", "?branchId=1")
    call("list active branch", "GET", who={**scenario.headers(clinic, "director"),
                                           "x-active-branch-id": branch2})
    call("summary", "GET", "/summary")
    glow = call.ids["Glow"]
    call("get", "GET", f"/{glow}")
    call("get foreign", "GET", f"/{glow}", who=scenario.headers(other, "director"))
    call("get bad id", "GET", "/abc")
    call("needs permission", "GET", who="nobody")
    change = {k: v for k, v in base.items() if k != "branchId"}
    call("update same", "PUT", f"/{glow}", json=change)
    call("update", "PUT", f"/{glow}", json={**change, "departmentId": second, "gstPercent": None,
                                            "packagePrice": 500, "isActive": False, "branchId": branch2})
    call("update null branch", "PUT", f"/{glow}", json={**change, "branchId": None})
    call("update tax", "PUT", f"/{glow}", json={**change, "taxRateId": tax})
    call("status", "PATCH", f"/{glow}/status", json={"isActive": True})
    call("status bad", "PATCH", f"/{glow}/status", json={})
    call("delete", "DELETE", f"/{glow}")
    call("delete again", "DELETE", f"/{glow}")
    with engine.connect() as c:
        journal = c.execute(text(
            'SELECT action::text, "oldData", "newData" FROM activity_logs'
            ' WHERE "tenantId" = :t AND "entityId" = :e ORDER BY "createdAt", id'),
            {"t": t, "e": glow}).all()
    call.log.append(("journal", 0, call._clean([list(row) for row in journal])))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_procedure_packages(results):
    assert results["create"][0] == 201
    assert results["create taxed"][1]["data"]["gstPercent"] == 5
    assert results["get foreign"][0] == 404
    assert results["needs permission"][0] == 403
    assert results["delete"][0] == 200 and results["delete again"][0] == 404


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
