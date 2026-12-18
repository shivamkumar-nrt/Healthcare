"""Insurer queries and claim documents, alone and against NestJS.

Uploads are never sent to NestJS with a valid request: the files the other routes need are
seeded straight into both servers' storage folders.
"""

import os
import shutil
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import differences
from tests.insurance_support import Setup
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

ALL = ("read", "create", "update", "delete")
GRANTS = {f"insurance.{f}": ALL for f in
          ("pre-authorization", "cashless-claim", "reimbursement-claim", "query", "document")}
# The FastAPI copy and the scratch folder NestJS runs from.
ROOTS = [Path.cwd() / "private-storage" / "insurance-documents",
         Path(os.environ.get("NEST_CWD", Path.cwd().parent / "nestcwd_j")) / "private-storage" / "insurance-documents"]


def seed(engine, s, entity_type, entity_id, name, mime, size, stored=True):
    key = os.path.join(s.t, s.branch, entity_type, entity_id, name)
    if stored:
        for root in ROOTS:
            (root / key).parent.mkdir(parents=True, exist_ok=True)
            (root / key).write_bytes(b"x" * size)
    with engine.begin() as c:
        return str(c.execute(text(
            'INSERT INTO insurance_documents ("tenantId", "branchId", "entityType", "entityId",'
            ' "documentType", "fileName", "mimeType", "fileSize", "storageKey")'
            " VALUES (:t, :b, :type, :e, 'BILL', :n, :m, :size, :key) RETURNING id"),
            {"t": s.t, "b": s.branch, "type": entity_type, "e": entity_id, "n": name, "m": mime,
             "size": size, "key": key}).scalar_one())


def run(client, engine, tenants):
    s = Setup(client, engine, GRANTS)
    tenants.append(s.t)
    s.links()
    call, branch, nothing = s.call, s.branch, s.nothing

    def new(step, base, body=None):
        return (call(step, "POST", base, json=body).get("data") or {}).get("id", nothing)

    def act(step, base, row, action, **payload):
        return call(step, "POST", f"{base}/{row}/{action}", json=payload or None)

    def refusals(base, row, steps, label):
        for method, suffix, payload in steps:
            for who, headers in (("foreign", s.other_headers), ("nobody", "nobody")):
                call(f"{label} {who} {method}{suffix}", method, f"{base}/{row}{suffix}",
                     who=headers, json=payload)

    def pre_auth(link, label, submit=True):
        row = new(f"pa {label}", "/pre-authorizations", {
            "branchId": branch, "patientInsuranceLinkId": link, "diagnosis": "dx",
            "procedure": "px", "requestedAmount": 100})
        if submit:
            call(f"pa submit {label}", "POST", f"/pre-authorizations/{row}/submit")
        return row

    plain_pa = pre_auth(s.link, "plain")
    vidal_pa = pre_auth(s.vidal_link, "vidal")
    claim = new("cc", "/cashless-claims", {
        "branchId": branch, "patientInsuranceLinkId": s.link, "diagnosis": "d",
        "requestedAmount": 10})
    vidal_claim = new("cc vidal", "/cashless-claims", {
        "branchId": branch, "patientInsuranceLinkId": s.vidal_link, "diagnosis": "d",
        "requestedAmount": 10})
    call("cc vidal submit", "POST", f"/cashless-claims/{vidal_claim}/submit")
    reimbursement = new("rc", "/reimbursement-claims", {
        "branchId": branch, "patientInsuranceLinkId": s.link, "diagnosis": "d",
        "treatmentDate": "2026-05-01", "billReference": "B", "billAmount": 5,
        "claimedAmount": 5})

    # --- queries -----------------------------------------------------------
    q = "/queries"
    body = {"branchId": branch, "entityType": "PRE_AUTHORIZATION", "entityId": plain_pa,
            "queryText": " please send ", "dueDate": "2026-06-01"}
    call("q empty", "GET", q)
    call("q bad branch query", "GET", f"{q}?branchId=1")
    call("q bad id", "GET", f"{q}/abc")
    call("q missing", "GET", f"{q}/{nothing}")
    call("q v empty", "POST", q, json={})
    call("q v nulls", "POST", q, json={k: None for k in body})
    call("q v types", "POST", q, json={**{k: [] for k in body}, "priority": "X", "zz": 1})
    call("q v blank date", "POST", q, json={**body, "dueDate": "", "queryText": ""})
    call("q foreign branch", "POST", q, json={**body, "branchId": s.other["branch"]})
    call("q wrong type", "POST", q, json={**body, "entityType": "CASHLESS_CLAIM"})
    call("q bad id and body", "PUT", f"{q}/abc", json={"zz": 1})
    first = new("q create", q, body)
    second = new("q create cc", q, {**body, "entityType": "CASHLESS_CLAIM", "entityId": claim,
                                    "priority": "URGENT", "dueDate": None})
    third = new("q create rc", q, {**body, "entityType": "REIMBURSEMENT_CLAIM",
                                   "entityId": reimbursement, "priority": "LOW"})
    vidal_q = new("q create vidal pa", q, {**body, "entityId": vidal_pa})
    vidal_cq = new("q create vidal cc", q, {**body, "entityType": "CASHLESS_CLAIM",
                                            "entityId": vidal_claim})
    call("q get", "GET", f"{q}/{first}")
    call("q list", "GET", f"{q}?sortBy=createdAt:ASC&limit=100")
    call("q search", "GET", f"{q}?search=send&sortBy=createdAt:ASC")
    call("q filtered", "GET", f"{q}?filter.status=OPEN&filter.entityId={claim}&branchId={branch}")
    call("q by priority", "GET", f"{q}?sortBy=priority:ASC&sortBy=createdAt:ASC")
    call("q list north", "GET", q,
         who={**scenario.headers(s.clinic, "director"), "x-active-branch-id": s.north})
    call("q foreign list", "GET", q, who=s.other_headers)
    call("q nobody list", "GET", q, who="nobody")
    call("q nobody post", "POST", q, who="nobody", json=body)
    refusals(q, first, [
        ("GET", "", None), ("PUT", "", body), ("DELETE", "", None),
        ("POST", "/assign", {"assignedToName": "A"}), ("POST", "/start-progress", None),
        ("POST", "/respond", {"response": "r"}), ("POST", "/review", None),
        ("POST", "/resolve", {}), ("POST", "/close", None)], "q")
    call("q update", "PUT", f"{q}/{first}", json={**body, "priority": "HIGH", "queryText": "v2"})
    call("q update same", "PUT", f"{q}/{first}",
         json={**body, "priority": "HIGH", "queryText": "v2"})
    call("q update wrong", "PUT", f"{q}/{first}", json={**body, "entityId": nothing})
    act("q progress early", q, first, "start-progress")
    act("q respond early", q, first, "respond", response="r")
    act("q review early", q, first, "review")
    act("q resolve early", q, first, "resolve")
    act("q assign v", q, first, "assign", assignedToName="")
    act("q respond v", q, first, "respond")
    act("q resolve v", q, first, "resolve", remarks=5)
    act("q assign", q, first, "assign", assignedToName=" Priya ")
    act("q assign again", q, first, "assign", assignedToName="x")
    call("q update assigned", "PUT", f"{q}/{first}", json=body)
    call("q delete assigned", "DELETE", f"{q}/{first}")
    act("q progress", q, first, "start-progress")
    act("q respond", q, first, "respond", response=" done ")
    act("q review", q, first, "review")
    act("q resolve", q, first, "resolve", remarks=" ok ")
    act("q close", q, first, "close")
    act("q close again", q, first, "close")
    for label, row in (("cc", second), ("vidal pa", vidal_q), ("vidal cc", vidal_cq)):
        act(f"q assign {label}", q, row, "assign", assignedToName="P")
        act(f"q respond {label}", q, row, "respond", response="attached")
    act("q resolve cc", q, second, "resolve")
    call("q delete", "DELETE", f"{q}/{third}")
    call("q get deleted", "GET", f"{q}/{third}")

    sync = f"{q}/sync-vings"

    def synced(step, payload):
        """A sync, with the ids of the imported queries aliased too."""
        out = call(step, "POST", sync, json=payload)
        for index, row in enumerate((out.get("data") or {}).get("queries", [])):
            call.ids[f"{step} {index}"] = row["id"]
        call.log[-1] = (step, call.log[-1][1], call._clean(out))
    call("sync v", "POST", sync, json={"branchId": 1, "entityType": "X", "entityId": 2, "zz": 1})
    call("sync nobody", "POST", sync, who="nobody", json={})
    call("sync missing pa", "POST", sync,
         json={"entityType": "PRE_AUTHORIZATION", "entityId": nothing})
    call("sync missing cc", "POST", sync,
         json={"entityType": "CASHLESS_CLAIM", "entityId": nothing})
    call("sync not vidal", "POST", sync,
         json={"entityType": "PRE_AUTHORIZATION", "entityId": plain_pa})
    call("sync foreign", "POST", sync, who=s.other_headers,
         json={"entityType": "PRE_AUTHORIZATION", "entityId": vidal_pa})
    call("sync foreign branch", "POST", sync, json={"branchId": s.other["branch"]})
    call("sync north empty", "POST", sync, json={"branchId": s.north})
    call("sync foreign empty", "POST", sync, who=s.other_headers, json={})
    fresh_pa = pre_auth(s.vidal_link, "fresh")
    synced("sync one", {"entityType": "PRE_AUTHORIZATION", "entityId": fresh_pa})
    synced("sync one again", {"entityType": "PRE_AUTHORIZATION", "entityId": fresh_pa})
    call("pa after sync", "GET", f"/pre-authorizations/{fresh_pa}")
    synced("sync claim", {"entityType": "CASHLESS_CLAIM", "entityId": vidal_claim})
    pre_auth(s.vidal_link, "swept")
    synced("sync all", {"branchId": branch})
    synced("sync all again", {})
    call("q list end", "GET", f"{q}?sortBy=createdAt:ASC&limit=100")

    # --- documents -----------------------------------------------------------
    d = "/documents"
    fields = {"branchId": branch, "entityType": "PRE_AUTHORIZATION", "entityId": plain_pa,
              "documentType": "BILL"}
    pdf = {"file": ("a.pdf", b"%PDF-1.4", "application/pdf")}
    call("d empty", "GET", d)
    call("up not multipart", "POST", d, json={})
    call("up no file", "POST", d, files={k: (None, v) for k, v in fields.items()})
    call("up no fields", "POST", d, files=pdf)
    call("up one field missing", "POST", d, files=pdf,
         data={k: v for k, v in fields.items() if k != "documentType"})
    for label, change, files in (
            ("bad entity type", {"entityType": "X"}, pdf),
            ("bad doc type", {"documentType": "X"}, pdf),
            ("bad entity id", {"entityId": "abc"}, pdf),
            ("foreign branch", {"branchId": s.other["branch"]}, pdf),
            ("not in branch", {"entityId": nothing}, pdf),
            ("wrong record type", {"entityType": "CASHLESS_CLAIM"}, pdf),
            ("executable", {}, {"file": ("a.exe", b"x", "application/pdf")}),
            ("extension", {}, {"file": ("a.zip", b"x", "application/pdf")}),
            ("mime", {}, {"file": ("a.pdf", b"x", "application/zip")})):
        call(f"up {label}", "POST", d, files=files, data={**fields, **change})
    call("up nobody", "POST", d, who="nobody", files=pdf, data=fields)
    one = seed(engine, s, "PRE_AUTHORIZATION", plain_pa, "one.pdf", "application/pdf", 3)
    two = seed(engine, s, "CASHLESS_CLAIM", claim, "two.txt", "text/plain", 5)
    gone = seed(engine, s, "REIMBURSEMENT_CLAIM", reimbursement, "gone.pdf", "application/pdf",
                7, stored=False)
    link_doc = seed(engine, s, "PATIENT_INSURANCE_LINK", s.link, "card.png", "image/png", 2)
    for label, value in (("one", one), ("two", two), ("gone", gone), ("linkdoc", link_doc)):
        s.alias(value, label)
    call("d list", "GET", f"{d}?sortBy=fileSize:ASC&limit=100")
    call("d search", "GET", f"{d}?search=two")
    call("d filtered", "GET", f"{d}?filter.entityType=PRE_AUTHORIZATION&branchId={branch}")
    call("d get", "GET", f"{d}/{one}")
    call("d bad id", "GET", f"{d}/abc")
    call("d missing", "GET", f"{d}/{nothing}")
    call("d foreign list", "GET", d, who=s.other_headers)
    call("d nobody list", "GET", d, who="nobody")
    refusals(d, one, [
        ("GET", "", None), ("GET", "/download", None), ("DELETE", "", None),
        ("POST", "/verify", {"status": "VERIFIED"}), ("POST", "/sync-vings", None)], "d")
    for label, row in (("one", one), ("two", two), ("gone", gone)):
        response = client.get(f"/api/v1/insurance{d}/{row}/download",
                              headers=scenario.headers(s.clinic, "director"))
        call.log.append((f"download {label}", response.status_code, [
            response.headers["content-type"].split(";")[0],
            response.headers.get("content-disposition"),
            len(response.content) if response.status_code == 200
            else response.json()["message"]]))
    act("verify v", d, one, "verify", status="X", rejectionReason=1)
    act("verify no reason", d, one, "verify", status="REJECTED", rejectionReason="  ")
    act("verify", d, one, "verify", status="VERIFIED", rejectionReason="ignored")
    act("verify again", d, one, "verify", status="VERIFIED")
    act("reject", d, two, "verify", status="REJECTED", rejectionReason=" blurry ")
    for label, row in (("one", one), ("two", two), ("gone", gone), ("link", link_doc)):
        act(f"d sync {label}", d, row, "sync-vings")
    call("d delete", "DELETE", f"{d}/{two}")
    call("d get deleted", "GET", f"{d}/{two}")
    call("d list end", "GET", f"{d}?sortBy=fileSize:ASC&limit=100")

    for kind in ("insurance_query", "insurance_document"):
        call.log.append((f"journal {kind}", 0, s.history(kind)))
    return call.log


@pytest.fixture(scope="module")
def tenants():
    """Removes the files each run left, in both storage folders."""
    found = []
    yield found
    for tenant in found:
        for root in ROOTS:
            shutil.rmtree(root / tenant, ignore_errors=True)


@pytest.fixture(scope="module")
def results(app, tenants):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine, tenants)
    return {step: (status, body) for step, status, body in log}


def test_correspondence(results):
    for step in ("q create", "q assign", "q progress", "q respond", "q review", "q resolve",
                 "q close", "q respond vidal pa", "sync one", "sync claim", "sync all",
                 "verify", "reject", "d sync one"):
        assert results[step][0] == 201, (step, results[step])
    for step in ("q get", "q list", "q search", "q update", "q delete", "d list", "d search",
                 "d get", "d delete", "download one", "download two"):
        assert results[step][0] == 200, (step, results[step])
    assert results["sync one"][1]["data"]["importedCount"] == 1
    for label in ("q", "d"):
        assert results[f"{label} foreign GET"][0] == 404, label
        assert results[f"{label} nobody GET"][0] == 403, label


def test_upload(app, tmp_path, monkeypatch):  # noqa: F811
    """A successful upload, FastAPI only (never compared with NestJS)."""
    client = TestClient(app, raise_server_exceptions=False)
    s = Setup(client, app.state.engine, GRANTS)
    s.links()
    monkeypatch.chdir(tmp_path)
    out = s.call("upload", "POST", "/documents", files={"file": ("c.pdf", b"%PDF", None)}, data={
        "branchId": s.branch, "entityType": "PATIENT_INSURANCE_LINK", "entityId": s.link,
        "documentType": "INSURANCE_CARD"})
    assert s.call.log[-1][1] == 201, out
    assert out["data"]["fileName"] == "c.pdf" and out["data"]["fileSize"] == 4
    assert out["data"]["entityReference"] == "MEM-1"
    stored = [p for p in (tmp_path / "private-storage").rglob("*.pdf")]
    assert len(stored) == 1 and stored[0].read_bytes() == b"%PDF"
    found = client.get(f"/api/v1/insurance/documents/{out['data']['id']}/download",
                       headers=scenario.headers(s.clinic, "director"))
    assert found.status_code == 200 and found.content == b"%PDF"


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results, tenants):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine, tenants)
    report = differences(theirs, results)
    assert not report, report[:9000]
