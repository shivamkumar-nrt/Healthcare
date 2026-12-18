import assert from "node:assert/strict";
import test from "node:test";

import {
  applyQuoteToLines,
  type PosQuote,
  quoteKey,
  quoteRequestFor,
  quoteToCartTotals,
} from "./posQuote";
import type { BilledItem, SellableBatch } from "./posTypes";

/**
 * The counter shows the server's pricing of the cart.
 *
 * Its own arithmetic charged the item's `gstPercent` and rounded once; the
 * invoice charges the tax master's rate and rounds every line. These pin how
 * a quote reaches the screen: which cart it belongs to, and which figures it
 * replaces.
 */

const batch = (medicineId: string): SellableBatch => ({
  id: `${medicineId}:b`,
  medicineId,
  batchId: "b",
  medicineName: medicineId,
  medicineCode: medicineId,
  saltComposition: "",
  manufacturer: "",
  batchNumber: "B1",
  expiryDate: "01/27",
  expiryDateIso: "2027-01-31",
  daysToExpiry: 100,
  isExpired: false,
  rackLocation: "",
  stockQuantity: 10,
  mrp: 15,
  sellingPrice: 12.5,
  unitMrp: 15,
  taxInclusive: false,
  ptr: null,
  gstPercent: 12,
  scheduleCategory: "General",
  prescriptionRequired: false,
  packingLabel: "Unit",
  salesUnitLabel: "Unit",
  hsnCode: "3004",
  maxSafeDiscount: null,
});

const line = (medicineId: string, quantity: number, discountPercent = 0): BilledItem => ({
  key: `${medicineId}-key`,
  batch: batch(medicineId),
  quantity,
  discountPercent,
  unitPrice: 12.5,
  mrpTotal: 12.5 * quantity,
  taxableValue: 0,
  cgstAmount: 0,
  sgstAmount: 0,
  netAmount: 999,
});

const quote: PosQuote = {
  lines: [
    {
      index: 0,
      medicineId: "a",
      qty: 1,
      unitPrice: 12.5,
      grossAmount: 12.5,
      discountAmount: 0,
      taxableValue: 10.59,
      ratePercent: 18,
      cgst: 0.95,
      sgst: 0.95,
      igst: 0,
      cessAmount: 0,
      taxAmount: 1.9,
      lineTotal: 12.49,
    },
  ],
  grossAmount: 12.5,
  discountAmount: 0,
  taxableValue: 10.59,
  cgst: 0.95,
  sgst: 0.95,
  igst: 0,
  cessAmount: 0,
  taxAmount: 1.9,
  subTotal: 12.49,
  roundOff: -0.49,
  deliveryCharge: 0,
  totalAmount: 12,
  itemCount: 1,
  isInterState: false,
  priceIncludesGst: true,
  roundToRupee: true,
  invoiceDate: "2026-09-18",
};

test("asks the server to price exactly the lines on the counter, each from its batch", () => {
  assert.deepEqual(quoteRequestFor([line("a", 2), line("b", 1, 10)], "branch-1"), {
    items: [
      { medicineId: "a", qty: 2, batchId: "b" },
      { medicineId: "b", qty: 1, discountPercent: 10, batchId: "b" },
    ],
    branchId: "branch-1",
  });
});

test("a changed quantity is a different cart, so an older quote does not apply", () => {
  assert.notEqual(quoteKey(quoteRequestFor([line("a", 1)])), quoteKey(quoteRequestFor([line("a", 2)])));
  assert.equal(quoteKey(quoteRequestFor([line("a", 1)])), quoteKey(quoteRequestFor([line("a", 1)])));
});

test("the totals panel shows the server's figures, round-off included", () => {
  const totals = quoteToCartTotals(quote, [line("a", 1)]);
  assert.equal(totals.netPayableTotal, 12);
  assert.equal(totals.netBeforeRound, 12.49);
  assert.equal(totals.roundOff, -0.49);
  assert.equal(totals.taxableValue, 10.59);
  assert.equal(totals.cgstTotal, 0.95);
  assert.equal(totals.lineCount, 1);
});

test("each cart line takes the server's figure for that line", () => {
  const [priced] = applyQuoteToLines([line("a", 1)], quote);
  assert.equal(priced.netAmount, 12.49);
  assert.equal(priced.taxableValue, 10.59);
});

test("a line the quote does not describe keeps its own figures", () => {
  // Same position, different medicine: the quote is for another cart.
  const [unchanged] = applyQuoteToLines([line("z", 1)], quote);
  assert.equal(unchanged.netAmount, 999);
});

test("the bill discount is priced with the cart, and a new one asks again", () => {
  const request = quoteRequestFor([line("a", 1)], null, 5);
  assert.equal(request.discountPercent, 5);
  assert.equal(quoteRequestFor([line("a", 1)]).discountPercent, undefined);
  assert.notEqual(quoteKey(request), quoteKey(quoteRequestFor([line("a", 1)], null, 6)));
});
