"""Billing invoices and the clinic's subscription page, alone and against NestJS.

No route that would reach the payment gateway is called with keys set: the order
routes run only while the keys are blank.
"""

import base64
import hashlib
import hmac
import os
import re
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.grants import DeepRecorder, grant
from tests.harness import differences, director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401

GRANTS = ("invoice", "payment", "refund", "discount")
PLAN = tuple(f"finance.billing.{a}" for a in GRANTS)
TIMES = ("paidAt", "paymentDate", "refundRequestedDate", "refundProcessedDate", "startDate",
         "currentPeriodStart", "currentPeriodEnd", "nextBillingDate", "time_", "subscriptionId")


class Billing(DeepRecorder):
    def _clean(self, value):
        if isinstance(value, dict):
            value = {k: "<moment>" if k in TIMES and v else v for k, v in value.items()}
            if "availablePlans" in value:
                # Other clinics' seeded standard plans are offered to everyone.
                # The plan's features are joined in no particular order.
                value = {**value, "availablePlans": [
                    {**p, "features": sorted(p["features"])} for p in value["availablePlans"]
                    if p["highlighted"] or not p["name"].startswith("plan-")]}
                # The shared catalogue has ties in its sort order: compare it by content.
                value["availablePlans"].sort(key=lambda p: (p["name"], str(p.get("description"))))
            if "recentPayments" in value:
                # NestJS orders naive updatedAt against timestamptz paidAt by the database
                # server's time zone, so the order depends on where it runs.
                value = {**value, "recentPayments": sorted(
                    value["recentPayments"], key=lambda r: (r["patient"], r["amount"], r["status"]))}
            if len(value.get("payments") or []) > 1:
                # Parts of one split payment share their moment; neither server orders them.
                value = {**value, "transactionId": "<tie>", "payments": sorted(
                    value["payments"], key=lambda p: (p["amount"], p["method"]))}
            if value.get("contentType") == "text/csv":
                value = {**value, "base64": self._clean(
                    base64.b64decode(value["base64"]).decode()).split("\n")}
        cleaned = super()._clean(value)
        if isinstance(cleaned, str):
            cleaned = re.sub(r"INV-\d{8}-\d{4}", "INV-#", cleaned)
            cleaned = re.sub(r"(INV|SUB)-\d{4}-\d{6}", r"\1-#", cleaned)
            cleaned = re.sub(r"MANUAL-\d{13}", "MANUAL-#", cleaned)
        return cleaned


def signed(order: str, payment: str) -> dict:
    return {"razorpayOrderId": order, "razorpayPaymentId": payment,
            "razorpaySignature": hmac.new(b"test-secret", f"{order}|{payment}".encode(),
                                          hashlib.sha256).hexdigest()}


def seed(engine):
    clinic = director_clinic(engine, "finance.billing", GRANTS, PLAN)
    other = director_clinic(engine, "finance.billing", GRANTS, PLAN)
    for who in (clinic, other):
        grant(engine, who, "director", "tenant:subscription:access")
    t, branch = clinic["tenant"], clinic["branch"]
    tag = uuid.uuid4().hex[:8]
    today = date.today()
    ids = {}
    with engine.begin() as c:
        add = lambda sql, **p: scenario._one(c, sql, t=t, **p)
        ids["doctor"] = add('INSERT INTO users (email, password, "userType", "tenantId")'
                            " VALUES (:e, 'unused', 'TENANT', :t)", e=f"doc-{tag}@example.test")
        c.execute(text('INSERT INTO user_profiles ("userId", "firstName", "lastName",'
                       ' "consultationFee", "branchId") VALUES (:u, \'Asha\', \'Iyer\', 300, :b)'),
                  {"u": ids["doctor"], "b": branch})
        ids["north"] = add('INSERT INTO branches ("tenantId", name) VALUES (:t, \'North\')')
        ids["dept"] = add('INSERT INTO departments ("tenantId", name, type) VALUES'
                          " (:t, 'Skin', 'Clinical')")
        for key, name in (("ravi", "Ravi Kumar"), ("meena", "Meena, \"M\"")):
            ids[key] = scenario._one(
                c, 'INSERT INTO patients ("patientNumber", "fullName", phone, email, gender,'
                   ' "dateOfBirth") VALUES (:n, :name, :phone, :email, \'male\', \'1990-05-04\')',
                n=f"{key[0]}-{tag}", name=name, phone=f"9{int(tag[:6], 16):09d}{len(key)}"[:12],
                email=f"{key}-{tag}@example.test")
            add('INSERT INTO patient_tenant_links ("patientId", "tenantId") VALUES (:p, :t)',
                p=ids[key])
        ids["stranger"] = scenario._one(
            c, 'INSERT INTO patients ("patientNumber", "fullName", phone) VALUES'
               " (:n, 'Stranger', '111')", n=f"s-{tag}")
        ids["gst"] = add('INSERT INTO tax_rates ("tenantId", name, "ratePercent") VALUES'
                         " (:t, 'GST 18', 18)")
        ids["off"] = add('INSERT INTO tax_rates ("tenantId", name, "ratePercent", "isActive")'
                         " VALUES (:t, 'Old', 5, false)")
        add('INSERT INTO consultation_services ("tenantId", code, name, price, "gstPercent",'
            ' "taxTreatment", "priceIncludesGst", "branchPrices") VALUES (:t, \'C1\', \'Visit\','
            " 590, 18, 'taxable', true, CAST(:bp AS jsonb))",
            bp=f'[{{"branchId": "{ids["north"]}", "price": 708}}]')
        add('INSERT INTO procedure_catalog ("tenantId", code, name, category,'
            ' "estimatedDurationMinutes", "baseCost", "gstPercent", "sacCode") VALUES (:t, \'P1\','
            " 'Peel', 'Minor', 30, 1000.5, 18, '  ')")
        for key, patient, days, start, status in (
                ("seen", "ravi", 1, "10:00", "completed"), ("fresh", "ravi", 2, "11:00", "scheduled"),
                ("dropped", "ravi", 3, "12:00", "cancelled"),
                ("sitting", "ravi", 4, "13:00", "scheduled"),
                ("hers", "meena", 1, "14:00", "scheduled")):
            ids[key] = add(
                'INSERT INTO appointments ("tenantId", "patientId", "doctorId", "departmentId",'
                ' "branchId", "appointmentDate", "startTime", "endTime", status, "visitType",'
                ' "tokenNumber", reason) VALUES (:t, :p, :d, :dep, :b, :day, :start, \'18:00\','
                " :status, 'OPD', :token, :reason)", p=ids[patient], d=ids["doctor"],
                dep=ids["dept"], b=branch, day=today - timedelta(days=days), start=start,
                status=status, token=f"T-{key}", reason="Rash" if key == "seen" else None)
        add('INSERT INTO appointment_services ("tenantId", "appointmentId", name, "unitPrice",'
            ' quantity, "sortOrder") VALUES (:t, :a, \'Dressing\', 150, 2, 0)', a=ids["fresh"])
        ids["booking"] = add(
            'INSERT INTO procedure_bookings ("tenantId", "patientId", "branchId", "doctorId",'
            ' "bookingType", "totalCost", "sourceSnapshot", "scheduledDate", "scheduledTime",'
            ' "appointmentId") VALUES (:t, :p, :b, :d, \'package\', 900, CAST(:snap AS jsonb),'
            " :day, '15:00', :a)",
            a=ids["sitting"], p=ids["ravi"], b=branch, d=ids["doctor"], day=today + timedelta(days=3),
            snap='{"name": "Glow pack", "procedureSubtotal": 900, "code": "GP",'
                 ' "consultationFee": 100}')
        ids["plan"] = scenario._one(
            c, 'INSERT INTO plans (name, "basePrice", "durationOptions", "popularFeatures",'
               ' "usersLimit", "storageLimitGb", type, "tenantId") VALUES (:n, 100,'
               ' CAST(:opts AS jsonb), ARRAY[\'Fast\'], 5, 10, \'custom\', :t)',
            n=f"Custom {tag}", t=t,
            opts='[{"durationMonths": 12, "pricePerMonth": 80},'
                 ' {"durationMonths": 1, "pricePerMonth": 100}]')
        ids["theirs"] = scenario._one(
            c, 'INSERT INTO plans (name, "basePrice", type, "tenantId") VALUES'
               " (:n, 1, 'custom', :t)", n=f"Theirs {tag}", t=other["tenant"])
    return clinic, other, ids, tag


def run(client, engine):
    clinic, other, ids, tag = seed(engine)
    t, branch = clinic["tenant"], clinic["branch"]
    names = {value: f"<{key}>" for key, value in ids.items()}
    names |= {branch: "<main>", t: "<tenant>", tag: "<tag>", clinic["slug"]: "<slug>"}
    with engine.connect() as c:
        names[c.execute(text("SELECT name FROM tenants WHERE id = :t"), {"t": t}).scalar()] = "<clinic>"
        names[c.execute(text("SELECT p.name FROM plans p JOIN subscriptions s ON s.\"planId\" = p.id"
                             ' WHERE s."tenantId" = :t'), {"t": t}).scalar()] = "<plan>"
    with engine.connect() as c:
        for key, value in c.execute(text(
                'SELECT \'<\' || "fullName" || \' phone>\', phone FROM patients WHERE id IN (:a, :b)'),
                {"a": ids["ravi"], "b": ids["meena"]}):
            names[value] = key
        names[c.execute(text("SELECT email FROM users WHERE id = :u"),
                        {"u": clinic["users"]["director"]}).scalar()] = "<director>"
    with engine.connect() as c:
        names[c.execute(text("SELECT name FROM tenants WHERE id = :t"),
                        {"t": other["tenant"]}).scalar()] = "<other clinic>"
        names[c.execute(text("SELECT p.name FROM plans p JOIN subscriptions s ON s.\"planId\" = p.id"
                             ' WHERE s."tenantId" = :t'), {"t": other["tenant"]}).scalar()] = "<other plan>"
    call = Billing(client, "/api/v1/billing", clinic, names=names)
    today = date.today()
    nothing = str(uuid.uuid4())
    day = today.isoformat()

    def invoice(step, **over):
        body = {"patientId": ids["ravi"], "invoiceDate": day,
                "items": [{"description": "Fee", "qty": 1, "rate": 500}], **over}
        data = call(step, "POST", "/invoices", json=body).get("data")
        return data and data["id"]

    # Raising
    call("empty list", "GET", "/invoices")
    call("empty dashboard", "GET", "/invoices/dashboard")
    for label, body in {
        "empty": {}, "types": {"patientId": 1, "invoiceDate": "x", "items": "a", "discount": -1,
                               "tax": "b", "finalize": "y", "dueDate": 2, "notes": 3},
        "no items": {"patientId": ids["ravi"], "invoiceDate": day, "items": []},
        "bad items": {"patientId": ids["ravi"], "invoiceDate": day, "zz": 1,
                      "items": [{"qty": 0.5, "rate": "a", "amount": 0, "taxRateId": "q",
                                 "code": 4}, 3]},
    }.items():
        call(f"create {label}", "POST", "/invoices", json=body)
    invoice("create stranger", patientId=ids["stranger"])
    invoice("create blank items", items=[{"description": "  ", "qty": 1, "rate": 5}])
    invoice("create both links", appointmentId=ids["seen"], procedureBookingId=ids["booking"])
    invoice("create missing appointment", appointmentId=nothing)
    invoice("create other patient appointment", appointmentId=ids["hers"])
    invoice("create cancelled appointment", appointmentId=ids["dropped"])
    invoice("create booked appointment", appointmentId=ids["sitting"])
    invoice("create missing booking", procedureBookingId=nothing)
    invoice("create missing tax", items=[{"description": "a", "qty": 1, "rate": 5,
                                          "taxRateId": nothing}])
    invoice("create inactive tax", items=[{"description": "a", "qty": 1, "rate": 5,
                                           "taxRateId": ids["off"]}])
    one = invoice("create linked", appointmentId=ids["seen"], discount=50, notes=" hello ",
                  items=[{"description": "Lab Order (LO-1) - Blood", "qty": "2", "rate": "400.5"},
                         {"description": "Peel", "qty": 1, "rate": 1000,
                          "taxRateId": ids["gst"]}])
    invoice("create linked twice", appointmentId=ids["seen"])
    two = invoice("create booking", procedureBookingId=ids["booking"], tax=45.5,
                  invoiceDate=(today - timedelta(days=40)).isoformat(),
                  dueDate=(today - timedelta(days=10)).isoformat(), paymentMethod=" UPI ")
    invoice("create booking twice", procedureBookingId=ids["booking"])
    three = invoice("create plain", patientId=ids["meena"])
    four = invoice("create to waive")
    five = invoice("create to cancel")

    # Payments
    for label, body in {
        "empty": {}, "types": {"amount": "x", "method": 5, "notes": 7, "q": 1},
        "bad method": {"amount": 0.001, "method": "Cheque"},
    }.items():
        call(f"manual {label}", "POST", f"/invoices/{one}/payments/manual", json=body)
    call("manual bad id", "POST", "/invoices/abc/payments/manual",
         json={"amount": 1, "method": "Cash"})
    call("manual bad id and body", "POST", "/invoices/abc/payments/manual", json={"zz": 1})
    call("manual missing", "POST", f"/invoices/{nothing}/payments/manual",
         json={"amount": 1, "method": "Cash"})
    call("manual too much", "POST", f"/invoices/{one}/payments/manual",
         json={"amount": 100000, "method": "Cash"})
    for label, body in {
        "empty": {}, "none": {"payments": []},
        "bad": {"payments": [{"method": "x", "amount": -1, "reference": 1, "y": 2}]},
        "many": {"payments": [{"method": "Cash", "amount": 1}] * 11},
    }.items():
        call(f"split {label}", "POST", f"/invoices/{one}/payments/split", json=body)
    call("manual part", "POST", f"/invoices/{one}/payments/manual",
         json={"amount": "100", "method": "Cash", "notes": " n "})
    call("split part", "POST", f"/invoices/{one}/payments/split",
         json={"payments": [{"method": "Cash", "amount": 10},
                            {"method": "UPI", "amount": 20.5, "reference": " U1 "}]})
    call("discount after part", "POST", f"/invoices/{one}/discount",
         json={"amount": 25, "reason": "kind"})
    for label, body in {"empty": {}, "bad": {"amount": "0", "reason": 2}}.items():
        call(f"discount {label}", "POST", f"/invoices/{three}/discount", json=body)
    call("discount too much", "POST", f"/invoices/{three}/discount",
         json={"amount": 501, "reason": "r"})
    call("discount blank", "POST", f"/invoices/{three}/discount",
         json={"amount": 1, "reason": "  "})

    # Online payments: orders only while no keys are configured.
    call("order no keys", "POST", f"/invoices/{three}/payments/create-order")
    call("order missing", "POST", f"/invoices/{nothing}/payments/create-order")
    call("plan order no keys", "POST", "/subscription/plan-change/create-order",
         json={"planId": ids["plan"], "durationMonths": 1})
    call("setup order no keys", "POST", "/subscription/payment-methods/setup-order")
    with engine.begin() as c:
        c.execute(text('UPDATE payment_gateway_settings SET "razorpayPublishableKey" = \'rzp_t\','
                       ' "razorpaySecretKey" = \'test-secret\' WHERE "tenantId" = :t'), {"t": t})
    call("verify no order", "POST", f"/invoices/{three}/payments/verify",
         json=signed("order_1", f"pay_{tag}"))
    with engine.begin() as c:
        c.execute(text('UPDATE patient_invoices SET "paymentProviderOrderId" = \'order_1\','
                       ' "paymentOrderAmountPaise" = 50000 WHERE id = :i'), {"i": three})
    call("verify empty", "POST", f"/invoices/{three}/payments/verify", json={})
    call("verify mismatch", "POST", f"/invoices/{three}/payments/verify",
         json=signed("order_2", f"pay_{tag}"))
    call("verify forged", "POST", f"/invoices/{three}/payments/verify",
         json={**signed("order_1", f"pay_{tag}"), "razorpaySignature": "no"})
    call("verify", "POST", f"/invoices/{three}/payments/verify",
         json={**signed("order_1", f"pay_{tag}"), "paymentMethod": "UPI"})
    call("verify again", "POST", f"/invoices/{three}/payments/verify",
         json=signed("order_1", f"pay_{tag}"))
    call("order paid", "POST", f"/invoices/{three}/payments/create-order")

    # Waive, send, refund, cancel
    call("waive empty", "POST", f"/invoices/{four}/waive", json={})
    call("waive", "POST", f"/invoices/{four}/waive", json={"reason": " staff "})
    call("waive paid", "POST", f"/invoices/{four}/waive", json={"reason": "again"})
    call("discount paid", "POST", f"/invoices/{four}/discount",
         json={"amount": 1, "reason": "r"})
    call("send", "POST", f"/invoices/{two}/send")
    call("send missing", "POST", f"/invoices/{nothing}/send")
    call("refund unpaid", "POST", f"/invoices/{two}/refunds", json={})
    call("refund bad", "POST", f"/invoices/{three}/refunds", json={"amount": 0, "reason": 3})
    call("refund too much", "POST", f"/invoices/{three}/refunds", json={"amount": 5000})
    call("process none", "PATCH", f"/invoices/{three}/refunds/process", json={})
    call("refund part", "POST", f"/invoices/{three}/refunds", json={"amount": 100})
    call("process part", "PATCH", f"/invoices/{three}/refunds/process", json={})
    call("reject empty", "PATCH", f"/invoices/{three}/refunds/reject", json={})
    call("reject", "PATCH", f"/invoices/{three}/refunds/reject", json={"notes": " no "})
    call("refund full", "POST", f"/invoices/{three}/refunds", json={"reason": " back "})
    call("refund twice", "POST", f"/invoices/{three}/refunds", json={})
    call("process", "PATCH", f"/invoices/{three}/refunds/process", json={"notes": "ok"})
    call("cancel refunded", "PATCH", f"/invoices/{three}/cancel")
    call("cancel part paid", "PATCH", f"/invoices/{one}/cancel")
    call("cancel", "PATCH", f"/invoices/{five}/cancel")
    call("cancel again", "PATCH", f"/invoices/{five}/cancel")
    call("pay cancelled", "POST", f"/invoices/{five}/payments/manual",
         json={"amount": 1, "method": "Cash"})

    # Reads
    call("get", "GET", f"/invoices/{one}")
    call("get foreign", "GET", f"/invoices/{one}", who=scenario.headers(other, "director"))
    call("get bad id", "GET", "/invoices/abc")
    call("pdf missing", "GET", f"/invoices/{nothing}/pdf")
    call("pdf bad id", "GET", "/invoices/abc/pdf")
    call("list", "GET", "/invoices")
    call("list page", "GET", "/invoices?limit=2&page=2&sortBy=total:ASC&sortBy=createdAt:ASC")
    for label in ("Pending", "Overdue", "Paid", "Partial", "Cancelled", "Refunded",
                  "Refund%20Pending", "Nope"):
        call(f"list {label}", "GET", f"/invoices?filter.displayStatus={label}")
    call("list filtered", "GET", f"/invoices?filter.patientId={ids['ravi']}&search=INV"
                                 "&filter.status=$in:pending,paid")
    call("list at north", "GET", "/invoices",
         who={**scenario.headers(clinic, "director"), "x-active-branch-id": ids["north"]})
    call("list foreign", "GET", "/invoices", who=scenario.headers(other, "director"))
    call("export", "GET", "/invoices/export?sortBy=invoiceNumber:ASC&limit=1")
    call("export listed", "POST", "/invoices/export",
         json={"invoiceIds": [two, one, two, nothing]})
    call("export foreign", "POST", "/invoices/export", json={"invoiceIds": [one]},
         who=scenario.headers(other, "director"))
    call("export bad", "POST", "/invoices/export", json={"invoiceIds": ["x"]})
    call("export empty", "POST", "/invoices/export", json={})
    call("dashboard", "GET", "/invoices/dashboard")
    call("service items", "GET", "/invoices/service-items")
    call("service items north", "GET", "/invoices/service-items",
         who={**scenario.headers(clinic, "director"), "x-active-branch-id": ids["north"]})
    call("visits", "GET", f"/invoices/billable-visits?patientId={ids['ravi']}")
    call("visits missing", "GET", "/invoices/billable-visits")
    call("visits bad", "GET", "/invoices/billable-visits?patientId=1&x=2")
    for path in ("/invoices", "/invoices/dashboard", f"/invoices/{one}", "/subscription"):
        call(f"nobody {path.split('/')[1]} {len(path)}", "GET", path, who="nobody")
    call("nobody pays", "POST", f"/invoices/{two}/payments/manual", who="nobody", json={})

    def binary(step, path):
        """The layout is not pdfkit's: only the status and the headers are compared."""
        response = client.get("/api/v1/billing" + path,
                              headers=scenario.headers(clinic, "director"))
        assert response.content.startswith(b"%PDF"), (step, response.status_code)
        call.log.append((step, response.status_code, call._clean([
            response.headers["content-type"], response.headers["content-disposition"]])))

    binary("pdf", f"/invoices/{one}/pdf")
    binary("pdf attached", f"/invoices/{two}/pdf?disposition=attachment")
    # Every state of a bill, and one long enough to run over a page (compared with pdf_compare).
    for label, bill in (("refunded", three), ("waived", four), ("cancelled", five)):
        binary(f"pdf {label}", f"/invoices/{bill}/pdf")
    long_note = "Patient asked for the receipt to be sent to the office address as well. " * 6
    many = invoice("create long", notes=long_note, discount=75, items=[
        {"description": f"Service line {n} with a rather long description that wraps over lines "
                        f"to exercise the table layout {n}", "qty": n % 4 + 1, "rate": 100 + n,
         "taxRateId": ids["gst"] if n % 3 == 0 else None} for n in range(45)])
    if many:
        call("pay long", "POST", f"/invoices/{many}/payments/split", json={"payments": [
            {"method": "Cash", "amount": 100}, {"method": "UPI", "amount": 50, "reference": "UTR1"}]})
        binary("pdf long", f"/invoices/{many}/pdf")

    # The subscription page
    call("subscription", "GET", "/subscription")
    call("subscription foreign", "GET", "/subscription", who=scenario.headers(other, "director"))
    call("add-on missing", "PATCH", "/subscription/add-ons/none", json={"enabled": True})
    call("add-on bad", "PATCH", "/subscription/add-ons/none", json={"enabled": 1})
    with engine.connect() as c:
        slug = c.execute(text('SELECT slug FROM subscription_add_on_catalog WHERE "isActive"'
                              ' AND "deletedAt" IS NULL ORDER BY "sortOrder" LIMIT 1')).scalar()
    if slug:
        call("add-on on", "PATCH", f"/subscription/add-ons/{slug}", json={"enabled": True})
        call("add-on off", "PATCH", f"/subscription/add-ons/{slug}", json={"enabled": False})
    call("profile bad", "PATCH", "/subscription/billing-profile",
         json={"billingEmail": "x", "companyName": "", "taxId": 1})
    call("profile", "PATCH", "/subscription/billing-profile",
         json={"billingEmail": "Bill@Example.test", "companyName": " Co ", "taxId": " ",
               "billingAddress": " Road "})
    call("plan order bad", "POST", "/subscription/plan-change/create-order",
         json={"planId": "x", "durationMonths": 0})
    call("plan verify bad", "POST", "/subscription/plan-change/verify", json={})
    call("plan verify forged", "POST", "/subscription/plan-change/verify",
         json={"planId": ids["plan"], "durationMonths": 1, "razorpayOrderId": "o",
               "razorpayPaymentId": "p", "razorpaySignature": "s"})
    call("plan verify foreign plan", "POST", "/subscription/plan-change/verify",
         json={"planId": ids["theirs"], "durationMonths": 1, **signed("o1", f"s1_{tag}")})
    call("plan verify bad cycle", "POST", "/subscription/plan-change/verify",
         json={"planId": ids["plan"], "durationMonths": 5, **signed("o1", f"s1_{tag}")})
    changed = call("plan verify", "POST", "/subscription/plan-change/verify",
                   json={"planId": ids["plan"], "durationMonths": "12",
                         **signed("o1", f"s2_{tag}")})
    call("plan verify again", "POST", "/subscription/plan-change/verify",
         json={"planId": ids["plan"], "durationMonths": 12, **signed("o1", f"s2_{tag}")})
    call("cancel subscription", "PATCH", "/subscription/cancel")

    pm = "/subscription/payment-methods"
    call("method bad", "POST", f"{pm}/verify", json={"last4": "1", "expMonth": 13, "type": 1})
    call("method forged", "POST", f"{pm}/verify",
         json={**signed("m", "a"), "razorpaySignature": "no"})
    call("method first", "POST", f"{pm}/verify",
         json={**signed("m1", f"a_{tag}"), "brand": "Visa", "last4": "4242", "expMonth": "12",
               "expYear": 2030, "holderName": " A "})
    call("method second", "POST", f"{pm}/verify", json=signed("m2", f"b_{tag}"))
    call("method repeat", "POST", f"{pm}/verify", json=signed("m2", f"b_{tag}"))
    with engine.connect() as c:
        methods = [str(v) for v in c.execute(text(
            'SELECT id FROM tenant_subscription_payment_methods WHERE "tenantId" = :t AND'
            ' "deletedAt" IS NULL ORDER BY "createdAt"'), {"t": t}).scalars()]
    first, second = methods
    call("remove default", "DELETE", f"{pm}/{first}")
    call("default missing", "PATCH", f"{pm}/{nothing}/default")
    call("default", "PATCH", f"{pm}/{second}/default")
    call("replace bad id and body", "POST", f"{pm}/abc/replace", json={"zz": 1})
    call("replace missing", "POST", f"{pm}/{nothing}/replace", json=signed("m3", f"c_{tag}"))
    call("replace used", "POST", f"{pm}/{first}/replace", json=signed("m2", f"b_{tag}"))
    call("replace", "POST", f"{pm}/{first}/replace", json=signed("m3", f"c_{tag}"))
    call("remove", "DELETE", f"{pm}/{first}")
    with engine.connect() as c:
        third = c.execute(text(
            'SELECT id FROM tenant_subscription_payment_methods WHERE "tenantId" = :t AND'
            ' "deletedAt" IS NULL AND "providerPaymentId" = :p'),
            {"t": t, "p": f"c_{tag}"}).scalar()
    call("remove replaced", "DELETE", f"{pm}/{third}")
    call("subscription pdf missing", "GET", f"/subscription/invoices/{nothing}/pdf")
    assert changed

    with engine.connect() as c:
        paid = c.execute(text('SELECT id FROM subscription_invoices WHERE "tenantId" = :t'),
                         {"t": t}).scalar()
    binary("subscription pdf", f"/subscription/invoices/{paid}/pdf")

    with engine.connect() as c:
        for name, sql in (
                ("journal", 'SELECT action::text, "entityType", "oldData", "newData" FROM'
                            ' activity_logs WHERE "tenantId" = :t ORDER BY "createdAt", id'),
                ("patient notices", 'SELECT title, message, type, "entityType", "actionUrl" FROM'
                                    ' patient_notifications WHERE "tenantId" = :t AND'
                                    ' "deletedAt" IS NULL ORDER BY title, message'),
                ("payments", "SELECT method, source, amount::float, notes FROM patient_payments"
                             ' WHERE "tenantId" = :t ORDER BY amount, method')):
            rows = [list(r) for r in c.execute(text(sql), {"t": t}).all()]
            call.log.append((name, 0, call._clean(rows)))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_billing(results):
    good = ("create linked", "create booking", "manual part", "split part", "verify", "waive",
            "send", "reject", "process", "cancel", "list", "dashboard", "export", "visits",
            "service items", "subscription", "plan verify", "method first", "replace", "remove replaced")
    bad = {step: results[step] for step in good if results[step][0] not in (200, 201)}
    assert not bad, bad
    assert results["get foreign"][0] == 404
    assert results["nobody invoices 9"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
