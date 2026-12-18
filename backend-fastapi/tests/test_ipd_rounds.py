"""Parity of doctor visits and clinical notes."""

import os
import uuid
from datetime import datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.ipd_util import Ipd, World, add, run_sql, statuses
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def run(client, engine) -> list:
    w = World(engine)
    w.names[w.tag] = "<tag>"
    call = Ipd(client, w)
    a = w.ward("A", beds=4)
    n = w.ward("N", branch=w.north)
    meera = w.patient("Meera")
    admission = w.admission(meera, a["beds"][0], a)
    other = w.admission(w.patient("Kiran"), a["beds"][1], a)
    closed = w.admission(w.patient("Omar"), a["beds"][2], a, status="Discharged")
    away = w.admission(w.patient("Noor"), n["beds"][0], n, branch=w.north)
    w.user("reader", "Reader", "Rita", "Read", slugs=["tenant:ipd.admission:read"])
    w.user("nobody", "Nobody", "No", "One", slugs=["tenant:ipd.diet:order"])
    w.user("local", "Local", "Lata", "Local")
    local = {**scenario.headers(w.clinic, "local"), "x-active-branch-id": w.branch}
    foreign = scenario.headers(w.clinic, subdomain="nowhere")
    missing = str(uuid.uuid4())
    now = datetime.utcnow().replace(microsecond=0)

    def draft(use="ipd_round_note"):
        return add(engine, "ipd_ai_drafts", tenantId=w.tenant, branchId=w.branch,
                   admissionId=admission, patientId=meera, useCase=use, status="Draft",
                   transcript="t", result={}, createdByUserId=w.director)

    # -- visits
    path = f"/admissions/{admission}/visits"
    visit = {"visitType": "Round"}
    call("visits empty", "GET", path)
    call("summary empty", "GET", f"{path}/summary")
    call("visits forbidden", "GET", path, who="nobody")
    call("summary forbidden", "GET", f"{path}/summary", who="nobody")
    call("visits foreign", "GET", path, who=foreign)
    call("visits bad id", "GET", "/admissions/abc/visits")
    call("summary bad id", "GET", "/admissions/abc/visits/summary")
    call("visits unknown", "GET", f"/admissions/{missing}/visits")
    call("visits other branch", "GET", f"/admissions/{away}/visits", who=local)
    call("start forbidden", "POST", path, who="reader", json=visit)
    call("start empty body", "POST", path, json={})
    call("start bad body", "POST", path, json={"visitType": "x", "remarks": "r" * 501, "a": 1})
    call("start bad id", "POST", "/admissions/abc/visits", json=visit)
    call("start bad id and body", "POST", "/admissions/abc/visits", json={})
    call("start unknown", "POST", f"/admissions/{missing}/visits", json=visit)
    call("start closed", "POST", f"/admissions/{closed}/visits", json=visit)
    for hours, kind, doctor in ((50, "Round", w.doctor), (26, "Consult", w.doctor2),
                                (25, "Round", w.doctor)):
        add(engine, "ipd_doctor_visits", tenantId=w.tenant, branchId=w.branch,
            admissionId=admission, patientId=meera, doctorId=doctor, visitType=kind,
            startedAt=now - timedelta(hours=hours),
            endedAt=now - timedelta(hours=hours) + timedelta(seconds=750), source="manual")
    mine = call("start", "POST", path, who="doctor",
                json={"visitType": "Round", "remarks": "  Better  "})["data"]
    call("start again", "POST", path, who="doctor", json=visit)
    second = call("start second doctor", "POST", path, who="doctor2",
                  json={"visitType": "Emergency call", "remarks": " "})["data"]
    call("summary open", "GET", f"{path}/summary", who="doctor")
    call("end forbidden", "POST", f"/visits/{mine['id']}/end", who="reader")
    call("end bad id", "POST", "/visits/abc/end")
    call("end unknown", "POST", f"/visits/{missing}/end")
    call("end not mine", "POST", f"/visits/{mine['id']}/end", who="doctor2")
    call("end", "POST", f"/visits/{second['id']}/end", who="doctor2")
    call("end again", "POST", f"/visits/{second['id']}/end", who="doctor2")
    call("visits", "GET", path, who="reader")
    call("summary", "GET", f"{path}/summary", who="reader")

    # -- clinical notes
    path = f"/admissions/{admission}/clinical-notes"
    body = {"noteType": "Progress", "subjective": "  Better today  ", "plan": " "}
    call("notes empty", "GET", path)
    call("notes forbidden", "GET", path, who="nobody")
    call("notes bad id", "GET", "/admissions/abc/clinical-notes")
    call("note forbidden", "POST", path, who="reader", json=body)
    call("note empty body", "POST", path, json={})
    call("note bad body", "POST", path, json={
        "noteType": "x", "subjective": 1, "objective": "o" * 8001, "visitId": "1",
        "isPrivate": "yes", "aiDraftId": 2, "extra": 1})
    call("note blank", "POST", path, json={"noteType": "Progress", "plan": "  "})
    call("note bad id and body", "POST", "/admissions/abc/clinical-notes", json={})
    call("note closed", "POST", f"/admissions/{closed}/clinical-notes", json=body)
    call("note unknown visit", "POST", path, json={**body, "visitId": missing})
    call("note wrong draft", "POST", path,
         json={**body, "aiDraftId": draft("ipd_nursing_note")})
    first = call("note", "POST", path, who="doctor", json=body)["data"]
    hidden = call("note private", "POST", path, who="doctor", json={
        "noteType": "Consult", "assessment": "private thought", "isPrivate": True,
        "visitId": second["id"]})["data"]
    dictated = call("note dictated", "POST", path, who="doctor2", json={
        "noteType": "Admission", "objective": "seen", "isPrivate": None,
        "aiDraftId": w.alias(draft(), "draft")})["data"]
    one = f"/clinical-notes/{first['id']}"
    call("notes author", "GET", path, who="doctor")
    call("notes other doctor", "GET", path, who="doctor2")
    call("edit forbidden", "PATCH", one, who="reader", json={})
    call("edit bad id", "PATCH", "/clinical-notes/abc", json={})
    call("edit bad id and body", "PATCH", "/clinical-notes/abc", json={"plan": 1})
    call("edit unknown", "PATCH", f"/clinical-notes/{missing}", who="doctor", json={})
    call("edit hidden", "PATCH", one, who="doctor2", json={})
    call("edit bad body", "PATCH", one, who="doctor", json={"noteType": "Progress"})
    call("edit nothing", "PATCH", one, who="doctor", json={})
    call("edit blank", "PATCH", one, who="doctor", json={"subjective": " "})
    call("edit null private", "PATCH", one, who="doctor", json={"isPrivate": None})
    call("edit", "PATCH", one, who="doctor",
         json={"subjective": None, "plan": " Discharge soon ", "isPrivate": False})
    call("addendum on draft", "POST", f"{one}/addenda", who="doctor", json={"text": "more"})
    call("sign forbidden", "POST", f"{one}/sign", who="reader")
    call("sign bad id", "POST", "/clinical-notes/abc/sign")
    call("sign unknown", "POST", f"/clinical-notes/{missing}/sign")
    call("sign hidden", "POST", f"{one}/sign", who="doctor2")
    call("sign", "POST", f"{one}/sign", who="doctor")
    call("sign again", "POST", f"{one}/sign", who="doctor")
    call("sign private", "POST", f"/clinical-notes/{hidden['id']}/sign", who="doctor")
    call("edit signed", "PATCH", one, who="doctor", json={"plan": "x"})
    call("edit signed not mine", "PATCH", one, who="doctor2", json={"plan": "x"})
    call("delete signed", "DELETE", one, who="doctor")
    call("addendum forbidden", "POST", f"{one}/addenda", who="reader", json={"text": "more"})
    call("addendum empty", "POST", f"{one}/addenda", json={})
    call("addendum bad body", "POST", f"{one}/addenda", json={"text": "x" * 4001, "a": 1})
    call("addendum spaces", "POST", f"{one}/addenda", json={"text": "  a  "})
    call("addendum bad id", "POST", "/clinical-notes/abc/addenda", json={"text": "more"})
    call("addendum unknown", "POST", f"/clinical-notes/{missing}/addenda",
         json={"text": "more"})
    call("addendum private", "POST", f"/clinical-notes/{hidden['id']}/addenda",
         who="doctor2", json={"text": "more"})
    call("addendum", "POST", f"{one}/addenda", who="doctor2", json={"text": "  Also this  "})
    call("addendum two", "POST", f"{one}/addenda", who="doctor", json={"text": "And that"})
    gone = f"/clinical-notes/{dictated['id']}"
    call("delete forbidden", "DELETE", gone, who="reader")
    call("delete bad id", "DELETE", "/clinical-notes/abc")
    call("delete unknown", "DELETE", f"/clinical-notes/{missing}")
    call("delete hidden", "DELETE", gone, who="doctor")
    call("delete", "DELETE", gone, who="doctor2")
    call("delete again", "DELETE", gone, who="doctor2")
    call("notes", "GET", path, who="doctor2")
    call("notes limited", "GET", f"{path}?limit=1", who="doctor")
    call("notes other admission", "GET", f"/admissions/{other}/clinical-notes")

    call.log.append(("tables", 0, call._clean([
        run_sql(engine, 'SELECT "visitType", "endedAt" IS NULL, remarks, source'
                ' FROM ipd_doctor_visits WHERE "tenantId" = :t ORDER BY "startedAt"', t=w.tenant),
        run_sql(engine, 'SELECT "noteType", status, "isPrivate", "entryMode", subjective, plan,'
                ' "visitId" IS NULL, "deletedAt" IS NULL FROM ipd_clinical_notes'
                ' WHERE "tenantId" = :t ORDER BY "createdAt"', t=w.tenant),
        run_sql(engine, 'SELECT status FROM ipd_ai_drafts WHERE "tenantId" = :t ORDER BY status',
                t=w.tenant),
    ])))
    call.journal()
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return statuses(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_rounds(results):
    for step in ("visits", "summary", "summary open", "notes", "edit", "delete"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("start", "end", "note", "note private", "note dictated", "sign", "addendum"):
        assert results[step][0] == 201, (step, results[step])
    assert results["visits"][1]["data"] and results["notes"][1]["data"]


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
