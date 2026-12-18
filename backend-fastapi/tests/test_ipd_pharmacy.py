"""In-patient pharmacy (queue, issue, void, ward issues) compared with NestJS."""

import os
from datetime import datetime

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.harness import differences
from tests.ipd_l_seed import Ipd
from tests.test_tax_rates import app, pytestmark  # noqa: F401

NONE = "00000000-0000-4000-8000-000000000000"
BASE = datetime(2026, 1, 10, 9, 0, 0)


def at(minute: int) -> datetime:
    return BASE.replace(minute=minute)


def run(client, engine):
    s = Ipd(client, engine)
    t = s.tenant
    s.admit("adm", "Issue Patient")
    s.admit("other", "Second Patient")
    s.admit("gone", "Gone Patient", status="Discharged")
    s.admit("far", "Annex Patient", branch="annex")

    for key, branch, name, active in (("pharmacy", "branch", "Main Counter", True),
                                      ("annex_pharmacy", "annex", "Annex Counter", True),
                                      ("closed", "branch", "Closed Counter", False)):
        s.name(key, s.add("pharmacy_locations", tenantId=t, name=name, code=key.upper(),
                          branchId=s.ids[branch], isActive=active, stockMode="independent"))

    def medicine(key, name, batches, **columns):
        found = s.medicine(name, **columns)
        s.name(key, found)
        for number, expiry, stock, held, price, status in batches:
            batch = s.name(f"{key}_{number}", s.add(
                "pharmacy_medicine_batches", tenantId=t, medicineId=found, batchNo=number,
                expiryDate=expiry, stockQty=stock, sellingPrice=price, status=status,
                receivedAt=at(1)))
            if held is not None:
                s.add("pharmacy_stock_balances", tenantId=t, medicineId=found, batchId=batch,
                      locationType="pharmacy", pharmacyId=s.ids["pharmacy"], stockQty=held)
        return found

    medicine("para", "Paracetamol", [
        ("B2", "2029-06-30", 30, 30, 2.5, "Active"), ("B1", "2028-06-30", 5, 5, 2, "Active"),
        ("BX", "2020-01-31", 9, 9, 1, "Active"), ("BQ", "2029-01-31", 4, 4, 1, "Quarantined")],
        gstPercent=12, minStockLevel=40, stockQty=48)
    medicine("morphine", "Morphine", [("M1", "2029-01-01", 10, 10, 20, "Active")],
             isNarcotic=True)
    medicine("alpra", "Alprazolam", [], schedule="h1")
    medicine("bare", "Barren", [])
    medicine("free", "Freebie", [("F1", "2029-01-01", 10, 10, 0, "Active")])

    def order(key, admission, med, minute, status="Active", kind="Medication", **extra):
        branch = "annex" if admission == "far" else "branch"
        found = s.name(key, s.add(
            "ipd_orders", tenantId=t, branchId=s.ids[branch], admissionId=s.ids[admission],
            patientId=s.ids[f"{admission}_patient"], orderType=kind, status=status,
            orderedByUserId=s.ids["doctor"], orderedAt=at(minute), startAt=at(minute),
            instruction=None if med else "CBC"))
        if med:
            name = {"para": "Paracetamol", "morphine": "Morphine", "alpra": "Alprazolam",
                    "bare": "Barren", "free": "Freebie"}[med]
            s.add("ipd_order_medications", tenantId=t, orderId=found, medicineId=s.ids[med],
                  medicineName=name, doseAmount=500.5 if med == "para" else 10, doseUnit="mg",
                  route="Oral", **{"frequency": "BD", **extra})

    order("o_para", "adm", "para", 10, durationDays=5, isPrn=True, prnIndication="Fever", frequency="PRN")
    order("o_morph", "adm", "morphine", 9, isHighAlert=True)
    order("o_alpra", "other", "alpra", 8)
    order("o_bare", "other", "bare", 7)
    order("o_free", "other", "free", 6)
    order("o_stopped", "adm", "para", 5, status="Stopped")
    order("o_gone", "gone", "para", 4)
    order("o_far", "far", "para", 3)
    order("o_lab", "adm", None, 2, kind="Lab")
    s.add("ipd_medication_administrations", tenantId=t, branchId=s.ids["branch"],
          admissionId=s.ids["adm"], patientId=s.ids["adm_patient"], medicationName="Paracetamol",
          route="Oral", scheduledAt=at(20), status="Administered", orderId=s.ids["o_para"],
          createdByUserId=s.director)

    def stock(step):
        s.table(f"{step} batches",
                'SELECT m.name, b."batchNo", b."stockQty" FROM pharmacy_medicine_batches b'
                ' JOIN pharmacy_medicines m ON m.id = b."medicineId" WHERE b."tenantId" = :t'
                ' ORDER BY 1, 2')
        s.table(f"{step} balances",
                'SELECT b."batchNo", s."stockQty" FROM pharmacy_stock_balances s'
                ' JOIN pharmacy_medicine_batches b ON b.id = s."batchId" WHERE s."tenantId" = :t'
                ' ORDER BY b."batchNo", s."medicineId" = s."batchId", s."stockQty"')
        s.table(f"{step} ledger",
                'SELECT "batchNo", type::text, quantity, "previousStock", "newStock",'
                ' "unitPrice"::float, amount::float, "referenceType"::text, "referenceCode",'
                ' reason, notes, "createdBy", "pharmacyId", "warehouseId"'
                ' FROM pharmacy_stock_transactions WHERE "tenantId" = :t ORDER BY "createdAt",'
                ' "batchNo"')
        s.table(f"{step} medicine",
                'SELECT name, "stockQty", "batchNo", "expiryDate", status::text,'
                ' "lastRestocked" IS NOT NULL FROM pharmacy_medicines WHERE "tenantId" = :t'
                ' ORDER BY name')
        s.table(f"{step} charges",
                'SELECT description, qty::float, rate::float, "gstPercent"::float, amount::float,'
                ' "taxAmount"::float, status, "chargeType", "sourceType", note,'
                ' "reversalOf" IS NOT NULL FROM ipd_charges WHERE "tenantId" = :t'
                ' ORDER BY amount DESC, description')

    s("locations", "GET", "/pharmacy/locations")
    s("locations refused", "GET", "/pharmacy/locations", who="nobody")
    s("queue", "GET", "/pharmacy/queue")
    s("queue refused", "GET", "/pharmacy/queue", who="nobody")
    s("issues empty", "GET", f"/admissions/{s.ids['adm']}/ward-issues")

    def issue(step, order_key, body, who="director"):
        target = s.ids.get(order_key, order_key)
        return s(step, "POST", f"/orders/{target}/issues", who=who, json=body)

    good = {"pharmacyId": s.ids["pharmacy"], "qty": 8}
    issue("issue no body", "o_para", {})
    issue("issue bad values", "o_para", {"pharmacyId": "x", "qty": 0.5, "note": 5, "extra": 1})
    issue("issue too many", "o_para", {**good, "qty": 100001, "note": "n" * 301})
    issue("issue bad id and body", "nope", {"qty": "abc"})
    issue("issue bad id", "nope", good)
    issue("issue unknown order", NONE, good)
    issue("issue lab order", "o_lab", good)
    issue("issue stopped", "o_stopped", good)
    issue("issue discharged", "o_gone", good)
    issue("issue narcotic", "o_morph", good)
    issue("issue schedule", "o_alpra", good)
    issue("issue no batches", "o_bare", good)
    issue("issue no price", "o_free", good)
    issue("issue unknown pharmacy", "o_para", {**good, "pharmacyId": NONE})
    issue("issue closed pharmacy", "o_para", {**good, "pharmacyId": s.ids["closed"]})
    issue("issue short", "o_para", {**good, "qty": 36})
    issue("issue elsewhere", "o_para", {**good, "pharmacyId": s.ids["annex_pharmacy"]})
    issue("issue refused", "o_para", good, who="nobody")
    stock("after refusals")

    first = issue("issue", "o_para", {**good, "qty": "8", "note": "  from night shift "})["data"]
    s.name("issue", first["id"])
    second = issue("issue again", "o_para", {**good, "qty": 3, "note": "   "})["data"]
    s.name("issue2", second["id"])
    stock("after issue")
    s("issues", "GET", f"/admissions/{s.ids['adm']}/ward-issues")
    s("queue after issue", "GET", "/pharmacy/queue")
    s("issues unknown", "GET", f"/admissions/{NONE}/ward-issues")
    s("issues bad id", "GET", "/admissions/x/ward-issues")
    s("issues refused", "GET", f"/admissions/{s.ids['adm']}/ward-issues", who="nobody")

    def void(step, issue_key, body, who="director"):
        return s(step, "POST", f"/issues/{s.ids.get(issue_key, issue_key)}/void", who=who,
                 json=body)

    why = {"reason": "  Wrong patient  "}
    void("void no reason", "issue", {})
    void("void short", "issue", {"reason": "abc", "x": 1})
    void("void bad id and body", "nope", {"reason": 7})
    void("void bad id", "nope", why)
    void("void unknown", NONE, why)
    void("void refused", "issue", why, who="nobody")
    void("void", "issue", why)
    void("void twice", "issue", why)
    interim = s.add("ipd_bills", tenantId=t, branchId=s.ids["branch"], admissionId=s.ids["adm"],
                    patientId=s.ids["adm_patient"], billNumber="IB-1", billType="Interim", periodFrom=at(0), periodTo=at(25), subtotal=10, taxTotal=0, discountAmount=0,
                    netAmount=10, patientShare=10, corporateShare=0, payerType="Patient",
                    status="Issued", issuedAt=at(25), issuedByUserId=s.director)
    s.sql("UPDATE ipd_charges SET status = 'Billed', \"billId\" = :b WHERE \"tenantId\" = :t AND note LIKE"
          " '%' || (SELECT \"issueNumber\" FROM ipd_ward_issues WHERE id = :i)",
          b=interim, i=s.ids["issue2"])
    void("void billed", "issue2", why)
    stock("after void")
    s("issues after void", "GET", f"/admissions/{s.ids['adm']}/ward-issues")
    s.add("ipd_bills", tenantId=t, branchId=s.ids["branch"], admissionId=s.ids["adm"],
          patientId=s.ids["adm_patient"], billNumber="FB-1", billType="Final", periodFrom=at(0), periodTo=at(25), subtotal=10, taxTotal=0, discountAmount=0,
                    netAmount=10, patientShare=10, corporateShare=0, payerType="Patient", status="Issued",
          issuedAt=at(30), issuedByUserId=s.director)
    issue("issue after final", "o_para", good)
    s.table("rows", 'SELECT "medicineName", qty, "gstPercent"::float, status, "voidReason", note,'
                    ' "issuedByUserId", "voidedByUserId", "batchBreakdown"->0->\'qty\''
                    ' FROM ipd_ward_issues WHERE "tenantId" = :t ORDER BY "issueNumber"')
    s.journal()
    return s.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_reads_and_writes_succeed(results):
    for step in ("locations", "queue", "issues empty", "issues", "queue after issue",
                 "issues after void"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("issue", "issue again", "void"):
        assert results[step][0] == 201, (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="needs NEST_URL")
def test_same_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    assert not differences(theirs, results), differences(theirs, results)
