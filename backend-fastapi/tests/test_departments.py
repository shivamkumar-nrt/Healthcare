"""Departments, alone and against NestJS. Setup: see test_tax_rates.py."""

import base64
import io
import os

import httpx
import openpyxl
import pytest
from fastapi.testclient import TestClient

from tests.harness import Recorder, differences, director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = ("read", "create", "update", "delete", "import")


def _sheet(*rows) -> bytes:
    book = openpyxl.Workbook()
    for row in rows:
        book.active.append(list(row))
    buffer = io.BytesIO()
    book.save(buffer)
    return buffer.getvalue()


def run(client, engine):
    clinic = director_clinic(engine, "departments", GRANTS)
    other = director_clinic(engine, "departments", GRANTS)
    call = Recorder(client, "/api/v1/departments", clinic)
    cardio = {"name": " Cardiology ", "code": "card", "type": "Clinical", "floor": " 2 ",
              "description": "heart"}
    call("empty", "GET")
    call("create", "POST", json=cardio)
    call("create second", "POST", json={"name": "Accounts", "type": "Support", "isActive": False})
    call("duplicate name", "POST", json={**cardio, "code": "x"})
    call("duplicate code", "POST", json={**cardio, "name": "Other"})
    for label, body in {
        "empty": {}, "types": {"name": 1, "type": "Lab", "code": 2, "isActive": "no"},
        "long": {"name": "n" * 121, "type": "Clinical", "extension": "e" * 41},
        "unknown": {**cardio, "tenantId": "z"},
    }.items():
        call(f"validation {label}", "POST", json=body)
    call("list", "GET")
    call("list sorted", "GET", "?sortBy=name:DESC&limit=1&search=a&filter.isActive=true")
    call("options", "GET", "/meta/options")
    call("options need no permission", "GET", "/meta/options", who="nobody")
    call("summary", "GET", "/summary")
    call("list needs permission", "GET", who="nobody")
    department = call.ids["Cardiology"]
    call("get", "GET", f"/{department}")
    call("get foreign", "GET", f"/{department}", who=__import__("tests.scenario").scenario.headers(other, "director"))
    call("get bad id", "GET", "/abc")
    call("update bad id and body", "PUT", "/abc", json={})
    call("update", "PUT", f"/{department}", json={"name": "cardiology", "type": "Support", "code": "", "floor": " "})
    call("update clash", "PUT", f"/{department}", json={"name": "Accounts", "type": "Support"})
    call("update rename", "PUT", f"/{department}", json={"name": "Heart", "type": "Clinical", "code": "hrt"})
    call("template csv", "GET", "/import-template")
    upload = lambda name, data: {"files": {"file": (name, data)}}
    call("import csv", "POST", "/import", **upload("d.csv", (
        b"name,code,type,extension,isActive\nRadiology,rad,Clinical,210,yes\n"
        b"Heart,hrt,Support,,\n,bad,Clinical,,\nLab,lab,Nope,,\nAccounts,,Support,,no\n")))
    call("import xlsx", "POST", "/import", **upload("d.xlsx", _sheet(
        ["Name", "Type", "Head Doctor Name", "extension"], ["ENT", "Clinical", "Dr. A", 12])))
    call("import wrong type", "POST", "/import", **upload("d.pdf", b"x"))
    call("import missing column", "POST", "/import", **upload("d.csv", b"name\nA\n"))
    call("import no rows", "POST", "/import", **upload("d.csv", b"name,type\n"))
    call("import not multipart", "POST", "/import", json={})
    call("list after import", "GET", "?limit=50")
    call("delete", "DELETE", f"/{department}")
    call("delete again", "DELETE", f"/{department}")
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_departments(results):
    assert results["create"][0] == 201
    assert results["get foreign"][0] == 404
    assert results["list needs permission"][0] == 403
    assert results["import csv"][1]["data"]["successCount"] == 3
    assert base64.b64decode(results["template csv"][1]["data"]["base64"]).startswith(b"name,code,type")
    assert results["delete"][0] == 200 and results["delete again"][0] == 404


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
