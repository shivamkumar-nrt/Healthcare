"""Communication templates and message log, against NestJS. No provider is ever configured:
SMS and WhatsApp stay without credentials and SMTP points at a closed local port."""

import json
import os
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import Recorder, differences
from tests.tenant_grants import grant
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

FEATURES = {"communication.templates": ("read", "update"), "communication.logs": ("read",)}
PLAN = ("administration.notifications",)


def _clinic(engine):
    clinic = scenario.seed(engine, features=PLAN)
    grant(engine, clinic, FEATURES)
    grant(engine, clinic, {"communication.templates": ("read",)}, "reader")
    return clinic


def run(client, engine):
    clinic, other = _clinic(engine), _clinic(engine)
    bare = _clinic(engine)
    unplanned = scenario.seed(engine, features=())
    grant(engine, unplanned, FEATURES)
    call = Recorder(client, "/api/v1/communication", clinic, names={clinic["tenant"]: "<t>"})
    t = clinic["tenant"]

    def db(step, sql):
        with engine.connect() as c:
            rows = [list(r) for r in c.execute(text(sql), {"t": t})]
        call.log.append((step, 0, call._clean(json.loads(json.dumps(rows, default=str)))))

    call("list", "GET", "/templates", who="editor")
    call("get", "GET", "/templates/booking_confirmation", who="editor")
    call("get pharmacy", "GET", "/templates/pharmacy_invoice_sent", who="editor")
    call("get unknown", "GET", "/templates/nope", who="editor")
    base = "/templates/booking_confirmation/whatsapp/en"
    good = {"subject": "  Hi {{patientName}} ",
            "body": "Hello {{patientName}}\r\n{{#if doctorName}}\r\n{{doctorName}}\r\n{{/if}}\r\n ",
            "whatsappTemplateName": " confirm_v1 ", "whatsappTemplateParams": [" patientName ", ""],
            "smsDltTemplateId": "1207"}
    call("bad path and body", "PUT", "/templates/nope/push/fr", who="editor", json={"x": 1})
    call("bad path", "PUT", "/templates/nope/push/fr", who="editor", json=good)
    for label, body in {
        "empty": {}, "types": {"subject": 1, "body": 2, "isActive": "y", "whatsappTemplateName": 3,
                               "whatsappTemplateLanguage": 4, "whatsappTemplateParams": "a",
                               "smsDltTemplateId": 5},
        "long": {"subject": "s" * 201, "body": "b" * 4001, "whatsappTemplateName": "A b" * 50,
                 "whatsappTemplateLanguage": "english-language",
                 "whatsappTemplateParams": ["p"] * 21, "smsDltTemplateId": "!" * 41},
        "blank": {"subject": "   ", "body": ""},
        "items": {"subject": "s", "body": "b", "whatsappTemplateParams": [1, "a"]},
        "unknown": {"subject": "s", "body": "b", "tenantId": "z"},
        "unknown variable": {"subject": "{{nope}} {{#if other}}x{{/if}}", "body": "b"},
        "one unknown": {"subject": "s", "body": "{{nope}}"},
        "open if": {"subject": "s", "body": "{{#if doctorName}} a"},
        "space body": {"subject": "s", "body": "   "},
        "bad params": {**good, "whatsappTemplateParams": ["zzz", "yyy"]},
    }.items():
        call(f"save {label}", "PUT", base, who="editor", json=body)
    call("save wrong language", "PUT", "/templates/booking_confirmation/whatsapp/hi",
         who="editor", json=good)
    call("save wrong channel", "PUT", "/templates/pharmacy_invoice_sent/sms/en",
         who="editor", json=good)
    call("save", "PUT", base, who="editor", json=good)
    stamp = 'SELECT "updatedAt" > "createdAt" FROM communication_templates WHERE "tenantId" = :t'
    call("save same", "PUT", base, who="editor", json=good)
    db("unchanged stamp", stamp)
    call("save changed", "PUT", base, who="editor", json={**good, "subject": "New", "isActive": True,
                                                        "whatsappTemplateLanguage": "en_US"})
    db("changed stamp", stamp)
    call("save sms", "PUT", "/templates/booking_confirmation/sms/en", who="editor", json=good)
    call("save pharmacy email", "PUT", "/templates/pharmacy_invoice_sent/email/hi", who="editor",
         json={"subject": "{{invoiceNumber}}", "body": "{{totalAmount}}", "isActive": False,
               "whatsappTemplateName": "  "})
    call("get after", "GET", "/templates/booking_confirmation", who="editor")
    call("list after", "GET", "/templates", who="editor")
    call("reset bad", "DELETE", "/templates/nope/push/fr", who="editor")
    call("reset", "DELETE", "/templates/booking_confirmation/sms/en", who="editor")
    call("reset again", "DELETE", "/templates/booking_confirmation/sms/en", who="editor")
    call("reset untouched", "DELETE", "/templates/follow_up_booked/email/en", who="editor")

    preview = base + "/preview"
    call("preview", "POST", preview, who="editor", json={
        "subject": "{{clinicName}} <b>", "body": "*Bold* {{patientName}} & \"x\"\n\n\n'y'\n"
        "{{#if bookingReference}}{{bookingReference}}{{else}}none{{/if}}"})
    call("preview unknown", "POST", preview, who="editor",
         json={"subject": "{{zz}}", "body": "{{#if doctorName}}"})
    call("preview empty strings", "POST", preview, who="editor", json={"subject": "", "body": ""})
    call("preview long gsm", "POST", preview, who="editor",
         json={"subject": "s", "body": "a" * 161})
    call("preview long unicode", "POST", preview, who="editor",
         json={"subject": "s", "body": "₹" * 71})
    call("preview faults", "POST", preview, who="editor", json={})
    call("preview bad path and body", "POST", "/templates/x/y/z/preview", who="editor", json={})

    channel = "/templates/booking_confirmation/channels/"
    call("switch off", "PATCH", channel + "sms", who="editor", json={"enabled": False})
    call("switch on", "PATCH", channel + "email", who="editor", json={"enabled": True})
    call("switch pharmacy sms", "PATCH", "/templates/pharmacy_invoice_sent/channels/sms",
         who="editor", json={"enabled": True})
    call("switch bad", "PATCH", "/templates/nope/channels/push", who="editor", json={"enabled": 1})
    call("switch bad path", "PATCH", "/templates/nope/channels/push", who="editor",
         json={"enabled": True})
    call("switch no body", "PATCH", channel + "sms", who="editor", json={})

    test = "/test"
    call("test bad phone", "POST", base + test, who="editor", json={"recipient": "abcdef"})
    call("test bad email", "POST", "/templates/booking_confirmation/email/en/test",
         who="editor", json={"recipient": "abcdef"})
    call("test faults", "POST", base + test, who="editor", json={"recipient": "  1 "})
    call("test missing", "POST", base + test, who="editor", json={})
    call("test without settings", "POST", base + test, who=scenario.headers(bare),
         json={"recipient": "+91 98765 43210"})
    call("test whatsapp unconfigured", "POST", base + test, who="editor",
         json={"recipient": " +919876544412 "})
    call("test sms unconfigured", "POST", "/templates/booking_confirmation/sms/en/test",
         who="editor", json={"recipient": "9876544412"})
    call("test email unconfigured", "POST", "/templates/booking_confirmation/email/en/test",
         who="editor", json={"recipient": "asha.k@Example.TEST"})
    with engine.begin() as c:
        c.execute(text('UPDATE notification_settings SET email = CAST(:e AS jsonb),'
                       " \"emailPassword\" = 'x' WHERE \"tenantId\" = :t"),
                  {"t": t, "e": json.dumps({"smtpHost": "127.0.0.1", "smtpPort": 1,
                                            "username": "u@example.test"})})
    call("test email refused", "POST", "/templates/pharmacy_invoice_sent/email/en/test",
         who="editor", json={"recipient": "ab@example.test"})

    now = datetime.now(UTC).replace(tzinfo=None, microsecond=0)
    with engine.begin() as c:
        c.execute(text("UPDATE communication_logs SET \"createdAt\" = \"createdAt\" - interval '1 hour'"
                       ' WHERE "tenantId" = :t'), {"t": t})
        for index, (event, status, days) in enumerate((
                ("staff_lab_order_created", "SENT", 2), ("appointment_reminder", "FAILED", 10),
                ("booking_confirmation", "SKIPPED", 40), ("booking_confirmation", "SENT", 100))):
            c.execute(text(
                'INSERT INTO communication_logs ("tenantId", "eventId", channel, status, reason,'
                ' "recipientMasked", "templateSource", "entityType", "entityId", "createdAt")'
                " VALUES (:t, :e, 'sms', :s, 'r', :m, 'none', 'x', :id, :at)"),
                {"t": t, "e": event, "s": status, "m": f"000{index}", "id": str(index),
                 "at": now - timedelta(days=days)})
    iso = lambda days: f"{now - timedelta(days=days):%Y-%m-%dT%H:%M:%S}.000Z"
    day = lambda days: f"{now - timedelta(days=days):%Y-%m-%d}"
    for label, query in {
        "all": "", "page": "?limit=2&page=2", "sort": "?sortBy=status:ASC&sortBy=createdAt:ASC",
        "status": "?filter.status=$in:SENT,FAILED&filter.eventId=booking_confirmation",
        "channel": "?filter.channel=sms&search=0001", "entity": "?filter.entityId=2",
        "since": f"?filter.createdAt=$gte:{iso(10)}",
        "between": f"?filter.createdAt=$btw:{day(41)},{day(9)}",
        "until": f"?filter.createdAt=$lte:{day(9)}&filter.status=SKIPPED",
    }.items():
        call(f"logs {label}", "GET", "/logs" + query, who="editor")
    # The links and meta echo the timestamps of this run.
    for index, (step, status, body) in enumerate(call.log):
        if step.startswith("logs"):
            raw = json.dumps(body)
            for days in (9, 10, 41):
                raw = raw.replace(iso(days)[:19], f"<iso{days}>").replace(day(days), f"<day{days}>")
                raw = raw.replace(iso(days)[:19].replace(":", "%3A"), f"<iso{days}>")
            call.log[index] = (step, status, json.loads(raw))
    for label, query in {"default": "", "one": "?days=1", "month": "?days=30", "big": "?days=500",
                         "negative": "?days=-3", "text": "?days=a", "empty": "?days=",
                         "decimal": "?days=1.5"}.items():
        call(f"summary {label}", "GET", "/logs/summary" + query, who="editor")

    call("foreign list", "GET", "/logs", who=scenario.headers(other))
    call("foreign template", "GET", "/templates/booking_confirmation", who=scenario.headers(other))
    call("foreign tenant", "GET", "/templates",
         who=scenario.headers(clinic, subdomain=other["slug"]))
    call("no token", "GET", "/templates", who={})
    for who in ("nobody", "reader"):
        call(f"{who} list", "GET", "/templates", who=who)
        call(f"{who} logs", "GET", "/logs", who=who)
        call(f"{who} save", "PUT", base, who=who, json=good)
        call(f"{who} preview", "POST", preview, who=who, json={"subject": "s", "body": "b"})
    call("unplanned", "GET", "/templates", who=scenario.headers(unplanned))
    db("templates", 'SELECT "eventId", channel, language, subject, body, "isActive",'
       ' "whatsappTemplateName", "whatsappTemplateLanguage", "whatsappTemplateParams",'
       ' "smsDltTemplateId" FROM communication_templates WHERE "tenantId" = :t ORDER BY 1, 2, 3')
    db("sent log", 'SELECT "eventId", channel, status, reason, "recipientMasked", "templateSource",'
       ' "deliveryMode", "entityType", source FROM communication_logs WHERE "tenantId" = :t'
       " AND source IS NOT NULL ORDER BY \"createdAt\", id")
    db("journal", 'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
       ' WHERE "tenantId" = :t ORDER BY "createdAt", id')
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_communication(results):
    for step in ("list", "get", "save", "reset", "preview", "switch off", "logs all",
                 "summary default", "test whatsapp unconfigured", "reader preview"):
        assert results[step][0] in (200, 201), (step, results[step])
    assert results["reader save"][0] == 403 and results["unplanned"][0] == 403
    assert results["logs since"][1]["meta"]["totalItems"] >= 2


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
