"""Cashless and reimbursement claims, settlements, reconciliations, alone and against NestJS."""

import os
import re

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.insurance_support import Setup
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

ALL = ("read", "create", "update", "delete")
GRANTS = {f"insurance.{f}": ALL for f in
          ("pre-authorization", "discharge-authorization", "cashless-claim",
           "reimbursement-claim", "settlement", "reconciliation")}


def run(client, engine):
    s = Setup(client, engine, GRANTS)
    s.links()
    call, branch, nothing = s.call, s.branch, s.nothing
    admission = s.admission(s.asha, "admission")
    package = s.make("hbp-packages", packageCode="SG1", packageName="Cataract", rate="125000")
    package2 = s.make("hbp-packages", packageCode="SG2", packageName="Knee", rate="125000")

    def new(step, base, body=None):
        return (call(step, "POST", base, json=body).get("data") or {}).get("id", nothing)

    def act(step, base, row, action, **payload):
        return call(step, "POST", f"{base}/{row}/{action}", json=payload or None)

    def shared(base, body, label, actions, search):
        call(f"{label} empty", "GET", base)
        call(f"{label} bad branch query", "GET", f"{base}?branchId=1")
        call(f"{label} bad id", "GET", f"{base}/abc")
        call(f"{label} missing", "GET", f"{base}/{nothing}")
        call(f"{label} v empty", "POST", base, json={})
        call(f"{label} v nulls", "POST", base, json={k: None for k in body})
        call(f"{label} v types", "POST", base, json={**{k: [] for k in body}, "zz": 1})
        call(f"{label} v negative", "POST", base,
             json={k: -1 if isinstance(v, (int, float)) else v for k, v in body.items()})
        call(f"{label} foreign branch", "POST", base,
             json={**body, "branchId": s.other["branch"]})

    def reads(base, row, body, label, search, actions):
        call(f"{label} get", "GET", f"{base}/{row}")
        call(f"{label} list", "GET", f"{base}?sortBy=createdAt:ASC&limit=100")
        call(f"{label} search", "GET", f"{base}?search={search}&sortBy=createdAt:ASC")
        call(f"{label} filtered", "GET", f"{base}?filter.status=DRAFT&branchId={branch}")
        call(f"{label} list north", "GET", base,
             who={**scenario.headers(s.clinic, "director"), "x-active-branch-id": s.north})
        call(f"{label} foreign list", "GET", base, who=s.other_headers)
        call(f"{label} nobody list", "GET", base, who="nobody")
        call(f"{label} nobody post", "POST", base, who="nobody", json=body)
        steps = [("GET", "", None), ("DELETE", "", None), *(
            ("POST", f"/{name}", payload) for name, payload in actions)]
        for method, suffix, payload in steps:
            for who, headers in (("foreign", s.other_headers), ("nobody", "nobody")):
                call(f"{label} {who} {method}{suffix}", method, f"{base}/{row}{suffix}",
                     who=headers, json=payload)

    # --- an approved pre-authorisation and discharge to hang claims on --------
    def approved_pre_auth(link, amount, **more):
        row = new(f"pa {len(call.log)}", "/pre-authorizations", {
            "branchId": branch, "patientInsuranceLinkId": link, "diagnosis": "dx",
            "procedure": "px", "requestedAmount": amount, **more})
        call(f"pa submit {len(call.log)}", "POST", f"/pre-authorizations/{row}/submit")
        call(f"pa decide {len(call.log)}", "POST", f"/pre-authorizations/{row}/decide",
             json={"status": "APPROVED", "approvedAmount": amount})
        return row

    def approved_discharge(link, pre_auth, amount):
        row = new(f"da {len(call.log)}", "/discharge-authorizations", {
            "branchId": branch, "patientInsuranceLinkId": link, "preAuthorizationId": pre_auth,
            "requestedAmount": amount, "surgeryDetails": "surgery"})
        call(f"da submit {len(call.log)}", "POST", f"/discharge-authorizations/{row}/submit")
        call(f"da decide {len(call.log)}", "POST", f"/discharge-authorizations/{row}/decide",
             json={"status": "APPROVED", "approvedAmount": amount})
        return row

    pa = approved_pre_auth(s.link, 50000, hbpPackageId=package)
    draft_pa = new("pa draft", "/pre-authorizations", {
        "branchId": branch, "patientInsuranceLinkId": s.link, "diagnosis": "dx",
        "procedure": "px", "requestedAmount": 100})
    discharge = approved_discharge(s.link, pa, 45000)
    vidal_pa = approved_pre_auth(s.vidal_link, 20000)
    vidal_discharge = approved_discharge(s.vidal_link, vidal_pa, 18000)

    # --- cashless claims ------------------------------------------------------
    cc = "/cashless-claims"
    body = {"branchId": branch, "patientInsuranceLinkId": s.link, "diagnosis": " d ",
            "requestedAmount": 10000.5, "packageCode": " C "}
    actions = [("submit", None), ("decide", {"status": "REJECTED"}),
               ("settle", {"settledAmount": 1, "settlementReference": "r"}), ("cancel", None),
               ("sync-status", None)]
    shared(cc, body, "cc", actions, "d")
    call("cc bad id and body", "PUT", f"{cc}/abc", json={"zz": 1})
    call("cc no link", "POST", cc, json={**body, "patientInsuranceLinkId": nothing})
    call("cc no pre auth", "POST", cc, json={**body, "preAuthorizationId": nothing})
    call("cc draft pre auth", "POST", cc, json={**body, "preAuthorizationId": draft_pa})
    call("cc package mismatch", "POST", cc,
         json={**body, "preAuthorizationId": pa, "hbpPackageId": package2})
    call("cc over rate", "POST", cc,
         json={**body, "preAuthorizationId": pa, "requestedAmount": 1250000})
    call("cc no package", "POST", cc, json={**body, "hbpPackageId": nothing})
    first = new("cc create", cc, {**body, "preAuthorizationId": pa, "admissionId": admission})
    second = new("cc create plain", cc, body)
    reads(cc, first, body, "cc", "d", actions)
    call("cc filter discharge", "GET", f"{cc}?filter.dischargeAuthorizationId={discharge}")
    act("cc decide early", cc, first, "decide", status="APPROVED", approvedAmount=1)
    act("cc settle early", cc, first, "settle", settledAmount=1, settlementReference="r")
    act("cc sync not vidal", cc, first, "sync-status")
    call("cc update", "PUT", f"{cc}/{first}",
         json={**body, "requestedAmount": 9000, "admissionId": admission})
    act("cc submit", cc, first, "submit")
    act("cc submit again", cc, first, "submit")
    call("cc update submitted", "PUT", f"{cc}/{first}", json=body)
    call("cc delete submitted", "DELETE", f"{cc}/{first}")
    act("cc decide v", cc, first, "decide", status="QUERY", approvedAmount=-1, remarks=1)
    act("cc decide no amount", cc, first, "decide", status="APPROVED")
    act("cc decide partial over", cc, first, "decide", status="PARTIALLY_APPROVED",
        approvedAmount=9000)
    act("cc decide over", cc, first, "decide", status="APPROVED", approvedAmount=9000.5)
    act("cc decide", cc, first, "decide", status="PARTIALLY_APPROVED", approvedAmount="8000.25",
        remarks=" cut ")
    act("cc settle v", cc, first, "settle", settledAmount="x", settlementReference="")
    act("cc settle over", cc, first, "settle", settledAmount=8001, settlementReference="r")
    act("cc settle", cc, first, "settle", settledAmount=8000, settlementReference=" UTR1 ",
        remarks="paid")
    act("cc cancel settled", cc, first, "cancel")
    act("cc submit second", cc, second, "submit")
    act("cc reject", cc, second, "decide", status="REJECTED", approvedAmount=5)
    act("cc cancel", cc, second, "cancel")
    act("cc cancel again", cc, second, "cancel")
    call("cc history", "GET", f"{cc}/{first}/history")
    gone = new("cc create gone", cc, body)
    call("cc delete", "DELETE", f"{cc}/{gone}")

    pmjay = new("cc create pmjay", cc, {**body, "patientInsuranceLinkId": s.pmjay_link})
    act("cc submit pmjay unverified", cc, pmjay, "submit")
    vidal = new("cc create vidal", cc, {**body, "patientInsuranceLinkId": s.vidal_link})
    act("cc submit vidal", cc, vidal, "submit")
    act("cc sync vidal", cc, vidal, "sync-status")

    gen = f"{cc}/from-discharge-auth"
    call("gen bad id", "POST", f"{gen}/abc")
    call("gen missing", "POST", f"{gen}/{nothing}")
    call("gen foreign", "POST", f"{gen}/{discharge}", who=s.other_headers)
    call("gen nobody", "POST", f"{gen}/{discharge}", who="nobody")
    draft_da = new("da draft", "/discharge-authorizations", {
        "branchId": branch, "patientInsuranceLinkId": s.link, "preAuthorizationId": pa,
        "requestedAmount": 10})
    call("gen draft", "POST", f"{gen}/{draft_da}")
    generated = new("gen", f"{gen}/{discharge}")
    call("gen again", "POST", f"{gen}/{discharge}")
    generated_vidal = new("gen vidal", f"{gen}/{vidal_discharge}")

    # --- reimbursement claims --------------------------------------------------
    rc = "/reimbursement-claims"
    body = {"branchId": branch, "patientInsuranceLinkId": s.link, "diagnosis": " d ",
            "treatmentDate": "2026-05-01", "billReference": " B-1 ", "billAmount": 5000,
            "claimedAmount": "4000.5"}
    actions = [("submit", None), ("decide", {"status": "REJECTED"}),
               ("settle", {"settledAmount": 1, "settlementReference": "r"}), ("cancel", None)]
    shared(rc, body, "rc", actions, "b-1")
    call("rc over bill", "POST", rc, json={**body, "claimedAmount": 6000})
    call("rc over bill bad branch", "POST", rc,
         json={**body, "claimedAmount": 6000, "branchId": s.other["branch"]})
    call("rc bad date", "POST", rc, json={**body, "treatmentDate": "01/05/2026"})
    r1 = new("rc create", rc, {**body, "admissionId": admission})
    r2 = new("rc create plain", rc, body)
    reads(rc, r1, body, "rc", "b-1", actions)
    call("rc update", "PUT", f"{rc}/{r1}", json={**body, "claimedAmount": 4500,
                                                 "treatmentDate": "2026-05-02"})
    call("rc update over", "PUT", f"{rc}/{r1}", json={**body, "claimedAmount": 9999})
    act("rc submit", rc, r1, "submit")
    act("rc submit again", rc, r1, "submit")
    act("rc decide no amount", rc, r1, "decide", status="APPROVED")
    act("rc decide over", rc, r1, "decide", status="APPROVED", approvedAmount=4501)
    act("rc decide partial", rc, r1, "decide", status="PARTIALLY_APPROVED", approvedAmount=4000,
        remarks="x")
    act("rc settle over", rc, r1, "settle", settledAmount=4001, settlementReference="r")
    act("rc settle", rc, r1, "settle", settledAmount=3900, settlementReference="U2")
    act("rc cancel settled", rc, r1, "cancel")
    act("rc cancel", rc, r2, "cancel")
    call("rc history", "GET", f"{rc}/{r1}/history")
    gone = new("rc create gone", rc, body)
    call("rc delete", "DELETE", f"{rc}/{gone}")

    # --- settlements -----------------------------------------------------------
    st = "/settlements"
    open_claim = new("cc create open", cc, {
        "branchId": branch, "patientInsuranceLinkId": s.link, "diagnosis": "d",
        "requestedAmount": 700})
    body = {"branchId": branch, "claimType": "CASHLESS_CLAIM", "claimId": open_claim,
            "claimedAmount": "700.5"}
    call("st list auto", "GET", f"{st}?sortBy=createdAt:ASC&limit=100")
    call("st v empty", "POST", st, json={})
    call("st v types", "POST", st, json={"branchId": 1, "claimType": "X", "claimId": 2,
                                        "claimedAmount": -1, "zz": 1})
    call("st foreign branch", "POST", st, json={**body, "branchId": s.other["branch"]})
    call("st no claim", "POST", st, json={**body, "claimId": nothing})
    call("st wrong type", "POST", st, json={**body, "claimType": "REIMBURSEMENT_CLAIM"})
    call("st already settled", "POST", st, json={**body, "claimId": first})
    one = new("st create", st, body)
    two = new("st create second", st, {**body, "claimType": "REIMBURSEMENT_CLAIM",
                                       "claimId": r2})
    call("st bad id and body", "PUT", f"{st}/abc", json={"zz": 1})
    call("st bad id", "GET", f"{st}/abc")
    call("st missing", "GET", f"{st}/{nothing}")
    call("st get", "GET", f"{st}/{one}")
    call("st search", "GET", f"{st}?search=UTR1")
    call("st filtered", "GET", f"{st}?filter.claimType=CASHLESS_CLAIM&filter.status=PENDING"
                               f"&branchId={branch}")
    for method, suffix, payload in (
            ("GET", "", None), ("GET", "/pdf", None), ("DELETE", "", None), ("PUT", "", body),
            ("POST", "/process", {}),
            ("POST", "/settle", {"settledAmount": 1, "paymentReference": "p",
                                 "paymentMode": "UPI", "settlementDate": "2026-05-01"}),
            ("POST", "/mark-failed", {"remarks": "r"}), ("POST", "/dispute", {"remarks": "r"}),
            ("POST", "/vings-sync", None), ("POST", "/cancel", None)):
        for who, headers in (("foreign", s.other_headers), ("nobody", "nobody")):
            call(f"st {who} {method}{suffix}", method, f"{st}/{one}{suffix}", who=headers,
                 json=payload)
    call("st nobody list", "GET", st, who="nobody")
    call("st nobody post", "POST", st, who="nobody", json=body)
    call("st update", "PUT", f"{st}/{one}", json={**body, "claimedAmount": 650})
    act("st sync not vidal", st, one, "vings-sync")
    act("st sync reimbursement", st, two, "vings-sync")
    act("st dispute early", st, one, "dispute", remarks="r")
    act("st process v", st, one, "process", approvedAmount="x", deductions=-1, remarks=4)
    act("st process null", st, one, "process", approvedAmount=None)
    act("st process", st, one, "process", approvedAmount=600, deductions="50.25", remarks=" go ")
    act("st process again", st, one, "process")
    call("st update processing", "PUT", f"{st}/{one}", json=body)
    pay = {"settledAmount": 550, "paymentReference": " PAY-1 ", "paymentMode": "UPI",
           "settlementDate": "2026-05-03"}
    act("st settle v", st, one, "settle", settledAmount=-1, paymentReference="",
        paymentMode="CASH", settlementDate="x")
    act("st settle over", st, one, "settle", **{**pay, "settledAmount": 100000})
    act("st settle", st, one, "settle", **pay)
    call("cc after settlement", "GET", f"{cc}/{open_claim}")
    act("st settle again", st, one, "settle", **pay)
    act("st cancel settled", st, one, "cancel")
    call("st delete settled", "DELETE", f"{st}/{one}")
    act("st dispute v", st, one, "dispute", remarks="")
    act("st dispute", st, one, "dispute", remarks=" short ")
    act("st failed", st, two, "mark-failed", remarks=" bounced ")
    act("st failed again", st, two, "mark-failed", remarks="again")
    act("st cancel failed", st, two, "cancel")
    three = new("st create third", st, {**body, "claimId": second, "claimedAmount": 5})
    call("st delete", "DELETE", f"{st}/{three}")

    fc = f"{st}/from-claim"
    fresh = new("cc create fresh", cc, {
        "branchId": branch, "patientInsuranceLinkId": s.link, "diagnosis": "d",
        "requestedAmount": 900})
    call("from claim bad type", "POST", f"{fc}/OTHER/{fresh}")
    call("from claim bad id", "POST", f"{fc}/CASHLESS_CLAIM/abc")
    call("from claim missing", "POST", f"{fc}/CASHLESS_CLAIM/{nothing}")
    call("from claim foreign", "POST", f"{fc}/CASHLESS_CLAIM/{fresh}", who=s.other_headers)
    call("from claim nobody", "POST", f"{fc}/CASHLESS_CLAIM/{fresh}", who="nobody")
    call("from claim", "POST", f"{fc}/CASHLESS_CLAIM/{fresh}")
    call("from claim again", "POST", f"{fc}/CASHLESS_CLAIM/{fresh}")
    call("sync claim bad type", "POST", f"{fc}/REIMBURSEMENT_CLAIM/{fresh}/vings-sync")
    call("sync claim missing", "POST", f"{fc}/CASHLESS_CLAIM/{nothing}/vings-sync")
    plain = new("cc create sync plain", cc, {
        "branchId": branch, "patientInsuranceLinkId": s.link, "diagnosis": "d",
        "requestedAmount": 300})
    call("sync claim not vidal", "POST", f"{fc}/CASHLESS_CLAIM/{plain}/vings-sync")
    call("sync claim vidal", "POST", f"{fc}/CASHLESS_CLAIM/{generated_vidal}/vings-sync")
    call("sync claim vidal again", "POST", f"{fc}/CASHLESS_CLAIM/{generated_vidal}/vings-sync")
    call("cc after sync", "GET", f"{cc}/{generated_vidal}")
    pdf_headers = scenario.headers(s.clinic, "director")
    for query in ("", "?disposition=attachment"):
        response = client.get(f"/api/v1/insurance{st}/{one}/pdf{query}", headers=pdf_headers)
        call.log.append((f"pdf{query}", response.status_code, [
            response.headers["content-type"], response.content[:5].decode(),
            re.sub(r"\d{8}-\d{4}", "<no>", response.headers["content-disposition"])]))
    call("pdf missing", "GET", f"{st}/{nothing}/pdf")

    # --- reconciliations --------------------------------------------------------
    rec = "/reconciliations"
    call("rec list auto", "GET", f"{rec}?sortBy=createdAt:ASC&limit=100")
    call("rec v empty", "POST", rec, json={})
    call("rec foreign branch", "POST", rec,
         json={"branchId": s.other["branch"], "settlementId": one})
    call("rec no settlement", "POST", rec, json={"branchId": branch, "settlementId": nothing})
    call("rec not settled", "POST", rec, json={"branchId": branch, "settlementId": two})
    call("st list for rec", "GET", f"{st}?filter.status=SETTLED&sortBy=createdAt:ASC")

    def settled(label, amount):
        claim = new(f"cc for {label}", cc, {
            "branchId": branch, "patientInsuranceLinkId": s.link, "diagnosis": "d",
            "requestedAmount": amount})
        row = new(f"st for {label}", st, {**body, "claimId": claim, "claimedAmount": amount})
        act(f"st settle for {label}", st, row, "settle",
            **{**pay, "settledAmount": amount, "paymentReference": label})
        return row

    exact, short, excess, auto = (settled(k, 100) for k in ("exact", "short", "excess", "auto"))
    made = {}
    for label, row in (("exact", exact), ("short", short), ("excess", excess)):
        made[label] = new(f"rec create {label}", rec, {"branchId": branch, "settlementId": row})
    call("rec duplicate", "POST", rec, json={"branchId": branch, "settlementId": exact})
    call("rec bad id", "GET", f"{rec}/abc")
    call("rec missing", "GET", f"{rec}/{nothing}")
    call("rec get", "GET", f"{rec}/{made['exact']}")
    call("rec search", "GET", f"{rec}?search=rc-&sortBy=createdAt:ASC")
    call("rec filtered", "GET", f"{rec}?filter.status=PENDING&filter.settlementId={short}")
    receive = {"receivedAmount": 100, "bankReference": " BANK ",
               "reconciliationDate": "2026-05-05"}
    for method, suffix, payload in (("GET", "", None), ("DELETE", "", None),
                                    ("POST", "/reconcile", receive),
                                    ("POST", "/dispute", {"remarks": "r"})):
        for who, headers in (("foreign", s.other_headers), ("nobody", "nobody")):
            call(f"rec {who} {method}{suffix}", method, f"{rec}/{made['exact']}{suffix}",
                 who=headers, json=payload)
    call("rec nobody list", "GET", rec, who="nobody")
    act("rec dispute early", rec, made["exact"], "dispute", remarks="r")
    act("rec reconcile v", rec, made["exact"], "reconcile", receivedAmount=-1, bankReference="",
        reconciliationDate="x")
    act("rec exact", rec, made["exact"], "reconcile", **receive)
    act("rec again", rec, made["exact"], "reconcile", **receive)
    act("rec short", rec, made["short"], "reconcile", **{**receive, "receivedAmount": "99.5",
                                                         "remarks": "r"})
    act("rec excess", rec, made["excess"], "reconcile", **{**receive, "receivedAmount": 101})
    act("rec dispute", rec, made["short"], "dispute", remarks=" why ")
    call("rec delete done", "DELETE", f"{rec}/{made['exact']}")
    pending = settled("pending", 50)
    gone = new("rec create gone", rec, {"branchId": branch, "settlementId": pending})
    call("rec delete", "DELETE", f"{rec}/{gone}")
    ar = f"{rec}/auto-reconcile"
    call("auto bad id", "POST", f"{ar}/abc")
    call("auto missing", "POST", f"{ar}/{nothing}")
    call("auto not settled", "POST", f"{ar}/{two}")
    call("auto foreign", "POST", f"{ar}/{auto}", who=s.other_headers)
    call("auto nobody", "POST", f"{ar}/{auto}", who="nobody")
    call("auto new", "POST", f"{ar}/{auto}")
    call("auto existing", "POST", f"{ar}/{auto}")
    call("auto on disputed", "POST", f"{ar}/{short}")
    call("rec list end", "GET", f"{rec}?sortBy=createdAt:ASC&limit=100")
    call("st list end", "GET", f"{st}?sortBy=createdAt:ASC&limit=100")
    call("cc list end", "GET", f"{cc}?sortBy=createdAt:ASC&limit=100")

    for kind in ("cashless_claim", "reimbursement_claim", "claim_settlement",
                 "payment_reconciliation"):
        call.log.append((f"journal {kind}", 0, s.history(kind)))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_case_claims(results):
    for step in ("cc create", "cc submit", "cc decide", "cc settle", "cc submit vidal",
                 "cc sync vidal", "gen", "gen vidal", "rc create", "rc submit",
                 "rc decide partial", "rc settle", "st create", "st process", "st settle",
                 "st dispute", "st failed", "from claim", "sync claim vidal", "rec create exact",
                 "rec exact", "rec short", "rec excess", "rec dispute", "auto new",
                 "auto existing"):
        assert results[step][0] == 201, (step, results[step])
    for step in ("cc get", "cc list", "cc update", "cc history", "cc delete", "rc get", "rc list",
                 "rc update", "rc history", "rc delete", "st get", "st search", "st update",
                 "st delete", "rec get", "rec search", "rec delete", "pdf"):
        assert results[step][0] == 200, (step, results[step])
    for label in ("cc", "rc", "st", "rec"):
        assert results[f"{label} foreign GET"][0] == 404, label
        assert results[f"{label} nobody GET"][0] == 403, label


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report[:12000]
