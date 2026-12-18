"""Held bills, quote, POS settings, branch access and refill decline, against the live NestJS."""

import json
import os
import re
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.config import Settings
from app.main import create_app
from tests import pharmacy_support as support
from tests import scenario
from tests.harness import differences

BASE = "/api/v1/pharmacy"
JOURNAL = ('SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
           ' WHERE "tenantId" = :t ORDER BY "createdAt", id')


def query(engine, call, step, statement):
    with engine.connect() as c:
        rows = c.execute(text(statement), {"t": call.clinic["tenant"]}).all()
    call.note(step, [[v if isinstance(v, (dict, type(None), bool, int)) else str(v) for v in r]
                     for r in rows])


def execute(engine, statement, **params):
    with engine.begin() as c:
        c.execute(text(statement), params)


def one(engine, statement, **params):
    with engine.connect() as c:
        return c.execute(text(statement), params).scalar()


SALES = ('SELECT code, kind::text, "customerType"::text, "customerName", "customerMobile",'
         ' "paymentMethod"::text, "discountPercent", "discountAmount", subtotal, "gstAmount",'
         ' "totalAmount", "itemCount", notes, "paidAmount", "dueAmount", "paymentStatus"::text,'
         ' "invoiceNumber", "financialYear", "invoiceDate", "supplierGstin", "supplierStateCode",'
         ' "buyerGstin", "placeOfSupplyStateCode", "isInterState", "taxableValue", "cgstAmount",'
         ' "sgstAmount", "igstAmount", "cessAmount", "roundOffAmount", "pharmacistName",'
         ' "pharmacistRegistrationNo", "discountApprovalNote", "deliveryCharge", "walletAmount",'
         ' "deliveryGstPercent", "deliveryGstAmount", "doctorName", "doctorRegistrationNo",'
         ' "clientRequestId", "takenOfflineAt" IS NULL, "editCount" FROM pharmacy_pos_sales'
         ' WHERE "tenantId" = :t ORDER BY code')
ITEMS = ('SELECT s.code, i."medicineName", i."batchNo", i."expiryDate", i."hsnCode", i.qty,'
         ' i."unitPrice", i."gstPercent", i.subtotal, i."discountAmount", i."discountPercent",'
         ' i."taxableValue", i."cgstAmount", i."sgstAmount", i."igstAmount", i."cessAmount",'
         ' i."gstAmount", i."totalAmount", i."packageEntitlementId" IS NULL, i.notes'
         ' FROM pharmacy_pos_sale_items i JOIN pharmacy_pos_sales s ON s.id = i."saleId"'
         ' WHERE s."tenantId" = :t ORDER BY s.code, i."medicineName", i."batchNo", i.qty')
TENDERS = ('SELECT s.code, p.method, p.amount, p."referenceNo", p."entryType", p."collectedOn"'
           ' IS NULL FROM pharmacy_pos_sale_payments p JOIN pharmacy_pos_sales s ON'
           ' s.id = p."saleId" WHERE p."tenantId" = :t ORDER BY s.code, p."createdAt", p.amount')
STOCK = ('SELECT m.name, t."batchNo", t.type::text, t.quantity, t."previousStock", t."newStock",'
         ' t."unitPrice", t."referenceType"::text, t."referenceCode", t.reason, t.notes,'
         ' t."fefoOverrideReason" FROM pharmacy_stock_transactions t JOIN pharmacy_medicines m'
         ' ON m.id = t."medicineId" WHERE t."tenantId" = :t ORDER BY t."createdAt", t.id')
BATCHES = ('SELECT m.name, b."batchNo", b."stockQty" FROM pharmacy_medicine_batches b JOIN'
           ' pharmacy_medicines m ON m.id = b."medicineId" WHERE b."tenantId" = :t'
           ' ORDER BY m.name, b."batchNo"')
H1 = ('SELECT "entryDate", "serialNo", "saleCode", "invoiceNumber", "patientName",'
      ' "prescriberName", "prescriberRegistrationNo", "medicineName", schedule, "batchNo",'
      ' quantity, "dispensedByName" FROM pharmacy_schedule_h1_register WHERE "tenantId" = :t'
      ' ORDER BY "serialNo"')
WALLET = ('SELECT amount, source, reference, note, "runningBalance" FROM patient_wallet_entries'
          ' WHERE "tenantId" = :t ORDER BY "createdAt", id')
LOYALTY = ('SELECT kind, points, reference FROM pharmacy_loyalty_entries WHERE "tenantId" = :t'
           ' ORDER BY "createdAt", id')
PINS = ('SELECT "failedAttempts", "lockedUntil" IS NULL FROM pharmacy_approval_pins'
        ' WHERE "tenantId" = :t')
CLAIMS = ('SELECT "claimedQty" FROM pharmacy_package_entitlements WHERE "tenantId" = :t')
VOUCHERS = ('SELECT v."voucherType", v."voucherDate", v.narration, v."totalDebit", a.name,'
            ' l.debit, l.credit FROM pharmacy_vouchers v JOIN pharmacy_voucher_lines l ON'
            ' l."voucherId" = v.id JOIN pharmacy_ledger_accounts a ON a.id = l."ledgerAccountId"'
            ' WHERE v."tenantId" = :t ORDER BY v."voucherNo", l."lineNo"')


def seed(engine, clinic):
    tenant = clinic["tenant"]
    support.insert(engine, "pharmacy_gst_profiles", tenantId=tenant, legalName="Acme Pharmacy",
                   gstin="29ABCDE1234F1Z5", stateCode="29", invoicePrefix="INV",
                   deliveryChargeGstPercent=18)
    support.insert(engine, "pharmacy_tax_rates", tenantId=tenant, hsnCode="3004", ratePercent=12,
                   effectiveFrom="2020-01-01")
    found = {}
    for key, name, kind in (("para", "Para", {}), ("syrup", "Syrup", {"sellingPrice": 45.5}),
                            ("loose", "Strip", {"looseSaleAllowed": False,
                                                "unitsPerPurchaseUnit": 10}),
                            ("h1", "Codeine", {"schedule": "Schedule H1", "gstPercent": 5}),
                            ("pack", "Pack", {"sellingPrice": 10})):
        found[key] = support.medicine(engine, tenant, name, f"MED-{len(found) + 1}",
                                      **({"hsnCode": "3004", "gstPercent": 12} | kind))
    found["batches"] = {}
    for key, batch_no, qty, expiry in (("para", "B1", 5, "2027-01-01"), ("para", "B2", 200, "2030-01-01"),
                                       ("syrup", "S1", 3, "2030-01-01"),
                                       ("loose", "L1", 50, "2030-01-01"),
                                       ("h1", "H1", 10, "2030-01-01"),
                                       ("pack", "P1", 100, "2030-01-01")):
        found["batches"][batch_no] = support.insert(
            engine, "pharmacy_medicine_batches", tenantId=tenant, medicineId=found[key],
            batchNo=batch_no, expiryDate=expiry, stockQty=qty, mrp=22, sellingPrice=19.5,
            purchasePrice=10)
    found["patient"] = support.insert(engine, "patients", fullName="Asha Rao",
                                      patientNumber=f"P-{uuid.uuid4().hex[:10]}")
    support.insert(engine, "patient_tenant_links", patientId=found["patient"], tenantId=tenant)
    support.insert(engine, "patient_wallet_entries", tenantId=tenant, patientId=found["patient"],
                   amount=100, source="topup", runningBalance=100)
    package = support.insert(engine, "patient_packages", tenantId=tenant,
                             patientId=found["patient"], packageName="Pack", sittingsPurchased=1,
                             purchaseDate="2026-01-01", expiryDate="2030-01-01")
    found["claim"] = support.insert(engine, "pharmacy_package_entitlements", tenantId=tenant,
                                    patientPackageId=package, medicineId=found["pack"],
                                    includedQty=3)
    return found


def bill(found, **values):
    return {"customerType": "walkin", "paymentMethod": "Cash",
            "items": [{"medicineId": found["para"], "qty": 2}]} | values


def run(client, engine):
    clinic, other = support.clinic(engine), support.clinic(engine)
    tenant = clinic["tenant"]
    call = support.Recorder(client, BASE, clinic)
    f = seed(engine, clinic)
    foreign = scenario.headers(other, "director")
    post = "/pos/checkouts"

    call("empty", "POST", post, json={})
    call("bad", "POST", post, json={
        "customerType": "x", "paymentMethod": "y", "items": [{"qty": 1.5}], "payments": [{}],
        "discountPercent": 101, "paidAmount": -1, "notes": 4, "clientRequestId": 1,
        "takenOfflineAt": "x", "walletAmount": -1, "zz": 1})
    call("anon", "POST", post, json=bill(f), who={})
    call("simple", "POST", post, json=bill(f, notes=" hi "))
    call("replay", "POST", post, json=bill(f, clientRequestId="req-1"))
    call("replayed", "POST", post, json=bill(f, clientRequestId="req-1"))
    call("two batches", "POST", post, json=bill(f, items=[
        {"medicineId": f["para"], "qty": 12, "discountPercent": 10},
        {"medicineId": f["syrup"], "qty": 2}], discountPercent=5, deliveryCharge=40,
        buyerGstin="07ABCDE1234F1Z5", payments=[{"method": "Cash", "amount": 281},
                                                  {"method": "UPI", "amount": 1, "referenceNo": " r "}]))
    call("pick batch", "POST", post, json=bill(f, items=[
        {"medicineId": f["para"], "qty": 2, "batchId": f["batches"]["B2"]}]))
    call("pick skip", "POST", post, json=bill(f, items=[
        {"medicineId": f["para"], "qty": 2, "batchId": f["batches"]["B2"],
         "fefoOverrideReason": "Damaged pack", "fefoOverrideNote": " n "}]))
    call("insufficient", "POST", post, json=bill(f, items=[{"medicineId": f["syrup"], "qty": 9}]))
    call("loose", "POST", post, json=bill(f, items=[{"medicineId": f["loose"], "qty": 5}]))
    call("loose ok", "POST", post, json=bill(f, items=[{"medicineId": f["loose"], "qty": 20}]))
    call("bad split", "POST", post, json=bill(f, payments=[{"method": "Cash", "amount": 1}]))
    call("walkin due refused", "POST", post, json=bill(f, paidAmount=10))
    call("overpaid", "POST", post, json=bill(f, paidAmount=1000))
    call("unknown medicine", "POST", post, json=bill(f, items=[{"medicineId": str(uuid.uuid4()),
                                                                  "qty": 1}]))
    call("substitute", "POST", post, json=bill(f, items=[
        {"medicineId": f["para"], "qty": 1, "substitutedForMedicineId": f["syrup"]}]))
    call("stranger", "POST", post, json=bill(f, customerType="patient", patientId=str(uuid.uuid4())))
    call("foreign", "POST", post, json=bill(f), who=foreign)
    call("clerk other branch", "POST", post, who="clerk", json=bill(f, branchId=clinic["branch"]))
    call("no prescriber", "POST", post, json=bill(f, items=[{"medicineId": f["h1"], "qty": 1}]))
    call("h1 typed", "POST", post, json=bill(f, items=[{"medicineId": f["h1"], "qty": 1}],
                                              doctorName=" Dr Rao ", doctorRegistrationNo="R-1"))
    call("strict schedule", "POST", post, json=bill(f))
    execute(engine, 'UPDATE pharmacy_pos_settings SET "enforceScheduleRx" = true'
                    ' WHERE "tenantId" = :t', t=tenant)
    call("schedule blocked", "POST", post, json=bill(f, items=[{"medicineId": f["h1"], "qty": 1}],
                                                      doctorName="Dr"))
    execute(engine, 'UPDATE pharmacy_pos_settings SET "enforceScheduleRx" = false,'
                    ' "loyaltyEnabled" = true, "loyaltyRupeesPerPoint" = 10'
                    ' WHERE "tenantId" = :t', t=tenant)
    call("patient wallet", "POST", post, json=bill(f, customerType="patient",
                                                   patientId=f["patient"], walletAmount=30,
                                                   paidAmount=5, branchId=clinic["branch"]))
    call("wallet too much", "POST", post, json=bill(f, customerType="patient",
                                                    patientId=f["patient"], walletAmount=500))
    call("wallet walkin", "POST", post, json=bill(f, walletAmount=5))
    call("patient due", "POST", post, json=bill(f, customerType="patient", patientId=f["patient"],
                                                 paidAmount=5))
    call("package", "POST", post, json=bill(f, customerType="patient", patientId=f["patient"],
                                             items=[{"medicineId": f["pack"], "qty": 2,
                                                     "packageEntitlementId": f["claim"]}]))
    call("package left", "POST", post, json=bill(f, customerType="patient", patientId=f["patient"],
                                                  items=[{"medicineId": f["pack"], "qty": 2,
                                                          "packageEntitlementId": f["claim"]}]))
    call("package walkin", "POST", post, json=bill(f, items=[
        {"medicineId": f["pack"], "qty": 1, "packageEntitlementId": f["claim"]}]))
    execute(engine, 'UPDATE pharmacy_pos_settings SET "allowWalkInDueBilling" = true'
                    ' WHERE "tenantId" = :t', t=tenant)
    call("walkin due no mobile", "POST", post, json=bill(f, paidAmount=10))
    call("walkin due", "POST", post, json=bill(f, paidAmount=10, customerMobile=" 98765-43210 "))
    call("offline", "POST", post, json=bill(f, paidAmount=0, takenOfflineAt="2026-06-01T10:00:00Z"))

    # discount policy with an approver
    execute(engine, 'INSERT INTO pharmacy_discount_policies ("tenantId", "roleName",'
                    ' "maxDiscountPercent", "requiresApprovalAbovePercent") VALUES'
                    " (:t, 'Director', 10, 5)", t=tenant)
    from app.core.passwords import hash_password
    support.insert(engine, "pharmacy_approval_pins", tenantId=tenant,
                   userId=clinic["users"]["checker"], pinHash=hash_password("4729"))
    call("discount cap", "POST", post, json=bill(f, discountPercent=20))
    call("discount approval", "POST", post, json=bill(f, discountPercent=7))
    ask = {"discountApprovedByUserId": clinic["users"]["checker"]}
    call("approver no pin", "POST", post, json=bill(f, discountPercent=7, **ask))
    call("approver bad pin", "POST", post, json=bill(f, discountPercent=7, discountApprovalPin="1",
                                                      **ask))
    call("approver self", "POST", post, json=bill(f, discountPercent=7, discountApprovedByUserId=
                                                   clinic["users"]["director"]))
    call("approver ok", "POST", post, json=bill(f, discountPercent=20, discountApprovalPin="4729",
                                                 discountApprovalNote=" ok ", **ask))
    call("line discount", "POST", post, json=bill(f, items=[
        {"medicineId": f["para"], "qty": 1, "discountPercent": 50}]))
    execute(engine, 'DELETE FROM pharmacy_discount_policies WHERE "tenantId" = :t', t=tenant)

    # collecting dues
    due = one(engine, 'SELECT id FROM pharmacy_pos_sales WHERE code = (SELECT MIN(code) FROM'
                      ' pharmacy_pos_sales WHERE "tenantId" = :t AND "dueAmount" > 0 AND'
                      ' "customerMobile" IS NOT NULL) AND "tenantId" = :t', t=tenant)
    full = one(engine, 'SELECT id FROM pharmacy_pos_sales WHERE "tenantId" = :t AND'
                       ' "dueAmount" = 0 ORDER BY code LIMIT 1', t=tenant)
    pay = lambda sid: f"/pos/sales/{sid}/payments"
    call("pay empty", "POST", pay(due), json={})
    call("pay bad", "POST", pay("x"), json={"payments": [{"method": "z", "amount": 0}], "zz": 1})
    call("pay unknown", "POST", pay(str(uuid.uuid4())), json={"payments": [{"method": "Cash",
                                                                            "amount": 1}]})
    call("pay foreign", "POST", pay(due), who=foreign,
         json={"payments": [{"method": "Cash", "amount": 1}]})
    call("pay clerk", "POST", pay(due), who="clerk",
         json={"payments": [{"method": "Cash", "amount": 1}]})
    call("pay nothing due", "POST", pay(full), json={"payments": [{"method": "Cash", "amount": 1}]})
    call("pay over", "POST", pay(due), json={"payments": [{"method": "Cash", "amount": 9999}]})
    call("pay part", "POST", pay(due), json={"payments": [
        {"method": "UPI", "amount": 2, "referenceNo": "u1"}, {"method": "Cash", "amount": 1}],
        "notes": " part "})
    left = one(engine, 'SELECT "dueAmount" FROM pharmacy_pos_sales WHERE id = :i', i=due)
    call("pay rest", "POST", pay(due), json={"payments": [{"method": "Card", "amount": float(left or 1)}]})
    call("pay again", "POST", pay(due), json={"payments": [{"method": "Cash", "amount": 1}]})

    # places that do not bill
    execute(engine, 'UPDATE branches SET "pharmacyMode" = \'off\' WHERE id = :i', i=clinic["north"])
    call("closed branch", "POST", post, json=bill(f, branchId=clinic["north"]))
    execute(engine, 'UPDATE pharmacy_gst_profiles SET gstin = NULL WHERE "tenantId" = :t', t=tenant)
    call("no gstin", "POST", post, json=bill(f))

    for name, statement in (("sales", SALES), ("items", ITEMS), ("tenders", TENDERS),
                            ("stock", STOCK), ("batches", BATCHES), ("h1", H1),
                            ("wallet", WALLET), ("loyalty", LOYALTY), ("pins", PINS),
                            ("claims", CLAIMS), ("vouchers", VOUCHERS), ("journal", JOURNAL)):
        query(engine, call, name, statement)
    call.raw = [(step, status, ordered(body)) for step, status, body in call.raw]
    return re.sub(r"P-[0-9a-f]{10}", "P-x", json.dumps(call.log))


def ordered(value):
    """The relation load order of a bill's lines is not defined, so compare them sorted."""
    if isinstance(value, dict):
        return {k: (sorted(ordered(v), key=lambda i: json.dumps(
            [i.get("medicineName"), i.get("batchNo"), i.get("qty")], default=str))
            if k in ("items", "originalItems") and isinstance(v, list) and v
            and isinstance(v[0], dict) else ordered(v)) for k, v in value.items()}
    if isinstance(value, list):
        return [ordered(v) for v in value]
    return value


def steps(log):
    return {step: (status, body) for step, status, body in json.loads(log)}


@pytest.fixture(scope="module")
def app():
    return create_app(Settings(os.environ["TEST_DATABASE_URL"], scenario.SECRET, "soft",
                               frozenset({"klinivate.com"})))


@pytest.fixture(scope="module")
def ours(app):
    return steps(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_works(ours):
    for step in ("simple", "replay", "two batches", "pick batch", "h1 typed", "patient wallet",
                 "package", "walkin due", "approver ok", "pay part", "pay rest"):
        assert ours[step][0] in (200, 201), (step, ours[step])


def test_matches_nestjs(app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = json.loads(run(client, app.state.engine))
    report = differences(theirs, ours)
    assert not report, report[:9000]
