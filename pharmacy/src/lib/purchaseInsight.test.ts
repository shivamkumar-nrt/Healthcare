import assert from "node:assert/strict";
import test from "node:test";

import { rateAgainstLast, receiptRate, type PurchaseInsightReceipt } from "./purchaseInsight";

const row = (over: Partial<PurchaseInsightReceipt>): PurchaseInsightReceipt => ({
  receiptId: "r",
  receiptCode: "GRN-1",
  receiptDate: "2026-11-01",
  supplierId: null,
  supplierName: null,
  supplierInvoiceNo: null,
  batchNo: null,
  expiryDate: null,
  chargedQty: 1,
  freeQty: 0,
  billRate: 100,
  unitPrice: 90,
  discountPercent: null,
  schemePercent: null,
  mrp: null,
  ...over,
});

test("the receipt rate is the bill's PTR, else what was paid, else hidden", () => {
  assert.equal(receiptRate(row({})), 100);
  assert.equal(receiptRate(row({ billRate: null })), 90);
  assert.equal(receiptRate(row({ billRate: undefined, unitPrice: undefined })), null);
});

test("the keyed rate is compared with the last purchase", () => {
  assert.equal(rateAgainstLast(112.5, row({})), "12.5% above last purchase");
  assert.equal(rateAgainstLast(96, row({})), "4% below last purchase");
  assert.equal(rateAgainstLast(100, row({})), "Same as last purchase");
  assert.equal(rateAgainstLast(100, undefined), null);
  assert.equal(rateAgainstLast(0, row({})), null);
});
