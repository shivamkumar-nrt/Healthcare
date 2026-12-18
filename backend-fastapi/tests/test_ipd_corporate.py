"""IPD company billing, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests.harness import differences
from tests.ipd_l_seed import Ipd, ago
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

# one instant for both runs: it is older than the recorder blurs
ISSUED = ago(days=20)


def seed(s: Ipd) -> None:
    s.admit("one", "Stay One")
    s.admit("two", "Stay Two")
    s.admit("final", "Stay Final")
    s.admit("far", "Far Five", branch="annex")


def bill(s: Ipd, admission: str, number: str, company: str, sponsorship: str, share, days,
         kind="Interim", paid=None):
    found = s.chart("ipd_bills", admission, billNumber=f"{number}-{s.tenant[-8:]}",
                    billType=kind, periodFrom=date.today(), periodTo=date.today(),
                    subtotal=share + 100, taxTotal=0, netAmount=share + 100,
                    patientShare=100, corporateShare=share, payerType="Corporate",
                    corporateId=company, sponsorshipId=sponsorship, billToName="Acme Ltd",
                    employeeId="E1", issuedByUserId=s.director, issuedAt=ISSUED,
                    corporateDueDate=date.today() + timedelta(days=days))
    if paid:
        s.chart("ipd_payments", admission, billId=found, amount=paid, method="Card",
                payer="Corporate", receivedByUserId=s.director, receivedAt=ago(days=1),
                receiptNumber=f"R{number}-{s.tenant[-8:]}")


def _sponsorship(s: Ipd, admission: str) -> str:
    with s.engine.connect() as c:
        return str(c.execute(text('SELECT id FROM ipd_admission_corporates WHERE "admissionId" ='
                                  " :a"), {"a": s.ids[admission]}).scalar())


def run(client, engine):
    s = Ipd(client, engine)
    other = Ipd(client, engine)
    seed(s)
    nothing = str(uuid.uuid4())
    one = f"/admissions/{s.ids['one']}/corporate"

    s("list empty", "GET", "/billing/corporates")
    s("receivables empty", "GET", "/billing/receivables/corporate")
    for label, body in {
        "empty": {}, "types": {"id": "1", "code": 1, "name": "ab", "gstin": "xx",
                               "billingAddress": 5, "contactName": "c" * 101,
                               "contactEmail": "no", "contactPhone": "abc", "creditDays": 366,
                               "isActive": "yes", "zz": 1},
        "gstin number": {"code": "ac", "name": "Acme", "gstin": 5, "creditDays": "x"},
        "code chars": {"code": "a b", "name": "Acme"}, "code pad": {"code": " a", "name": "Acme"},
        "name pad": {"code": "ac", "name": "   a"},
    }.items():
        s(f"company invalid {label}", "PUT", "/billing/corporates", json=body)
    acme = s.data("company create", "PUT", "/billing/corporates", json={
        "code": " acme ", "name": " Acme Ltd ", "gstin": " 27abcde1234f1z5 ",
        "billingAddress": " Pune ", "contactName": " ", "contactEmail": "A@Example.COM",
        "contactPhone": None, "creditDays": "15"})
    beta = s.data("company create 2", "PUT", "/billing/corporates",
                  json={"code": "BETA", "name": "Beta Works", "creditDays": ""})
    gone = s.data("company create 3", "PUT", "/billing/corporates",
                  json={"code": "gone", "name": "Gone Co", "isActive": False})
    s("company duplicate", "PUT", "/billing/corporates", json={"code": "Acme", "name": "Other"})
    s("company update", "PUT", "/billing/corporates",
      json={"id": beta["id"], "code": "beta", "name": "Beta Works 2"})
    s("company update unknown", "PUT", "/billing/corporates",
      json={"id": nothing, "code": "zz", "name": "Zed"})
    s("company foreign", "PUT", "/billing/corporates",
      json={"id": acme["id"], "code": "zz", "name": "Zed"}, who=other.headers())
    s("retire bad id", "POST", "/billing/corporates/abc/retire")
    s("retire unknown", "POST", f"/billing/corporates/{nothing}/retire")
    s("retire", "POST", f"/billing/corporates/{beta['id']}/retire")
    s("retire again", "POST", f"/billing/corporates/{beta['id']}/retire")
    s("list", "GET", "/billing/corporates")
    s("list all", "GET", "/billing/corporates?all=true")
    s("list junk", "GET", "/billing/corporates?zz=1")

    for label, path in (("link", ""), ("remove", "/remove")):
        s(f"bad id and body {label}", "POST", f"/admissions/abc/corporate{path}", json={"zz": 1})
    s("bad id", "GET", "/admissions/abc/corporate")
    s("unknown admission", "GET", f"/admissions/{nothing}/corporate")
    s("no sponsor", "GET", one)
    for label, body in {
        "empty": {}, "types": {"corporateId": "1", "employeeId": "", "relation": "Boss",
                               "employeeName": 1, "authorisationRef": "a" * 101,
                               "coverLimit": 0.5},
        "blank limit": {"corporateId": acme["id"], "employeeId": "  ", "relation": "Self",
                        "coverLimit": ""},
        "dependant": {"corporateId": acme["id"], "employeeId": "E1", "relation": "Child",
                      "employeeName": "  "},
        "unknown": {"corporateId": nothing, "employeeId": "E1", "relation": "Self"},
        "retired": {"corporateId": gone["id"], "employeeId": "E1", "relation": "Self"},
    }.items():
        s(f"link invalid {label}", "POST", one, json=body)
    s("remove nothing", "POST", f"{one}/remove", json={"reason": "left the job"})
    s("remove invalid", "POST", f"{one}/remove", json={"reason": "no"})
    s("remove padded", "POST", f"{one}/remove", json={"reason": "  no   "})
    s("link", "POST", one, json={"corporateId": acme["id"], "employeeId": " E1 ",
                                 "relation": "Self", "employeeName": "ignored",
                                 "authorisationRef": " AUTH ", "coverLimit": "5000"})
    s("link again", "POST", one,
      json={"corporateId": acme["id"], "employeeId": "E2", "relation": "Self"})
    sponsorship = _sponsorship(s, "one")
    bill(s, "one", "C1", acme["id"], sponsorship, 1200.5, -3, paid=200)
    bill(s, "one", "C2", acme["id"], sponsorship, 800, 10)
    s("sponsor billed", "GET", one)
    s("remove", "POST", f"{one}/remove", json={"reason": " left the job "})
    s("relink", "POST", one, json={"corporateId": acme["id"], "employeeId": "E3",
                                   "relation": "Spouse", "employeeName": " Sam "})
    final = f"/admissions/{s.ids['final']}/corporate"
    s("link final", "POST", final,
      json={"corporateId": acme["id"], "employeeId": "F1", "relation": "Self"})
    bill(s, "final", "F1", acme["id"], _sponsorship(s, "final"), 50, 1, kind="Final")
    s("final state", "GET", final)
    s("final remove", "POST", f"{final}/remove", json={"reason": "left the job"})
    s("final link", "POST", final,
      json={"corporateId": acme["id"], "employeeId": "F2", "relation": "Self"})
    s("link foreign", "POST", one, who=other.headers(),
      json={"corporateId": acme["id"], "employeeId": "E1", "relation": "Self"})
    s("state foreign", "GET", one, who=other.headers())

    s("receivables", "GET", "/billing/receivables/corporate")
    s("receivables company", "GET", f"/billing/receivables/corporate?corporateId={acme['id']}")
    s("receivables other", "GET", f"/billing/receivables/corporate?corporateId={beta['id']}")
    s("receivables branch", "GET",
      f"/billing/receivables/corporate?branchId={s.ids['annex']}")
    s("receivables junk", "GET", "/billing/receivables/corporate?branchId=1&corporateId=2&z=1")
    s("list after", "GET", "/billing/corporates?all=true")

    s("no token", "GET", "/billing/corporates", who={"x-tenant-subdomain": s.clinic["slug"]})
    for label, method, path in (
            ("list", "GET", "/billing/corporates"), ("save", "PUT", "/billing/corporates"),
            ("retire", "POST", f"/billing/corporates/{beta['id']}/retire"),
            ("receivables", "GET", "/billing/receivables/corporate"), ("state", "GET", one),
            ("link", "POST", one), ("remove", "POST", f"{one}/remove")):
        s(f"no permission {label}", method, path, who=s.headers("nobody"), json={})

    s.table("companies", 'SELECT code, name, gstin, "billingAddress", "contactName",'
                         ' "contactEmail", "contactPhone", "creditDays", "isActive" FROM'
                         ' ipd_corporates WHERE "tenantId" = :t ORDER BY code')
    s.table("sponsors", 'SELECT "corporateName", "employeeId", "employeeName", relation,'
                        ' "authorisationRef", "coverLimit", status, "removeReason" FROM'
                        ' ipd_admission_corporates WHERE "tenantId" = :t ORDER BY "employeeId"')
    s.table("modes", 'SELECT "admissionNumber", "paymentMode" FROM ipd_admissions WHERE'
                     ' "tenantId" = :t ORDER BY 1')
    s.journal()
    return s.log


@pytest.fixture(scope="module")
def results(app):
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_writes_succeed(results):
    for step in ("list", "company create", "company update", "retire", "link", "sponsor billed",
                 "remove", "relink", "final state", "receivables"):
        assert results[step][0] in (200, 201), (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)
