"""POST pos/sales/:id/invoice/send and send-pdf against FastAPI and the live NestJS.

Nothing leaves the machine: the clinic's mail settings point at a closed local port and no
WhatsApp provider is configured, so every attempt ends SKIPPED or FAILED and is compared.
"""

import json
import os
import re
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests import scenario
from tests.harness import differences
from tests.pos_parity import bill, execute, finish, sale_id, seed, support
from tests.test_pharmacy_pos_returns import steps

BASE = "/api/v1/pharmacy"
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"
LOG = ('SELECT "eventId", "templateKey", channel, status, reason, "recipientMasked",'
       ' "entityType", "triggeredBy", "patientId" IS NOT NULL, "branchId" IS NOT NULL FROM'
       ' pharmacy_message_log WHERE "tenantId" = :t ORDER BY "createdAt", channel, status')
COMMS = ('SELECT "eventId", channel, status, reason, "recipientMasked", "entityType", source'
         ' FROM communication_logs WHERE "tenantId" = :t ORDER BY "createdAt", channel, status')
TRAIL = ('SELECT channel::text, direction::text, purpose::text, title, body, "templateKey",'
         ' "staffUserId" IS NOT NULL FROM patient_communications WHERE "tenantId" = :t'
         ' ORDER BY "occurredAt", title, body')


def run(client, engine):
    clinic, other = support.clinic(engine), support.clinic(engine)
    tenant = clinic["tenant"]
    support._user(engine, clinic, "Nobody", "nobody", ())
    call = support.Recorder(client, BASE, clinic)
    f = seed(engine, clinic)
    foreign = scenario.headers(other, "director")
    # No address yet, so the checkout's own automatic send has nothing to try.
    execute(engine, 'UPDATE patients SET email = NULL, phone = NULL, "whatsappConsent" = false'
                    ' WHERE id = :p', p=f["patient"])
    walk = sale_id(call("walk-in sale", "POST", "/pos/checkouts", json=bill(
        f, customerMobile="9000000002", customerName="Walk In",
        items=[{"medicineId": f["para"], "qty": 1}])))
    known = sale_id(call("patient sale", "POST", "/pos/checkouts", json=bill(
        f, customerType="patient", patientId=f["patient"], customerName="Asha Rao",
        items=[{"medicineId": f["para"], "qty": 2}])))
    bare = sale_id(call("walk-in without contact", "POST", "/pos/checkouts", json=bill(
        f, items=[{"medicineId": f["para"], "qty": 1}])))
    north = sale_id(call("north sale", "POST", "/pos/checkouts", json=bill(
        f, branchId=clinic["north"], customerMobile="9000000003",
        items=[{"medicineId": f["para"], "qty": 1}])))
    nameless = sale_id(call("sale without invoice", "POST", "/pos/checkouts", json=bill(
        f, items=[{"medicineId": f["para"], "qty": 1}])))
    for number, sale in (("INV/26-27/000001", walk), ("INV/26-27/000002", known),
                         ("INV/26-27/000003", bare), ("INV/26-27/000004", north)):
        execute(engine, 'UPDATE pharmacy_pos_sales SET "invoiceNumber" = :n WHERE id = :i',
                n=number, i=sale)
    execute(engine, 'UPDATE pharmacy_pos_sales SET "invoiceNumber" = NULL WHERE id = :i', i=nameless)
    execute(engine, 'UPDATE patients SET email = \'asha@example.test\', phone = \'9000000001\''
                    ' WHERE id = :p', p=f["patient"])
    send = "/pos/sales/{}/invoice/send"
    pdf = "/pos/sales/{}/invoice/send-pdf"

    def attach(step, sale, files=None, data=None, who="director", **kwargs):
        headers = who if isinstance(who, dict) else scenario.headers(clinic, who)
        r = client.post(f"{BASE}{pdf.format(sale)}", headers=headers, files=files, data=data,
                        **kwargs)
        call.raw.append((step, r.status_code, r.json()))

    # -- invoice/send --------------------------------------------------------------------------
    call("send anon", "POST", send.format(walk), json={}, who={})
    call("send nobody", "POST", send.format(walk), json={}, who="nobody")
    call("send foreign", "POST", send.format(walk), json={}, who=foreign)
    call("send bad id", "POST", send.format("x"), json={})
    call("send bad body", "POST", send.format(walk), json={"channels": "sms", "zz": 1})
    call("send bad body and id", "POST", send.format("x"), json={"channels": []})
    call("send empty channels", "POST", send.format(walk), json={"channels": []})
    call("send unknown channel", "POST", send.format(walk), json={"channels": ["sms"]})
    call("send mixed channels", "POST", send.format(walk), json={"channels": ["email", 5]})
    call("send unknown sale", "POST", send.format(uuid.uuid4()), json={})
    call("send no invoice number", "POST", send.format(nameless), json={})
    call("send clerk other branch", "POST", send.format(walk), json={}, who="clerk")
    call("send clerk own branch", "POST", send.format(north), json={}, who="clerk")
    call("send without settings", "POST", send.format(walk), json={})
    execute(engine, 'INSERT INTO notification_settings ("tenantId", "channelEnabled", "eventMatrix",'
                    ' email, "emailPassword") VALUES (:t, CAST(:c AS jsonb), CAST(:m AS jsonb),'
                    " CAST(:e AS jsonb), 'x')", t=tenant,
            c=json.dumps({"email": True, "whatsapp": True}),
            m=json.dumps({"pharmacy_invoice_sent": {"email": True, "whatsapp": True}}),
            e=json.dumps({"smtpHost": "127.0.0.1", "smtpPort": 1, "username": "u@x.test"}))
    call("send walk-in", "POST", send.format(walk), json={})
    call("send walk-in again", "POST", send.format(walk))
    call("send walk-in email only", "POST", send.format(walk), json={"channels": ["email"]})
    call("send walk-in whatsapp only", "POST", send.format(walk), json={"channels": ["whatsapp"]})
    call("send no contact", "POST", send.format(bare), json={})
    call("send patient no consent", "POST", send.format(known), json={})
    execute(engine, 'UPDATE patients SET "whatsappConsent" = true, "preferredChannel" = \'EMAIL\','
                    ' "preferredLanguage" = \'hi\' WHERE id = :p', p=f["patient"])
    call("send patient consent", "POST", send.format(known), json={})
    call("send patient whatsapp", "POST", send.format(known), json={"channels": ["whatsapp"]})
    execute(engine, 'UPDATE patients SET phone = NULL, email = NULL WHERE id = :p', p=f["patient"])
    call("send patient no address", "POST", send.format(known), json={})
    execute(engine, 'UPDATE notification_settings SET "channelEnabled" = \'{}\' WHERE "tenantId" = :t',
           t=tenant)
    call("send channels off", "POST", send.format(walk), json={})

    # -- invoice/send-pdf ----------------------------------------------------------------------
    good = {"file": ("bill.pdf", PDF, "application/pdf")}
    attach("pdf anon", walk, good, who={})
    attach("pdf nobody", walk, good, who="nobody")
    attach("pdf bad id", "x", good)
    r = client.post(f"{BASE}{pdf.format(walk)}", headers=scenario.headers(clinic, "director"),
                    json={})
    call.raw.append(("pdf not multipart", r.status_code, r.json()))
    attach("pdf no file", walk, files={"x": (None, "y")}, data={"channels": "email"})
    attach("pdf unknown channel", walk, good, {"channels": "email, sms"})
    attach("pdf empty file", walk, {"file": ("a.pdf", b"", "application/pdf")})
    attach("pdf not a pdf", walk, {"file": ("a.pdf", b"hello world", "application/pdf")})
    attach("pdf too large", walk, {"file": ("a.pdf", b"%PDF-" + b"0" * (8 * 1024 * 1024),
                                            "application/pdf")})
    attach("pdf unknown sale", str(uuid.uuid4()), good)
    attach("pdf no invoice number", nameless, good)
    attach("pdf foreign", walk, good, who=foreign)
    attach("pdf clerk other branch", walk, good, who="clerk")
    execute(engine, 'UPDATE notification_settings SET "channelEnabled" = CAST(:c AS jsonb)'
                    ' WHERE "tenantId" = :t', t=tenant,
            c=json.dumps({"email": True, "whatsapp": True}))
    execute(engine, 'UPDATE patients SET phone = \'9000000001\', email = \'asha@example.test\''
                    ' WHERE id = :p', p=f["patient"])
    attach("pdf walk-in", walk, good)
    attach("pdf walk-in email", walk, good, {"channels": "EMAIL"})
    attach("pdf walk-in channels spaced", walk, good, {"channels": " email , whatsapp "})
    attach("pdf patient", known, good, {"channels": "email"})
    return _plain(finish(call, engine, ("message log", LOG), ("communication log", COMMS),
                         ("patient trail", TRAIL)))


def _plain(log: str) -> str:
    """The text of a refused connection depends on the operating system and the library."""
    log = re.sub(r"connect ECONNREFUSED 127\.0\.0\.1:1|\[WinError 10061\][^\"]*|"
                 r"\[Errno 111\][^\"]*", "<refused>", log)
    return re.sub(r"INV/(20)?26-(20)?27/", "INV/", log)


@pytest.fixture(scope="module")
def app():
    return create_app(Settings(os.environ["TEST_DATABASE_URL"], scenario.SECRET, "soft",
                               frozenset({"klinivate.com"})))


@pytest.fixture(scope="module")
def ours(app):
    return steps(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_refusals_and_attempts(ours):
    for step in ("send anon", "send nobody"):
        assert ours[step][0] in (401, 403), (step, ours[step])
    assert ours["send foreign"][0] == 404 and ours["send no invoice number"][0] == 400
    assert ours["send walk-in"][0] == 201, ours["send walk-in"]
    assert ours["send walk-in"][1]["data"]["attempts"], ours["send walk-in"]
    assert ours["pdf walk-in"][0] == 201, ours["pdf walk-in"]


def test_matches_nestjs(app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = json.loads(run(client, app.state.engine))
    report = differences(theirs, ours)
    assert not report, report[:9000]
