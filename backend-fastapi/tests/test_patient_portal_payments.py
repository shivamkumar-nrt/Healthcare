"""Portal payments, alone and against NestJS. Setup: see test_tax_rates.py.

Nothing here may reach Razorpay: create-order is only run where it is refused, check against NestJS
only where no lookup is made. Signature verification is offline. The lookup itself is exercised on
FastAPI alone with the gateway replaced.
"""

import hashlib
import hmac
import os
import re
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from app.modules.billing.service import billing_service as billing
from app.modules.patient_portal_payments.service import patient_portal_payments_recovery_service as recovery
from tests import portal_clinic, scenario
from tests.harness import differences
from tests.portal_support import (Calls, as_results, bearer, fresh_ip, patient, run_sql)
from tests.portal_visits import appointment, invoice
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/patient-portal"
SECRET = "fake-razorpay-secret"
DAY = str(date.today() + timedelta(days=7))


def _gateway(engine, clinic, enabled=True, key="rzp_test_fake", secret=SECRET) -> None:
    run_sql(engine, 'DELETE FROM payment_gateway_settings WHERE "tenantId" = :t',
            t=clinic["tenant"])
    run_sql(engine, 'INSERT INTO payment_gateway_settings ("tenantId", "razorpayEnabled",'
                    ' "razorpayPublishableKey", "razorpaySecretKey") VALUES (:t, :e, :k, :s)',
            t=clinic["tenant"], e=enabled, k=key, s=secret)


def _ordered(engine, clinic, who, order, **columns) -> str:
    return invoice(engine, clinic, who, "2026-05-01 10:00:00", paymentProviderOrderId=order,
                   paymentOrderAmountPaise=50000, **columns)


def _signed(order: str, payment: str) -> dict:
    signature = hmac.new(SECRET.encode(), f"{order}|{payment}".encode(), hashlib.sha256)
    return {"razorpayOrderId": order, "razorpayPaymentId": payment,
            "razorpaySignature": signature.hexdigest()}


def run(client, engine):
    call = Calls(client, BASE)
    mine, bare, off = (portal_clinic.build(engine) for _ in range(3))
    for name, value in (("mine", mine), ("bare", bare), ("off", off)):
        call.clinic(value, name)
    _gateway(engine, mine)
    _gateway(engine, bare, key="", secret="")
    _gateway(engine, off, enabled=False)
    me = call.person(patient(engine, mine), "me")
    other = call.person(patient(engine, mine), "other")
    visit = appointment(engine, mine, me, DAY)
    run_tag = uuid.uuid4().hex[:8]
    order = {name: f"order_{run_tag}_{name}" for name in ("visit", "plain", "bare", "off",
                                                          "theirs")}
    bills = {
        "visit": _ordered(engine, mine, me, order["visit"], appointmentId=visit),
        "plain": _ordered(engine, mine, me, order["plain"]),
        "procedure": invoice(engine, mine, me, "2026-04-01 10:00:00",
                             notes="[source:procedure:abc]"),
        "new": invoice(engine, mine, me, "2026-03-01 10:00:00"),
        "paid": invoice(engine, mine, me, "2026-02-01 10:00:00", status="paid", amountPaid=500,
                        amountDue=0, appointmentId=appointment(engine, mine, me, DAY, "11:00")),
        "nothing": invoice(engine, mine, me, "2026-01-01 10:00:00", amountDue=0),
        "bare": _ordered(engine, bare, me, order["bare"], notes="[source:procedure:x]"),
        "off": _ordered(engine, off, me, order["off"]),
        "theirs": _ordered(engine, mine, other, order["theirs"]),
    }
    for label, value in bills.items():
        call.alias(value, label)
    call.alias(visit, "visit.appointment")
    for label, value in order.items():
        call.alias(value, f"order.{label}")
    who = bearer(me, mine)

    def post(step, path, headers=None, body=None):
        sent = {"x-real-ip": fresh_ip(), **(who if headers is None else headers)}
        response = client.request("POST", BASE + path, headers=sent,
                                  **({} if body is None else {"json": body}))
        found = call.clean(response.json())
        data = found.get("data")
        if isinstance(data, dict):
            data.pop("invoiceNo", None)
            data.pop("paidTime", None)
        call.log.append((step, response.status_code, found))

    ghost = {"id": str(uuid.uuid4()), "email": "g@example.test"}
    missing = str(uuid.UUID(int=0))
    for prefix, label in (("/booking/invoices", "booking "), ("/invoices", "")):
        create = f"{label}create"
        post(f"{create} anonymous", f"{prefix}/{bills['visit']}/payments/create-order", {})
        post(f"{create} staff", f"{prefix}/{bills['visit']}/payments/create-order",
             scenario.headers(mine))
        post(f"{create} ghost", f"{prefix}/{bills['visit']}/payments/create-order",
             bearer(ghost))
        for name in ("theirs", "paid", "nothing", "bare"):
            post(f"{create} {name}", f"{prefix}/{bills[name]}/payments/create-order")
        post(f"{create} unknown", f"{prefix}/{missing}/payments/create-order")
        post(f"{create} bad id", f"{prefix}/abc/payments/create-order")

        verify = f"{label}verify"
        good = _signed(order["visit"], f"pay_{run_tag}_none")
        post(f"{verify} anonymous", f"{prefix}/{bills['visit']}/payments/verify", {}, good)
        post(f"{verify} theirs", f"{prefix}/{bills['theirs']}/payments/verify", body=good)
        post(f"{verify} unknown", f"{prefix}/{missing}/payments/verify", body=good)
        post(f"{verify} empty", f"{prefix}/{bills['visit']}/payments/verify", body={})
        post(f"{verify} bad id and body", f"{prefix}/abc/payments/verify",
             body={"razorpayOrderId": 1, "razorpayPaymentId": "p" * 81, "extra": 1,
                   "paymentMethod": "m" * 41})
        post(f"{verify} bad id", f"{prefix}/abc/payments/verify", body=good)
        post(f"{verify} no order", f"{prefix}/{bills['procedure']}/payments/verify", body=good)
    post("create off", f"/invoices/{bills['off']}/payments/create-order")
    post("create not booking", f"/booking/invoices/{bills['new']}/payments/create-order")
    post("verify not booking", f"/booking/invoices/{bills['plain']}/payments/verify",
         body=_signed(order["plain"], f"pay_{run_tag}_x"))
    post("verify mismatch", f"/invoices/{bills['visit']}/payments/verify",
         body=_signed("order_other", f"pay_{run_tag}_x"))
    post("verify bad signature", f"/invoices/{bills['visit']}/payments/verify",
         body={**_signed(order["visit"], f"pay_{run_tag}_x"), "razorpaySignature": "no"})
    post("verify unconfigured", f"/invoices/{bills['bare']}/payments/verify",
         body=_signed(order["bare"], f"pay_{run_tag}_y"))
    paid = _signed(order["visit"], f"pay_{run_tag}_1")
    post("verify booking", f"/booking/invoices/{bills['visit']}/payments/verify", body=paid)
    post("verify booking again", f"/booking/invoices/{bills['visit']}/payments/verify", body=paid)
    post("verify reused payment", f"/invoices/{bills['plain']}/payments/verify",
         body=_signed(order["plain"], f"pay_{run_tag}_1"))
    post("verify plain", f"/invoices/{bills['plain']}/payments/verify",
         body={**_signed(order["plain"], f"pay_{run_tag}_2"), "paymentMethod": " upi "})

    for name in ("new", "paid", "nothing", "bare", "off", "theirs"):
        post(f"check {name}", f"/invoices/{bills[name]}/payments/check")
    post("check unknown", f"/invoices/{missing}/payments/check")
    post("check bad id", "/invoices/abc/payments/check")
    post("check anonymous", f"/invoices/{bills['new']}/payments/check", {})
    post("check ghost", f"/invoices/{bills['new']}/payments/check", bearer(ghost))

    def rows(step, sql):
        found = [list(row) for row in run_sql(engine, sql, p=me["id"])]
        text = [[re.sub(run_tag, "<run>", v) if isinstance(v, str) else v for v in row]
                for row in found]
        call.note(step, sorted((call.clean(row) for row in text), key=repr))

    rows("invoices after",
         'SELECT id::text, status::text, "amountPaid"::text, "amountDue"::text, "paymentMethod",'
         ' "paymentDeadlineAt" IS NOT NULL, "updatedByUserId"::text FROM patient_invoices'
         ' WHERE "patientId" = :p')
    rows("payments after",
         'SELECT p.amount::text, p.method, p.source::text, p.status::text, p."gatewayOrderId",'
         ' p."gatewayPaymentId", p."transactionReference", p."recordedByUserId"::text'
         ' FROM patient_payments p JOIN patient_invoices i ON i.id = p."invoiceId"'
         ' WHERE i."patientId" = :p')
    rows("notices after",
         'SELECT title, type::text, "entityType", "actionLabel" FROM patient_notifications'
         ' WHERE "patientId" = :p AND "deletedAt" IS NULL')
    rows("links after", 'SELECT "tenantId"::text FROM patient_tenant_links WHERE'
                        ' "patientId" = :p AND "deletedAt" IS NULL')
    return call.log


@pytest.fixture(scope="module")
def results(app):
    return as_results(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_payments(results):
    for step in ("verify booking", "verify booking again", "verify plain"):
        assert results[step][0] == 201, (step, results[step])
    for step in ("create theirs", "booking create theirs", "verify theirs", "check theirs"):
        assert results[step][0] == 404, step


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_matches_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert len(theirs) == len(results)
    assert not (found := differences(theirs, results)), found


def _fake_gateway(monkeypatch, status, amount=50000):
    """Stands in for Razorpay: one payment on the order, capture succeeds."""
    asked = []

    def get(url, **_):
        asked.append(url)
        items = ([{"id": f"pay_{url.split('/')[-2]}", "status": status, "amount": amount,
                   "method": "upi"}] if url.endswith("/payments") and status else [])
        return httpx.Response(200, json={"items": items}, request=httpx.Request("GET", url))

    def post(url, **_):
        asked.append(url)
        return httpx.Response(200, json={}, request=httpx.Request("POST", url))

    monkeypatch.setattr(recovery.httpx, "get", get)
    monkeypatch.setattr(recovery.httpx, "post", post)
    return asked


def test_gateway_lookup_and_order(app, monkeypatch):
    engine = app.state.engine
    client = TestClient(app, raise_server_exceptions=False)
    clinic = portal_clinic.build(engine)
    _gateway(engine, clinic)
    me = patient(engine, clinic)

    def post(path, **kwargs):
        headers = {**bearer(me, clinic), "x-real-ip": fresh_ip()}
        response = client.post(BASE + path, headers=headers, **kwargs)
        assert response.status_code == 201, response.text
        return response.json()["data"]

    def ordered(**columns):
        return _ordered(engine, clinic, me, f"order_{uuid.uuid4().hex[:12]}", **columns)

    def state(bill):
        return run_sql(engine, 'SELECT status::text, "amountDue"::text, "refundStatus"::text,'
                               " (SELECT count(*) FROM patient_payments p WHERE p.\"invoiceId\" ="
                               " i.id) FROM patient_invoices i WHERE id = :i", i=bill)[0]

    for status, expected, stored in (("", "unpaid", "pending"), ("failed", "unpaid", "pending"),
                                     ("created", "processing", "pending"),
                                     ("captured", "paid", "paid"),
                                     ("authorized", "paid", "paid")):
        _fake_gateway(monkeypatch, status)
        bill = ordered()
        data = post(f"/invoices/{bill}/payments/check")
        assert data == {"state": expected, "invoiceStatus": stored}, status
        assert state(bill)[3] == (1 if stored == "paid" else 0)
    # The same payment seen twice is recorded once.
    assert post(f"/invoices/{bill}/payments/check")["state"] == "paid"
    assert state(bill)[3] == 1

    # Money for a booking already released: restored when the slot is still free.
    visit = appointment(engine, clinic, me, DAY, status="cancelled")
    bill = ordered(appointmentId=visit)
    run_sql(engine, "UPDATE patient_invoices SET status = 'cancelled', \"amountDue\" = 0"
                    " WHERE id = :i", i=bill)
    _fake_gateway(monkeypatch, "captured")
    assert post(f"/invoices/{bill}/payments/check")["state"] == "paid"
    assert run_sql(engine, "SELECT status::text FROM appointments WHERE id = :i",
                   i=visit)[0][0] == "scheduled"

    # A second payment on a settled bill awaits a refund.
    settled = ordered(status="paid", amountPaid=500, amountDue=0)
    _fake_gateway(monkeypatch, "captured")
    post(f"/invoices/{settled}/payments/check")
    assert state(settled)[2] == "pending"

    sent = []
    monkeypatch.setattr(billing, "_razorpay_order", lambda key, secret, body: sent.append(body) or
                        {"id": "order_new", "amount": body["amount"], "currency": "INR"})
    bill = invoice(engine, clinic, me, "2026-05-01 10:00:00",
                   appointmentId=appointment(engine, clinic, me, DAY, "12:00"))
    for path in ("/invoices", "/booking/invoices"):
        data = post(f"{path}/{bill}/payments/create-order")
        assert data == {"orderId": "order_new", "amountPaise": 50000, "currency": "INR",
                        "keyId": "rzp_test_fake"}
    assert sent[0]["notes"]["klv_subject"] == bill
