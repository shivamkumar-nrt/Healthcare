"""Procedure catalogue, alone and against NestJS. Setup: see test_tax_rates.py."""

import base64
import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder, differences, director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = ("read", "create", "update", "delete", "status", "export")
PLAN = ("clinical.procedures.read", "clinical.procedures.update")


def run(client, engine):
    clinic = director_clinic(engine, "procedure.catalog", GRANTS, PLAN)
    other = director_clinic(engine, "procedure.catalog", GRANTS, PLAN)
    t = clinic["tenant"]
    with engine.begin() as c:
        add = lambda sql, **p: scenario._one(c, sql, t=t, **p)
        department = add("INSERT INTO departments (\"tenantId\", name, type) VALUES (:t, 'Skin', 'Clinical')")
        second = add("INSERT INTO departments (\"tenantId\", name, type) VALUES (:t, 'Hair', 'Clinical')")
        consumable = add(
            'INSERT INTO procedure_consumables ("tenantId", code, name, category, unit, "issuePrice",'
            " \"purchasePrice\") VALUES (:t, 'C-1', 'Gauze', 'Disposable', 'pcs', 2.5, 1)")
        equipment = add(
            'INSERT INTO procedure_equipment_assets ("tenantId", code, name, category)'
            " VALUES (:t, 'E-1', 'Laser', 'Machine')")
    session = str(uuid.uuid4())
    nothing = str(uuid.uuid4())
    call = Recorder(client, "/api/v1/procedures/catalog", clinic, names={
        session: "<session>", department: "<dept>", second: "<dept2>", consumable: "<gauze>", equipment: "<laser>"})
    full = {
        "code": " pr-1 ", "name": "  Peel ", "category": "Minor", "departmentId": department,
        "description": " d ", "estimatedDurationMinutes": 45, "baseCost": 1000.5, "gstPercent": 18,
        "anesthesiaRequired": False, "anesthesiaType": "Local", "consentRequired": True,
        "equipmentRequired": [{"equipmentId": equipment, "label": " Laser ", "quantity": 1}],
        "materialsRequired": [{"consumableId": consumable, "name": "Gauze", "category": "Disposable",
                               "quantity": 3, "unit": "pcs", "unitCost": 2.5, "notes": " n "}],
        "preOpChecklist": [" wash ", " "], "postOpInstructions": ["rest"],
        "sessions": [{"id": session, "name": " First ", "status": "In Progress",
                      "recommendedGapDays": 7}],
    }
    small = {"code": "PR-2", "name": "Scan", "category": "Diagnostic", "departmentId": department,
             "estimatedDurationMinutes": 20, "baseCost": 100, "anesthesiaRequired": True,
             "anesthesiaType": "Local", "consentRequired": False, "equipmentRequired": [],
             "materialsRequired": [], "preOpChecklist": [], "postOpInstructions": []}
    call("bad id and body 0", "PUT", "/abc", json={"zz": 1})
    call("bad id and body 1", "PATCH", "/abc/status", json={"zz": 1})
    call("bad id and body 2", "PATCH", "/abc/sessions", json={"zz": 1})
    call("list seeds default", "GET")
    call("create", "POST", json=full)
    call("create small", "POST", json={**small, "priceIncludesGst": True, "gstPercent": 12,
                                       "name": "Scan, \"A\""})
    for label, body in {
        "empty": {},
        "types": {**small, "code": 1, "category": "x", "estimatedDurationMinutes": 1.5,
                  "baseCost": "1", "anesthesiaRequired": "no", "preOpChecklist": "x",
                  "postOpInstructions": [1, "a" * 256], "equipmentRequired": "x",
                  "materialsRequired": {}, "branchIds": [1]},
        "lines": {**small, "equipmentRequired": [{"label": "", "quantity": 0, "x": 1}],
                  "materialsRequired": [{"name": "n", "category": "no", "quantity": -1,
                                         "unit": "no", "unitCost": "2"}],
                  "sessions": [{"name": "s", "status": "no", "id": "abc",
                                "estimatedDurationMinutes": 0, "recommendedGapDays": 400}]},
        "mixed": {**small, "code": "a", "sacCode": "s" * 21, "tenantId": "z"},
    }.items():
        call(f"validation {label}", "POST", json=body)
    call("no department", "POST", json={**small, "code": "X1", "name": "X1", "departmentId": None})
    call("foreign department", "POST", json={**small, "code": "X2", "name": "X2", "departmentId": nothing})
    call("free text equipment", "POST", json={**small, "code": "X3", "name": "X3",
                                              "equipmentRequired": [{"label": "a", "quantity": 1}]})
    call("foreign consumable", "POST", json={**small, "code": "X4", "name": "X4", "materialsRequired": [
        {**full["materialsRequired"][0], "consumableId": nothing}]})
    call("duplicate code", "POST", json={**small, "code": "pr-1", "name": "Y"})
    call("duplicate name", "POST", json={**small, "code": "Y1", "name": "PEEL"})
    call("list", "GET")
    call("list sorted", "GET", "?sortBy=department.name:ASC&sortBy=name:DESC&search=skin&limit=1")
    call("list filtered", "GET", f"?filter.category=$in:Minor,Major&filter.departmentId={department}")
    call("list at branch", "GET", f"?branchId={clinic['branch']}")
    call("list bad branch", "GET", "?branchId=1")
    call("summary", "GET", "/summary")
    call("materials", "GET", "/material-suggestions?search=gau&limit=5")
    call("materials blank", "GET", "/material-suggestions")
    call("materials bad", "GET", "/material-suggestions?search=a&limit=99&x=1")
    call("equipment", "GET", "/equipment-suggestions?search=las")
    export = call("export", "GET", "/export")["data"]
    log_csv = base64.b64decode(export["base64"]).decode()
    call.log.append(("export rows", 0, log_csv))
    export = call("export searched", "GET", "/export?search=scan&sortBy=name:ASC&filter.category=Minor")["data"]
    call.log.append(("export searched rows", 0, base64.b64decode(export["base64"]).decode()))
    for step in ("export", "export searched"):  # the raw CSV is compared above
        index = next(i for i, entry in enumerate(call.log) if entry[0] == step)
        call.log[index] = (step, call.log[index][1], call.log[index][2]["message"])
    peel = call.ids["Peel"]
    default = call.ids["Aesthetic Consultation"]
    call("get", "GET", f"/{peel}")
    call("get foreign", "GET", f"/{peel}", who=scenario.headers(other, "director"))
    call("get bad id", "GET", "/abc")
    call("needs permission", "GET", who="nobody")
    call("update", "PUT", f"/{peel}", json={**small, "code": "PR-1", "name": "Peel",
                                            "departmentId": second, "isActive": False})
    call("update same", "PUT", f"/{peel}", json={**small, "code": "PR-1", "name": "Peel"})
    call("update clash", "PUT", f"/{peel}", json={**small, "name": "Aesthetic Consultation"})
    call("update default", "PUT", f"/{default}", json={**small, "code": "AEC", "name": "Consult",
                                                       "departmentId": None})
    call("status", "PATCH", f"/{peel}/status", json={"isActive": False})
    call("status bad", "PATCH", f"/{peel}/status", json={"isActive": "no"})
    call("sessions", "PATCH", f"/{peel}/sessions", json={"sessions": [
        {"id": session, "name": "One", "status": "Completed", "description": " "}]})
    call("sessions missing", "PATCH", f"/{peel}/sessions", json={})
    call("delete default", "DELETE", f"/{default}")
    call("delete", "DELETE", f"/{peel}")
    call("delete again", "DELETE", f"/{peel}")
    call("list after", "GET")
    with engine.connect() as c:
        journal = c.execute(text(
            'SELECT action::text, "actorNamespace"::text, "oldData", "newData" FROM activity_logs'
            ' WHERE "tenantId" = :t AND "entityId" = :e ORDER BY "createdAt", id'),
            {"t": t, "e": peel}).all()
    call.log.append(("journal", 0, call._clean([list(row) for row in journal])))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_procedure_catalog(results):
    assert results["create"][0] == 201
    assert results["create"][1]["data"]["totalCost"] == 1180.6
    assert results["get foreign"][0] == 404
    assert results["needs permission"][0] == 403
    assert results["delete default"][0] == 400
    assert results["delete"][0] == 200 and results["delete again"][0] == 404
    assert [row[0] for row in results["journal"][1]][:2] == ["CREATE", "UPDATE"]


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
