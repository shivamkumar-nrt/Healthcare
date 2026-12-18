"""The standalone claim register (/insurance/claims), alone and against NestJS.

A valid upload is never sent to NestJS: the documents the other routes need are seeded
straight into both servers' private folders.
"""

import os
import re
import shutil
import uuid
from datetime import datetime
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder, differences
from tests.insurance_support import World, clinic_with, journal
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

GRANTS = {"insurance.claims": ("read", "create", "update", "delete")}
# The FastAPI copy and the scratch folder NestJS runs from.
ROOTS = [Path.cwd() / "private", Path(os.environ.get("NEST_CWD", Path.cwd().parent / "nestcwd_j")) / "private"]
INSTANTS = ("createdAt", "updatedAt", "submittedAt", "decidedAt", "settledAt", "at",
            "uploadedAt")


class Claims(Recorder):
    def _clean(self, value):
        if isinstance(value, dict):
            return {k: ("<set>" if v else v) if k in INSTANTS else self._clean(v)
                    for k, v in value.items()}
        return super()._clean(value)


def run(client, engine, tenants):
    clinic, other = clinic_with(engine, GRANTS), clinic_with(engine, GRANTS)
    world = World(engine, clinic)
    t, branch, north = clinic["tenant"], clinic["branch"], clinic["north"]
    tenants.append(t)
    nothing = str(uuid.uuid4())
    director = clinic["users"]["director"]
    call = Claims(client, "/api/v1/insurance/claims", clinic, names={
        branch: "<main>", north: "<north>", t: "<tenant>", nothing: "<nothing>",
        director: "<director>", other["branch"]: "<otherbranch>",
        clinic["slug"].split("-")[1][-6:]: "<tag>"})
    other_headers = scenario.headers(other, "director")
    north_headers = {**scenario.headers(clinic, "director"), "x-active-branch-id": north}

    def alias(value, name):
        call.names[value] = f"<{name}>"
        return value

    alias(world.value("SELECT email FROM users WHERE id = :i", i=director), "email")
    alias(world.value("SELECT code FROM branches WHERE id = :i", i=branch), "code")

    def person(name, tenant=None, **columns):
        found = alias(world.patient(name, tenant=tenant), f"patient {name}")
        with engine.begin() as c:
            for column, value in columns.items():
                c.execute(text(f'UPDATE patients SET "{column}" = :v WHERE id = :i'),
                          {"v": value, "i": found})
        alias(world.value('SELECT "patientNumber" FROM patients WHERE id = :i', i=found),
              f"no {name}")
        return found

    asha = person("Asha Kumar", insuranceProvider="Star Health", policyNumber="POL-1",
                  insuranceExpiry="2027-03-31", phone="9990001111")
    ravi = person("Ravi Singh", policyNumber=None)
    stranger = person("Zed Other", tenant=other["tenant"])
    with engine.begin() as c:
        def one(sql, **params):
            return str(c.execute(text(sql + " RETURNING id"), params).scalar_one())

        role = one('INSERT INTO roles (name, "tenantId") VALUES (\'Senior Doctor\', :t)', t=t)
        doctor = str(c.execute(text(
            'SELECT id FROM users WHERE id = :u'), {"u": clinic["users"]["editor"]}).scalar_one())
        c.execute(text('UPDATE users SET "roleId" = :r, "isActive" = true WHERE id = :u'),
                  {"r": role, "u": doctor})
        one('INSERT INTO user_profiles ("userId", "firstName", "lastName") VALUES'
            " (:u, 'Meera', 'Das')", u=doctor)

        def invoice(patient, number, day, status="pending"):
            return one('INSERT INTO patient_invoices ("tenantId", "branchId", "patientId",'
                       ' "invoiceNumber", "invoiceDate", total, status) VALUES'
                       " (:t, :b, :p, :n, :d, 1500.5, :s)", t=t, b=branch, p=patient,
                       n=f"{number}-{uuid.uuid4().hex[:6]}", d=day, s=status)

        bill = invoice(asha, "INV1", "2026-05-01 10:00+00")
        older = invoice(asha, "INV0", "2026-04-01 10:00+00")
        invoice(asha, "INVX", "2026-05-02 10:00+00", "cancelled")
        ravi_bill = invoice(ravi, "INVR", "2026-05-03 10:00+00")
    alias(doctor, "doctor")
    alias(world.value("SELECT email FROM users WHERE id = :i", i=doctor), "doctor email")
    for label, row in (("bill", bill), ("older", older), ("ravibill", ravi_bill)):
        alias(row, label)
        alias(world.value('SELECT "invoiceNumber" FROM patient_invoices WHERE id = :i', i=row),
              f"no {label}")

    def new(step, body, **kwargs):
        return (call(step, "POST", "", json=body, **kwargs).get("data") or {}).get("id", nothing)

    def status(step, row, **body):
        return call(step, "PATCH", f"/{row}/status", json=body)

    # --- lookups -----------------------------------------------------------
    call("patients", "GET", "/lookups/patients")
    call("patients search", "GET", "/lookups/patients?search=%20999000%20&limit=1")
    call("patients bad", "GET", "/lookups/patients?limit=99&zz=1")
    call("patients bad limit", "GET", "/lookups/patients?limit=x&search=a&search=b")
    call("doctors", "GET", "/lookups/doctors")
    call("invoices", "GET", f"/lookups/invoices?patientId={asha}")
    call("invoices none", "GET", "/lookups/invoices")
    call("invoices bad", "GET", "/lookups/invoices?patientId=abc&zz=1")
    call("invoices stranger", "GET", f"/lookups/invoices?patientId={stranger}")
    for name in ("patients", "doctors", f"invoices?patientId={asha}"):
        call(f"nobody {name.split('?')[0]}", "GET", f"/lookups/{name}", who="nobody")
    call("foreign patients", "GET", "/lookups/patients", who=other_headers)
    call("foreign doctors", "GET", "/lookups/doctors", who=other_headers)

    # --- create --------------------------------------------------------------
    body = {"patientId": asha, "claimType": "cashless", "claimedAmount": "1000.50"}
    call("empty list", "GET", "")
    call("empty summary", "GET", "/summary")
    call("v empty", "POST", "", json={})
    call("v nulls", "POST", "", json={k: None for k in (
        "patientId", "claimType", "claimedAmount", "submit", "invoiceId", "policyNumber",
        "remarks")})
    call("v types", "POST", "", json={
        "patientId": 1, "claimType": "x", "claimedAmount": "abc", "submit": "yes",
        "invoiceId": 2, "doctorId": "z", "insurerName": 3, "tpaName": "t" * 161,
        "policyNumber": "!bad", "admissionReference": "a" * 65, "diagnosisCode": "c" * 33,
        "diagnosis": "d" * 501, "remarks": 4, "expectedSettlementDate": "soon", "zz": 1})
    call("v amounts", "POST", "", json={**body, "claimedAmount": 0.005})
    call("v too big", "POST", "", json={**body, "claimedAmount": 1000000000})
    call("v blanks", "POST", "", json={
        "patientId": ravi, "claimType": "cashless", "claimedAmount": 5, "insurerName": "  ",
        "invoiceId": "", "doctorId": " ", "expectedSettlementDate": ""})
    call("no policy", "POST", "", json={**body, "patientId": ravi, "insurerName": "X"})
    call("no patient", "POST", "", json={**body, "patientId": nothing})
    call("stranger", "POST", "", json={**body, "patientId": stranger})
    call("wrong invoice", "POST", "", json={**body, "invoiceId": ravi_bill})
    call("no doctor", "POST", "", json={**body, "doctorId": nothing})
    call("foreign branch header", "POST", "", json=body, who={
        **scenario.headers(clinic, "director"), "x-active-branch-id": other["branch"]})
    call("nobody post", "POST", "", json=body, who="nobody")
    first = new("create", {**body, "invoiceId": bill, "doctorId": doctor, "tpaName": " Medi ",
                           "diagnosis": "dx", "diagnosisCode": "I10",
                           "admissionReference": "A1", "remarks": "  note ",
                           "expectedSettlementDate": "2026-07-01"})
    second = new("create submitted", {
        "patientId": ravi, "claimType": "reimbursement", "claimedAmount": 500,
        "insurerName": "Acme", "policyNumber": "R-1", "submit": True})
    third = new("create north", body, who=north_headers)

    # --- read ----------------------------------------------------------------
    call("get", "GET", f"/{first}")
    call("list", "GET", "?sortBy=createdAt:ASC&limit=100")
    call("list default", "GET", "")
    call("list by amount", "GET", "?sortBy=claimedAmount:ASC&sortBy=createdAt:ASC")
    call("search name", "GET", "?search=ravi")
    call("search policy", "GET", "?search=POL-1&sortBy=createdAt:ASC")
    call("filter status", "GET", "?filter.status=$in:draft,rejected&sortBy=createdAt:ASC")
    call("filter type", "GET", f"?filter.claimType=cashless&filter.patientId={asha}"
                               "&sortBy=createdAt:ASC")
    year = datetime.now().year
    call("filter between", "GET",
         f"?filter.createdAt=$btw:2020-01-01,{year + 1}-01-01&sortBy=createdAt:ASC")
    call("filter zoned", "GET", "?filter.createdAt=$gte:2020-01-01T00:00:00%2B05:30"
                                "&filter.submittedAt=$lte:2999-01-01T00:00:00Z")
    call("filter future", "GET", "?filter.createdAt=$gte:2999-01-01")
    call("filter tenant", "GET", f"?filter.tenantId={other['tenant']}")
    call("list north", "GET", "", who=north_headers)
    call("summary north", "GET", "/summary", who=north_headers)
    call("bad id", "GET", "/abc")
    call("missing", "GET", f"/{nothing}")
    call("north cannot see main", "GET", f"/{first}", who=north_headers)
    call("foreign list", "GET", "", who=other_headers)
    call("foreign summary", "GET", "/summary", who=other_headers)
    for name, path in (("list", ""), ("summary", "/summary"), ("get", f"/{first}")):
        call(f"nobody {name}", "GET", path, who="nobody")
    for label, method, suffix, payload in (
            ("get", "GET", "", None), ("patch", "PATCH", "", body),
            ("status", "PATCH", "/status", {"status": "submitted"}),
            ("download", "GET", f"/documents/{nothing}/file", None),
            ("remove", "DELETE", f"/documents/{nothing}", None)):
        fields = None if payload is None else {
            k: v for k, v in payload.items() if k != "patientId"}
        for who, headers in (("foreign", other_headers), ("nobody", "nobody")):
            call(f"{who} {label}", method, f"/{first}{suffix}", who=headers, json=fields)

    # --- update and workflow -------------------------------------------------
    edit = {"claimType": "reimbursement", "claimedAmount": 1200, "insurerName": "New Co",
            "policyNumber": "P/2", "remarks": ""}
    call("bad id and body", "PATCH", "/abc", json={"zz": 1})
    call("update patient refused", "PATCH", f"/{first}", json=body)
    call("update", "PATCH", f"/{first}", json=edit)
    call("update same", "PATCH", f"/{first}", json=edit)
    call("update submitted", "PATCH", f"/{second}", json=edit)
    status("status bad", first, status="x", approvedAmount=-1, settledAmount="a",
           settlementReference=5, expectedSettlementDate="x", remarks=6, zz=1)
    status("status skip", first, status="settled")
    status("status submit", first, status="submitted", expectedSettlementDate=None)
    status("status query blank", first, status="query_raised", remarks="  ")
    status("status reject blank", first, status="rejected")
    status("status query", first, status="query_raised", remarks=" need bills ")
    call("update queried", "PATCH", f"/{first}", json=edit)
    status("status resubmit", first, status="submitted")
    status("status review", first, status="under_review", expectedSettlementDate="2026-08-01")
    status("approve over", first, status="approved", approvedAmount=1201)
    status("approve zero", first, status="approved", approvedAmount=0)
    status("partial none", first, status="partially_approved")
    status("partial full", first, status="partially_approved", approvedAmount=1200)
    status("partial", first, status="partially_approved", approvedAmount="900.25")
    status("settle over", first, status="settled", settledAmount=901)
    status("settle", first, status="settled", settlementReference=" UTR9 ", remarks="paid")
    status("after settle", first, status="rejected", remarks="x")
    status("approve default", second, status="approved")
    status("settle part", second, status="settled", settledAmount=400)
    status("reject", third, status="submitted")
    status("rejected", third, status="rejected", remarks="not covered")
    status("status missing", nothing, status="submitted")
    call("summary", "GET", "/summary")

    # --- documents -----------------------------------------------------------
    open_claim = new("create for documents", body)
    pdf = {"file": ("a.pdf", b"%PDF-1.4 x", "application/pdf")}
    docs = f"/{open_claim}/documents"

    def refuse(step, files, data=None, path=docs, **kwargs):
        call(step, "POST", path, files=files, data=data, **kwargs)

    call("up not multipart", "POST", docs, json={})
    refuse("up no file", {"documentType": (None, "other")})
    refuse("up bad id", pdf, path="/abc/documents")
    refuse("up bad type", pdf, {"documentType": "nope"})
    refuse("up empty", {"file": ("a.pdf", b"", "application/pdf")})
    refuse("up exe", {"file": ("a.exe", b"%PDF", "application/pdf")})
    refuse("up text", {"file": ("a.txt", b"hello", "text/plain")})
    refuse("up mismatch", {"file": ("a.png", b"%PDF", "application/pdf")})
    refuse("up signature", {"file": ("a.pdf", b"<html>", "application/pdf")})
    refuse("up closed", pdf, path=f"/{first}/documents")
    refuse("up missing claim", pdf, path=f"/{nothing}/documents")
    refuse("up foreign", pdf, who=other_headers)
    refuse("up nobody", pdf, who="nobody")

    def seed(claim, label, name, stored=True, size=8):
        path = f"insurance-claims/{claim}/{uuid.uuid4().hex[:12]}.pdf"
        if stored:
            for root in ROOTS:
                (root / t / path).parent.mkdir(parents=True, exist_ok=True)
                (root / t / path).write_bytes(b"%PDF" + b"x" * (size - 4))
        file_id = world.one(
            'INSERT INTO file_manager_files ("tenantId", name, "storagePath", "mimeType", size,'
            " title) VALUES (:t, :n, :p, 'application/pdf', :s, 'final_bill')",
            t=t, n=name, p=f"/private/{path}", s=size)
        row = world.one(
            'INSERT INTO insurance_claim_documents ("tenantId", "claimId", "documentType",'
            ' "fileId", "uploadedBy") VALUES (:t, :c, \'final_bill\', :f, :u)',
            t=t, c=claim, f=file_id, u=director)
        alias(file_id, f"file {label}")
        return alias(row, label)

    one = seed(open_claim, "doc one", "bill (1) é.pdf")
    two = seed(open_claim, "doc two", "two.pdf", stored=False)
    sent = seed(second, "doc sent", "sent.pdf")
    with engine.begin() as c:
        c.execute(text(
            'INSERT INTO tenant_subscription_usage_snapshots ("tenantId", "storageUsedGb",'
            ' "apiCallsUsed", "apiCallsLimit", "capturedAt") VALUES (:t, 1, 0, 10, now())'),
            {"t": t})
    call("get with documents", "GET", f"/{open_claim}")
    call("list with documents", "GET", "?sortBy=createdAt:ASC&limit=100")

    def fetch(step, claim, document):
        response = client.get(f"/api/v1/insurance/claims/{claim}/documents/{document}/file",
                              headers=scenario.headers(clinic, "director"))
        call.log.append((step, response.status_code, [
            response.headers["content-type"].split(";")[0],
            response.headers.get("content-disposition"),
            response.headers.get("x-content-type-options"),
            len(response.content) if response.status_code == 200
            else response.json()["message"]]))

    fetch("download", open_claim, one)
    fetch("download gone", open_claim, two)
    fetch("download wrong claim", second, one)
    fetch("download bad", "abc", "def")
    call("remove bad", "DELETE", "/abc/documents/def")
    call("remove missing", "DELETE", f"{docs}/{nothing}")
    call("remove sent", "DELETE", f"/{second}/documents/{sent}")
    call("remove foreign", "DELETE", f"{docs}/{one}", who=other_headers)
    call("remove", "DELETE", f"{docs}/{one}")
    fetch("download removed", open_claim, one)
    call("get after remove", "GET", f"/{open_claim}")
    used = world.value('SELECT "storageUsedGb"::text FROM tenant_subscription_usage_snapshots'
                       ' WHERE "tenantId" = :t', t=t)
    call.log.append(("storage", 0, used))
    logged = journal(engine, t, call._clean)
    call.log.append(("journal", 0, [
        [row[0], row[1], row[3], row[4]] for row in logged]))
    return [(step, code, _numbers(value)) for step, code, value in call.log]


def _numbers(value):
    """Document ids inside a detail or a journal are aliased like any other value."""
    if isinstance(value, dict):
        return {k: "<id>" if k in ("documentId",) and isinstance(v, str)
                and not v.startswith("<") else _numbers(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_numbers(v) for v in value]
    if isinstance(value, str):
        return re.sub(r"[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", "<uuid>", value)
    return value


@pytest.fixture(scope="module")
def tenants():
    """Removes the files each run left, in both private folders."""
    found = []
    yield found
    for tenant in found:
        for root in ROOTS:
            shutil.rmtree(root / tenant, ignore_errors=True)


@pytest.fixture(scope="module")
def results(app, tenants):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine, tenants)
    return {step: (status, body) for step, status, body in log}


def test_claim_register(results):
    for step in ("create", "create submitted", "create north", "create for documents"):
        assert results[step][0] == 201, (step, results[step])
    for step in ("patients", "doctors", "invoices", "get", "list", "summary", "update",
                 "status submit", "status query", "partial", "settle", "approve default",
                 "rejected", "get with documents", "download", "remove", "search name",
                 "filter between", "filter zoned"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("foreign get", "foreign patch", "foreign status"):
        assert results[step][0] == 404, (step, results[step])
    for step in ("nobody list", "nobody get", "nobody patch", "nobody post", "up nobody"):
        assert results[step][0] == 403, (step, results[step])


def test_upload(app, tmp_path, monkeypatch):  # noqa: F811
    """A successful upload, FastAPI only (never compared with NestJS)."""
    client = TestClient(app, raise_server_exceptions=False)
    clinic = clinic_with(app.state.engine, GRANTS)
    world = World(app.state.engine, clinic)
    patient = world.patient("Uma")
    headers = scenario.headers(clinic, "director")
    base = "/api/v1/insurance/claims"
    claim = client.post(base, headers=headers, json={
        "patientId": patient, "claimType": "cashless", "claimedAmount": 10,
        "insurerName": "I"}).json()["data"]
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("PRIVATE_STORAGE_DIR", raising=False)
    response = client.post(f"{base}/{claim['id']}/documents", headers=headers,
                           files={"file": ('a"b.pdf', b"%PDF-1.4", "application/pdf")},
                           data={"documentType": " "})
    assert response.status_code == 201, response.text
    data = response.json()["data"]
    assert data["documentType"] == "other" and data["size"] == 8
    stored = list((tmp_path / "private" / clinic["tenant"]).rglob("*.pdf"))
    assert len(stored) == 1 and stored[0].read_bytes() == b"%PDF-1.4"
    found = client.get(f"{base}/{claim['id']}/documents/{data['id']}/file", headers=headers)
    assert found.status_code == 200 and found.content == b"%PDF-1.4"
    detail = client.get(f"{base}/{claim['id']}", headers=headers).json()["data"]
    assert [e["action"] for e in detail["timeline"]] == ["Document uploaded", "Claim created"]


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results, tenants):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine, tenants)
    report = differences(theirs, results)
    assert not report, report[:9000]
