"""The words of the automatic invoice, the order-ready notice and the recall notice, against
FastAPI and the live NestJS. The clinic's mail goes to a local SMTP server that only keeps it."""

import json
import os
import socketserver
import threading
import time
import uuid
from email import message_from_bytes, policy

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests import scenario
from tests.harness import differences
from tests.pos_parity import bill, execute, finish, seed, support
from tests.test_pharmacy_pos_returns import steps

BASE = "/api/v1/pharmacy"
PORT = int(os.environ.get("TEST_NOTICE_SMTP_PORT", "39142"))


class _Handler(socketserver.StreamRequestHandler):
    def handle(self):
        send = lambda line: self.wfile.write(f"{line}\r\n".encode())
        send("220 sink")
        recipients = []
        while line := self.rfile.readline().decode("utf-8", "replace"):
            command = line[:4].upper()
            if command in ("EHLO", "HELO"):
                send("250-sink")
                send("250 AUTH PLAIN LOGIN")
            elif command == "AUTH":
                parts = line.split()
                if len(parts) > 2 and parts[1].upper() == "PLAIN":
                    send("235 ok")
                elif parts[1].upper() == "PLAIN":
                    send("334 ")
                    self.rfile.readline()
                    send("235 ok")
                else:
                    send("334 VXNlcm5hbWU6")
                    self.rfile.readline()
                    send("334 UGFzc3dvcmQ6")
                    self.rfile.readline()
                    send("235 ok")
            elif command == "RCPT":
                recipients.append(line.split("<", 1)[1].split(">", 1)[0])
                send("250 ok")
            elif command == "DATA":
                send("354 go")
                body = []
                while (chunk := self.rfile.readline()) not in (b".\r\n", b""):
                    body.append(chunk[1:] if chunk.startswith(b"..") else chunk)
                mail = message_from_bytes(b"".join(body), policy=policy.default)
                for who in recipients:
                    self.server.messages.append((who, mail))
                recipients = []
                send("250 ok")
            elif command == "QUIT":
                send("221 bye")
                return
            else:
                send("250 ok")


class Sink(socketserver.ThreadingTCPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self):
        super().__init__(("127.0.0.1", PORT), _Handler)
        self.messages = []
        threading.Thread(target=self.serve_forever, daemon=True).start()


def _readable(mail) -> str:
    body = mail.get_body(("html", "plain"))
    return body.get_content().strip() if body else ""


def run(client, engine):
    sink = Sink()
    try:
        return _run(client, engine, sink)
    finally:
        sink.shutdown()
        sink.server_close()


def _run(client, engine, sink):
    clinic = support.clinic(engine)
    tenant = clinic["tenant"]
    call = support.Recorder(client, BASE, clinic)
    f = seed(engine, clinic)
    tag = uuid.uuid4().hex[:6]
    asha = f["patient"]
    execute(engine, 'UPDATE patients SET email = :e, phone = NULL, "whatsappConsent" = false,'
                    ' "preferredLanguage" = \'hi\' WHERE id = :p', p=asha, e=f"asha-{tag}@example.test")
    dev = support.insert(engine, "patients", fullName="Dev Nair", email=f"dev-{tag}@example.test",
                         patientNumber=f"P-{uuid.uuid4().hex[:10]}")
    support.insert(engine, "patient_tenant_links", patientId=dev, tenantId=tenant)
    execute(engine, 'INSERT INTO notification_settings ("tenantId", "channelEnabled", "eventMatrix",'
                    ' email, "emailPassword") VALUES (:t, CAST(:c AS jsonb), CAST(:m AS jsonb),'
                    " CAST(:e AS jsonb), 'secret')", t=tenant,
            c=json.dumps({"email": True}),
            m=json.dumps({event: {"email": True} for event in (
                "pharmacy_invoice_sent", "pharmacy_order_ready", "pharmacy_batch_recall")}),
            e=json.dumps({"smtpHost": "127.0.0.1", "smtpPort": PORT, "username": "u@x.test"}))
    para = lambda qty: {"medicineId": f["para"], "qty": qty}
    for name, who, lines in (("asha", asha, [para(2)]),
                             ("dev", dev, [para(3), {"medicineId": f["syrup"], "qty": 1}])):
        call(f"sale {name}", "POST", "/pos/checkouts", json=bill(
            f, customerType="patient", patientId=who, items=lines))
        call(f"hold {name}", "POST", "/reservations", json={"patientId": who, "items": lines})
        time.sleep(1.5)
    call("hold one", "POST", "/reservations", json={"patientId": dev, "items": [para(1)],
                                                    "holdForHours": 30})
    time.sleep(1.5)
    call("recall", "POST", "/recall/notify", json={"batchNo": "B1"})
    call("recall second", "POST", "/recall/notify", json={"batchNo": "B2"})
    time.sleep(1.0)
    mails = sorted(
        (to.replace(tag, "TAG"), mail["Subject"], _readable(mail).replace(tag, "TAG"),
         mail["From"], mail["Content-Type"].split(";")[0]) for to, mail in sink.messages)
    call.note("mail", [list(row) for row in mails])
    return finish(call, engine)


@pytest.fixture(scope="module")
def app():
    return create_app(Settings(os.environ["TEST_DATABASE_URL"], scenario.SECRET, "soft",
                               frozenset({"klinivate.com"})))


@pytest.fixture(scope="module")
def ours(app):
    return steps(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_works(ours):
    assert len(ours["mail"][1]) >= 6, ours["mail"]


def test_matches_nestjs(app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=120) as client:
        theirs = json.loads(run(client, app.state.engine))
    report = differences(theirs, ours)
    assert not report, report[:9000]


