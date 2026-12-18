"""Branches, alone and against NestJS. Setup: see test_tax_rates.py."""

import base64
import json
import os

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder, differences, director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = ("read", "create", "update", "delete", "import")
BASE = {"type": "clinic", "street": "12 MG Road", "city": "Pune", "state": "MH", "zip": "411001",
        "country": "India", "phone": "9876543210", "email": "A@Example.COM"}


def _limit(engine, clinic, limit):
    with engine.begin() as c:
        c.execute(
            text('UPDATE subscriptions SET "entitlementSnapshot" = "entitlementSnapshot"'
                 ' || CAST(:patch AS jsonb) WHERE "tenantId" = :t'),
            {"patch": json.dumps({"branchesLimit": limit}), "t": clinic["tenant"]},
        )


def run(client, engine):
    clinic = director_clinic(engine, "branches", GRANTS)
    other = director_clinic(engine, "branches", GRANTS)
    _limit(engine, clinic, 2)
    call = Recorder(client, "/api/v1/branches", clinic, names={clinic["branch"]: "<main>"})
    with engine.connect() as c:
        main_code = c.execute(text("SELECT code FROM branches WHERE id = :id"),
                              {"id": clinic["branch"]}).scalar_one()
    call.names[main_code] = "<maincode>"
    north = {**BASE, "name": " North ", "code": "nth", "managerEmail": "M@X.IN", "description": " d "}

    call("bad id and body 0", "PUT", "/abc", json={"zz": 1})
    call("list", "GET")
    call("usage", "GET", "/meta/usage")
    call("create", "POST", json=north)
    call("create second", "POST", json={**BASE, "name": "South", "isActive": True})
    call("over limit", "POST", json={**BASE, "name": "East"})
    call("duplicate name", "POST", json={**north, "code": "zz"})
    call("duplicate code", "POST", json={**north, "name": "Other"})
    for label, body in {
        "empty": {},
        "blank": {key: "" for key in BASE} | {"name": ""},
        "types": {**BASE, "name": 1, "type": "x", "email": 5, "phone": 7, "isPrimary": "no", "code": 2},
        "formats": {**BASE, "name": "Ok", "zip": "a", "email": "bad", "phone": "12",
                    "managerEmail": "a@b", "managerPhone": "1", "description": "d" * 1001},
        "long": {**BASE, "name": "n" * 121, "email": "a" * 250 + "@x.com", "zip": "1" * 41},
        "unknown": {**BASE, "name": "Ok", "tenantId": "z"},
    }.items():
        call(f"validation {label}", "POST", json=body)
    branch = call.ids["North"]
    call("options", "GET", "/meta/options")
    call("options need no permission", "GET", "/meta/options", who="nobody")
    call("usage needs permission", "GET", "/meta/usage", who="nobody")
    call("list sorted", "GET", "?sortBy=name:DESC&limit=1&search=o&filter.type=$in:clinic,branch")
    call("list by branch", "GET", f"?filter.branchId={branch}")
    call("list bad branch", "GET", "?filter.branchId=abc")
    call("list needs permission", "GET", who="nobody")
    call("get", "GET", f"/{branch}")
    call("get foreign", "GET", f"/{branch}", who=scenario.headers(other, "director"))
    call("get bad id", "GET", "/abc")
    call("update", "PUT", f"/{branch}",
         json={"name": "north", "code": "", "street": " ", "email": None, "zip": "12", "phone": "9999999999"})
    call("update faults", "PUT", f"/{branch}",
         json={"name": "n", "zip": "a" * 41, "phone": "", "email": "", "street": None})
    call("update clash", "PUT", f"/{branch}", json={"name": "South"})
    call("update make primary", "PUT", f"/{branch}", json={"isPrimary": True, "name": "Northern"})
    call("list after primary", "GET")
    call("update null flag", "PUT", f"/{branch}", json={"isActive": None})
    call("delete primary", "DELETE", f"/{branch}")
    call("template csv", "GET", "/import-template")
    upload = lambda data: {"files": {"file": ("b.csv", data)}}
    head = "name,code,type,street,city,state,zip,country,phone,email,isActive\n"
    row = ",{},clinic,1 Road,Pune,MH,411001,India,9876543210,a@b.com,"
    _limit(engine, clinic, 3)
    call("import", "POST", "/import", **upload((
        head + "West" + row.format("wst") + "yes\n" + "Southern" + row.format("") + "\n"
        + "South" + row.format("") + "no\n" + "Full" + row.format("") + "\n"
        + "Bad,,nope,1,P,M,x,I,1,a,\n" + ",,clinic,Road,Pune,MH,411001,India,,,\n").encode()))
    call("import missing column", "POST", "/import", **upload(b"name,type\nA,clinic\n"))
    call("list after import", "GET", "?limit=50")
    south = call.ids["South"]
    call("delete", "DELETE", f"/{south}")
    call("delete again", "DELETE", f"/{south}")
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_branches(results):
    assert results["create"][0] == 201
    assert results["over limit"][1]["message"] == "Branch limit reached for current plan."
    assert results["get foreign"][0] == 403 or results["get foreign"][0] == 404
    assert results["list needs permission"][0] == 403
    assert results["delete primary"][0] == 400
    assert base64.b64decode(results["template csv"][1]["data"]["base64"]).startswith(b"name,code,type")
    assert results["delete"][0] == 200 and results["delete again"][0] == 404


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
