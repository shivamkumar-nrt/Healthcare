"""The payment gateway screen and Razorpay's webhook, alone and against NestJS.

Setup: see test_tax_rates.py. Nothing here reaches Razorpay: the keys stay empty wherever a call
would be made, and the webhook is signed locally with a secret this test writes.
"""

import hashlib
import hmac
import json
import re
import uuid

import pytest
from sqlalchemy import text

from tests.pharmacy_support import Recorder, clinic, insert
from tests.test_pharmacy_operations import sale
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both

BASE = "/api/v1/pharmacy"
HOOK = "/public/payments/razorpay/webhook"
SECRET = "whsec_local_test_secret"
SHA = re.compile(r"sha256:…[0-9a-f]{6}")


def scrub(value, tag):
    """A body hash depends on the ids inside it, which differ between the two runs."""
    if isinstance(value, dict):
        return {k: scrub(v, tag) for k, v in value.items()}
    if isinstance(value, list):
        return [scrub(v, tag) for v in value]
    return SHA.sub("sha256:…<hash>", value).replace(tag, "<tag>") if isinstance(value, str) \
        else value


def run(client, engine):
    found = clinic(engine)
    t, main, north = found["tenant"], found["branch"], found["north"]
    tag = uuid.uuid4().hex[:10]

    def plink(name):
        return f"plink_{name}_{tag}_ZZZZ"

    def sale_row(code, due, paid=0, **values):
        return sale(engine, found, code, branchId=main, paidAmount=paid, dueAmount=due,
                    paymentStatus="Partial" if paid else "Pending", invoiceNumber=f"INV-{code}",
                    **values)

    def link(subject, subject_id, name, amount, status="created", **values):
        return insert(engine, "pharmacy_payment_links", tenantId=t, branchId=values.pop(
            "branchId", main), subjectType=subject, subjectId=subject_id, subjectLabel=name,
            providerLinkId=plink(name), shortUrl=f"https://rzp.example.test/{name}",
            amount=amount, status=status, **values)

    s_open, s_paid, s_part, s_none, s_other = (sale_row(f"S{n}", due) for n, due in
                                               enumerate((300, 0, 100, 0, 50)))
    s_adjust = sale(engine, found, "ADJ", kind="Adjustment", branchId=main, dueAmount=10,
                    paidAmount=0, paymentStatus="Pending")
    north_sale = sale(engine, found, "NTH", branchId=north, dueAmount=40, paidAmount=0,
                      paymentStatus="Pending")
    reuse = link("sale", s_open, "reuse", 300, expiresAt="2099-01-01 00:00:00")
    l_paid = link("sale", s_paid, "paidlink", 20, status="paid", amountPaid=20,
                  paidAt="2026-01-02 10:00:00")
    l_open = link("sale", s_part, "open", 100, expiresAt="2099-01-01 00:00:00",
                  branchId=None)
    link("sale", s_none, "nodue", 25)
    link("sale", s_other, "excess", 80)
    l_north = link("sale", north_sale, "north", 40, branchId=north)

    def hold(code, status="Held", branch=None, **values):
        return insert(engine, "pharmacy_stock_reservations", tenantId=t, code=code,
                      status=status, expiresAt="2099-01-01 00:00:00", totalAmount=120,
                      branchId=branch, paymentLinkId=values.pop("paymentLinkId", None), **values)

    r_open, r_closed, r_ledgerless, r_branch = (
        hold("RES-1"), hold("RES-2", status="Released"),
        hold("RES-3", paymentLinkId=plink("lone")), hold("RES-4", branch=north))
    for n, rid in (("hold", r_open), ("closed", r_closed), ("branch", r_branch)):
        link("reservation", rid, n, 120)
    insert(engine, "pharmacy_online_orders", tenantId=t, reservationId=r_ledgerless,
           patientId=insert(engine, "patients", fullName="Pat"), fulfilment="delivery",
           deliveryCharge=30, totalAmount=150)
    for n in range(12):
        insert(engine, "pharmacy_gateway_events", tenantId=t, provider="razorpay",
               eventId=f"seed_ZZ{tag}_{n:02d}_Z", eventType="payment_link.paid",
               entityRef=f"plink_x_ZZ{tag}ZZZZ",
               status=("processed", "ignored", "failed")[n % 3], attempts=1 + n % 2,
               receivedAt=f"2026-01-{n + 1:02d} 10:00:00")
    call = Recorder(client, BASE, found)
    call.names.update({sid: f"<s{n}>" for n, sid in enumerate(
        (s_open, s_paid, s_part, s_none, s_other, s_adjust, north_sale))})
    call.names.update({r_open: "<hold>", r_closed: "<closed>", r_ledgerless: "<lone>",
                       r_branch: "<branchhold>", reuse: "<reuse>", l_paid: "<paidlink>",
                       l_open: "<openlink>", l_north: "<northlink>"})
    missing = str(uuid.uuid4())
    P, L = "/payment-gateway", "/payment-gateway/links"

    call("status", "GET", P + "/status")
    call("status faults", "GET", P + "/status?zz=1")
    call("links", "GET", L)
    call("links sorted", "GET", L + "?sortBy=amount:ASC&limit=3&page=2")
    call("links filtered", "GET", L + "?status=created&subjectType=sale&search=INV")
    call("links branch", "GET", L + f"?branchId={north}")
    call("links faults", "GET", L + "?status=x&subjectType=y&branchId=z&limit=0&search="
         + "q" * 61 + "&zz=1")
    call("events", "GET", P + "/events")
    call("events sorted", "GET", P + "/events?sortBy=eventType:ASC&limit=4&page=2")
    call("events filtered", "GET", P + "/events?status=failed")
    call("events faults", "GET", P + "/events?status=x&limit=101")
    for step, method, path in (("status", "GET", P + "/status"), ("links", "GET", L),
                               ("events", "GET", P + "/events"),
                               ("reconcile", "POST", f"{L}/{l_open}/reconcile"),
                               ("sale link", "POST", f"/pos/sales/{s_open}/payment-link")):
        call(f"no permission {step}", method, path, who="nobody")
    call("reconcile bad id", "POST", f"{L}/abc/reconcile")
    call("reconcile missing", "POST", f"{L}/{missing}/reconcile")
    call("reconcile paid", "POST", f"{L}/{l_paid}/reconcile")
    call("reconcile clerk branch", "POST", f"{L}/{l_paid}/reconcile", who="clerk")
    call("reconcile no keys", "POST", f"{L}/{l_open}/reconcile")
    call("sale link bad id", "POST", "/pos/sales/abc/payment-link")
    call("sale link no keys", "POST", f"/pos/sales/{s_open}/payment-link")
    with engine.begin() as c:
        c.execute(text('UPDATE payment_gateway_settings SET "razorpayEnabled" = false'
                       ' WHERE "tenantId" = :t'), {"t": t})
    call("reconcile disabled", "POST", f"{L}/{l_open}/reconcile")
    call("sale link disabled", "POST", f"/pos/sales/{s_open}/payment-link")
    call("status disabled", "GET", P + "/status")
    # Fake keys: every call below refuses or answers before it would reach the gateway.
    with engine.begin() as c:
        c.execute(text('UPDATE payment_gateway_settings SET "razorpayEnabled" = true,'
                       ' "razorpayPublishableKey" = \'rzp_test_local\','
                       ' "razorpaySecretKey" = \'local-secret\', "razorpayWebhookSecret" = :s'
                       ' WHERE "tenantId" = :t'), {"t": t, "s": SECRET})
    call("status ready", "GET", P + "/status")
    call("sale link missing", "POST", f"/pos/sales/{missing}/payment-link")
    call("sale link adjustment", "POST", f"/pos/sales/{s_adjust}/payment-link")
    call("sale link nothing due", "POST", f"/pos/sales/{s_paid}/payment-link")
    call("sale link clerk branch", "POST", f"/pos/sales/{s_open}/payment-link", who="clerk")
    call("sale link reused", "POST", f"/pos/sales/{s_open}/payment-link")

    stranger = Recorder(client, BASE, clinic(engine), names=call.names)
    stranger("foreign reconcile", "POST", f"{L}/{l_open}/reconcile")
    stranger("foreign sale link", "POST", f"/pos/sales/{s_open}/payment-link")
    stranger("foreign links", "GET", L)
    call.raw += stranger.raw

    def body(event, link_id=None, notes=True, amount=None, kind="sale", subject=None, payment=None,
             tenant=None):
        link_entity = {"id": link_id, "amount_paid": amount, "status": "paid"}
        if notes:
            link_entity["notes"] = {"klv_tenant": tenant or t, "klv_kind": kind,
                                    "klv_subject": subject or s_open}
        payload = {"payment_link": {"entity": link_entity}}
        if payment:
            payload["payment"] = {"entity": {"id": payment}}
        return json.dumps({"event": event, "payload": payload}).encode()

    def hook(step, raw, event_id="x", sign=True, secret=SECRET, content_type="application/json",
             **headers):
        sent = {"content-type": content_type, **headers}
        if event_id:
            sent["x-razorpay-event-id"] = f"ev_AB{tag}{event_id}WXYZ"[:60]
        if sign and "x-razorpay-signature" not in sent:
            sent["x-razorpay-signature"] = hmac.new(secret.encode(), raw, hashlib.sha256) \
                .hexdigest()
        return call(step, "POST", HOOK, who=sent, content=raw)

    hook("hook empty", b"", sign=False)
    hook("hook bad json", b"{bad", sign=False)
    hook("hook not object", b"[]", sign=False)
    hook("hook no event", b"{}", sign=False)
    hook("hook not ours", json.dumps({"event": "payment.captured"}).encode(), sign=False)
    hook("hook text", b'{"event":"x"}', content_type="text/plain")
    hook("hook form", b'{"event":"x"}', content_type="application/x-www-form-urlencoded")
    hook("hook media", b'{"event":"x"}', content_type="application/vnd.api+json")
    paid_body = body("payment_link.paid", plink("open"), amount=10000, subject=s_part,
                     payment="pay_1")
    hook("hook no signature", paid_body, sign=False)
    hook("hook short signature", paid_body, sign=False, **{"x-razorpay-signature": "abc"})
    hook("hook wrong secret", paid_body, secret="other")
    hook("hook upper signature", paid_body, sign=False, **{
        "x-razorpay-signature": hmac.new(SECRET.encode(), paid_body, hashlib.sha256)
        .hexdigest().upper()}, event_id="up")
    hook("hook foreign tenant", body("payment_link.paid", plink("open"), tenant=str(uuid.uuid4())))
    hook("hook bad notes", body("payment_link.paid", plink("open"), kind="invoice"))
    hook("hook invoice order unsigned", json.dumps({"event": "order.paid", "payload": {"order": {
        "entity": {"id": "order_1", "notes": {
            "klv_tenant": t, "klv_kind": "patient_invoice", "klv_subject": str(uuid.uuid4())}}}}})
         .encode(), sign=False, event_id="inv")
    hook("hook invoice order wrong secret", json.dumps({"event": "order.paid", "payload": {
        "order": {"entity": {"id": "order_1", "notes": {
            "klv_tenant": t, "klv_kind": "patient_invoice", "klv_subject": str(uuid.uuid4())}}}}})
         .encode(), secret="other", event_id="inv2")
    hook("hook sale paid", paid_body, event_id="p1")
    hook("hook sale paid again", paid_body, event_id="p1")
    hook("hook sale paid new event", paid_body, event_id="p2")
    hook("hook mismatch", body("payment_link.paid", plink("excess"), amount=1, subject=s_other),
         event_id="m1")
    hook("hook excess", body("payment_link.paid", plink("excess"), amount=8000, subject=s_other,
                             payment="pay_2"), event_id="e1")
    hook("hook nothing due", body("payment_link.paid", plink("nodue"), amount=2500,
                                  subject=s_none, payment="pay_3"), event_id="n1")
    hook("hook unknown link", body("payment_link.paid", plink("ghost")), event_id="u1")
    hook("hook notes mismatch", body("payment_link.paid", plink("north"), subject=s_open),
         event_id="u2")
    hook("hook no link", body("payment_link.paid"), event_id="u3")
    hook("hook not handled", body("payment_link.partially_paid", plink("north"),
                                  subject=north_sale), event_id="u4")
    hook("hook payment event", json.dumps({"event": "payment.captured", "payload": {
        "payment": {"entity": {"id": "pay_9"}}}}).encode(), event_id="u5")
    hook("hook expired", body("payment_link.expired", plink("north"), subject=north_sale),
         event_id="x1")
    hook("hook expired again", body("payment_link.expired", plink("north"), subject=north_sale),
         event_id="x2")
    hook("hook cancelled closed", body("payment_link.cancelled", plink("paidlink"),
                                       subject=s_paid), event_id="x3")
    hook("hook hold paid", body("payment_link.paid", plink("hold"), amount=12000, kind="reservation",
                                subject=r_open, payment="pay_4"), event_id="h1")
    hook("hook hold closed", body("payment_link.paid", plink("closed"), amount=12000,
                                  kind="reservation", subject=r_closed, payment="pay_5"),
         event_id="h2")
    hook("hook hold mismatch", body("payment_link.paid", plink("branch"), amount=5,
                                    kind="reservation", subject=r_branch), event_id="h3")
    hook("hook hold in branch", body("payment_link.paid", plink("branch"), amount=12000,
                                     kind="reservation", subject=r_branch, payment="pay_6"),
         event_id="h4")
    hook("hook hold no ledger wrong", body("payment_link.paid", plink("lone"), amount=1,
                                           kind="reservation", subject=r_ledgerless),
         event_id="h5")
    hook("hook hold no ledger", body("payment_link.paid", plink("lone"), amount=15000,
                                     kind="reservation", subject=r_ledgerless, payment="pay_7"),
         event_id="h6")
    hook("hook hold no ledger again", body("payment_link.paid", plink("lone"), amount=15000,
                                           kind="reservation", subject=r_ledgerless),
         event_id="h7")
    hook("hook other hold unknown", body("payment_link.paid", plink("nothing"), amount=1,
                                         kind="reservation", subject=r_open), event_id="h8")
    hook("hook no event id", paid_body, event_id=None)
    call("links after", "GET", L)
    call("links after sorted", "GET", L + "?sortBy=status:ASC&sortBy=amount:DESC&limit=50")
    call("events after", "GET", P + "/events?limit=100&sortBy=eventType:ASC")
    call("events failed", "GET", P + "/events?status=failed")
    with engine.connect() as cn:
        for step, sql in (
            ("sales", 'SELECT code, "paidAmount"::float8, "dueAmount"::float8,'
                      ' "paymentStatus"::text FROM pharmacy_pos_sales WHERE "tenantId" = :t'
                      ' ORDER BY code'),
            ("tenders", 'SELECT p.method, p.amount::float8, p."referenceNo", p."entryType",'
                        ' p."collectedOn"::text = CAST(CURRENT_DATE AS text),'
                        ' p."createdByUserId" FROM pharmacy_pos_sale_payments p WHERE'
                        ' p."tenantId" = :t ORDER BY p.amount, p."referenceNo"'),
            ("link rows", 'SELECT "subjectLabel", status, "providerPaymentId", "amountPaid"::float8,'
                      ' "paidAt" IS NOT NULL, "lastCheckedAt" IS NOT NULL, "updatedBy"'
                      ' FROM pharmacy_payment_links WHERE "tenantId" = :t ORDER BY "subjectLabel"'),
            ("event rows", 'SELECT "eventType", status, reason, attempts, "entityRef", "processedAt"'
                       ' IS NOT NULL FROM pharmacy_gateway_events WHERE'
                       ' "tenantId" = :t AND "eventId" NOT LIKE \'seed%\' ORDER BY'
                       ' "eventType", status, "entityRef", reason'),
            ("holds", 'SELECT code, status, "paymentStatus", "paymentReference",'
                      ' "paidAt" IS NOT NULL FROM pharmacy_stock_reservations WHERE'
                      ' "tenantId" = :t ORDER BY code'),
            ("journal", 'SELECT "actorNamespace", "actorUserId", action::text, "entityType",'
                        ' "oldData", "newData", ip, "userAgent" FROM activity_logs WHERE'
                        ' "tenantId" = :t ORDER BY "entityType", "newData"::text'),
            ("notices", 'SELECT title, message, "entityType", "actionUrl" FROM notifications'
                        ' WHERE "tenantId" = :t ORDER BY title, message'),
            ("settings", 'SELECT "razorpayEnabled", "razorpayTestMode" FROM'
                         ' payment_gateway_settings WHERE "tenantId" = :t')):
            call.note(step, [list(r) for r in cn.execute(text(sql), {"t": t}).all()])
    return [(s, st, scrub(b, tag)) for s, st, b in call.log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_gateway(results):
    for step in ("status", "links", "events", "status ready", "hook expired", "hook not handled"):
        assert results[step][0] == 200, (step, results[step])
    assert results["reconcile paid"][0] == 201 and results["sale link reused"][0] == 201
    assert results["hook no signature"][0] == 401
    # NestJS copied as is: the webhook's activity entry has no actor, which activity_logs refuses,
    # so a payment through the webhook is never recorded and Razorpay is answered 500.
    assert results["hook sale paid"][0] == 500
    assert results["links"][1]["data"]


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)
