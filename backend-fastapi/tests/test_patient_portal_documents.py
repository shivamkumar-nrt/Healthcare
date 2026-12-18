"""Portal uploads, alone and (refusals and deletes) against NestJS. Setup: see test_tax_rates.py.

Successful uploads are never sent to NestJS: it would write them into its source tree.
"""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.portal_support import Calls, as_results, bearer, link, one, patient, run_sql
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/patient-portal"
PDF = b"%PDF-1.4 test"


def document(engine, who, clinic, *, source="PATIENT_PORTAL", kind="UPLOADED_DOCUMENT") -> str:
    name = f"{uuid.uuid4().hex}.pdf"
    file_id = one(engine, 'INSERT INTO file_manager_files ("tenantId", name, "storagePath",'
                          ' "mimeType", size, title) VALUES (:t, :n, :s, \'application/pdf\', 100,'
                          " 'x')", t=clinic["tenant"], n=name, s=f"/public/uploads/none/{name}")
    return one(engine, 'INSERT INTO patient_documents ("tenantId", "patientId", "fileId",'
                       ' "documentType", title, source) VALUES (:t, :p, :f, :k, \'x\', :s)',
               t=clinic["tenant"], p=who["id"], f=file_id, k=kind, s=source)


def run(client, engine):
    call = Calls(client, BASE)
    clinic, second, foreign = (scenario.seed(engine) for _ in range(3))
    for name, value in (("clinic", clinic), ("second", second), ("foreign", foreign)):
        call.clinic(value, name)
    me = call.person(patient(engine, clinic), "me")
    both = call.person(patient(engine, clinic), "both")
    link(engine, both["id"], second)
    nowhere = call.person(patient(engine), "nowhere")
    other = call.person(patient(engine, clinic), "other")
    mine = bearer(me, clinic)

    for path, field in (("/documents", "title"), ("/lab-reports", "externalLabName")):
        def post(step, who=mine, path=path, **kwargs):
            call(f"{step} {path}", "POST", path, who, **kwargs)

        good = {"file": ("a.pdf", PDF, "application/pdf")}
        post("anonymous", {}, files=good)
        post("staff", scenario.headers(clinic), files=good)
        post("json", json={"file": "x"})
        post("no body")
        post("no file", files={field: (None, "x")})
        post("empty file", files={"file": ("a.pdf", b"", "application/pdf")})
        post("which clinic", bearer(both), files=good)
        post("no clinic", bearer(nowhere), files=good)
        post("foreign clinic", files=good, data={"tenantId": foreign["tenant"]})
        post("bad clinic", files=good, data={"tenantId": "abc"})
        post("executable", files={"file": ("a.exe", PDF, "application/pdf")})
        post("no extension", files={"file": ("readme", PDF, "application/pdf")})
        post("wrong type", files={"file": ("a.txt", PDF, "text/plain")})
        post("blank clinic", bearer(both), files=good, data={"tenantId": "  "})
    for value in ("tomorrow", "2026-1-1"):
        call(f"date {value}", "POST", "/lab-reports", mine, data={"reportDate": value},
             files={"file": ("a.pdf", PDF, "application/pdf")})

    kept = {
        "clinic filed": document(engine, me, clinic, source="PATIENT_UPLOAD"),
        "lab report": document(engine, me, clinic, kind="EXTERNAL_LAB_REPORT"),
        "other patient": document(engine, other, clinic),
        "unlinked clinic": document(engine, me, foreign),
    }
    mine_id = document(engine, me, clinic)
    call.alias(mine_id, "mine")
    for label, value in kept.items():
        call.alias(value, label)
        call(f"delete {label}", "DELETE", f"/documents/{value}", mine)
    call("delete bad id", "DELETE", "/documents/abc", mine)
    call("delete unknown", "DELETE", f"/documents/{uuid.UUID(int=0)}", mine)
    call("delete anonymous", "DELETE", f"/documents/{mine_id}")
    call("delete staff", "DELETE", f"/documents/{mine_id}", scenario.headers(clinic))
    call("delete as other", "DELETE", f"/documents/{mine_id}", bearer(other))
    call("delete nowhere", "DELETE", f"/documents/{mine_id}", bearer(nowhere))
    call("delete", "DELETE", f"/documents/{mine_id}", mine)
    call("delete again", "DELETE", f"/documents/{mine_id}", mine)
    call.note("left", run_sql(
        engine, 'SELECT count(*) FROM patient_documents WHERE "patientId" IN (:a, :b)',
        a=me["id"], b=other["id"])[0][0])
    call.note("file rows", run_sql(
        engine, 'SELECT count(*) FROM file_manager_files WHERE "tenantId" = :t',
        t=clinic["tenant"])[0][0])
    return call.log


@pytest.fixture(scope="module")
def results(app):
    return as_results(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_refusals_and_delete(results):
    assert results["delete"][0] == 200 and results["left"][1] == 4
    assert results["delete other patient"][0] == results["delete as other"][0] == 404
    assert results["which clinic /documents"][0] == 400
    assert results["foreign clinic /lab-reports"][0] == 404


def test_uploads(app, tmp_path, monkeypatch):
    """FastAPI only."""
    monkeypatch.setenv("PUBLIC_DIR", str(tmp_path))
    engine = app.state.engine
    clinic = scenario.seed(engine)
    who = patient(engine, clinic)
    client = TestClient(app, raise_server_exceptions=False)
    headers = bearer(who, clinic)

    def send(path, data, content=PDF):
        return client.post(f"{BASE}{path}", headers=headers, data=data,
                           files={"file": ("my scan.pdf", content, "application/pdf")})

    sent = send("/documents", {})
    assert sent.status_code == 201 and sent.json()["data"]["title"] == "my scan"
    assert send("/documents", {"title": "  Old prescription "}).json()["data"]["title"] == (
        "Old prescription")
    one(engine, 'INSERT INTO lab_orders (id, "tenantId", "patientId", "doctorId", "orderDate",'
                " status) VALUES (:i, :t, :p, :d, CURRENT_DATE, 'Pending')",
        i=f"LO-{uuid.uuid4().hex[:8]}", t=clinic["tenant"], p=who["id"],
        d=clinic["users"]["editor"])
    report = send("/lab-reports", {"externalLabName": " City Lab ", "reportDate": "2026-03-04"})
    body = report.json()["data"]
    assert report.status_code == 201, report.text
    assert body["title"] == "Outside lab report — City Lab"
    assert body["reportDate"] == "2026-03-04" and body["uploadedByPatient"] is True
    assert body["fileUrl"].endswith(f"?tenantId={clinic['tenant']}")
    assert len(list(tmp_path.rglob("*.pdf"))) == 3
    assert run_sql(engine, 'SELECT count(*) FROM notifications WHERE "tenantId" = :t',
                   t=clinic["tenant"])[0][0] >= 1
    assert send("/documents", {}, b"x" * (10 * 1024 * 1024 + 1)).status_code == 500
    gone = client.delete(f"{BASE}/documents/{sent.json()['data']['id']}", headers=headers)
    assert gone.status_code == 200 and len(list(tmp_path.rglob("*.pdf"))) == 2


def test_lab_report_ai_reading(app, tmp_path, monkeypatch):
    """FastAPI only: a mocked provider; a failed reading still files the report."""
    from app.modules.patient_portal_documents.service import patient_portal_documents_service as service

    monkeypatch.setenv("PUBLIC_DIR", str(tmp_path))
    engine = app.state.engine
    clinic = scenario.seed(engine)
    who = patient(engine, clinic)
    one(engine, 'INSERT INTO lab_orders (id, "tenantId", "patientId", "doctorId", "orderDate",'
                " status) VALUES (:i, :t, :p, :d, CURRENT_DATE, 'Pending')",
        i=f"LO-{uuid.uuid4().hex[:8]}", t=clinic["tenant"], p=who["id"],
        d=clinic["users"]["editor"])
    target = {"testId": str(uuid.uuid4()), "testName": "CBC", "parameters": ["Hb"]}
    monkeypatch.setattr(service, "_targets", lambda conn, ids: [target])
    client = TestClient(app, raise_server_exceptions=False)

    def send():
        return client.post(f"{BASE}/lab-reports", headers=bearer(who, clinic),
                           files={"file": ("a.pdf", PDF, "application/pdf")})

    def fake(engine, user, order_id, targets, mimetype, content):
        assert user.tenant_id == clinic["tenant"] and targets == [target]
        return {"source": "gemini", "tests": [
            {"testId": target["testId"], "results": [{"paramName": "Hb", "value": "13"}]},
            {"testId": "empty", "results": []}]}

    monkeypatch.setattr(service.ai, "extract", fake)
    body = send().json()["data"]
    assert body["aiExtraction"] == {"source": "gemini", "tests": [
        {"testId": target["testId"], "testName": "CBC",
         "results": [{"paramName": "Hb", "value": "13"}]}]}
    stored = run_sql(engine, 'SELECT "aiExtraction" FROM patient_documents WHERE id = :i',
                     i=body["id"])[0][0]
    assert stored == body["aiExtraction"]

    def broken(*args):
        raise RuntimeError("provider down")

    monkeypatch.setattr(service.ai, "extract", broken)
    failed = send()
    assert failed.status_code == 201 and failed.json()["data"]["aiExtraction"] is None


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert len(theirs) == len(results)
    assert not (found := differences(theirs, results)), found
