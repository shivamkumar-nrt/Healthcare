import assert from "node:assert/strict";
import test from "node:test";

import {
  entryTypeLabel,
  matchIssueCount,
  mergeOperatorOptions,
  paymentsCsv,
  searchMatches,
} from "./reconciliation";
import type { PaymentRow, PurchaseChecking, PurchaseMatchRow } from "./api/reconciliationApi";

const payment = (overrides: Partial<PaymentRow> = {}): PaymentRow => ({
  id: "pay-1",
  saleId: "sale-1",
  invoiceNumber: "INV/1",
  invoiceDate: "2026-09-20",
  collectedOn: null,
  paymentDate: "2026-09-20",
  method: "Cash",
  amount: 500,
  collected: 500,
  refunded: 0,
  entryType: "Sale",
  referenceNo: null,
  saleKind: "Sale",
  branchId: null,
  branchName: "Main",
  pharmacyId: null,
  pharmacyName: "Counter 1",
  operatorId: "user-1",
  operatorName: "Ravi",
  customerName: "Asha",
  ...overrides,
});

test("entryTypeLabel names an adjustment tender as an adjustment", () => {
  assert.equal(entryTypeLabel({ entryType: "Sale", saleKind: "Sale" }), "At billing");
  assert.equal(entryTypeLabel({ entryType: "Collection", saleKind: "Sale" }), "Due collected");
  assert.equal(entryTypeLabel({ entryType: "Sale", saleKind: "Adjustment" }), "Adjustment");
});

test("paymentsCsv keeps the signed amount and guards formula-like text", () => {
  const csv = paymentsCsv([
    payment(),
    payment({ id: "pay-2", amount: -120.5, entryType: "Refund", customerName: "=HYPERLINK(1)" }),
  ]);
  const lines = csv.split("\r\n");
  assert.equal(lines.length, 3);
  assert.match(lines[0], /^Payment date,Invoice,/);
  assert.match(lines[2], /,-120\.5,/);
  assert.match(lines[2], /'=HYPERLINK\(1\)/);
});

test("mergeOperatorOptions keeps earlier operators and skips unknown ones", () => {
  const first = mergeOperatorOptions([], {
    byOperator: [
      { operatorId: "u2", operatorName: "Zara", count: 1, collected: 1, refunded: 0, net: 1 },
      { operatorId: null, operatorName: "Unknown operator", count: 1, collected: 1, refunded: 0, net: 1 },
      { operatorId: "u1", operatorName: "Asha", count: 1, collected: 1, refunded: 0, net: 1 },
    ],
  });
  assert.deepEqual(first, [
    { id: "u1", name: "Asha" },
    { id: "u2", name: "Zara" },
  ]);
  const narrowed = mergeOperatorOptions(first, {
    byOperator: [{ operatorId: "u1", operatorName: "Asha", count: 1, collected: 1, refunded: 0, net: 1 }],
  });
  assert.equal(narrowed.length, 2);
});

const match = (overrides: Partial<PurchaseMatchRow> = {}): PurchaseMatchRow => ({
  key: "po:1",
  supplierId: "s1",
  supplierName: "Acme Pharma",
  date: "2026-09-05",
  purchaseOrderId: "po-1",
  poCode: "PO-0001",
  purchaseOrderIds: ["po-1"],
  grnIds: ["g1"],
  grnCodes: ["GRN-0007"],
  billId: "b1",
  billCode: "SB-0003",
  supplierBillNo: "ACM/1188",
  billIds: ["b1"],
  billCodes: ["SB-0003"],
  status: "matched",
  poValue: 100,
  receivedValue: 100,
  billedTaxable: 100,
  billedTax: 12,
  expectedTax: 12,
  billedTotal: 112,
  taxUnverifiable: false,
  unbilledGrnCodes: [],
  variance: { qty: 0, rate: 0, tax: 0, amount: 0 },
  lines: [],
  ...overrides,
});

test("searchMatches finds a match by any of its document numbers", () => {
  const rows = [match(), match({ key: "grn:2", supplierName: "Brijwasi", poCode: null, grnCodes: ["GRN-0010"], billCodes: [], supplierBillNo: null })];
  assert.equal(searchMatches(rows, "").length, 2);
  assert.deepEqual(searchMatches(rows, "acm/11").map((row) => row.key), ["po:1"]);
  assert.deepEqual(searchMatches(rows, "grn-0010").map((row) => row.key), ["grn:2"]);
  assert.deepEqual(searchMatches(rows, "brij").map((row) => row.key), ["grn:2"]);
});

test("matchIssueCount leaves clean and partly received matches out", () => {
  const report = {
    totals: {
      documents: 9,
      byStatus: {
        matched: 3,
        partiallyReceived: 1,
        unbilled: 2,
        noInvoiceNo: 1,
        overBilled: 1,
        underBilled: 0,
        billWithoutReceipt: 1,
      },
      receivedValue: 0,
      billedTaxable: 0,
      varianceAmount: 0,
    },
  } satisfies Pick<PurchaseChecking, "totals">;
  assert.equal(matchIssueCount(report), 5);
  assert.equal(matchIssueCount(null), 0);
});
