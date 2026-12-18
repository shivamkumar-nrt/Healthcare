"""Document repository, against NestJS. SMTP points at a closed local port and WhatsApp
has no credentials, so no message can leave."""

import json
import os
import re
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import differences, director_clinic
from tests.tenant_grants import grant
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)
from tests.grants import DeepRecorder

ACTIONS = ("read", "search", "create", "update", "approve", "delete", "share", "logs")
PLAN = tuple(f"clinical.document-repository.{a}" for a in ACTIONS)


def _clinic(engine):
    clinic = director_clinic(engine, "clinical.document-repository", ACTIONS, PLAN)
    grant(engine, {"users": clinic["users"]}, {"clinical.document-repository": ("read",)}, "reader")
    return clinic


def _patient(c, tenant, name):
    found = scenario._one(c, 'INSERT INTO patients ("fullName", "patientNumber") VALUES (:n, :no)',
                          n=name, no=uuid.uuid4().hex[:10])
    c.execute(text('INSERT INTO patient_tenant_links ("patientId", "tenantId") VALUES (:p, :t)'),
              {"p": found, "t": tenant})
    return found


def run(client, engine):
    clinic, other = _clinic(engine), _clinic(engine)
    unplanned = director_clinic(engine, "clinical.document-repository", ACTIONS, ())
    t = clinic["tenant"]
    with engine.begin() as c:
        patient = _patient(c, t, "Asha Kumar")
        stranger = _patient(c, other["tenant"], "Else Where")
        number = c.execute(text('SELECT "patientNumber" FROM patients WHERE id = :p'),
                           {"p": patient}).scalar_one()
    call = DeepRecorder(client, "/api/v1/document-repository", clinic, names={
        patient: "<patient>", stranger: "<stranger>", number: "<number>", t: "<t>",
        clinic["users"]["director"]: "<director>"})

    def db(step, sql):
        with engine.connect() as c:
            rows = [list(r) for r in c.execute(text(sql), {"t": t})]
        call.log.append((step, 0, call._clean(json.loads(json.dumps(rows, default=str)))))

    call("folders", "GET", "/folders")
    call("empty list", "GET", "/templates")
    call("empty shortcuts", "GET", "/shortcuts")
    good = {"title": "  Peel consent ", "folderKey": "consent_forms", "subfolderKey": "chemical_peel",
            "language": "HINDI", "version": " ", "tags": [" a ", "a", "", "b"],
            "placeholders": ["patientName"],
            "content": "Dear {{ patientName }} ({{patientId}}) {{date}} {{n}} {{flag}} {{obj}}"
                       " {{missing}} {{note.x}}"}
    for label, body in {
        "empty": {},
        "types": {"title": 1, "folderKey": 2, "subfolderKey": 3, "language": "FRENCH",
                  "version": 4, "tags": "x", "placeholders": [1], "content": 5},
        "long": {"title": "t" * 256, "folderKey": "f" * 81, "subfolderKey": "s" * 121,
                 "version": "v" * 25, "content": "c"},
        "blank": {"title": "", "folderKey": "", "subfolderKey": "", "content": ""},
        "unknown": {**good, "authorId": "x"},
        "bad folder": {**good, "subfolderKey": "laser"},
    }.items():
        call(f"create {label}", "POST", "/templates", json=body)
    call("create", "POST", "/templates", json=good)
    call("create two", "POST", "/templates", json={
        "title": "Acne care", "folderKey": "patient_education", "subfolderKey": "acne",
        "content": "About acne {{patientName}}"})
    call("create three", "POST", "/templates", json={
        "title": "Zed", "folderKey": "post_procedure_care", "subfolderKey": "laser",
        "content": "zzz"})
    peel, acne, zed = (call.ids[n] for n in ("Peel consent", "Acne care", "Zed"))
    nothing = str(uuid.uuid4())
    call("update empty", "PATCH", f"/templates/{peel}", json={})
    call("update faults", "PATCH", f"/templates/{peel}", json={
        "title": 1, "folderKey": "f" * 81, "language": "x", "approvalStatus": "DONE", "tags": [1],
        "content": 2, "extra": 1})
    call("bad id and body", "PATCH", "/templates/abc", json={"extra": 1})
    call("update bad id", "PATCH", "/templates/abc", json={})
    call("update missing", "PATCH", f"/templates/{nothing}", json={})
    call("update bad folder", "PATCH", f"/templates/{peel}", json={"folderKey": "patient_education"})
    call("update approve", "PATCH", f"/templates/{peel}", json={"approvalStatus": "APPROVED"})
    call("update pending", "PATCH", f"/templates/{peel}",
         json={"approvalStatus": "PENDING_APPROVAL", "title": " Peel consent ", "version": "v2",
               "tags": ["z"]})
    call("update null title", "PATCH", f"/templates/{zed}", json={"title": None})
    call("update null tags", "PATCH", f"/templates/{zed}", json={"tags": None, "version": "  "})
    stamp = ('SELECT title, "updatedAt" > "createdAt", "deletedAt" IS NULL, "approvalStatus"::text'
             ' FROM document_repository_templates WHERE "tenantId" = :t ORDER BY title')
    db("stamps after update", stamp)

    share = {"patientId": patient, "channel": "WHATSAPP", "recipient": " +919876544412 "}
    call("personalize draft", "POST", f"/templates/{peel}/personalize",
         json={"patientId": patient})
    call("approve missing", "POST", f"/templates/{nothing}/approve")
    call("approve", "POST", f"/templates/{peel}/approve")
    call("approve two", "POST", f"/templates/{acne}/approve")
    call("approved edit resets", "PATCH", f"/templates/{acne}", json={"content": "New {{date}}",
                                                                      "approvalStatus": "APPROVED"})
    call("approve again", "POST", f"/templates/{acne}/approve")
    call("personalize faults", "POST", f"/templates/{peel}/personalize", json={
        "patientId": "x", "appointmentId": 1, "title": "t" * 256, "attachmentContext": "no",
        "fieldValues": [1]})
    call("personalize empty", "POST", f"/templates/{peel}/personalize", json={})
    call("personalize foreign patient", "POST", f"/templates/{peel}/personalize",
         json={"patientId": stranger})
    call("personalize foreign template", "POST", f"/templates/{peel}/personalize",
         who=scenario.headers(other, "director"), json={"patientId": stranger})
    call("personalize", "POST", f"/templates/{peel}/personalize", json={
        "patientId": patient, "title": "  Mine ", "attachmentContext": "PRESCRIPTION",
        "fieldValues": {"n": 2.0, "flag": True, "obj": {"a": 1}, "note.x": "dot", "patientName": None}})
    with engine.begin() as c:
        c.execute(text('INSERT INTO branding_settings ("tenantId", "appName", "phoneNumber",'
                       ' "supportEmail", website) VALUES (:t, \'Skin Co\', \'123\','
                       " 'help@example.test', '')"), {"t": t})
    call("personalize branded", "POST", f"/templates/{peel}/personalize",
         json={"patientId": patient, "fieldValues": {"patientName": "Override", "date": "today"}})
    mine = call.ids["Mine"]

    call("share faults", "POST", f"/templates/{peel}/share", json={
        "channel": "SMS", "recipient": "", "signatureLogs": [1], "patientId": 3, "zz": 1})
    call("share empty", "POST", f"/patient-copies/{mine}/share", json={})
    call("share list type", "POST", f"/patient-copies/{mine}/share",
         json={"channel": "EMAIL", "recipient": "r" * 256, "signatureLogs": {}})
    call("share copy missing", "POST", f"/patient-copies/{nothing}/share",
         json={"channel": "EMAIL", "recipient": "a@example.test"})
    call("share without settings", "POST", f"/templates/{peel}/share", json=share)
    with engine.begin() as c:
        c.execute(text(
            'INSERT INTO notification_settings ("tenantId", "channelEnabled", "eventMatrix", email,'
            ' "emailPassword") VALUES (:t, CAST(:c AS jsonb), CAST(:m AS jsonb),'
            " CAST(:e AS jsonb), 'x')"),
            {"t": t, "c": json.dumps({"email": True, "whatsapp": True}),
             "m": json.dumps({"document_repository_shared": {"email": True, "whatsapp": True}}),
             "e": json.dumps({"smtpHost": "127.0.0.1", "smtpPort": 1, "username": "u@x.test"})})
    call("share whatsapp unconfigured", "POST", f"/templates/{peel}/share",
         json={**share, "signatureLogs": [{"by": "me", "at": 1}]})
    call("share email refused", "POST", f"/patient-copies/{mine}/share",
         json={"channel": "EMAIL", "recipient": " asha@example.test "})
    call("share again keeps approver", "POST", f"/patient-copies/{mine}/share",
         json={"channel": "WHATSAPP", "recipient": "98765"})
    with engine.begin() as c:
        c.execute(text('UPDATE notification_settings SET "channelEnabled" = \'{}\''
                       ' WHERE "tenantId" = :t'), {"t": t})
    call("share channel off", "POST", f"/templates/{acne}/share", json=share)

    call("list", "GET", "/templates")
    call("list filtered", "GET",
         "/templates?filter.folderKey=consent_forms&filter.approvalStatus=$in:APPROVED,DRAFT")
    call("list search", "GET", "/templates?search=acne&sortBy=title:ASC&limit=1")
    call("search", "GET", "/search")
    call("search term", "GET", "/search?query=%20dear%20")
    call("search tag", "GET", "/search?query=z&language=HINDI&folderKey=consent_forms")
    call("search paging refused", "GET", "/search?query=a&page=1")
    call("search faults", "GET", "/search?language=x&query=a&query=b&filter.folderKey=z")
    call("copies", "GET", "/patient-copies")
    call("copies filtered", "GET",
         f"/patient-copies?filter.patientId={patient}&filter.status=SHARED&sortBy=title:ASC")
    call("copies template", "GET", f"/patient-copies?filter.templateId={peel}&search=override")
    call("copies foreign patient", "GET", f"/patient-copies?filter.patientId={stranger}")
    call("copies bad patient", "GET", "/patient-copies?filter.patientId=abc")
    call("logs", "GET", "/share-logs")
    call("logs filtered", "GET",
         f"/share-logs?filter.patientId={patient}&filter.channel=EMAIL&sortBy=recipient:ASC")
    call("logs status", "GET", "/share-logs?filter.dispatchStatus=$in:SKIPPED&search=98765")
    soon = f"{datetime.now(UTC) + timedelta(hours=1):%Y-%m-%dT%H:%M:%S}.000Z"
    call("logs future", "GET", f"/share-logs?filter.transmittedAt=$gte:{soon}")
    call("logs past", "GET", f"/share-logs?filter.transmittedAt=$lte:{soon}&limit=1")
    call("logs foreign patient", "GET", f"/share-logs?filter.patientId={stranger}")
    call("shortcuts", "GET", "/shortcuts")

    call("delete", "DELETE", f"/templates/{zed}")
    call("delete again", "DELETE", f"/templates/{zed}")
    call("delete shared", "DELETE", f"/templates/{acne}")
    call("shortcuts after delete", "GET", "/shortcuts")
    db("stamps after delete", stamp)

    call("foreign list", "GET", "/templates", who=scenario.headers(other, "director"))
    call("foreign approve", "POST", f"/templates/{peel}/approve",
         who=scenario.headers(other, "director"))
    call("foreign delete", "DELETE", f"/templates/{peel}",
         who=scenario.headers(other, "director"))
    call("foreign copy share", "POST", f"/patient-copies/{mine}/share",
         who=scenario.headers(other, "director"), json=share | {"patientId": None, "zz": 1})
    call("foreign logs", "GET", "/share-logs", who=scenario.headers(other, "director"))
    call("foreign tenant", "GET", "/folders",
         who=scenario.headers(clinic, "director", subdomain=other["slug"]))
    call("no token", "GET", "/folders", who={})
    for who in ("nobody", "reader"):
        for method, path in (("GET", "/folders"), ("GET", "/search"), ("GET", "/share-logs"),
                             ("POST", "/templates"), ("PATCH", f"/templates/{peel}"),
                             ("POST", f"/templates/{peel}/approve"),
                             ("DELETE", f"/templates/{peel}"),
                             ("POST", f"/templates/{peel}/personalize"),
                             ("POST", f"/templates/{peel}/share"),
                             ("POST", f"/patient-copies/{mine}/share")):
            call(f"{who} {method} {path.replace(peel, 'p').replace(mine, 'm')}", method, path,
                 who=who)
    call("unplanned", "GET", "/folders", who=scenario.headers(unplanned, "director"))
    db("comms", 'SELECT "eventId", channel, status, reason, "recipientMasked", "templateSource",'
       ' "deliveryMode", "entityType", source FROM communication_logs WHERE "tenantId" = :t'
       ' ORDER BY "createdAt", id')
    db("copies db", 'SELECT title, status::text, "approvedById" IS NOT NULL,'
       ' "updatedAt" > "createdAt" FROM document_repository_patient_copies'
       ' WHERE "tenantId" = :t ORDER BY "createdAt", id')
    # Times of this run, inside links, meta and rendered text.
    for index, (step, status, body) in enumerate(call.log):
        raw = json.dumps(body).replace(soon[:19], "<soon>").replace(
            soon[:19].replace(":", "%3A"), "<soon>")
        raw = re.sub(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z", "<time>", raw)
        call.log[index] = (step, status, json.loads(raw))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_document_repository(results):
    for step in ("folders", "create", "approve", "personalize", "share whatsapp unconfigured",
                 "list", "search", "copies", "logs", "shortcuts", "delete"):
        assert results[step][0] in (200, 201), (step, results[step])
    assert results["foreign approve"][0] == 404
    assert results["nobody GET /folders"][0] == 403 and results["unplanned"][0] == 403
    assert results["share channel off"][1]["data"]["dispatchReason"] == "channel_disabled"


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
