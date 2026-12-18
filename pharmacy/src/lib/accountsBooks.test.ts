import assert from "node:assert/strict";
import test from "node:test";

import {
  accountsOfKind,
  balanceSide,
  buildMoneyVoucherLines,
  combineBook,
  matchCandidates,
  normaliseStatementDate,
  parseBankStatementCsv,
  parseStatementAmount,
  registerTotals,
  sortRows,
  splitCsvLine,
  toCsv,
  voucherParties,
} from "./accountsBooks";
import type {
  CashBankAccount,
  CashBankBook,
  LedgerStatementRow,
  ReconcilableBookLine,
  Voucher,
} from "./api/accountsApi";

function row(date: string, debit: number, credit: number, voucherId = `${date}-${debit}-${credit}`): LedgerStatementRow {
  return {
    voucherId,
    voucherNo: voucherId,
    voucherType: debit ? "Receipt" : "Payment",
    date,
    narration: null,
    referenceNo: null,
    againstReference: null,
    debit,
    credit,
    runningNetDebit: 0,
    runningBalance: 0,
    runningSide: "Dr",
  };
}

function account(
  ledgerId: string,
  group: string,
  opening: number,
  rows: LedgerStatementRow[],
): CashBankAccount {
  return {
    ledgerId,
    name: ledgerId,
    group,
    openingDebit: opening > 0 ? opening : 0,
    openingCredit: opening < 0 ? -opening : 0,
    receipts: 0,
    payments: 0,
    closingDebit: 0,
    closingCredit: 0,
    rows,
  };
}

test("a signed net debit reads as a magnitude and a side", () => {
  assert.deepEqual(balanceSide(1250.5), { amount: 1250.5, side: "Dr" });
  assert.deepEqual(balanceSide(-300), { amount: 300, side: "Cr" });
  assert.deepEqual(balanceSide("0"), { amount: 0, side: "Dr" });
});

test("cash and bank accounts are split by their group", () => {
  const book = {
    accounts: [
      account("drawer", "Cash-in-Hand", 0, []),
      account("hdfc", "Bank Accounts", 0, []),
      account("petty", "Cash-in-Hand", 0, []),
    ],
  } as CashBankBook;
  assert.deepEqual(accountsOfKind(book, "cash").map((a) => a.ledgerId), ["drawer", "petty"]);
  assert.deepEqual(accountsOfKind(book, "bank").map((a) => a.ledgerId), ["hdfc"]);
  assert.deepEqual(accountsOfKind(null, "cash"), []);
});

test("one running balance runs across two cash ledgers whose dates interleave", () => {
  const drawer = account("drawer", "Cash-in-Hand", 1000, [
    row("2026-09-01", 500, 0, "a"),
    row("2026-09-03", 0, 200, "c"),
  ]);
  const petty = account("petty", "Cash-in-Hand", 100, [row("2026-09-02", 0, 50, "b")]);

  const view = combineBook([drawer, petty]);

  assert.equal(view.opening, 1100);
  assert.deepEqual(view.rows.map((r) => r.voucherId), ["a", "b", "c"]);
  assert.deepEqual(view.rows.map((r) => r.running), [1600, 1550, 1350]);
  assert.equal(view.receipts, 500);
  assert.equal(view.payments, 250);
  assert.equal(view.closing, 1350);
  assert.equal(view.rows[1].ledgerName, "petty");
});

test("an overdrawn opening carries its sign into the running balance", () => {
  const bank = account("od", "Bank Accounts", -5000, [row("2026-09-01", 2000, 0)]);
  const view = combineBook([bank]);
  assert.equal(view.opening, -5000);
  assert.equal(view.closing, -3000);
});

test("same-day rows keep each ledger's own order", () => {
  const one = account("one", "Cash-in-Hand", 0, [row("2026-09-01", 10, 0, "x1"), row("2026-09-01", 0, 5, "x2")]);
  const two = account("two", "Cash-in-Hand", 0, [row("2026-09-01", 1, 0, "y1")]);
  assert.deepEqual(combineBook([one, two]).rows.map((r) => r.voucherId), ["x1", "x2", "y1"]);
});

test("amounts that arrive as strings are added, not concatenated", () => {
  const drawer = account("d", "Cash-in-Hand", 0, [
    { ...row("2026-09-01", 0, 0), debit: "12.50" as unknown as number },
    { ...row("2026-09-02", 0, 0), debit: "3.00" as unknown as number },
  ]);
  assert.equal(combineBook([drawer]).closing, 15.5);
});

function voucher(partial: Partial<Voucher>): Voucher {
  return {
    id: "v",
    voucherType: "Receipt",
    voucherNo: null,
    voucherDate: "2026-09-01",
    financialYear: "2026-27",
    status: "Posted",
    narration: null,
    referenceNo: null,
    referenceDate: null,
    instrument: null,
    totalDebit: 0,
    totalCredit: 0,
    sourceType: "Manual",
    bookName: "Receipt Book",
    postedAt: null,
    cancelledAt: null,
    cancelReason: null,
    verifiedAt: null,
    verificationNotes: null,
    lines: [],
    ...partial,
  };
}

test("a voucher names its party apart from the cash or bank it went through", () => {
  const line = (ledgerName: string, ledgerGroup: string) => ({
    id: ledgerName,
    lineNo: 1,
    ledgerAccountId: ledgerName,
    ledgerName,
    ledgerGroup,
    debit: 0,
    credit: 0,
    narration: null,
    againstReference: null,
    instrumentNo: null,
    clearedDate: null,
    matchStatus: null,
  });
  const parties = voucherParties(
    voucher({
      lines: [
        line("HDFC Current", "Bank Accounts"),
        line("Cipla Ltd", "Sundry Creditors"),
        line("Sun Pharma", "Sundry Creditors"),
        line("Cipla Ltd", "Sundry Creditors"),
      ],
    }),
  );
  assert.equal(parties.party, "Cipla Ltd, Sun Pharma");
  assert.equal(parties.money, "HDFC Current");
  assert.deepEqual(voucherParties(voucher({ lines: [] })), { party: "—", money: "—" });
});

test("register totals leave cancelled vouchers out of the money", () => {
  const totals = registerTotals([
    voucher({ status: "Posted", totalDebit: 1000 }),
    voucher({ status: "Posted", totalDebit: 250, verifiedAt: "2026-09-02" }),
    voucher({ status: "Draft", totalDebit: 400 }),
    voucher({ status: "Cancelled", totalDebit: 9999 }),
  ]);
  assert.equal(totals.count, 4);
  assert.equal(totals.amount, 1650);
  assert.equal(totals.postedAmount, 1250);
  assert.equal(totals.cancelled, 1);
  assert.equal(totals.draft, 1);
  assert.equal(totals.unverified, 1);
});

test("a receipt debits the money account once and credits each party", () => {
  const built = buildMoneyVoucherLines("Receipt", "cash", [
    { ledgerAccountId: "patient-a", amount: 300 },
    { ledgerAccountId: "patient-b", amount: 200.5 },
  ]);
  assert.equal(built.problem, null);
  assert.equal(built.total, 500.5);
  assert.deepEqual(built.lines, [
    { ledgerAccountId: "cash", debit: 500.5, credit: 0 },
    { ledgerAccountId: "patient-a", debit: 0, credit: 300 },
    { ledgerAccountId: "patient-b", debit: 0, credit: 200.5 },
  ]);
  const debit = built.lines.reduce((sum, line) => sum + line.debit, 0);
  const credit = built.lines.reduce((sum, line) => sum + line.credit, 0);
  assert.equal(debit, credit);
});

test("a payment debits the parties and credits the money account", () => {
  const built = buildMoneyVoucherLines("Payment", "bank", [{ ledgerAccountId: "cipla", amount: 1200, narration: " Bill 42 " }]);
  assert.deepEqual(built.lines, [
    { ledgerAccountId: "cipla", debit: 1200, credit: 0, narration: "Bill 42" },
    { ledgerAccountId: "bank", debit: 0, credit: 1200 },
  ]);
});

test("a money voucher that would mean nothing says why", () => {
  assert.match(buildMoneyVoucherLines("Receipt", "", [{ ledgerAccountId: "p", amount: 1 }]).problem ?? "", /cash or bank/);
  assert.match(buildMoneyVoucherLines("Payment", "cash", []).problem ?? "", /to/);
  assert.match(buildMoneyVoucherLines("Payment", "cash", [{ ledgerAccountId: "", amount: 5 }]).problem ?? "", /ledger/);
  assert.match(buildMoneyVoucherLines("Payment", "cash", [{ ledgerAccountId: "x", amount: 0 }]).problem ?? "", /above zero/);
  assert.match(buildMoneyVoucherLines("Payment", "cash", [{ ledgerAccountId: "cash", amount: 5 }]).problem ?? "", /cancel itself/);
});

function bookLine(partial: Partial<ReconcilableBookLine>): ReconcilableBookLine {
  return {
    voucherLineId: "b",
    voucherNo: null,
    voucherDate: "2026-09-01",
    narration: null,
    instrumentNo: null,
    debit: 0,
    credit: 0,
    clearedDate: null,
    matchStatus: "Unmatched",
    ...partial,
  };
}

test("only book lines of exactly the statement amount are offered, nearest date first", () => {
  const candidates = matchCandidates(
    { withdrawal: 5000, deposit: 0, statementDate: "2026-09-10" },
    [
      bookLine({ voucherLineId: "far", credit: 5000, voucherDate: "2026-09-01" }),
      bookLine({ voucherLineId: "near", credit: 5000, voucherDate: "2026-09-09" }),
      bookLine({ voucherLineId: "wrong-side", debit: 5000, voucherDate: "2026-09-10" }),
      bookLine({ voucherLineId: "off-by-paisa", credit: 5000.01, voucherDate: "2026-09-10" }),
      bookLine({ voucherLineId: "taken", credit: 5000, voucherDate: "2026-09-10", matchStatus: "Matched" }),
    ],
  );
  assert.deepEqual(candidates.map((line) => line.voucherLineId), ["near", "far"]);
});

test("statement dates are read day first, never month first", () => {
  assert.equal(normaliseStatementDate("2026-09-05"), "2026-09-05");
  assert.equal(normaliseStatementDate("05/09/2026"), "2026-09-05");
  assert.equal(normaliseStatementDate("5-9-26"), "2026-09-05");
  assert.equal(normaliseStatementDate("05 Sep 2026"), "2026-09-05");
  assert.equal(normaliseStatementDate("05-Sep-26"), "2026-09-05");
  assert.equal(normaliseStatementDate("31/02/2026"), null);
  assert.equal(normaliseStatementDate("Closing balance"), null);
});

test("statement amounts lose their rupee sign and lakh commas", () => {
  assert.equal(parseStatementAmount("1,23,456.50"), 123456.5);
  assert.equal(parseStatementAmount("₹ 500"), 500);
  assert.equal(parseStatementAmount("2,000.00 Cr"), 2000);
  assert.equal(parseStatementAmount(""), null);
  assert.equal(parseStatementAmount(undefined), null);
});

test("a quoted CSV cell keeps its comma", () => {
  assert.deepEqual(splitCsvLine('05/09/2026,"NEFT, CIPLA ""LTD""",884512'), [
    "05/09/2026",
    'NEFT, CIPLA "LTD"',
    "884512",
  ]);
});

test("a bank export is read from its header, wherever the header sits", () => {
  const csv = [
    "Account No,50200012345678",
    "Statement for September",
    "",
    "Txn Date,Narration,Chq/Ref No,Withdrawal Amt,Deposit Amt,Closing Balance",
    '01/09/2026,"NEFT CIPLA LTD",884512,"15,000.00",,"2,48,500.00"',
    "02/09/2026,UPI COUNTER SALES,,,3200.50,251700.50",
    "03/09/2026,BANK CHARGES,,59,,251641.50",
    ",Closing balance,,,,251641.50",
    "04/09/2026,BROKEN,,10,20,1",
  ].join("\n");

  const parsed = parseBankStatementCsv(csv);

  assert.equal(parsed.rows.length, 3);
  assert.deepEqual(parsed.rows[0], {
    statementDate: "2026-09-01",
    description: "NEFT CIPLA LTD",
    referenceNo: "884512",
    withdrawal: 15000,
    runningBalance: 248500,
  });
  assert.deepEqual(parsed.rows[1], {
    statementDate: "2026-09-02",
    description: "UPI COUNTER SALES",
    deposit: 3200.5,
    runningBalance: 251700.5,
  });
  // Unreadable lines are reported by line number, not dropped silently.
  assert.equal(parsed.errors.length, 2);
  assert.match(parsed.errors[0], /Line 8/);
  assert.match(parsed.errors[1], /Line 9: both/);
});

test("a file with no recognisable header is refused whole", () => {
  const parsed = parseBankStatementCsv("a,b,c\n1,2,3");
  assert.equal(parsed.rows.length, 0);
  assert.match(parsed.errors[0], /header/);
});

test("blanks sort last in both directions", () => {
  const rows = [{ v: 3 }, { v: null }, { v: 1 }, { v: 2 }];
  assert.deepEqual(sortRows(rows, (r) => r.v, "ASC").map((r) => r.v), [1, 2, 3, null]);
  assert.deepEqual(sortRows(rows, (r) => r.v, "DESC").map((r) => r.v), [3, 2, 1, null]);
  const names = [{ n: "item 10" }, { n: "Item 2" }];
  assert.deepEqual(sortRows(names, (r) => r.n, "ASC").map((r) => r.n), ["Item 2", "item 10"]);
});

test("CSV export quotes every cell and uses the given labels", () => {
  const csv = toCsv([{ a: 'He said "hi", twice', b: 2 }], [
    { key: "a", label: "Narration" },
    { key: "b", label: "Amount" },
  ]);
  assert.equal(csv, '"Narration","Amount"\r\n"He said ""hi"", twice","2"');
  assert.equal(toCsv([]), "");
});
