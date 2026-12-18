"""Support tickets, alone and against NestJS. Setup: see test_tax_rates.py.

Accepted attachments are written under <cwd>/public, so they run on FastAPI only.
"""

import base64
import os
import re
import time
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import differences
from tests.platform_admin import AdminRecorder, rows, scrub, seed_admin
from tests.tenant_grants import grant
from tests.test_tax_rates import app, pytestmark  # noqa: F401

ALL = ("create", "read", "update")


def _tidy(value):
    """Ticket numbers are random, event order within one transaction is not fixed."""
    if isinstance(value, dict):
        out = {k: _tidy(v) for k, v in value.items()}
        if isinstance(out.get("events"), list):
            out["events"] = sorted(out["events"], key=lambda e: e["eventType"])
        return out
    if isinstance(value, list):
        return [_tidy(v) for v in value]
    if isinstance(value, str):
        value = re.sub(r"TICK-\d{8}-[0-9A-F]{6}", "TICK-<n>", value)
        value = re.sub(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", "<time>", value)
        value = re.sub(r"Clinic [0-9a-f]{10}", "Clinic <c>", value)
        return re.sub(r"(director|nobody|asha)-[0-9a-f]{10}@", r"\1@", value)
    return value


def _decoded(body):
    """The exported file as text, so that its names and times can be scrubbed."""
    data = body.get("data") if isinstance(body, dict) else None
    if isinstance(data, dict) and "base64" in data:
        data["base64"] = base64.b64decode(data["base64"]).decode().split("\n")
    return body


def _patient(engine, *clinics):
    tag = uuid.uuid4().hex[:10]
    with engine.begin() as c:
        patient = scenario._one(
            c, 'INSERT INTO patients ("fullName", email) VALUES (\' Asha \', :e)',
            e=f"asha-{tag}@example.test")
        for order, clinic in enumerate(clinics):
            c.execute(text(
                'INSERT INTO patient_tenant_links ("patientId", "tenantId", "createdAt")'
                " VALUES (:p, :t, now() + make_interval(secs => :o))"),
                {"p": patient, "t": clinic["tenant"], "o": order})
    return patient


def _patient_headers(patient, clinic):
    return scenario.headers({"users": {"p": patient}, "tenant": clinic["tenant"],
                             "slug": clinic["slug"]}, "p", type="PATIENT", tenantId=None)


def run(client, engine):
    clinic = scenario.seed(engine, features=("support_ticket",))
    other = scenario.seed(engine, features=("support_ticket",))
    admin = seed_admin(engine, {"support_ticket": ALL})
    for one in (clinic, other):
        grant(engine, one, {"support_ticket": ALL})
        grant(engine, one, {"support_ticket": ("read",)}, kind="reader")
    patient, lonely = _patient(engine, clinic, other), _patient(engine)
    tag = uuid.uuid4().hex[:8]
    names = {tag: "<tag>", clinic["tenant"]: "<clinic>", other["tenant"]: "<other>",
             patient: "<patient>", admin["users"]["director"]: "<admin>",
             admin["users"]["nobody"]: "<admin2>", clinic["users"]["editor"]: "<editor>",
             admin["tenant"]: "<platform>"}
    call = AdminRecorder(client, "/api/v1", admin)
    me, sick = scenario.headers(clinic), _patient_headers(patient, clinic)
    base = {"subject": f"  Printer {tag} ", "description": " It is broken ",
            "requesterName": " Ravi ", "requesterEmail": "ravi@example.com"}

    def tenant(step, method, path="", **kwargs):
        return call(f"desk {step}", method, "/support/tickets" + path, who=me, **kwargs)

    def platform(step, method, path="", **kwargs):
        return call(f"admin {step}", method, "/support/admin/tickets" + path, **kwargs)

    def portal(step, method, path="", who=None, **kwargs):
        return call(f"portal {step}", method, "/patient-portal/support/tickets" + path,
                    who=who or sick, **kwargs)

    tenant("validation empty", "POST", json={})
    tenant("validation types", "POST", json={
        "subject": "a", "description": "b" , "priority": "x", "category": "y",
        "requesterName": "n" * 161, "requesterEmail": "no", "extra": "1", "nested": {"a": 1}})
    tenant("validation coerced", "POST", json={"subject": 12, "description": True})
    tenant("bad attachment", "POST", data=base, files={"f": ("run.exe", b"MZ", "text/plain")})
    tenant("bad attachment mime", "POST", data=base, files={"f": ("a.png", b"x", "text/html")})
    tenant("big attachment", "POST", data=base,
           files={"f": ("a.png", b"0" * (10 * 1024 * 1024 + 1), "image/png")})
    tenant("urlencoded", "POST", data=base)
    form = {k: (None, v) for k, v in {**base, "priority": "high"}.items()}
    first = tenant("create", "POST", files=form)["data"]["id"]
    second = tenant("create json", "POST", json={**base, "subject": f"Lights {tag}",
                                                 "category": "billing"})["data"]["id"]
    tenant("list", "GET", "?sortBy=subject:ASC")
    tenant("list filtered", "GET",
           f"?search={tag}&filter.priority=$eq:high&filter.status=open&limit=1")
    tenant("export", "GET", "/export")
    tenant("get", "GET", f"/{first}")
    tenant("get missing", "GET", f"/{uuid.uuid4()}")
    tenant("get bad id", "GET", "/abc")
    call("get other clinic", "GET", f"/support/tickets/{first}", who=scenario.headers(other))
    tenant("message empty", "POST", f"/{first}/messages", json={})
    tenant("message internal", "POST", f"/{first}/messages",
           json={"message": "x", "isInternal": True})
    tenant("message missing", "POST", f"/{uuid.uuid4()}/messages", json={})
    tenant("message", "POST", f"/{first}/messages",
           json={"message": "  still broken  ", "isInternal": False})
    tenant("tenant patch", "PATCH", f"/{first}", json={"status": "closed"})

    platform("list", "GET", f"?search={tag}&sortBy=subject:ASC")
    platform("list by clinic", "GET",
             f"?filter.tenantId={clinic['tenant']}&filter.requesterType=staff&sortBy=subject:ASC")
    platform("create validation", "POST", json={"tenantId": "x"})
    platform("create unknown tenant", "POST", json={**base, "tenantId": str(uuid.uuid4())})
    platform("create", "POST", json={**base, "subject": f"Admin {tag}",
                                     "tenantId": clinic["tenant"]})
    platform("get", "GET", f"/{first}")
    platform("get missing", "GET", f"/{uuid.uuid4()}")
    platform("note", "POST", f"/{first}/messages",
             json={"message": "internal", "isInternal": True})
    tenant("get hides note", "GET", f"/{first}")
    platform("resolve", "PATCH", f"/{first}", json={"status": "resolved", "priority": "low"})
    platform("reply reopens", "POST", f"/{first}/messages", json={"message": "try now"})
    platform("patch invalid", "PATCH", f"/{first}",
             json={"status": "x", "priority": "y", "assignedToUserId": 5, "q": 1})
    platform("patch empty", "PATCH", f"/{first}", json={})
    platform("assign", "PATCH", f"/{first}",
             json={"assignedToUserId": admin["users"]["nobody"]})
    platform("reassign", "PATCH", f"/{first}",
             json={"assignedToUserId": admin["users"]["director"]})
    platform("get after reassign", "GET", f"/{first}")
    platform("unassign", "PATCH", f"/{first}", json={"assignedToUserId": ""})
    platform("get after unassign", "GET", f"/{first}")
    platform("assign again", "PATCH", f"/{second}",
             json={"assignedToUserId": admin["users"]["director"]})
    platform("unassign null", "PATCH", f"/{second}", json={"assignedToUserId": None})
    platform("assign unknown", "PATCH", f"/{second}", json={"assignedToUserId": str(uuid.uuid4())})
    platform("patch missing", "PATCH", f"/{uuid.uuid4()}", json={})

    portal("list empty", "GET")
    portal("create validation", "POST", json={"subject": "  a ", "message": "short", "z": 1})
    portal("create unlinked", "POST", json={"subject": "Help me", "message": "I cannot sign in"},
           who=_patient_headers(lonely, clinic))
    mine = portal("create", "POST", json={
        "subject": f"  Portal {tag} ", "message": "  I cannot sign in today ",
        "category": "technical"})["data"]["id"]
    portal("create other address", "POST",
           json={"subject": f"Else {tag}", "message": "I cannot sign in today"},
           who=_patient_headers(patient, other))
    portal("list", "GET", "?sortBy=createdAt:ASC")
    portal("list filtered", "GET", "?filter.status=open&search=portal")
    portal("get", "GET", f"/{mine}")
    portal("get bad id", "GET", "/abc")
    portal("get staff ticket", "GET", f"/{first}")
    platform("support replies", "POST", f"/{mine}/messages", json={"message": "Reset done"})
    platform("support resolves", "PATCH", f"/{mine}", json={"status": "resolved"})
    portal("reply", "POST", f"/{mine}/messages", json={"message": "  thanks  "})
    portal("reply validation", "POST", f"/{mine}/messages", json={"message": "   "})
    platform("close", "PATCH", f"/{mine}", json={"status": "closed"})
    portal("reply closed", "POST", f"/{mine}/messages", json={"message": "again"})
    tenant("clinic cannot see patient ticket", "GET", f"/{mine}")

    call("forbidden list", "GET", "/support/tickets", who=scenario.headers(clinic, "nobody"))
    call("forbidden create", "POST", "/support/tickets",
         who=scenario.headers(clinic, "reader"), json=base)
    call("forbidden update", "PATCH", f"/support/tickets/{first}",
         who=scenario.headers(clinic, "reader"), json={})
    call("tenant on admin", "GET", "/support/admin/tickets", who=me)
    call("admin without rights", "GET", "/support/admin/tickets", who="nobody")
    call("staff on portal", "GET", "/patient-portal/support/tickets", who=me)
    call("patient on desk", "GET", "/support/tickets", who=sick)

    for label, sql, params in (
        ("journal", 'SELECT "actorNamespace"::text, action::text, "oldData", "newData" FROM'
                    ' activity_logs WHERE "entityType" = \'support_ticket\' AND "tenantId" = :t'
                    ' ORDER BY "createdAt"', {"t": clinic["tenant"]}),
        ("notices", 'SELECT title, message, type, "entityType", "actionLabel" FROM notifications'
                    ' WHERE "tenantId" = :t ORDER BY 1, 2, 4', {"t": clinic["tenant"]}),
        ("patient notices", 'SELECT title, message, type, "actionLabel", "readAt" IS NULL FROM'
                            ' patient_notifications WHERE "patientId" = :p ORDER BY "createdAt"',
         {"p": patient}),
        ("assigned notice", 'SELECT "userId"::text, title, "entityType" FROM notifications WHERE'
                            ' "tenantId" = :t AND "entityType" = \'support_ticket_assigned\''
                            " ORDER BY 1", {"t": admin["tenant"]}),
    ):
        call.log.append((label, 0, rows(engine, names, sql, **params)))
    return [(s, code, _tidy(scrub(_decoded(body), names))) for s, code, body in call.log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_support(results):
    for step in ("desk list", "desk list filtered", "desk export", "desk get", "admin resolve",
                 "admin assign", "portal list", "portal get"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("desk create", "desk create json", "desk message", "admin note",
                 "admin create", "portal create", "portal reply", "admin support replies"):
        assert results[step][0] == 201, (step, results[step])
    assert results["desk list"][1]["data"] and results["notices"][1]
    assert results["patient notices"][1]
    assert results["get other clinic"][0] == 404 and results["tenant on admin"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report


def test_attachments_and_socket(app, tmp_path, monkeypatch):  # noqa: F811
    monkeypatch.chdir(tmp_path)
    engine = app.state.engine
    client = TestClient(app, raise_server_exceptions=False)
    clinic = scenario.seed(engine, features=("support_ticket",))
    other = scenario.seed(engine, features=("support_ticket",))
    admin = seed_admin(engine, {"support_ticket": ALL})
    for one in (clinic, other):
        grant(engine, one, {"support_ticket": ALL})
    me = scenario.headers(clinic)
    boss = scenario.headers(admin, "director", type="ADMIN")
    made = client.post("/api/v1/support/tickets", headers=me,
                       data={"subject": "Files", "description": "See attached"},
                       files=[("a", ("a.txt", b"hello", "text/plain")),
                              ("b", ("b.PDF", b"%PDF", "application/pdf"))])
    assert made.status_code == 201, made.text
    ticket = made.json()["data"]["id"]
    detail = client.get(f"/api/v1/support/tickets/{ticket}", headers=me).json()["data"]
    files = detail["messages"][0]["attachments"]
    assert sorted((f["fileName"], f["size"]) for f in files) == [("a.txt", 5), ("b.PDF", 4)]
    for file in files:
        stored = tmp_path / "public" / clinic["tenant"] / file["fileUrl"].removeprefix("/public/")
        assert stored.is_file(), stored

    def socket(headers):
        return client.websocket_connect("/ws/support-tickets", headers=headers)

    with socket(me) as mine, socket(boss) as theirs, socket(scenario.headers(other)) as foreign:
        for one in (mine, theirs, foreign):
            assert one.receive_json() == {"type": "connected"}
        foreign.send_json({"type": "subscribe", "ticketId": ticket})
        for one in (mine, theirs):
            one.send_json({"type": "subscribe", "ticketId": ticket})
            assert one.receive_json() == {"type": "subscribed", "ticketId": ticket}
        base = f"/api/v1/support/admin/tickets/{ticket}/messages"
        note = client.post(base, headers=boss, json={"message": "secret", "isInternal": True})
        assert note.status_code == 201, note.text
        said = client.post(base, headers=boss, json={"message": "public"})
        assert said.status_code == 201, said.text
        assert [theirs.receive_json()["type"] for _ in range(4)] == [
            "ticket.updated", "ticket.message.created"] * 2
        got = [mine.receive_json() for _ in range(3)]
        assert [g["type"] for g in got] == [
            "ticket.updated", "ticket.updated", "ticket.message.created"]
        assert got[2]["message"]["message"] == "public"

    cookie = me["Authorization"].removeprefix("Bearer ")
    with socket({"cookie": f"auth_token={cookie}"}) as by_cookie:
        assert by_cookie.receive_json() == {"type": "connected"}
    for bad in ({}, {"Authorization": "Bearer a.b.c"},
                scenario.headers(clinic, exp=int(time.time()) - 5)):
        with pytest.raises(Exception):
            with socket(bad) as refused:
                refused.receive_json()
