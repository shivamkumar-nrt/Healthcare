"""Consultation services, alone and against NestJS. Setup: see test_tax_rates.py."""

import itertools
import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder, differences, director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = ("read", "create", "update", "delete")
PLAN = ("clinical.medical-masters.read", "clinical.medical-masters.update")


def _stable(body):
    """Equal names have no tie-break in NestJS, so order each such run by code."""
    data = body.get("data") if isinstance(body, dict) else None
    if isinstance(data, list) and all(isinstance(v, dict) and "name" in v for v in data):
        runs = itertools.groupby(data, key=lambda v: v["name"].lower().rstrip("+"))
        data = [item for _, run_ in runs for item in sorted(run_, key=lambda v: v["code"])]
        return {**body, "data": data}
    return body


def run(client, engine):
    clinic = director_clinic(engine, "medical-masters.services", GRANTS, PLAN)
    other = director_clinic(engine, "medical-masters.services", GRANTS, PLAN)
    with engine.begin() as c:
        department = scenario._one(
            c, "INSERT INTO departments (\"tenantId\", name, type) VALUES (:t, 'Skin', 'Clinical')",
            t=clinic["tenant"])
        tax = scenario._one(
            c, 'INSERT INTO tax_rates ("tenantId", name, "ratePercent") VALUES (:t, \'GST\', 18)',
            t=clinic["tenant"])
    branch, staff = clinic["branch"], clinic["users"]["director"]
    nothing = str(uuid.uuid4())
    call = Recorder(client, "/api/v1/consultation-services", clinic,
                    names={department: "<dept>", tax: "<tax>", branch: "<branch>", staff: "<staff>"})
    full = {
        "name": "  Consult ", "price": 500, "gstPercent": 18, "durationMinutes": 15,
        "notes": " n ", "description": "shown", "departmentId": department,
        "calendarColor": "4e5d82", "branchIds": [branch, branch],
        "branchPrices": [{"branchId": branch, "price": 450.5}, {"branchId": nothing, "price": 1}],
        "eligibleStaffIds": [staff], "defaultPerformerId": staff,
        "incentives": [{"beneficiary": "Therapist", "basis": "% of NCAC", "value": 10},
                       {"beneficiary": "Reception", "basis": "% of NCAC", "value": 0}],
        "consumablesCost": 12.5, "isOnlineBookable": False, "bookingPath": "consultation_first",
        "showBodyAreaSelector": True, "sacCode": " 9997 ",
    }
    call("bad id and body 0", "PUT", "/abc", json={"zz": 1})
    call("bad id and body 1", "PATCH", "/abc/status", json={"zz": 1})
    call("empty", "GET")
    call("create", "POST", json=full)
    call("create follow-up", "POST", json={"name": "Consult", "visitType": "Follow-up",
                                           "price": 0.1, "taxRateId": tax, "isOnlineBookable": True,
                                           "bookingPath": "consultation_first"})
    call("duplicate name", "POST", json={"name": "Consult", "price": 1})
    call("duplicate code", "POST", json={"name": "Zed", "price": 1, "code": "SVC-001"})
    for label, body in {
        "empty": {},
        "types": {"name": 1, "price": "1", "visitType": "x", "gstPercent": True, "code": 2,
                  "durationMinutes": 1.5, "isActive": "y", "taxRateId": "a", "departmentId": 3},
        "range": {"name": "a", "price": -1, "gstPercent": 101, "durationMinutes": 0},
        "decimals": {"name": "ab", "price": 1.234},
        "unknown": {"name": "ab", "price": 1, "tenantId": "z"},
        "mixed": {"name": "a", "price": 1, "sacCode": "s" * 21, "branchIds": "x"},
        "lists": {"name": "ab", "price": 1, "branchIds": "x", "eligibleStaffIds": ["x"],
                  "branchPrices": "x", "incentives": [1], "calendarColor": "red"},
        "nested": {"name": "ab", "price": 1, "branchPrices": [{"branchId": "x", "extra": 1}],
                   "incentives": [{"beneficiary": "no", "basis": 2, "value": -1}]},
    }.items():
        call(f"validation {label}", "POST", json=body)
    call("foreign branch", "POST", json={"name": "Fb", "price": 1, "branchIds": [other["branch"]]})
    call("foreign staff", "POST", json={"name": "Fs", "price": 1,
                                        "eligibleStaffIds": [other["users"]["director"]]})
    call("foreign department", "POST", json={"name": "Fd", "price": 1, "departmentId": nothing})
    call("unknown tax", "POST", json={"name": "Ft", "price": 1, "taxRateId": nothing})
    call("list", "GET")
    call("list filtered", "GET",
         "?sortBy=price:DESC&limit=500&search=cons&filter.visitType=$in:New Visit,Follow-up"
         f"&filter.departmentId={department}")
    call("list at branch", "GET", f"?branchId={branch}")
    call("list at another branch", "GET", f"?branchId={nothing}")
    call("list bad branch", "GET", "?branchId=abc")
    call("list needs permission", "GET", who="nobody")
    with engine.connect() as c:
        ids = {str(r[1]): str(r[0]) for r in c.execute(
            text('SELECT id, "visitType" FROM consultation_services WHERE "tenantId" = :t'),
            {"t": clinic["tenant"]})}
    first = ids["New Visit"]
    call("get", "GET", f"/{first}")
    call("get foreign", "GET", f"/{first}", who=scenario.headers(other, "director"))
    call("get bad id", "GET", "/abc")
    call("update nothing", "PUT", f"/{first}", json={})
    call("update partial", "PUT", f"/{first}", json={"calendarColor": None, "price": 750})
    call("update clash", "PUT", f"/{first}", json={"visitType": "Follow-up"})
    call("update blank code", "PUT", f"/{first}", json={"code": " "})
    call("update clear", "PUT", f"/{first}", json={
        "branchIds": [], "eligibleStaffIds": [], "departmentId": None, "durationMinutes": None,
        "notes": "", "isOnlineBookable": True, "taxRateId": tax, "incentives": []})
    call("update unlink tax", "PUT", f"/{first}", json={"gstPercent": 5})
    call("update null price", "PUT", f"/{first}", json={"price": None})
    with engine.begin() as c:
        second_department = scenario._one(
            c, "INSERT INTO departments (\"tenantId\", name, type) VALUES (:t, 'Hair', 'Clinical')",
            t=clinic["tenant"])
    call.names[second_department] = "<dept2>"
    call("change department", "PUT", f"/{first}", json={"departmentId": second_department})
    call("give department", "PUT", f"/{ids['Follow-up']}", json={"departmentId": second_department})
    call("status", "PATCH", f"/{first}/status", json={"isActive": False})
    call("status missing", "PATCH", f"/{first}/status", json={})
    call("delete", "DELETE", f"/{first}")
    call("delete again", "DELETE", f"/{first}")
    call("create after delete", "POST", json={"name": "Again", "price": 1})
    call("list after", "GET")
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_consultation_services(results):
    assert results["create"][0] == 201
    assert results["create"][1]["data"]["code"] == "SVC-001"
    assert results["create"][1]["data"]["calendarColor"] == "#4E5D82"
    assert results["create after delete"][1]["data"]["code"] == "SVC-003"
    assert results["list filtered"][0] == 200 and results["list filtered"][1]["data"]
    assert results["get foreign"][0] == 404
    assert results["list needs permission"][0] == 403
    assert results["delete"][0] == 200 and results["delete again"][0] == 404


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
