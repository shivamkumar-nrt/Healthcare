"""Medical masters, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.grants import DeepRecorder, grant
from tests.harness import differences, director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

FEATURES = ("diagnoses", "chief-complaints", "symptoms", "allergies", "pre-op-checklists",
            "post-op-instructions")
ACTIONS = ("read", "create", "update", "delete", "import")
NAMED = ("chief-complaints", "symptoms", "symptom-locations", "symptom-durations", "allergies",
         "pre-op-checklists", "post-op-instructions")
PLAN = ("clinical.medical-masters.read", "clinical.medical-masters.update")


def _clinic(engine):
    clinic = director_clinic(engine, "medical-masters.diagnoses", (), PLAN)
    grant(engine, clinic, "director",
          *(f"tenant:medical-masters.{f}:{a}" for f in FEATURES for a in ACTIONS))
    return clinic


def _system(engine):
    """Built-in rows are shared by every clinic, so both runs must see the same ones."""
    ids = {}
    with engine.begin() as c:
        for table in ("chief_complaint", "symptom", "symptom_location", "symptom_duration",
                      "allergy", "pre_op_checklist", "post_op_instruction"):
            name = f"Zz Built In {table}"
            query = text(f"SELECT id FROM system_{table}_master WHERE name = :n")
            if not c.execute(query, {"n": name}).scalar():
                c.execute(text(f"INSERT INTO system_{table}_master (name, description)"
                               " VALUES (:n, 'shared')"), {"n": name})
            ids[table] = str(c.execute(query, {"n": name}).scalar_one())
        for code, description in (("ZZ1", "Zz acne"), ("ZZ2", "Zz psoriasis")):
            query = text("SELECT id FROM system_diagnosis_master WHERE code = :c")
            if not c.execute(query, {"c": code}).scalar():
                c.execute(text("INSERT INTO system_diagnosis_master (code, description)"
                               " VALUES (:c, :d)"), {"c": code, "d": description})
            ids[code] = str(c.execute(query, {"c": code}).scalar_one())
    return ids


def run(client, engine):
    system = _system(engine)
    clinic, other, limited = _clinic(engine), _clinic(engine), _clinic(engine)
    grant(engine, limited, "nobody", "tenant:medical-masters.allergies:import")
    t = clinic["tenant"]
    nothing = str(uuid.uuid4())
    names = {v: f"<sys-{k}>" for k, v in system.items()}
    call = DeepRecorder(client, "/api/v1/medical-masters", clinic, names=names)

    def upload(step, resource, content, filename="m.csv", **kwargs):
        return call(step, "POST", f"/{resource}/import",
                    files={"file": (filename, content, "text/csv")}, **kwargs)

    # Diagnoses
    call("dx list", "GET", "/diagnoses?search=zz")
    call("dx lookup", "GET", "/diagnoses/lookup?search=ZZ&limit=1")
    call("dx lookup default", "GET", "/diagnoses/lookup?search=zz")
    for label, query in {"big": "limit=51", "text": "limit=a", "unknown": "x=1",
                         "long": "search=" + "a" * 101, "half": "limit=1.5"}.items():
        call(f"dx lookup {label}", "GET", f"/diagnoses/lookup?{query}")
    call("dx preview", "GET", "/diagnoses/default-icds")
    for label, body in {"empty": {}, "none": {"systemDiagnosisIds": []},
                        "bad": {"systemDiagnosisIds": ["a", "a"]},
                        "text": {"systemDiagnosisIds": "a"},
                        "gone": {"systemDiagnosisIds": [nothing]}}.items():
        call(f"dx default {label}", "POST", "/diagnoses/default-icds/import", json=body)
    body = {"systemDiagnosisIds": [system["ZZ1"], nothing]}
    call("dx default import", "POST", "/diagnoses/default-icds/import", json=body)
    call("dx default again", "POST", "/diagnoses/default-icds/import", json=body)
    call("dx preview after", "GET", "/diagnoses/default-icds")
    for label, value in {
        "empty": {}, "types": {"code": 1, "description": 2, "isActive": "y"},
        "long": {"code": "c" * 21, "description": "d"}, "unknown": {"code": "a", "x": 1},
        "blank code": {"code": "  ", "description": "ok"},
        "blank description": {"code": "B1", "description": "   "},
        "system code": {"code": "zz2", "description": "ok"},
    }.items():
        call(f"dx validation {label}", "POST", "/diagnoses", json=value)
    made = call("dx create", "POST", "/diagnoses", json={"code": " c1 ", "description": " One "})
    dx = made["data"]["id"]
    call("dx duplicate", "POST", "/diagnoses", json={"code": "C1", "description": "Two"})
    call("dx create off", "POST", "/diagnoses",
         json={"code": "C2", "description": "Two", "isActive": False})
    call("dx list own", "GET", "/diagnoses?filter.source=custom&sortBy=code:DESC&limit=2")
    call("dx list active", "GET", "/diagnoses?filter.isActive=false")
    call("dx get", "GET", f"/diagnoses/{dx}")
    call("dx get system", "GET", f"/diagnoses/{system['ZZ2']}")
    call("dx get foreign", "GET", f"/diagnoses/{dx}", who=scenario.headers(other, "director"))
    call("dx get bad", "GET", "/diagnoses/abc")
    call("dx update same", "PUT", f"/diagnoses/{dx}", json={"code": "C1", "description": "One"})
    call("dx update", "PUT", f"/diagnoses/{dx}",
         json={"code": "c9", "description": "Nine", "isActive": False})
    call("dx update taken", "PUT", f"/diagnoses/{dx}", json={"code": "C2", "description": "Nine"})
    call("dx update system", "PUT", f"/diagnoses/{system['ZZ2']}",
         json={"code": "Q1", "description": "Nine"})
    call("dx update both bad", "PUT", "/diagnoses/abc", json={})
    call("dx delete foreign", "DELETE", f"/diagnoses/{dx}", who=scenario.headers(other, "director"))
    call("dx delete", "DELETE", f"/diagnoses/{dx}")
    call("dx delete again", "DELETE", f"/diagnoses/{dx}")

    # Named masters
    for resource in NAMED:
        table = {"chief-complaints": "chief_complaint", "symptoms": "symptom",
                 "symptom-locations": "symptom_location",
                 "symptom-durations": "symptom_duration", "allergies": "allergy",
                 "pre-op-checklists": "pre_op_checklist",
                 "post-op-instructions": "post_op_instruction"}[resource]
        built = system[table]
        built_name = f"Zz Built In {table}"
        step = lambda label, method, path="", **kw: call(
            f"{resource} {label}", method, f"/{resource}{path}", **kw)
        for label, value in {"empty": {}, "types": {"name": 1, "description": 2, "isActive": 1},
                             "short": {"name": "a", "description": "d" * 1001},
                             "blank": {"name": "   "}, "system": {"name": built_name.upper()},
                             "unknown": {"name": "ok", "x": 1}}.items():
            step(f"validation {label}", "POST", json=value)
        made = step("create", "POST", json={"name": " Own one ", "description": "  "})
        entry = made["data"]["id"]
        step("create two", "POST", json={"name": "apple", "description": "Red", "isActive": False})
        step("create three", "POST", json={"name": "_under"})
        step("create four", "POST", json={"name": "9 lives"})
        step("duplicate", "POST", json={"name": "own ONE"})
        step("list", "GET", "?search=%20own%20")
        step("list all", "GET", "?sortBy=name:DESC&limit=2&page=2&filter.isActive=$eq:true")
        step("list status", "GET", "?sortBy=isActive:ASC&filter.isActive=false&limit=0")
        step("list past", "GET", "?page=999&search=zz&sortBy=junk:UP")
        step("list plain", "GET")
        step("get", "GET", f"/{entry}")
        step("get system", "GET", f"/{built}")
        step("get missing", "GET", f"/{nothing}")
        step("get foreign", "GET", f"/{entry}", who=scenario.headers(other, "director"))
        step("get bad", "GET", "/abc")
        step("update same", "PUT", f"/{entry}", json={"name": "OWN ONE"})
        step("update", "PUT", f"/{entry}",
             json={"name": "Renamed", "description": " x ", "isActive": False})
        step("update taken", "PUT", f"/{entry}", json={"name": "Apple"})
        step("update missing", "PUT", f"/{nothing}", json={"name": "Renamed"})
        step("rename system", "PUT", f"/{built}", json={"name": "Other"})
        step("delete system", "DELETE", f"/{built}")
        step("override system", "PUT", f"/{built}",
             json={"name": built_name.lower(), "isActive": False})
        step("list after override", "GET", "?search=built")
        step("delete foreign", "DELETE", f"/{entry}", who=scenario.headers(other, "director"))
        step("delete", "DELETE", f"/{entry}")
        step("delete again", "DELETE", f"/{entry}")

    # Templates and imports
    for resource in ("diagnoses", *NAMED):
        call(f"template {resource}", "GET", f"/{resource}/import-template")
    xlsx = client.get("/api/v1/medical-masters/allergies/import-template?format=xlsx",
                      headers=scenario.headers(clinic, "director")).json()["data"]
    call.log.append(("template xlsx", 200, [xlsx["fileName"], xlsx["contentType"]]))
    upload("import dx", "diagnoses",
           "Code,Description,Is Active\nc5,Five,yes\nc5,Five again,no\n,x,\nzz1,taken,\n"
           + "c" * 30 + ",d,\n")
    upload("import dx headers", "diagnoses", "name\nx\n")
    upload("import named", "symptoms",
           "name,description,isActive\nItch,,\nITCH,New,no\na,,\n,only,\n"
           "Zz Built In symptom,,\n9 lives,,\n")
    upload("import empty", "symptoms", "name\n")
    upload("import bad type", "symptoms", "name\nx\n", filename="m.txt")
    upload("import unknown", "nothing", "name\nx\n")
    call("import not multipart", "POST", "/symptoms/import", json={})
    call("import list", "GET", "/symptoms?search=itch")

    # Permission
    call("needs permission", "GET", "/diagnoses", who="nobody")
    call("needs permission create", "POST", "/allergies", json={}, who="nobody")
    limited_user = scenario.headers(limited, "nobody")
    call("limited template", "GET", "/allergies/import-template", who=limited_user)
    call("limited other template", "GET", "/diagnoses/import-template", who=limited_user)
    upload("limited other import", "symptoms", "name\nx\n", who=limited_user)
    upload("limited unknown", "nothing", "name\nx\n", who=limited_user)
    with engine.connect() as c:
        journal = c.execute(text(
            'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
            ' WHERE "tenantId" = :t ORDER BY "createdAt", "entityType",'
            " \"newData\"->>'code', \"newData\"->>'name'"), {"t": t}).all()
    call.log.append(("journal", 0, call._clean([list(row) for row in journal])))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_medical_masters(results):
    for step in ("dx list", "dx lookup", "dx preview", "dx get", "dx update", "dx delete",
                 "allergies list", "allergies get", "allergies update", "allergies delete",
                 "template diagnoses", "limited template"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("dx create", "dx default import", "symptoms create", "import dx",
                 "import named"):
        assert results[step][0] == 201, (step, results[step])
    assert results["dx get foreign"][0] == 404
    assert results["needs permission"][0] == 403
    assert results["limited other template"][0] == 403
    assert results["allergies delete again"][0] == 404


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
