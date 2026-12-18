"""Pharmacy accounting, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.pharmacy_support import Recorder, clinic as make_clinic, insert, medicine as add_medicine
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/pharmacy/accounting"


def run(client, engine):
    clinic, other = make_clinic(engine), make_clinic(engine)
    t, main, north = clinic["tenant"], clinic["branch"], clinic["north"]
    supplier = insert(engine, "pharmacy_suppliers", tenantId=t, name="Acme", code="AC1")
    medicine = add_medicine(engine, t, "Para", "PA1")
    insert(engine, "pharmacy_medicine_batches", tenantId=t, medicineId=medicine, batchNo="B1",
           expiryDate="2030-01-01", stockQty=10, purchasePrice=12.5)
    call = Recorder(client, BASE, clinic, names={supplier: "<supplier>"})
    nothing = str(uuid.uuid4())

    call("groups", "GET", "/account-groups")
    call("groups no permission", "GET", "/account-groups", who="nobody")
    call("groups clerk", "GET", "/account-groups", who="clerk")
    ledgers = call("ledgers", "GET", "/ledgers")["data"]
    by_name = {x["name"]: x["id"] for x in ledgers}
    cash, bank = by_name["Cash in Hand"], by_name["Bank Account"]
    sales, suspense = by_name["Pharmacy Sales"], by_name["Suspense"]
    purchase = by_name["Pharmacy Purchases"]
    call("ledgers group", "GET", "/ledgers?group=Bank Accounts&includeInactive=false&partyOnly=")
    call("ledgers search", "GET", "/ledgers?search=round&includeInactive=true")
    call("ledgers bad", "GET", f"/ledgers?group=x&search={'a' * 121}&zz=1")

    call("ledger empty", "POST", "/ledgers", json={})
    call("ledger types", "POST", "/ledgers", json={
        "name": 1, "code": "c" * 41, "group": "x", "openingBalance": -1, "openingBalanceType": "Z",
        "openingAsOn": "x", "supplierId": "x", "patientId": 1, "creditDays": -1,
        "budgetPeriod": "Daily", "isActive": "no", "extra": 1})
    call("ledger blank name", "POST", "/ledgers", json={"name": "  ", "group": "Suspense"})
    call("ledger taken", "POST", "/ledgers",
         json={"name": " cash IN hand ", "group": "Suspense"})
    rent = call("ledger create", "POST", "/ledgers", json={
        "name": "Rent", "group": "Indirect Expenses"})["data"]["id"]
    party = call("ledger party", "POST", "/ledgers", json={
        "name": "Acme Ltd", "code": "A1", "group": "Sundry Creditors", "openingBalance": "100.50",
        "openingBalanceType": "Cr", "openingAsOn": "2026-04-01", "supplierId": supplier,
        "gstin": "G1", "creditLimitAmount": 500, "creditDays": 30, "budgetAmount": None,
        "budgetPeriod": "Monthly", "isActive": True, "notes": "n"})["data"]["id"]
    call("ledger fractional days", "POST", "/ledgers",
         json={"name": "Frac", "group": "Suspense", "creditDays": 1.5})
    debtor = call("ledger debtor", "POST", "/ledgers", json={
        "name": "Walkin Credit", "group": "Sundry Debtors", "openingBalance": 10})["data"]["id"]
    call("ledger get", "GET", f"/ledgers/{party}")
    call("ledger get missing", "GET", f"/ledgers/{nothing}")
    call("ledger get bad", "GET", "/ledgers/abc")
    call("ledger get foreign", "GET", f"/ledgers/{party}",
         who=scenario.headers(other, "director"))

    call("patch bad both", "PATCH", "/ledgers/abc", json={"zz": 1})
    call("patch same", "PATCH", f"/ledgers/{party}",
         json={"name": "Acme Ltd", "group": "Sundry Creditors"})
    call("patch change", "PATCH", f"/ledgers/{party}", json={
        "name": "Acme Traders", "group": "Sundry Creditors", "openingBalance": 200,
        "creditLimitAmount": None, "code": None, "notes": "m", "supplierId": supplier,
        "openingAsOn": "2026-05-01", "isActive": True, "openingBalanceType": "Cr"})
    call("after patch", "GET", f"/ledgers/{party}")
    call("patch system group", "PATCH", f"/ledgers/{cash}",
         json={"name": "Cash in Hand", "group": "Suspense"})
    call("patch taken", "PATCH", f"/ledgers/{rent}",
         json={"name": "Suspense", "group": "Indirect Expenses"})
    call("patch missing", "PATCH", f"/ledgers/{nothing}",
         json={"name": "a", "group": "Suspense"})
    call("patch clerk", "PATCH", f"/ledgers/{rent}", who="clerk",
         json={"name": "Rent", "group": "Indirect Expenses"})
    call("patch foreign", "PATCH", f"/ledgers/{rent}", who=scenario.headers(other, "director"),
         json={"name": "Rent", "group": "Indirect Expenses"})

    call("openings none", "GET", f"/ledgers/{rent}/branch-openings")
    call("opening bad", "PUT", "/ledgers/x/branch-openings/y", json={"zz": 1})
    call("opening bad ids", "PUT", "/ledgers/x/branch-openings/y",
         json={"openingBalance": 1, "openingBalanceType": "Dr"})
    call("opening north", "PUT", f"/ledgers/{rent}/branch-openings/{north}",
         json={"openingBalance": "50", "openingBalanceType": "Dr"})
    call("opening main", "PUT", f"/ledgers/{rent}/branch-openings/{main}",
         json={"openingBalance": 20, "openingBalanceType": "Cr"})
    call("opening change", "PUT", f"/ledgers/{rent}/branch-openings/{main}",
         json={"openingBalance": 25, "openingBalanceType": "Cr"})
    call("openings", "GET", f"/ledgers/{rent}/branch-openings")
    call("openings clerk", "GET", f"/ledgers/{rent}/branch-openings", who="clerk")
    call("opening clerk main", "PUT", f"/ledgers/{rent}/branch-openings/{main}", who="clerk",
         json={"openingBalance": 1, "openingBalanceType": "Dr"})
    call("opening foreign branch", "PUT", f"/ledgers/{rent}/branch-openings/{other['branch']}",
         json={"openingBalance": 1, "openingBalanceType": "Dr"})
    call("opening missing ledger", "PUT", f"/ledgers/{nothing}/branch-openings/{main}",
         json={"openingBalance": 1, "openingBalanceType": "Dr"})
    call("opening remove", "PUT", f"/ledgers/{rent}/branch-openings/{main}",
         json={"openingBalance": 0, "openingBalanceType": "Dr"})

    def voucher(step, kind, date, lines, **extra):
        body = {"voucherType": kind, "voucherDate": date,
                "lines": [{"ledgerAccountId": a, **({"debit": d} if d else {}),
                           **({"credit": c} if c else {})} for a, d, c in lines], **extra}
        found = call(step, "POST", "/vouchers", json=body)
        return (found.get("data") or {}).get("id")

    call("voucher empty", "POST", "/vouchers", json={})
    call("voucher types", "POST", "/vouchers", json={
        "voucherType": "x", "voucherDate": "x", "lines": [{"ledgerAccountId": 1, "debit": -1}],
        "instrument": "y", "post": "a", "branchId": "b"})
    call("voucher bad line", "POST", "/vouchers", json={
        "voucherType": "Journal", "voucherDate": "2026-05-01", "lines": [1, 2]})
    voucher("unbalanced", "Journal", "2026-05-01", [(cash, 5, 0), (rent, 0, 4)])
    voucher("both sides", "Journal", "2026-05-01", [(cash, 5, 5), (rent, 0, 4)])
    voucher("no amount", "Journal", "2026-05-01", [(cash, 0, 0), (rent, 0, 4)])
    voucher("wrong shape", "Receipt", "2026-05-01", [(rent, 5, 0), (sales, 0, 5)])
    voucher("foreign ledger", "Journal", "2026-05-01", [(cash, 5, 0), (nothing, 0, 5)])
    sale = voucher("sale posted", "Sales", "2026-05-02", [(cash, 1180, 0), (sales, 0, 1180)],
                   post=True, narration="counter", branchId=north)
    draft = voucher("draft", "Payment", "2026-05-03", [(rent, 40, 0), (bank, 0, 40)],
                    referenceNo="CHQ-001", referenceDate="2026-05-03", instrument="Cheque")
    buy = voucher("purchase", "Purchase", "2026-05-04", [(purchase, 300, 0), (party, 0, 300)],
                  post=True)
    voucher("to debtor", "Sales", "2026-02-10", [(debtor, 70, 0), (sales, 0, 70)], post=True)
    odd = voucher("suspense", "Receipt", "2026-05-05", [(bank, 15, 0), (suspense, 0, 15)],
                  post=True, referenceNo="UTR-77")
    voucher("old draft", "Journal", "2026-04-01", [(rent, 1, 0), (cash, 0, 1)])
    voucher("clerk main", "Journal", "2026-05-01", [(rent, 1, 0), (cash, 0, 1)])
    call("voucher clerk other branch", "POST", "/vouchers", who="clerk", json={
        "voucherType": "Journal", "voucherDate": "2026-05-01", "branchId": main,
        "lines": [{"ledgerAccountId": rent, "debit": 1}, {"ledgerAccountId": cash, "credit": 1}]})

    call("vouchers", "GET", "/vouchers")
    call("vouchers filtered", "GET",
         f"/vouchers?from=2026-05-01&to=2026-05-04&voucherType=Payment&status=Draft"
         f"&ledgerAccountId={bank}&search=chq&verified=false&limit=5")
    call("vouchers limit", "GET", "/vouchers?limit=2")
    call("vouchers bad", "GET", "/vouchers?limit=0&status=x&from=q&verified=true&a=1")
    call("vouchers clerk", "GET", "/vouchers", who="clerk")
    call("vouchers clerk main", "GET", f"/vouchers?branchId={main}", who="clerk")
    call("voucher get", "GET", f"/vouchers/{sale}")
    call("voucher get draft clerk", "GET", f"/vouchers/{draft}", who="clerk")
    call("voucher get missing", "GET", f"/vouchers/{nothing}")
    call("voucher get foreign", "GET", f"/vouchers/{sale}",
         who=scenario.headers(other, "director"))

    call("update bad both", "PATCH", "/vouchers/abc", json={"zz": 1})
    call("update posted", "PATCH", f"/vouchers/{sale}", json={"narration": "z"})
    call("update narration", "PATCH", f"/vouchers/{draft}", json={"narration": "rent may"})
    call("update lines", "PATCH", f"/vouchers/{draft}", json={
        "voucherDate": "2026-05-06", "referenceNo": None, "instrument": None,
        "lines": [{"ledgerAccountId": rent, "debit": 45, "narration": "r"},
                  {"ledgerAccountId": bank, "credit": 45}]})
    call("update shape", "PATCH", f"/vouchers/{draft}", json={
        "lines": [{"ledgerAccountId": rent, "debit": 45}, {"ledgerAccountId": sales, "credit": 45}]})
    call("post", "POST", f"/vouchers/{draft}/post")
    call("post again", "POST", f"/vouchers/{draft}/post")
    call("post missing", "POST", f"/vouchers/{nothing}/post")
    call("verify own", "POST", f"/vouchers/{draft}/verify", json={})
    call("verify", "POST", f"/vouchers/{draft}/verify", who="checker", json={"notes": " ok "})
    call("verify bad both", "POST", "/vouchers/abc/verify", json={"notes": 1})
    call("cancel blank", "POST", f"/vouchers/{buy}/cancel", json={"reason": "  "})
    call("cancel empty", "POST", f"/vouchers/{buy}/cancel", json={})
    spare = voucher("spare", "Journal", "2026-05-07", [(rent, 2, 0), (cash, 0, 2)])
    call("verify draft", "POST", f"/vouchers/{spare}/verify", who="checker", json={})
    call("cancel", "POST", f"/vouchers/{spare}/cancel", json={"reason": " dup "})
    call("cancel again", "POST", f"/vouchers/{spare}/cancel", json={"reason": "x"})
    call("post cancelled", "POST", f"/vouchers/{spare}/post")

    call("delete system", "DELETE", f"/ledgers/{cash}")
    call("delete used", "DELETE", f"/ledgers/{party}")
    temp = call("ledger temp", "POST", "/ledgers",
                json={"name": "Temp", "group": "Suspense"})["data"]["id"]
    call("delete", "DELETE", f"/ledgers/{temp}")
    call("delete again", "DELETE", f"/ledgers/{temp}")

    period = "from=2026-04-01&to=2026-06-30"
    call("audit", "GET", f"/voucher-audit?{period}")
    call("audit bad", "GET", "/voucher-audit?from=1")
    call("day book", "GET", f"/books/day-book?{period}")
    call("day book typed", "GET", f"/books/day-book?{period}&voucherType=Sales&branchId={north}")
    call("day book clerk", "GET", f"/books/day-book?{period}", who="clerk")
    call("day book bad", "GET", "/books/day-book?voucherType=q&branchId=z")
    call("entry book", "GET", f"/books/entry-book?{period}&voucherType=Payment")
    call("entry book bad", "GET", "/books/entry-book")
    call("statement", "GET", f"/books/ledger-statement?{period}&ledgerAccountId={cash}")
    call("statement rent north", "GET",
         f"/books/ledger-statement?{period}&ledgerAccountId={rent}&branchId={north}")
    call("statement missing", "GET",
         f"/books/ledger-statement?{period}&ledgerAccountId={nothing}")
    call("cash bank", "GET", f"/books/cash-bank?{period}")
    call("duties", "GET", f"/books/duties-and-taxes?{period}")
    call("debtors", "GET", "/books/outstandings?side=debtors&asOn=2026-06-30")
    call("creditors", "GET", "/books/outstandings?side=creditors&asOn=2026-06-30")
    call("outstandings bad", "GET", "/books/outstandings?asOn=1")
    call("trial", "GET", "/final/trial-balance?asOn=2026-06-30")
    call("trial from", "GET",
         "/final/trial-balance?asOn=2026-06-30&from=2026-05-01&includeZeroBalances=")
    call("trial bad", "GET", "/final/trial-balance?asOn=q")
    call("summary", "GET", "/final/group-summary?asOn=2026-06-30")
    call("accounts", "GET", "/final/accounts?financialYear=2026-27")
    call("accounts range", "GET", "/final/accounts?from=2026-05-01&to=2026-05-31")
    call("accounts bad year", "GET", "/final/accounts?financialYear=2026")
    call("ratios", "GET", "/final/ratios?financialYear=2026-27")
    call("cash flow", "GET", "/final/cash-flow?financialYear=2026-27")
    call("year", "GET", "/final/financial-year?date=2026-03-31")
    call("year today", "GET", "/final/financial-year")
    call("year bad", "GET", "/final/financial-year?date=soon")

    call("import empty", "POST", "/bank/import", json={})
    call("import row faults", "POST", "/bank/import", json={
        "ledgerAccountId": bank, "rows": [{"statementDate": "x", "withdrawal": -1, "zz": 1}]})
    call("import not bank", "POST", "/bank/import", json={
        "ledgerAccountId": cash, "rows": [{"statementDate": "2026-05-05", "description": "a"}]})
    call("import missing", "POST", "/bank/import", json={
        "ledgerAccountId": nothing, "rows": [{"statementDate": "2026-05-05", "description": "a"}]})
    call("import both", "POST", "/bank/import", json={
        "ledgerAccountId": bank,
        "rows": [{"statementDate": "2026-05-05", "description": "a", "withdrawal": 1,
                  "deposit": 1}]})
    rows = [{"statementDate": "2026-05-05", "description": "UTR", "referenceNo": "77",
             "deposit": "15", "runningBalance": -30},
            {"statementDate": "2026-05-06", "description": "chq", "withdrawal": 45,
             "runningBalance": -30},
            {"statementDate": "2026-05-20", "description": "fee", "withdrawal": 3}]
    call("import", "POST", "/bank/import", json={"ledgerAccountId": bank, "rows": rows})
    call("import again", "POST", "/bank/import", json={
        "ledgerAccountId": bank,
        "rows": [rows[0], {"statementDate": "2026-05-21", "description": "new", "deposit": 1}]})
    lines = call("lines", "GET", f"/bank/statement-lines?ledgerAccountId={bank}")["data"]
    call("lines filtered", "GET", f"/bank/statement-lines?ledgerAccountId={bank}"
         "&from=2026-05-06&to=2026-05-20&matchStatus=Unmatched")
    call("lines bad", "GET", "/bank/statement-lines?matchStatus=q")
    recon = call("reconciliation", "GET",
                 f"/bank/reconciliation?ledgerAccountId={bank}&{period}")["data"]
    call("reconciliation bad", "GET", "/bank/reconciliation")
    pairs = {s["statementLineId"]: s["voucherLineId"] for s in recon["suggestions"]}
    deposit, cheque, fee = lines[0]["id"], lines[1]["id"], lines[2]["id"]
    call("match empty", "POST", "/bank/match", json={})
    call("match wrong amount", "POST", "/bank/match",
         json={"statementLineId": fee, "voucherLineId": pairs[deposit]})
    call("match missing", "POST", "/bank/match",
         json={"statementLineId": fee, "voucherLineId": nothing})
    call("match", "POST", "/bank/match",
         json={"statementLineId": deposit, "voucherLineId": pairs[deposit]})
    call("match again", "POST", "/bank/match",
         json={"statementLineId": deposit, "voucherLineId": pairs[deposit]})
    call("match dated", "POST", "/bank/match", json={
        "statementLineId": cheque, "voucherLineId": pairs[cheque], "clearedDate": "2026-05-09"})
    call("reconciled", "GET", f"/bank/reconciliation?ledgerAccountId={bank}&{period}")
    call("ignore matched", "POST", f"/bank/statement-lines/{deposit}/ignore",
         json={"reason": "x"})
    call("ignore blank", "POST", f"/bank/statement-lines/{fee}/ignore", json={"reason": " "})
    call("ignore bad both", "POST", "/bank/statement-lines/q/ignore", json={})
    call("ignore", "POST", f"/bank/statement-lines/{fee}/ignore", json={"reason": "bank fee"})
    call("ignore foreign", "POST", f"/bank/statement-lines/{fee}/ignore",
         who=scenario.headers(other, "director"), json={"reason": "x"})
    call("unmatch", "POST", f"/bank/statement-lines/{deposit}/unmatch")
    call("unmatch ignored", "POST", f"/bank/statement-lines/{fee}/unmatch")
    call("unmatch missing", "POST", f"/bank/statement-lines/{nothing}/unmatch")
    call("lines after", "GET", f"/bank/statement-lines?ledgerAccountId={bank}")
    assert odd
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_pharmacy_accounting(results):
    for step in ("ledgers", "ledger create", "sale posted", "post", "verify", "audit", "statement",
                 "accounts", "ratios", "cash flow", "import", "reconciliation", "match"):
        assert results[step][0] in (200, 201), (step, results[step])
    assert results["voucher get foreign"][0] == 404
    assert results["groups no permission"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report
