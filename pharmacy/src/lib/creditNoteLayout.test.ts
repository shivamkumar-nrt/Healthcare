import assert from "node:assert/strict";
import test from "node:test";

import {
  againstInvoiceText,
  buildCreditNotePrintModel,
  creditNoteColumns,
  creditNoteDocumentHtml,
  creditNoteFileName,
  creditNoteSettlementRows,
} from "./creditNoteLayout";

const payload = {
  creditNoteId: "cn-1",
  noteNumber: "DW1/CN/2026-27/000004",
  noteDate: "2026-10-22",
  financialYear: "2026-27",
  issuedAt: "2026-10-22T09:15:00.000Z",
  saleId: "sale-1",
  originalInvoiceNumber: "DW1/2026-27/000123",
  originalInvoiceDate: "2026-10-18",
  counterName: "OPD Counter",
  supplier: {
    tradeName: "Twacha Pharmacy",
    legalName: "Twacha Health Pvt Ltd",
    gstin: "07ABCDE1234F1Z5",
    stateCode: "07",
    address: "12 Main Road, Delhi",
    drugLicenceForms: [{ form: "20", number: "DL-1" }],
  },
  buyer: { name: "Ravi Kumar", mobile: "9876543210", patientNumber: "P-9" },
  lines: [
    {
      serial: 1,
      medicineName: "Paracetamol 500",
      batchNo: "B-77",
      expiryDate: "2027-08-31",
      hsnCode: "30049099",
      salesUnitLabel: "Tablet",
      qty: 10,
      rate: "2.24",
      taxableValue: "20",
      gstPercent: "12",
      cgstAmount: "1.2",
      sgstAmount: "1.2",
      igstAmount: 0,
      cessAmount: 0,
      totalAmount: "22.4",
    },
  ],
  totals: {
    taxableValue: "20",
    cgstAmount: "1.2",
    sgstAmount: "1.2",
    igstAmount: 0,
    cessAmount: 0,
    taxAmount: "2.4",
    roundOffAmount: 0,
    totalAmount: "22.4",
  },
  refund: { method: "Adjust against due", refundedAmount: 10, adjustedAgainstDueAmount: 12.4, outstandingAmount: 0 },
  isInterState: false,
  reason: "Damaged packaging",
  preparedBy: "Asha Verma",
};

test("a credit note reads as the bill it reverses: same letterhead, its own number and date", () => {
  const model = buildCreditNotePrintModel(payload);
  assert.equal(model.noteNumber, "DW1/CN/2026-27/000004");
  assert.equal(model.noteDate, "22/10/2026");
  assert.equal(model.sheet.reference, "DW1/CN/2026-27/000004");
  assert.equal(model.sheet.seller.name, "Twacha Pharmacy");
  assert.equal(model.sheet.seller.legalName, "Twacha Health Pvt Ltd");
  assert.deepEqual(model.sheet.seller.drugLicences, ["DL-1 (20)"]);
  assert.equal(model.sheet.buyer.name, "Ravi Kumar");
  assert.equal(model.originalInvoiceNumber, "DW1/2026-27/000123");
  assert.equal(model.originalInvoiceDate, "18/10/2026");
  assert.equal(againstInvoiceText(model), "DW1/2026-27/000123 dated 18/10/2026");
});

test("returned lines keep batch, expiry, qty, rate and the GST split as stored", () => {
  const { sheet, totals } = buildCreditNotePrintModel(payload);
  const [line] = sheet.lines;
  assert.equal(line.batchNo, "B-77");
  assert.equal(line.expiry, "08/27");
  assert.equal(line.qty, 10);
  assert.equal(line.rate, 2.24);
  assert.equal(line.cgst, 1.2);
  assert.equal(line.sgst, 1.2);
  assert.equal(line.amount, 22.4);
  assert.deepEqual(sheet.gstSummary.map((row) => [row.ratePercent, row.taxable, row.totalTax]), [[12, 20, 2.4]]);
  assert.deepEqual(totals, { taxable: 20, cgst: 1.2, sgst: 1.2, igst: 0, cess: 0, totalTax: 2.4, roundOff: 0, total: 22.4 });
  assert.match(sheet.amountInWords, /Twenty Two/);
});

test("settlement names what was set off, what was paid back and what is still owed", () => {
  const model = buildCreditNotePrintModel(payload);
  assert.deepEqual(creditNoteSettlementRows(model), [
    { label: "Adjusted against bill due", amount: 12.4 },
    { label: "Refunded", amount: 10 },
  ]);

  const cash = buildCreditNotePrintModel({
    ...payload,
    refund: { method: "Cash", refundedAmount: 5, adjustedAgainstDueAmount: 0 },
  });
  // Without an outstanding figure from the server, it is what the payments leave.
  assert.equal(cash.refund.outstanding, 17.4);
  assert.deepEqual(creditNoteSettlementRows(cash), [
    { label: "Refunded by Cash", amount: 5 },
    { label: "Refund pending", amount: 17.4 },
  ]);

  const unsettled = buildCreditNotePrintModel({
    ...payload,
    totals: { ...payload.totals, totalAmount: 0 },
    refund: { method: "UPI", refundedAmount: 0, adjustedAgainstDueAmount: 0, outstandingAmount: 0 },
  });
  assert.deepEqual(creditNoteSettlementRows(unsettled), [{ label: "Refund method: UPI", amount: null }]);
});

test("A4 splits CGST/SGST (or IGST) per line; A5 gives one GST amount", () => {
  const a4 = creditNoteColumns("A4", { isInterState: false, taxLabel: "GST" }).map((column) => column.key);
  assert.deepEqual(a4, ["serial", "product", "batch", "expiry", "qty", "rate", "taxable", "gstPercent", "cgst", "sgst", "amount"]);
  const inter = creditNoteColumns("A4", { isInterState: true, taxLabel: "GST" }).map((column) => column.key);
  assert.ok(inter.includes("igst") && !inter.includes("cgst"));
  const a5 = creditNoteColumns("A5", { isInterState: false, taxLabel: "VAT" });
  assert.ok(a5.some((column) => column.key === "gstAmount" && column.label === "VAT"));
  assert.ok(!a5.some((column) => column.key === "cgst"));
});

test("the print document carries the paper rule, the stylesheet and an escaped title", () => {
  const thermal = creditNoteDocumentHtml({
    title: "Credit note <A&B>",
    paperHtml: '<div class="inv-paper">x</div>',
    css: ".inv-paper{color:#000}",
    format: "THERMAL_80",
    heightMm: 120,
  });
  assert.match(thermal, /^<!doctype html>/);
  assert.match(thermal, /<title>Credit note &lt;A&amp;B&gt;<\/title>/);
  assert.match(thermal, /@page \{ size: 80mm 130mm; margin: 0; \}/);
  assert.match(thermal, /\.inv-paper\{color:#000\}/);
  assert.match(thermal, /<div class="inv-paper">x<\/div>/);

  const a4 = creditNoteDocumentHtml({ title: "t", paperHtml: "", css: "", format: "A4", heightMm: 999 });
  assert.match(a4, /@page \{ size: A4 portrait; margin: 8mm; \}/);
});

test("the file name has no path separators", () => {
  assert.equal(creditNoteFileName("DW1/CN/2026-27/000004"), "DW1-CN-2026-27-000004");
  assert.equal(creditNoteFileName(""), "credit-note");
});

// The slip said "Refunded" with no method on a return set off against the
// bill's due, when the rest had gone back by UPI: the payouts say how.
test("settlement names the paid-back method on a note set off against the due", () => {
  const model = buildCreditNotePrintModel({
    ...payload,
    refund: {
      method: "Adjust against due",
      paidBackMethods: ["UPI"],
      refundedAmount: 10,
      adjustedAgainstDueAmount: 12.4,
      outstandingAmount: 0,
    },
  });
  assert.deepEqual(model.refund.paidBackMethods, ["UPI"]);
  assert.deepEqual(creditNoteSettlementRows(model), [
    { label: "Adjusted against bill due", amount: 12.4 },
    { label: "Refunded by UPI", amount: 10 },
  ]);

  // Paid in two goes, two ways; the note's own method is not one of them.
  const split = buildCreditNotePrintModel({
    ...payload,
    refund: { method: "Cash", paidBackMethods: ["Cash", "UPI"], refundedAmount: 10, adjustedAgainstDueAmount: 0 },
  });
  assert.equal(creditNoteSettlementRows(split)[0].label, "Refunded by Cash + UPI");
});
