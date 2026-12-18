"""The public portal pages, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import portal_clinic, scenario
from tests.harness import differences
from tests.portal_support import Calls, as_results, fresh_ip, run_sql
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/patient-portal/public"


def run(client, engine):
    call = Calls(client, BASE)
    call.engine = engine
    clinic = portal_clinic.build(engine)
    portal_clinic.names(call, clinic, "clinic")
    other = portal_clinic.build(engine)
    call.alias(other["doctor"], "other.doctor")
    closed = scenario.seed(engine, tenant_status="suspended")
    call.clinic(closed, "closed")
    host = {"x-tenant-subdomain": clinic["slug"]}
    day = (date.today() + timedelta(days=3)).isoformat()

    def get(step, path, headers=None, **kwargs):
        return call(step, "GET", path, host if headers is None else headers, **kwargs)

    host_branch = run_sql(engine, 'SELECT id FROM branches WHERE "tenantId" = :t AND "isPrimary"',
                          t=clinic["tenant"])[0][0]
    for name, kind, active, hosted, extra in (
            ("Zeta Clinic", "clinic", True, None, {"street": " 4 Lake Rd ", "city": "Pune",
             "state": "MH", "zip": "411001", "phone": " 020 1 ", "email": "z@example.test",
             "operatingHours": " 9 to 5 "}),
            ("alpha site", "branch", True, None, {"city": "Pune"}),
            ("Warehouse", "warehouse", True, None, {}), ("Billing", "billing", True, None, {}),
            ("Closed Branch", "branch", False, None, {}),
            ("Operator Site", "branch", True, host_branch, {}),
            ("Blank Branch", "clinic", True, None, {"street": "  ", "city": "", "phone": " "})):
        columns = {"tenantId": clinic["tenant"], "name": name, "code": name[:6] + "1",
                   "type": kind, "isActive": active, "hostBranchId": hosted, **extra}
        run_sql(engine, "INSERT INTO branches (" + ", ".join(f'"{k}"' for k in columns)
                + ") VALUES (" + ", ".join(f":{k}" for k in columns) + ")", **columns)
    paths = ("/doctors", "/branches", f"/doctors/{clinic['doctor']}", "/booking/doctors",
             "/booking/procedures/catalog", "/booking/procedures/packages")
    for path in paths:
        step = path.replace(clinic["doctor"], "ID")
        get(f"get {step}", path)
        get(f"no clinic {step}", path, {})
        get(f"closed {step}", path, {"x-tenant-subdomain": closed["slug"]})
        get(f"missing {step}", path, {"x-tenant-subdomain": "nobody-here"})
    get("doctor without fees", f"/doctors/{clinic['second']}")
    get("doctor idle", f"/doctors/{clinic['idle']}")
    get("doctor not a doctor", f"/doctors/{clinic['nurse']}")
    get("doctor foreign", f"/doctors/{other['doctor']}")
    get("doctor unknown", "/doctors/00000000-0000-0000-0000-000000000000")
    get("doctor bad id", "/doctors/abc")

    query = {"doctorId": clinic["doctor"], "branchId": clinic["branch"], "appointmentDate": day}
    get("availability", "/booking/availability", params=query)
    get("availability tele", "/booking/availability",
        params={**query, "visitType": "Teleconsultation"})
    get("availability empty", "/booking/availability", params={})
    get("availability faults", "/booking/availability",
        params={"doctorId": "1", "branchId": "2", "appointmentDate": "soon", "visitType": "x",
                "tenantId": clinic["tenant"]})
    get("availability twice", "/booking/availability",
        params=[*query.items(), ("doctorId", clinic["second"])])
    get("availability no clinic", "/booking/availability", {}, params=query)
    get("availability foreign doctor", "/booking/availability",
        params={**query, "doctorId": other["doctor"]})
    get("availability foreign branch", "/booking/availability",
        params={**query, "branchId": other["branch"]})
    get("availability wrong branch", "/booking/availability",
        params={**query, "doctorId": clinic["second"], "branchId": clinic["north"]})
    get("availability no rota", "/booking/availability",
        params={**query, "doctorId": clinic["idle"]})

    def send(step, body, headers=None):
        return call(step, "POST", "/contact-enquiries", host if headers is None else headers,
                    json=body)

    good = {"name": "  Visitor ", "email": "v@example.test", "phone": " 98 ",
            "subject": " Hello ", "message": " I have a question "}
    made = send("enquiry", good)
    call.note("enquiry answer", {**made["data"], "id": "<id>"})
    call.log[-2] = (call.log[-2][0], call.log[-2][1],
                    {**call.log[-2][2], "data": {**call.log[-2][2]["data"], "id": "<id>"}})
    send_plain = send("enquiry no phone", {**good, "phone": None})
    call.log[-1] = (call.log[-1][0], call.log[-1][1],
                    {**call.log[-1][2], "data": {**send_plain["data"], "id": "<id>"}})
    send("enquiry empty", {})
    send("enquiry types", {"name": 1, "email": "x", "phone": 2, "subject": "", "message": 3,
                           "tenantId": "z"})
    send("enquiry long", {"name": "n" * 161, "email": "e" * 320 + "@x.test", "phone": "9" * 41,
                          "subject": "s" * 201, "message": "m" * 2001})
    send("enquiry no clinic", good, {})
    send("enquiry closed", good, {"x-tenant-subdomain": closed["slug"]})
    call.note("enquiry rows", [list(row) for row in run_sql(
        engine, 'SELECT name, email, phone, subject, message, "telecrmSyncStatus",'
                ' "telecrmSyncError", "telecrmQueuedAt" FROM website_contact_enquiries'
                ' WHERE "tenantId" = :t ORDER BY "createdAt"', t=clinic["tenant"])])
    address = {"x-real-ip": f"198.51.{os.getpid() % 250}.{int(fresh_ip().split('.')[-1])}"}
    for n in range(101):
        call(f"limit {n}", "GET", "/doctors", {**host, **address}, keep=n >= 99)
    return call.log


@pytest.fixture(scope="module")
def results(app):
    return as_results(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_lists(results):
    assert results["get /doctors"][0] == 200 and len(results["get /doctors"][1]["data"]) == 3
    assert [b["name"] for b in results["get /branches"][1]["data"]] == [
        "Main", "alpha site", "Annexe", "Blank Branch", "Zeta Clinic"]
    assert len(results["get /booking/doctors"][1]["data"]) == 2
    assert results["availability"][1]["data"]["slots"]
    assert [p["name"] for p in results["get /booking/procedures/catalog"][1]["data"]] == [
        "Exempt", "Laser", "Peel"]
    assert results["get /booking/procedures/packages"][0] == 200
    assert results["enquiry"][0] == 201
    assert results["limit 100"][0] == 429


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert len(theirs) == len(results)
    assert not (found := differences(theirs, results)), found
