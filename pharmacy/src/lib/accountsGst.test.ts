import assert from "node:assert/strict";
import test from "node:test";

import {
  creditNoteOutstanding,
  creditNoteTotals,
  dutiesSide,
  inputBySupplier,
  outwardInvoices,
  purchaseReturnOpen,
  purchaseReturnTotals,
  rateWiseOutward,
  sumHeads,
  totalTax,
} from "./accountsGst";
import type {
  Gstr1,
  LedgerBalanceRow,
  PurchaseRegisterRow,
  PurchaseReturnNote,
  SalesCreditNote,
} from "./api/accountsApi";

const rate = (ratePercent: number, taxableValue: number, cgst: number, sgst: number, igst = 0) => ({
  ratePercent,
  taxableValue,
  cgst,
  sgst,
  igst,
  cess: 0,
});

test("tax heads add up even when the API sends numerics as strings", () => {
  const heads = sumHeads([
    { taxableValue: "100.50", cgst: "6.03", sgst: "6.03", igst: 0, cess: 0 },
    { taxableValue: 200, cgst: 12, sgst: 12, igst: "0", cess: null },
  ]);
  assert.deepEqual(heads, { taxableValue: 300.5, cgst: 18.03, sgst: 18.03, igst: 0, cess: 0 });
  assert.equal(totalTax(heads), 36.06);
});

function purchase(partial: Partial<PurchaseRegisterRow>): PurchaseRegisterRow {
  return {
    supplierName: "Cipla",
    supplierGstin: "27AAACC1206D1ZK",
    invoiceNumber: "INV-1",
    invoiceDate: "2026-09-01",
    taxableValue: 1000,
    igst: 0,
    cgst: 60,
    sgst: 60,
    cess: 0,
    totalAmount: 1120,
    itcEligible: true,
    itcIneligibleReason: null,
    ...partial,
  };
}

test("input tax is grouped by GSTIN, and unregistered suppliers stay apart by name", () => {
  const rows = inputBySupplier([
    purchase({}),
    purchase({ supplierGstin: "27aaacc1206d1zk ", invoiceNumber: "INV-2", taxableValue: 500, cgst: 30, sgst: 30, totalAmount: 560 }),
    purchase({ supplierName: "Local Agency", supplierGstin: null, cgst: 0, sgst: 0, totalAmount: 1000 }),
    purchase({ supplierName: "Other Agency", supplierGstin: "", cgst: 0, sgst: 0, igst: 5, totalAmount: 1005 }),
  ]);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].supplierGstin, "27AAACC1206D1ZK");
  assert.equal(rows[0].invoiceCount, 2);
  assert.equal(rows[0].cgst, 90);
  assert.equal(rows[0].totalAmount, 1680);
  assert.deepEqual(rows.slice(1).map((row) => row.supplierName).sort(), ["Local Agency", "Other Agency"]);
});

function ledger(name: string, periodDebit: number, periodCredit: number, closingNetDebit: number): LedgerBalanceRow {
  return {
    ledgerAccountId: name,
    name,
    code: null,
    group: "Duties & Taxes",
    nature: "Liability",
    openingDebit: 0,
    openingCredit: 0,
    periodDebit,
    periodCredit,
    closingNetDebit,
    closingDebit: Math.max(0, closingNetDebit),
    closingCredit: Math.max(0, -closingNetDebit),
  };
}

test("duties and taxes are split the way the API splits them: by the ledger's name", () => {
  const duties = {
    rows: [
      ledger("Input CGST", 600, 0, 600),
      ledger("Input SGST", 600, 100, 500),
      ledger("Output CGST", 0, 900, -900),
      ledger("TDS Payable", 0, 50, -50),
    ],
  };
  const input = dutiesSide(duties, "input");
  assert.deepEqual(input.rows.map((row) => row.name), ["Input CGST", "Input SGST"]);
  assert.equal(input.periodDebit, 1200);
  assert.equal(input.periodCredit, 100);
  assert.equal(input.closingNetDebit, 1100);
  assert.deepEqual(dutiesSide(duties, "output").rows.map((row) => row.name), ["Output CGST"]);
  assert.equal(dutiesSide(null, "input").rows.length, 0);
});

const gstr1: Pick<Gstr1, "b2b" | "b2cs" | "cdnr" | "cdnur"> = {
  b2b: [
    {
      buyerGstin: "27AAAAA0000A1Z5",
      buyerName: "City Nursing Home",
      invoices: [
        {
          invoiceNumber: "PH/0001",
          invoiceDate: "2026-09-02",
          invoiceValue: 1680,
          placeOfSupply: "27",
          reverseCharge: "N",
          invoiceType: "Regular",
          items: [rate(12, 1000, 60, 60), rate(5, 500, 12.5, 12.5)],
        },
      ],
    },
  ],
  b2cs: [
    { supplyType: "INTRA", placeOfSupply: "27", ...rate(12, 2000, 120, 120) },
    { supplyType: "INTER", placeOfSupply: "29", ...rate(12, 100, 0, 0, 12) },
  ],
  cdnr: [],
  cdnur: [
    {
      buyerGstin: null,
      buyerName: "Walk-in",
      noteNumber: "CN/1",
      noteDate: "2026-09-05",
      noteType: "C",
      originalInvoiceNumber: "PH/0009",
      originalInvoiceDate: "2026-09-01",
      placeOfSupply: "27",
      noteValue: 224,
      items: [rate(12, 200, 12, 12)],
    },
    {
      buyerGstin: null,
      buyerName: "Walk-in",
      noteNumber: "DN/1",
      noteDate: "2026-09-06",
      noteType: "D",
      originalInvoiceNumber: "PH/0010",
      originalInvoiceDate: "2026-09-01",
      placeOfSupply: "27",
      noteValue: 105,
      items: [rate(5, 100, 2.5, 2.5)],
    },
  ],
};

test("outward supply is summed by rate across B2B and B2C, net of notes at their own rate", () => {
  const { rows, totals } = rateWiseOutward(gstr1);
  assert.deepEqual(rows.map((row) => row.ratePercent), [5, 12]);

  const twelve = rows[1];
  assert.equal(twelve.outward.taxableValue, 3100);
  assert.equal(twelve.outward.cgst, 180);
  assert.equal(twelve.outward.igst, 12);
  // The credit note takes 200 of taxable and 24 of tax back off 12%.
  assert.equal(twelve.notes.taxableValue, 200);
  assert.equal(twelve.net.taxableValue, 2900);
  assert.equal(twelve.net.cgst, 168);

  // A debit note raises the 5% line rather than lowering it.
  const five = rows[0];
  assert.equal(five.notes.taxableValue, -100);
  assert.equal(five.net.taxableValue, 600);
  assert.equal(five.net.sgst, 15);

  assert.equal(totals.outward.taxableValue, 3600);
  assert.equal(totals.net.taxableValue, 3500);
});

test("an empty or missing return gives an empty table, not a crash", () => {
  assert.deepEqual(rateWiseOutward(null).rows, []);
  assert.deepEqual(outwardInvoices(undefined), []);
});

test("B2B invoices flatten to one register row each, with their tax summed", () => {
  const rows = outwardInvoices(gstr1);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].invoiceNumber, "PH/0001");
  assert.equal(rows[0].taxableValue, 1500);
  assert.equal(rows[0].cgst, 72.5);
  assert.equal(rows[0].rates, "12%, 5%");
});

function creditNote(partial: Partial<SalesCreditNote>): SalesCreditNote {
  return {
    id: "cn",
    noteNumber: "CRN/1",
    noteDate: "2026-09-01",
    originalInvoiceNumber: null,
    originalInvoiceDate: null,
    patientId: null,
    customerName: "Walk-in",
    buyerGstin: null,
    reason: null,
    taxableValue: "200.00",
    cgstAmount: "12.00",
    sgstAmount: "12.00",
    igstAmount: "0.00",
    cessAmount: "0.00",
    totalAmount: "224.00",
    refundMethod: null,
    refundedAmount: "0.00",
    adjustedAgainstDueAmount: "0.00",
    notes: null,
    ...partial,
  };
}

test("what is owed on a credit note is its value less refunds and set-offs", () => {
  assert.equal(creditNoteOutstanding(creditNote({})), 224);
  assert.equal(creditNoteOutstanding(creditNote({ refundedAmount: "100", adjustedAgainstDueAmount: "24" })), 100);
  // Never negative, even if the figures overshoot.
  assert.equal(creditNoteOutstanding(creditNote({ refundedAmount: "300" })), 0);
});

test("credit note totals add value, tax reversed, refunded and owed", () => {
  const totals = creditNoteTotals([creditNote({}), creditNote({ refundedAmount: "224" })]);
  assert.equal(totals.count, 2);
  assert.equal(totals.value, 448);
  assert.equal(totals.refunded, 224);
  assert.equal(totals.outstanding, 224);
  assert.equal(totals.heads.cgst, 24);
});

function purchaseReturn(partial: Partial<PurchaseReturnNote>): PurchaseReturnNote {
  return {
    id: "pr",
    noteNumber: "DN/2026-27/000001",
    noteDate: "2026-09-01",
    supplierId: "s",
    supplier: { id: "s", name: "Cipla" },
    supplierGstin: null,
    supplierInvoiceNo: null,
    reason: "Damaged",
    status: "Sent",
    taxableValue: "1000",
    cgstAmount: "60",
    sgstAmount: "60",
    igstAmount: "0",
    totalAmount: "1120",
    settledAmount: "120",
    notes: null,
    ...partial,
  };
}

test("only sent and settled returns claim anything from the supplier", () => {
  assert.equal(purchaseReturnOpen(purchaseReturn({})), 1000);
  assert.equal(purchaseReturnOpen(purchaseReturn({ status: "Cancelled" })), 0);

  const totals = purchaseReturnTotals([
    purchaseReturn({}),
    purchaseReturn({ status: "Settled", settledAmount: "1120" }),
    purchaseReturn({ status: "Draft" }),
    purchaseReturn({ status: "Cancelled" }),
  ]);
  assert.equal(totals.count, 4);
  assert.equal(totals.value, 2240);
  assert.equal(totals.open, 1000);
  assert.equal(totals.heads.cgst, 120);
});
