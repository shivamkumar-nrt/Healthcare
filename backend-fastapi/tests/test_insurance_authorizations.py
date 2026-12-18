"""Pre- and discharge authorisations, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.insurance_support import Setup
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

ALL = ("read", "create", "update", "delete")
GRANTS = {"insurance.pre-authorization": ALL, "insurance.discharge-authorization": ALL}


def run(client, engine):
    s = Setup(client, engine, GRANTS)
    s.links()
    call, w, branch, nothing = s.call, s.world, s.branch, s.nothing
    admission = s.admission(s.asha, "admission")
    north_admission = s.admission(s.asha, "north admission", branch=s.north)
    package = s.make("hbp-packages", packageCode="SG1", packageName="Cataract", rate="125000.5")
    inactive = s.make("hbp-packages", packageCode="SG2", packageName="Old", rate=5, isActive=False)

    def common(base, body, label, numbers):
        """Validation, refusals and reads both kinds of authorisation share."""
        call(f"{label} empty", "GET", base)
        call(f"{label} bad branch query", "GET", f"{base}?branchId=1")
        call(f"{label} bad id and body", "PUT", f"{base}/abc", json={"zz": 1})
        call(f"{label} bad id", "GET", f"{base}/abc")
        call(f"{label} missing", "GET", f"{base}/{nothing}")
        call(f"{label} v empty", "POST", base, json={})
        call(f"{label} v nulls", "POST", base, json={k: None for k in body})
        call(f"{label} v types", "POST", base, json={
            "branchId": 1, "patientInsuranceLinkId": "x", "diagnosis": 2, "procedure": [],
            "requestedAmount": "abc", "preAuthorizationId": 3, "billReference": 4,
            "surgeryDetails": 5, "dischargeSummary": 6, "hbpPackageId": "y", "packageCode": 7,
            "packageName": 8, "admissionId": "z", "zz": 1})
        call(f"{label} v negative", "POST", base, json={**body, "requestedAmount": -1})
        call(f"{label} v long", "POST", base, json={
            **body, **{k: "x" * 4100 for k in numbers}})
        call(f"{label} foreign branch", "POST", base,
             json={**body, "branchId": s.other["branch"]})
        call(f"{label} no link", "POST", base,
             json={**body, "patientInsuranceLinkId": nothing})
        call(f"{label} other branch link", "POST", base, json={**body, "branchId": s.north})
        call(f"{label} no admission", "POST", base, json={**body, "admissionId": nothing})
        call(f"{label} wrong patient", "POST", base,
             json={**body, "patientInsuranceLinkId": s.vidal_link, "admissionId": admission})
        call(f"{label} wrong branch admission", "POST", base,
             json={**body, "admissionId": north_admission})

    def reads(base, row, body, label):
        call(f"{label} get", "GET", f"{base}/{row}")
        call(f"{label} list", "GET", f"{base}?sortBy=createdAt:ASC&limit=100")
        call(f"{label} search", "GET", f"{base}?search=asha&sortBy=createdAt:ASC")
        call(f"{label} search insurer", "GET", f"{base}?search=plain&sortBy=createdAt:ASC")
        call(f"{label} filtered", "GET", f"{base}?filter.status=DRAFT&branchId={branch}"
                                         f"&filter.patientInsuranceLinkId={s.link}")
        call(f"{label} list north", "GET", base,
             who={**scenario.headers(s.clinic, "director"), "x-active-branch-id": s.north})
        call(f"{label} foreign list", "GET", base, who=s.other_headers)
        call(f"{label} nobody list", "GET", base, who="nobody")
        call(f"{label} nobody post", "POST", base, who="nobody", json=body)
        steps = [("GET", "", None), ("PUT", "", body), ("DELETE", "", None),
                 ("GET", "/history", None), ("POST", "/submit", None),
                 ("POST", "/decide", {"status": "REJECTED"}),
                 ("POST", "/respond-query", {"response": "r"}), ("POST", "/cancel", None)]
        for method, suffix, payload in steps:
            for who, headers in (("foreign", s.other_headers), ("nobody", "nobody")):
                call(f"{label} {who} {method}{suffix}", method, f"{base}/{row}{suffix}",
                     who=headers, json=payload)

    def new(step, base, body):
        return (call(step, "POST", base, json=body).get("data") or {}).get("id", nothing)

    def act(step, base, row, action, **payload):
        call(step, "POST", f"{base}/{row}/{action}", json=payload or None)

    # --- pre-authorisations -------------------------------------------------
    pa = "/pre-authorizations"
    body = {"branchId": branch, "patientInsuranceLinkId": s.link, "diagnosis": " d ",
            "procedure": " p ", "requestedAmount": "1000.555", "packageCode": " C ",
            "packageName": "  "}
    common(pa, body, "pa", ("diagnosis", "procedure", "packageCode", "packageName"))
    call("pa no package", "POST", pa, json={**body, "hbpPackageId": nothing})
    call("pa inactive package", "POST", pa, json={**body, "hbpPackageId": inactive})
    call("pa over rate", "POST", pa,
         json={**body, "hbpPackageId": package, "requestedAmount": 125001})
    first = new("pa create", pa, {**body, "admissionId": admission})
    packaged = new("pa create package", pa, {**body, "hbpPackageId": package})
    reads(pa, first, body, "pa")
    call("pa filter unknown column", "GET", f"{pa}?filter.dischargeAuthorizationId={nothing}")
    act("pa respond early", pa, first, "respond-query", response="r")
    act("pa decide early", pa, first, "decide", status="APPROVED")
    act("pa enhance early", pa, first, "enhance", additionalAmount=1, reason="r")
    act("pa sync not vidal", pa, first, "sync-status")
    call("pa update", "PUT", f"{pa}/{first}",
         json={**body, "requestedAmount": 2000, "diagnosis": "new", "admissionId": admission})
    call("pa update dropped", "PUT", f"{pa}/{first}",
         json={**body, "patientInsuranceLinkId": s.vidal_link, "requestedAmount": 2000})
    act("pa submit", pa, first, "submit")
    act("pa submit again", pa, first, "submit")
    call("pa update submitted", "PUT", f"{pa}/{first}", json=body)
    call("pa delete submitted", "DELETE", f"{pa}/{first}")
    for label, payload in (("v empty", {}), ("v bad", {"status": "X", "approvedAmount": -1,
                                                        "externalReference": "x" * 101,
                                                        "remarks": 1}),
                           ("no amount", {"status": "APPROVED"}),
                           ("partial full", {"status": "PARTIALLY_APPROVED",
                                             "approvedAmount": 2000}),
                           ("partial zero", {"status": "PARTIALLY_APPROVED", "approvedAmount": 0}),
                           ("over", {"status": "APPROVED", "approvedAmount": 2000.01}),
                           ("review", {"status": "UNDER_REVIEW", "remarks": " look "}),
                           ("query", {"status": "QUERY", "remarks": "why"})):
        call(f"pa decide {label}", "POST", f"{pa}/{first}/decide", json=payload)
    act("pa respond v", pa, first, "respond-query", response="")
    act("pa respond", pa, first, "respond-query", response=" because ")
    act("pa decide partial", pa, first, "decide", status="PARTIALLY_APPROVED",
        approvedAmount="1500.5", externalReference=" EXT-1 ", remarks="ok")
    act("pa enhance v", pa, first, "enhance", additionalAmount=0, reason="")
    act("pa enhance", pa, first, "enhance", additionalAmount="250.25", reason=" more ",
        clinicalNotes="n")
    act("pa decide reject", pa, first, "decide", status="REJECTED", approvedAmount=5)
    act("pa cancel rejected", pa, first, "cancel")
    act("pa submit package", pa, packaged, "submit")
    act("pa cancel v", pa, packaged, "cancel", reason=5)
    act("pa cancel reason", pa, packaged, "cancel", reason="changed plan")
    pm = new("pa create pmjay", pa, {**body, "patientInsuranceLinkId": s.pmjay_link})
    act("pa submit pmjay unverified", pa, pm, "submit")
    act("pa cancel no reason", pa, pm, "cancel")

    vidal_body = {**body, "patientInsuranceLinkId": s.vidal_link, "requestedAmount": 10000}
    vidal = new("pa create vidal", pa, vidal_body)
    act("pa submit vidal", pa, vidal, "submit")
    act("pa enhance vidal", pa, vidal, "enhance", additionalAmount=1000, reason="icu")
    act("pa sync vidal", pa, vidal, "sync-status")
    act("pa cancel vidal", pa, vidal, "cancel")
    synced = new("pa create vidal sync", pa, vidal_body)
    act("pa sync vidal draft", pa, synced, "sync-status")
    vidal_draft = new("pa create vidal draft", pa, vidal_body)
    act("pa cancel vidal draft", pa, vidal_draft, "cancel", reason="no")
    queried = new("pa create vidal query", pa, vidal_body)
    act("pa submit vidal 2", pa, queried, "submit")
    with engine.begin() as c:
        c.exec_driver_sql("UPDATE pre_authorizations SET status = 'QUERY' WHERE id = %s",
                          (queried,))
    act("pa respond vidal", pa, queried, "respond-query", response="here")
    gone = new("pa create gone", pa, body)
    call("pa delete", "DELETE", f"{pa}/{gone}")
    call("pa deleted", "GET", f"{pa}/{gone}")
    call("pa history", "GET", f"{pa}/{first}/history")

    # --- discharge authorisations -------------------------------------------
    da = "/discharge-authorizations"
    approved = new("pa create for discharge", pa, {**body, "requestedAmount": 9000})
    act("pa submit for discharge", pa, approved, "submit")
    act("pa approve for discharge", pa, approved, "decide", status="APPROVED",
        approvedAmount=9000)
    number = f"INV-{uuid.uuid4().hex}"
    for index, (status, total) in enumerate((("pending", "1200.50"), ("cancelled", 3))):
        s.alias(f"{number}-{index}", f"invoice {index}")
        s.alias(w.one('INSERT INTO patient_invoices ("tenantId", "patientId", "invoiceNumber",'
                      ' "invoiceDate", total, status) VALUES (:t, :p, :n, now(), :v, :s)',
                      t=s.t, p=s.asha, n=f"{number}-{index}", v=total, s=status),
                f"invoice id {index}")
    call("invoices", "GET", f"{da}/invoices?patientInsuranceLinkId={s.link}")
    call("invoices no query", "GET", f"{da}/invoices")
    call("invoices missing", "GET", f"{da}/invoices?patientInsuranceLinkId={nothing}")
    call("invoices foreign", "GET", f"{da}/invoices?patientInsuranceLinkId={s.link}",
         who=s.other_headers)
    call("invoices nobody", "GET", f"{da}/invoices?patientInsuranceLinkId={s.link}",
         who="nobody")

    body = {"branchId": branch, "patientInsuranceLinkId": s.link, "preAuthorizationId": approved,
            "billReference": f" {number}-0 ", "surgeryDetails": " s ", "dischargeSummary": "",
            "requestedAmount": 9500.5}
    common(da, body, "da", ("billReference", "surgeryDetails", "dischargeSummary"))
    call("da no pre auth", "POST", da, json={**body, "preAuthorizationId": nothing})
    call("da pre auth not approved", "POST", da, json={**body, "preAuthorizationId": queried})
    call("da bad bill", "POST", da, json={**body, "billReference": "nope"})
    first = new("da create", da, {**body, "admissionId": admission})
    reads(da, first, body, "da")
    act("da respond early", da, first, "respond-query", response="r")
    act("da decide early", da, first, "decide", status="APPROVED")
    call("da update", "PUT", f"{da}/{first}",
         json={**body, "billReference": None, "requestedAmount": 9600, "admissionId": admission})
    act("da submit", da, first, "submit")
    act("da submit again", da, first, "submit")
    call("da update submitted", "PUT", f"{da}/{first}", json=body)
    call("da delete submitted", "DELETE", f"{da}/{first}")
    act("da decide no amount", da, first, "decide", status="PARTIALLY_APPROVED")
    act("da decide query", da, first, "decide", status="QUERY", remarks="bill?")
    act("da respond", da, first, "respond-query", response="attached")
    act("da decide partial", da, first, "decide", status="PARTIALLY_APPROVED",
        approvedAmount=9000.15)
    act("da cancel decided", da, first, "cancel")
    second = new("da create second", da, body)
    act("da cancel", da, second, "cancel")
    vidal_pa = new("pa create vidal for discharge", pa, vidal_body)
    act("pa submit vidal 3", pa, vidal_pa, "submit")
    vidal_da = {**body, "patientInsuranceLinkId": s.vidal_link, "preAuthorizationId": vidal_pa,
                "billReference": None, "requestedAmount": "8000.5"}
    vidal = new("da create vidal", da, vidal_da)
    act("da submit vidal", da, vidal, "submit")
    queried = new("da create vidal query", da, vidal_da)
    with engine.begin() as c:
        c.exec_driver_sql("UPDATE discharge_authorizations SET status = 'QUERY' WHERE id = %s",
                          (queried,))
    act("da respond vidal", da, queried, "respond-query", response="here")
    gone = new("da create gone", da, body)
    call("da delete", "DELETE", f"{da}/{gone}")
    call("da history", "GET", f"{da}/{first}/history")
    call("da list end", "GET", f"{da}?sortBy=createdAt:ASC&limit=100")

    call.log.append(("journal pa", 0, s.history("pre_authorization")))
    call.log.append(("journal da", 0, s.history("discharge_authorization")))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_authorizations(results):
    for step in ("pa create", "pa submit", "pa respond", "pa decide partial", "pa enhance",
                 "pa submit vidal", "pa sync vidal", "pa cancel vidal", "da create",
                 "da submit", "da respond", "da decide partial", "da submit vidal", "da cancel"):
        assert results[step][0] == 201, (step, results[step])
    for step in ("pa get", "pa list", "pa update", "pa history", "pa delete", "da get",
                 "da list", "da update", "da history", "da delete", "invoices"):
        assert results[step][0] == 200, (step, results[step])
    for label in ("pa", "da"):
        assert results[f"{label} foreign GET"][0] == 404
        assert results[f"{label} nobody GET"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report[:12000]
