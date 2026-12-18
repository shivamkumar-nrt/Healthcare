"""Credit-note refunds, supplier bills and payments, cash closures and auto-posting,
against FastAPI and the live NestJS."""

import json
import os
import re
import uuid
from datetime import UTC, date, datetime, timedelta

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
TODAY = datetime.now(UTC).date().isoformat()

VOUCHERS = ('SELECT v."voucherType", v."voucherNo", v."voucherDate", v.status, v.narration,'
            ' v."referenceNo", v.instrument, v."totalDebit", v."totalCredit", v."sourceType",'
            ' v."sourceEvent", v."branchId", l."lineNo", a.name, l.debit, l.credit, l.narration,'
            ' l."againstReference", l."againstDueDate" FROM pharmacy_vouchers v'
            ' JOIN pharmacy_voucher_lines l ON l."voucherId" = v.id'
            ' JOIN pharmacy_ledger_accounts a ON a.id = l."ledgerAccountId"'
            ' WHERE v."tenantId" = :t ORDER BY v."voucherNo", l."lineNo"')
LEDGERS = ('SELECT name, "group", "systemKey", "isSystem", "openingBalanceType", "creditDays",'
           ' gstin, notes, "patientId" IS NULL, "supplierId" IS NULL FROM pharmacy_ledger_accounts'
           ' WHERE "tenantId" = :t ORDER BY name')
JOURNAL = ('SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
           ' WHERE "tenantId" = :t ORDER BY "createdAt", id')


def query(engine, call, step, statement):
    with engine.connect() as c:
        rows = c.execute(text(statement), {"t": call.clinic["tenant"]}).all()
    call.note(step, [[v if isinstance(v, (dict, type(None), bool, int)) else str(v) for v in r]
                     for r in rows])


def sale(engine, clinic, number, **values):
    base = {"tenantId": clinic["tenant"], "code": f"SAL-{number}", "invoiceNumber": f"INV/{number}",
            "invoiceDate": TODAY, "customerType": "walkin", "customerName": "Walk-in",
            "paymentMethod": "Cash", "createdBy": clinic["users"]["director"],
            "taxableValue": 100, "cgstAmount": 6, "sgstAmount": 6, "totalAmount": 112,
            "paidAmount": 112, "subtotal": 112}
    return support.insert(engine, "pharmacy_pos_sales", **(base | values))


def tender(engine, clinic, sale_id, amount, method="Cash", **values):
    return support.insert(engine, "pharmacy_pos_sale_payments", tenantId=clinic["tenant"],
                          saleId=sale_id, method=method, amount=amount,
                          createdByUserId=clinic["users"]["director"], **values)


def note(engine, clinic, number, sale_id, total, **values):
    base = {"tenantId": clinic["tenant"], "noteNumber": f"CN/{number}", "financialYear": "2026-27",
            "noteDate": TODAY, "saleId": sale_id, "customerName": "Walk-in",
            "originalInvoiceNumber": "INV/1", "taxableValue": total, "totalAmount": total,
            "createdByUserId": clinic["users"]["director"]}
    return support.insert(engine, "pharmacy_credit_notes", **(base | values))


def debit_note(engine, clinic, number, supplier, total, **values):
    return support.insert(
        engine, "pharmacy_purchase_returns", tenantId=clinic["tenant"], noteNumber=f"DN/{number}",
        financialYear="2026-27", noteDate=TODAY, supplierId=supplier, totalAmount=total,
        taxableValue=total, createdByUserId=clinic["users"]["director"], **values)


def run(client, engine):
    clinic, other = support.clinic(engine), support.clinic(engine)
    tenant = clinic["tenant"]
    call = support.Recorder(client, BASE, clinic)
    acme = support.insert(engine, "pharmacy_suppliers", tenantId=tenant, code="SUP-1",
                          name="Acme", gstin="29ABCDE1234F1Z5", creditDays=30)
    zed = support.insert(engine, "pharmacy_suppliers", tenantId=tenant, code="SUP-2", name="Zed")
    off = support.insert(engine, "pharmacy_suppliers", tenantId=tenant, code="SUP-3", name="Off",
                         isActive=False)
    patient = support.insert(engine, "patients", fullName="Asha Rao",
                             patientNumber=f"P-{uuid.uuid4().hex[:10]}")
    support.insert(engine, "patient_tenant_links", patientId=patient, tenantId=tenant)
    with engine.begin() as c:
        c.execute(text("UPDATE branches SET code = 'MAIN' WHERE id = :i"), {"i": clinic["branch"]})
    walk = sale(engine, clinic, 1, branchId=clinic["branch"])
    tender(engine, clinic, walk, 112)
    khata = sale(engine, clinic, 2, branchId=clinic["north"], patientId=patient,
                 customerType="patient", customerName="Asha Rao", paidAmount=50, dueAmount=62,
                 paymentStatus="Partial", roundOffAmount=-0.4, taxableValue=100.4,
                 deliveryCharge=0)
    tender(engine, clinic, khata, 30, "Card", referenceNo="c-1")
    tender(engine, clinic, khata, 20, "UPI", entryType="Collection", collectedOn=TODAY)
    n1 = note(engine, clinic, 1, walk, 56, branchId=clinic["branch"])
    n2 = note(engine, clinic, 2, khata, 40, branchId=clinic["north"], patientId=patient,
              refundMethod="Adjust against due", adjustedAgainstDueAmount=10)

    # ---- auto-posting status and dry run
    auto = "/accounting/auto-posting"
    call("status empty", "GET", f"{auto}/status")
    call("status bad", "GET", f"{auto}/status?from=x&to=y&zz=1")
    call("status period", "GET", f"{auto}/status?from=2026-04-01&to=2020-01-01")
    call("status clerk", "GET", f"{auto}/status", who="clerk")
    call("status anon", "GET", f"{auto}/status", who={})
    call("run bad", "POST", f"{auto}/run", json={"from": "x", "dryRun": "yes", "zz": 1})
    call("run clerk", "POST", f"{auto}/run", who="clerk", json={})
    call("dry run", "POST", f"{auto}/run", json={"dryRun": True})
    query(engine, call, "dry vouchers", VOUCHERS)

    # ---- supplier bills
    bills = "/supplier-bills"
    bill = {"supplierId": acme, "supplierBillNo": " B-1 ", "billDate": "2026-06-10",
            "subtotal": "1000", "discountAmount": 100, "cgstAmount": 54, "sgstAmount": 54,
            "freightAmount": 20, "otherCharges": 5, "roundOffAmount": -0.5, "notes": " first "}
    call("bill empty", "POST", bills, json={})
    call("bill bad", "POST", bills, json={"supplierId": "x", "supplierBillNo": 1,
                                          "billDate": "x", "subtotal": -1, "cgstAmount": "a",
                                          "roundOffAmount": "b", "notes": 3, "zz": 1})
    call("bill inactive", "POST", bills, json={**bill, "supplierId": off})
    call("bill foreign", "POST", bills, json=bill,
         who=scenario.headers(other, "director"))
    b1 = call("bill", "POST", bills, json=bill)["data"]["id"]
    call("bill duplicate", "POST", bills, json=bill)
    call("bill due early", "POST", bills,
         json={**bill, "supplierBillNo": "B-x", "dueDate": "2026-06-01"})
    call("bill discount", "POST", bills,
         json={**bill, "supplierBillNo": "B-x", "discountAmount": 2000})
    call("bill zero", "POST", bills, json={"supplierId": acme, "supplierBillNo": "B-x",
                                           "billDate": "2026-06-10", "subtotal": 0})
    b2 = call("bill two", "POST", bills, who="clerk", json={
        "supplierId": acme, "supplierBillNo": "B-2", "billDate": "2026-05-01", "subtotal": 500,
        "igstAmount": 60, "cessAmount": 1.005, "dueDate": "2026-05-15"})["data"]["id"]
    zb = call("bill zed", "POST", bills, json={"supplierId": zed, "supplierBillNo": "Z-1",
                                               "billDate": "2026-05-20", "subtotal": 300,
                                               "notes": "Opening balance brought"})["data"]["id"]

    # ---- supplier payments
    pay = "/supplier-payments"
    dn = debit_note(engine, clinic, 1, acme, 200)
    dn_z = debit_note(engine, clinic, 2, zed, 50)
    dn_c = debit_note(engine, clinic, 3, acme, 50, status="Cancelled")
    base = {"supplierId": acme, "paymentDate": "2026-07-01", "method": "NEFT", "amount": 400}
    call("pay empty", "POST", pay, json={})
    call("pay bad", "POST", pay, json={**base, "method": "Gold", "amount": -1, "referenceNo": 1,
                                       "allocations": [{"billId": "x", "amount": 0, "q": 1}],
                                       "debitNotes": "x", "zz": 1})
    call("pay nothing", "POST", pay, json={**base, "amount": 0})
    call("pay inactive", "POST", pay, json={**base, "supplierId": off})
    for step, line in (("missing", (str(uuid.uuid4()), 1)),
                       ("other", (dn_z, 1)), ("too much", (dn, 500.5)), ("cancelled", (dn_c, 1))):
        call(f"pay note {step}", "POST", pay,
             json={**base, "debitNotes": [{"purchaseReturnId": line[0], "amount": line[1]}]})
    call("pay note twice", "POST", pay, json={
        **base, "debitNotes": [{"purchaseReturnId": dn, "amount": 1}] * 2})
    call("pay stray bill", "POST", pay,
         json={**base, "allocations": [{"billId": zb, "amount": 1}]})
    call("pay bill too much", "POST", pay,
         json={**base, "allocations": [{"billId": b2, "amount": 9999}]})
    call("pay over", "POST", pay,
         json={**base, "amount": 10, "allocations": [{"billId": b1, "amount": 20}]})
    call("pay over credit", "POST", pay, json={
        **base, "amount": 10, "allocations": [{"billId": b1, "amount": 40}],
        "debitNotes": [{"purchaseReturnId": dn, "amount": 5.5}]})
    call("pay auto", "POST", pay, json={**base, "amount": 700.25, "referenceNo": " UTR1 ",
                                        "notes": " n "})
    call("pay mixed", "POST", pay, json={
        **base, "method": "Cash", "amount": 100, "allocations": [{"billId": b1, "amount": 150}],
        "debitNotes": [{"purchaseReturnId": dn, "amount": 80}]})
    call("pay credit only", "POST", pay, json={
        **base, "method": "Adjustment", "amount": 0,
        "debitNotes": [{"purchaseReturnId": dn, "amount": 120}]})
    call("pay on account", "POST", pay, json={**base, "supplierId": zed, "amount": 1000,
                                              "method": "Adjustment"})
    call("bills after", "GET", bills)

    # ---- credit-note refunds
    def refund(step, note_id, body, **kwargs):
        return call(step, "POST", f"/credit-notes/{note_id}/refund", json=body, **kwargs)

    refund("refund bad both", "x", {"amount": 0, "refundMethod": 1, "zz": 1})
    refund("refund bad id", "x", {"amount": 1})
    refund("refund missing", str(uuid.uuid4()), {"amount": 1})
    refund("refund foreign", n1, {"amount": 1}, who=scenario.headers(other, "director"))
    refund("refund clerk", n1, {"amount": 1}, who="clerk")
    refund("refund no method", n1, {"amount": 1})
    refund("refund adjust", n2, {"amount": 1})
    refund("refund too much", n1, {"amount": "99", "refundMethod": "Cash"})
    refund("refund walk wallet", n1, {"amount": 5, "refundMethod": "Wallet"})
    refund("refund cash", n1, {"amount": 20, "refundMethod": " Cash ", "notes": " first "})
    refund("refund upi", n1, {"amount": 36, "refundMethod": "UPI", "notes": "second"})
    refund("refund done", n1, {"amount": 1, "refundMethod": "Cash"})
    refund("refund wallet", n2, {"amount": 10, "refundMethod": "Wallet"})
    refund("refund card", n2, {"amount": 5, "refundMethod": "Card"}, who="clerk")
    refund("refund odd", n2, {"amount": 2, "refundMethod": "Voucher"})
    query(engine, call, "wallet", 'SELECT amount, source, reference, note, "runningBalance"'
                                  ' FROM patient_wallet_entries WHERE "tenantId" = :t')

    # ---- cash closures
    closing = "/cash-closures"
    yesterday = (date.fromisoformat(TODAY) - timedelta(days=1)).isoformat()
    call("preview", "GET", f"{closing}/preview")
    call("preview bad", "GET", f"{closing}/preview?date=x&cashBanked=-1&openingFloat=a&zz=1")
    call("preview float", "GET", f"{closing}/preview?openingFloat=100&cashBanked=10")
    call("preview branch", "GET", f"{closing}/preview?branchId={clinic['branch']}")
    call("preview clerk", "GET", f"{closing}/preview", who="clerk")
    call("list empty", "GET", closing)
    call("close bad", "POST", closing, json={"date": "x", "countedCash": -1, "denominations": [1],
                                             "varianceReason": 1, "zz": 1})
    call("close short format", "POST", closing, json={"date": "2026-06"})
    call("close unexplained", "POST", closing, json={"countedCash": 500})
    call("close stray pharmacy", "POST", closing, json={"pharmacyId": str(uuid.uuid4())})
    call("close clerk other", "POST", closing, who="clerk",
         json={"branchId": clinic["branch"], "countedCash": 0})
    first = call("close yesterday", "POST", closing, json={
        "date": yesterday, "branchId": clinic["branch"], "openingFloat": 100,
        "denominations": {"100": 1, "5": "2", "x": 9}, "varianceReason": " found ten ",
        "notes": " n "})["data"]["id"]
    call("close restated", "POST", closing,
         json={"branchId": clinic["branch"], "openingFloat": 5, "countedCash": 100})
    call("close again", "POST", closing,
         json={"date": yesterday, "branchId": clinic["branch"], "countedCash": 1})
    call("preview closed", "GET",
         f"{closing}/preview?date={yesterday}&branchId={clinic['branch']}")
    second = call("close today", "POST", closing, json={
        "branchId": clinic["branch"], "countedCash": 150, "cashBanked": 20,
        "varianceReason": "short"})["data"]["id"]
    call("close all", "POST", closing, json={"countedCash": 0, "varianceReason": "nil"})
    call("close clerk", "POST", closing, who="clerk", json={"countedCash": 30,
                                                            "varianceReason": "over"})
    call("reopen bad both", "POST", f"{closing}/x/reopen", json={})
    call("reopen bad id", "POST", f"{closing}/x/reopen", json={"reason": "r"})
    call("reopen blank", "POST", f"{closing}/{second}/reopen", json={"reason": " "})
    call("reopen missing", "POST", f"{closing}/{uuid.uuid4()}/reopen", json={"reason": "r"})
    call("reopen clerk", "POST", f"{closing}/{first}/reopen", who="clerk", json={"reason": "r"})
    call("reopen", "POST", f"{closing}/{second}/reopen", json={"reason": " miscount "})
    call("reopen gone", "POST", f"{closing}/{second}/reopen", json={"reason": "r"})
    call("recount", "POST", closing, json={"branchId": clinic["branch"], "countedCash": 112,
                                           "varianceReason": "ok"})
    call("list", "GET", closing)
    call("list reopened", "GET", f"{closing}?includeReopened=true&branchId={clinic['branch']}")
    call("list dated", "GET", f"{closing}?dateFrom={TODAY}&dateTo={TODAY}&includeReopened=no")
    call("list bad", "GET", f"{closing}?dateFrom=x&branchId=1&zz=1")
    call("list clerk", "GET", closing, who="clerk")

    # ---- auto-posting run over what is not yet in the books
    courier = str(uuid.uuid4())
    with engine.begin() as c:
        c.execute(text("SET LOCAL session_replication_role = replica"))
        remit = c.execute(text(
            'INSERT INTO pharmacy_cod_remittances ("tenantId", "courierId", "courierName",'
            ' "remittanceRef", "remittedOn", mode, amount, "codDueTotal", status, "createdBy")'
            " VALUES (:t, :c, 'Swift', 'UTR9', :d, 'NEFT', 40, 40, 'Settled', :u) RETURNING id"),
            {"t": tenant, "c": courier, "d": TODAY, "u": clinic["users"]["director"]}).scalar()
        c.execute(text(
            'INSERT INTO pharmacy_cod_remittance_lines ("tenantId", "remittanceId", "deliveryId",'
            ' "saleId", "deliveryCode", "codAmount", "amountRemitted") VALUES'
            " (:t, :r, :d, :s, 'DLV-1', 40, 40)"),
            {"t": tenant, "r": remit, "d": str(uuid.uuid4()), "s": khata})
    extra = sale(engine, clinic, 3, totalAmount=50, taxableValue=50, cgstAmount=0, sgstAmount=0,
                 walletAmount=10, deliveryCharge=5)
    tender(engine, clinic, extra, 40, "Online")
    tender(engine, clinic, extra, -5, "Cash", entryType="Refund")
    call("status before", "GET", f"{auto}/status")
    call("run", "POST", f"{auto}/run", json={})
    call("run again", "POST", f"{auto}/run", json={"from": "2026-04-01", "to": TODAY})
    # an edited bill posts only the difference
    with engine.begin() as c:
        c.execute(text('UPDATE pharmacy_pos_sales SET "totalAmount" = 100, "taxableValue" = 90,'
                       ' "cgstAmount" = 5, "sgstAmount" = 5, "editCount" = 1,'
                       ' "lastEditedAt" = now() WHERE id = :i'), {"i": walk})
    call("run edited", "POST", f"{auto}/run", json={})
    call("status after", "GET", f"{auto}/status")

    query(engine, call, "vouchers", VOUCHERS)
    query(engine, call, "ledgers", LEDGERS)
    query(engine, call, "bills", 'SELECT code, "supplierBillNo", "billDate", "dueDate",'
                                 ' "taxableValue", "cessAmount", "totalAmount", "paidAmount",'
                                 ' status, notes, "branchId" FROM pharmacy_supplier_bills'
                                 ' WHERE "tenantId" = :t ORDER BY code')
    query(engine, call, "returns", 'SELECT "noteNumber", "settledAmount", status'
                                   ' FROM pharmacy_purchase_returns WHERE "tenantId" = :t'
                                   ' ORDER BY "noteNumber"')
    query(engine, call, "journal", JOURNAL)
    return re.sub(r"P-[0-9a-f]{10}", "P-x", json.dumps(call.log))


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
    for step in ("status empty", "dry run", "bill", "bill two", "pay auto", "pay mixed",
                 "refund cash", "refund wallet", "preview", "close yesterday", "close today",
                 "reopen", "list reopened", "run", "status after"):
        assert ours[step][0] in (200, 201), (step, ours[step])
    assert ours["vouchers"][1]


def test_matches_nestjs(app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = json.loads(run(client, app.state.engine))
    report = differences(theirs, ours)
    assert not report, report[:9000]
