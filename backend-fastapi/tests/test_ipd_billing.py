"""IPD billing, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.harness import differences
from tests.ipd_l_seed import Ipd, ago
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def seed(s: Ipd) -> None:
    s.admit("stay", "Stay One", admittedOn=ago(days=3))
    s.admit("gone", "Gone Two", status="Discharged", admittedOn=ago(days=6),
            dischargedOn=ago(days=2))
    s.admit("firm", "Firm Three", admittedOn=ago(days=2))
    s.admit("far", "Far Four", branch="annex")
    for key, days, rate in (("stay", 3, 1500.5), ("gone", 6, 1000), ("firm", 2, 2000)):
        s.add("ipd_bed_stays", tenantId=s.tenant, branchId=s.ids["branch"], admissionId=s.ids[key],
              bedId=s.ids[f"{key}_bed"], ratePerDay=rate,
                startReason="Admission", allocatedAt=ago(days=days), allocatedByUserId=s.director,
                releasedAt=ago(days=2) if key == "gone" else None)
    s.chart("ipd_doctor_visits", "stay", doctorId=s.ids["doctor"], visitType="Round",
            startedAt=ago(days=1))
    s.chart("ipd_doctor_visits", "stay", doctorId=s.director, visitType="Round",
            startedAt=ago(days=2))
    package = s.add("ipd_packages", tenantId=s.tenant, code="PK1", name="Fever package",
                    price=4000, gstPercent=5, includedDays=2, createdByUserId=s.director,
                    includedChargeTypes=["Bed", "Lab"])
    s.ids["package"] = package
    company = s.add("ipd_corporates", tenantId=s.tenant, code="ACME", name="Acme Ltd",
                    creditDays=15, createdByUserId=s.director)
    s.ids["company"] = company
    s.chart("ipd_admission_corporates", "firm", corporateId=company, corporateName="Acme Ltd",
            billingAddress="1 Road", creditDays=15, employeeId="E1", relation="Self",
            coverLimit=2500, linkedByUserId=s.director, linkedAt=ago(days=1))


def run(client, engine):
    s = Ipd(client, engine)
    other = Ipd(client, engine)
    seed(s)
    stay, gone, firm = (f"/admissions/{s.ids[k]}" for k in ("stay", "gone", "firm"))
    nothing = str(uuid.uuid4())

    s("bad id", "GET", "/admissions/abc/billing")
    for label, method, path in (
            ("charge", "POST", "/admissions/abc/charges"), ("reverse", "POST", "/charges/abc/reverse"),
            ("deposit", "POST", "/admissions/abc/deposits"),
            ("refund", "POST", "/admissions/abc/deposits/refund"),
            ("issue", "POST", "/admissions/abc/bills"),
            ("discounted", "POST", "/admissions/abc/bills/discounted"),
            ("cancel", "POST", "/bills/abc/cancel"), ("pay", "POST", "/bills/abc/payments")):
        s(f"bad id and body {label}", method, path, json={"zz": 1})
    s("bad tariff id", "DELETE", "/billing/tariffs/abc")
    s("unknown admission", "GET", f"/admissions/{nothing}/billing")
    s("foreign clinic", "GET", f"{stay}/billing", who=other.headers())
    s("tariffs empty", "GET", "/billing/tariffs")
    s("running no tariffs", "GET", f"{stay}/billing")
    for label, body in {
        "empty": {}, "types": {"chargeType": "Bed", "doctorId": "x", "ratePerDay": "a",
                               "gstPercent": 101},
        "negative": {"chargeType": "Nursing", "ratePerDay": -1},
    }.items():
        s(f"tariff invalid {label}", "PUT", "/billing/tariffs", json=body)
    s("tariff nursing doctor", "PUT", "/billing/tariffs",
      json={"chargeType": "Nursing", "doctorId": s.ids["doctor"], "ratePerDay": 1})
    s("tariff visit", "PUT", "/billing/tariffs",
      json={"chargeType": "DoctorVisit", "ratePerDay": "500", "gstPercent": 18})
    s("tariff visit doctor", "PUT", "/billing/tariffs",
      json={"chargeType": "DoctorVisit", "doctorId": s.ids["doctor"], "ratePerDay": 800})
    nursing = s.data("tariff nursing", "PUT", "/billing/tariffs",
                     json={"chargeType": "Nursing", "ratePerDay": 300.25})
    s("tariff nursing again", "PUT", "/billing/tariffs",
      json={"chargeType": "Nursing", "ratePerDay": 350})
    s("running", "GET", f"{stay}/billing")
    s("tariff change reposts", "PUT", "/billing/tariffs",
      json={"chargeType": "Nursing", "ratePerDay": 400})
    s("running changed", "GET", f"{stay}/billing")
    s("tariff remove", "DELETE", f"/billing/tariffs/{nursing['id']}")
    s("tariff remove again", "DELETE", f"/billing/tariffs/{nursing['id']}")
    s("running no nursing", "GET", f"{stay}/billing")

    for label, body in {
        "empty": {}, "types": {"chargeType": "Bed", "description": 1, "qty": "a", "rate": 0,
                               "gstPercent": 101, "serviceDate": "1/1/2026", "note": 5, "x": 1},
        "range": {"chargeType": "Other", "description": "ab", "qty": 10001, "rate": 1.234,
                  "note": "n" * 301},
        "nulls": {"chargeType": None, "description": None, "qty": None, "rate": None},
    }.items():
        s(f"charge invalid {label}", "POST", f"{stay}/charges", json=body)
    line = {"chargeType": "Lab", "description": "  CBC test ", "qty": "2", "rate": 250.5,
            "gstPercent": 12, "note": "  urgent "}
    s("charge future", "POST", f"{stay}/charges", json={**line, "serviceDate": "2999-01-01"})
    s("charge before", "POST", f"{stay}/charges", json={**line, "serviceDate": "2000-01-01"})
    lab = s.data("charge", "POST", f"{stay}/charges", json=line)
    drug = s.data("charge plain", "POST", f"{stay}/charges",
                  json={"chargeType": "Pharmacy", "description": "Drugs", "qty": 1.5,
                        "rate": 100})
    for label, body in {"empty": {}, "short": {"reason": "no"}}.items():
        s(f"reverse invalid {label}", "POST", f"/charges/{drug['id']}/reverse", json=body)
    s("reverse unknown", "POST", f"/charges/{nothing}/reverse", json={"reason": "typing error"})
    s("reverse foreign", "POST", f"/charges/{drug['id']}/reverse",
      json={"reason": "typing error"}, who=other.headers())
    undo = s.data("reverse", "POST", f"/charges/{drug['id']}/reverse",
                  json={"reason": "  typing error  "})
    s("reverse twice", "POST", f"/charges/{drug['id']}/reverse", json={"reason": "typing error"})
    s("reverse reversal", "POST", f"/charges/{undo['id']}/reverse",
      json={"reason": "typing error"})
    running = s.data("running with manual", "GET", f"{stay}/billing")
    auto = next(c for c in running["charges"] if not c["isManual"] and not c["isReversal"])
    s("reverse automatic", "POST", f"/charges/{auto['id']}/reverse",
      json={"reason": "typing error"})

    for label, body in {"empty": {}, "types": {"amount": "x", "method": "Deposit",
                                                "reference": "r" * 81, "note": 1}}.items():
        s(f"deposit invalid {label}", "POST", f"{stay}/deposits", json=body)
    s("refund invalid", "POST", f"{stay}/deposits/refund", json={"amount": 1, "method": "Cash"})
    s("refund nothing", "POST", f"{stay}/deposits/refund",
      json={"amount": 10, "method": "Cash", "note": "return it"})
    s("deposit", "POST", f"{stay}/deposits",
      json={"amount": "1000", "method": "UPI", "reference": "  u1 ", "note": "  "})
    s("refund", "POST", f"{stay}/deposits/refund",
      json={"amount": 100.5, "method": "Cash", "note": "  part back "})
    s("refund too much", "POST", f"{stay}/deposits/refund",
      json={"amount": 5000, "method": "Cash", "note": "return it"})

    for label, body in {"empty": {}, "type": {"billType": "Draft"}}.items():
        s(f"issue invalid {label}", "POST", f"{stay}/bills", json=body)
    s("discount invalid", "POST", f"{stay}/bills/discounted", json={})
    s("final while active", "POST", f"{stay}/bills", json={"billType": "Final"})
    s("discount too big", "POST", f"{stay}/bills/discounted",
      json={"billType": "Interim", "discountAmount": 1000000, "discountReason": "charity case"})
    bill = s.data("discounted", "POST", f"{stay}/bills/discounted",
                  json={"billType": "Interim", "discountAmount": "100",
                        "discountReason": "  charity case "})
    s("nothing new", "POST", f"{stay}/bills", json={"billType": "Interim"})
    s("reverse billed", "POST", f"/charges/{lab['id']}/reverse", json={"reason": "typing error"})
    s("bill", "GET", f"/bills/{bill['id']}")
    s("bill unknown", "GET", f"/bills/{nothing}")
    s("bill foreign", "GET", f"/bills/{bill['id']}", who=other.headers())
    for label, body in {"empty": {}, "bad": {"amount": 0, "method": "Gold", "payer": "Friend"}}.items():
        s(f"pay invalid {label}", "POST", f"/bills/{bill['id']}/payments", json=body)
    s("pay company", "POST", f"/bills/{bill['id']}/payments",
      json={"amount": 1, "method": "Cash", "payer": "Corporate"})
    s("pay too much", "POST", f"/bills/{bill['id']}/payments",
      json={"amount": 9999999, "method": "Cash"})
    s("pay deposit too much", "POST", f"/bills/{bill['id']}/payments",
      json={"amount": 901, "method": "Deposit"})
    s("pay deposit", "POST", f"/bills/{bill['id']}/payments",
      json={"amount": 500, "method": "Deposit"})
    s("cancel paid", "POST", f"/bills/{bill['id']}/cancel", json={"reason": "wrong bill"})
    s("after payment", "GET", f"{stay}/billing")

    s("package applied", "GET", f"{gone}/billing")
    s.chart("ipd_admission_packages", "gone", packageId=s.ids["package"], code="PK1",
            name="Fever package", price=4000, gstPercent=5, includedDays=2,
            includedChargeTypes=["Bed", "Lab"], appliedByUserId=s.director, appliedAt=ago(days=1))
    s("package lines", "GET", f"{gone}/billing")
    final = s.data("final", "POST", f"{gone}/bills", json={"billType": "Final"})
    s("final again", "POST", f"{gone}/bills", json={"billType": "Final"})
    s("charge after final", "POST", f"{gone}/charges",
      json={"chargeType": "Other", "description": "late", "qty": 1, "rate": 1})
    for label, body in {"empty": {}, "short": {"reason": "x"}}.items():
        s(f"cancel invalid {label}", "POST", f"/bills/{final['id']}/cancel", json=body)
    s("cancel", "POST", f"/bills/{final['id']}/cancel", json={"reason": "  wrong bill "})
    s("cancel again", "POST", f"/bills/{final['id']}/cancel", json={"reason": "wrong bill"})
    s("pay cancelled", "POST", f"/bills/{final['id']}/payments",
      json={"amount": 1, "method": "Cash"})

    company = s.data("company bill", "POST", f"{firm}/bills", json={"billType": "Interim"})
    pay = f"/bills/{company['id']}/payments"
    s("company pays deposit", "POST", pay,
      json={"amount": 1, "method": "Deposit", "payer": "Corporate"})
    s("company pays", "POST", pay, json={"amount": 2500, "method": "Cheque",
                                         "payer": "Corporate", "reference": "c1", "note": "n"})
    s("company again", "POST", pay, json={"amount": 1, "method": "Cash", "payer": "Corporate"})
    s("patient pays all", "POST", pay, json={"amount": company["patientDue"], "method": "Card"})
    s("fully paid", "POST", pay, json={"amount": 1, "method": "Card"})
    s("company summary", "GET", f"{firm}/billing")
    s("cover spent", "POST", f"{firm}/charges",
      json={"chargeType": "Other", "description": "extra", "qty": 1, "rate": 10})
    s("second company bill", "POST", f"{firm}/bills", json={"billType": "Interim"})

    s("no token", "GET", f"{stay}/billing", who={"x-tenant-subdomain": s.clinic["slug"]})
    for label, method, path in (("summary", "GET", f"{stay}/billing"),
                                ("charge", "POST", f"{stay}/charges"),
                                ("deposit", "POST", f"{stay}/deposits"),
                                ("bill", "POST", f"{stay}/bills"),
                                ("discount", "POST", f"{stay}/bills/discounted"),
                                ("tariff", "PUT", "/billing/tariffs")):
        s(f"no permission {label}", method, path, who=s.headers("nobody"), json={})

    s.table("charges", 'SELECT "chargeType", "sourceType", description, qty::text, rate::text,'
                       ' "gstPercent"::text, amount::text, "taxAmount"::text, "serviceDate",'
                       ' status, note, "billId" IS NULL, "postedByUserId" FROM ipd_charges'
                       ' WHERE "tenantId" = :t ORDER BY description, amount, "serviceDate", note')
    s.table("bills", 'SELECT "billNumber", "billType", "periodFrom", "periodTo", subtotal::text,'
                     ' "taxTotal"::text, "discountAmount"::text, "discountReason",'
                     ' "netAmount"::text, status, "cancelReason", "payerType", "corporateShare"'
                     '::text, "patientShare"::text, "corporateDueDate", "cancelledAt" FROM'
                     ' ipd_bills WHERE "tenantId" = :t ORDER BY "billNumber"')
    s.journal()
    return s.log


def _sorted(log):
    """Lines posted in one instant have no order of their own."""
    def order(value):
        if isinstance(value, dict):
            return {k: (sorted((order(i) for i in v), key=_key) if k in ("charges", "lines", "byType")
                        and isinstance(v, list) else order(v)) for k, v in value.items()}
        return [order(v) for v in value] if isinstance(value, list) else value

    def _key(item):
        return str({k: v for k, v in item.items() if k not in ("id", "postedAt")}) \
            if isinstance(item, dict) else str(item)

    return [(step, status, order(body)) for step, status, body in log]


@pytest.fixture(scope="module")
def results(app):
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in _sorted(log)}


def test_reads_and_writes_succeed(results):
    for step in ("running", "tariff nursing", "charge", "reverse", "deposit", "refund",
                 "discounted", "bill", "pay deposit", "package lines", "final", "cancel",
                 "company bill", "company pays"):
        assert results[step][0] in (200, 201), (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = _sorted(run(client, app.state.engine))
    assert not differences(theirs, results), differences(theirs, results)
