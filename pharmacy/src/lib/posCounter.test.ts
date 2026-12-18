import assert from "node:assert/strict";
import test from "node:test";

import {
  billEditBlock,
  customerNameHint,
  deepestDiscount,
  dueAllowance,
  maxLineQty,
  mobileDigits,
  OVERSELL_CEILING,
  shortfallAfterSale,
  soonerExpiringCount,
  toHeldBillPayload,
} from "./posCounter";
import { readFileSync } from "node:fs";

/**
 * Counter payloads the API used to refuse (18 Sep audit, B3, M1 and M4).
 */

test("the approver list is asked for the deepest line discount", () => {
  assert.equal(deepestDiscount([{ discountPercent: 5 }, { discountPercent: 20 }, { discountPercent: 0 }]), 20);
});

test("a bill without discounts asks for nobody", () => {
  assert.equal(deepestDiscount([]), 0);
  assert.equal(deepestDiscount([{ discountPercent: null }, {}]), 0);
});

test("a held bill carries neither a remark nor a wallet amount", () => {
  const held = toHeldBillPayload({
    customerType: "walkin",
    paymentMethod: "Cash",
    notes: "deliver after 6",
    walletAmount: 120,
    items: [{ medicineId: "med-1", qty: 1 }],
  });
  assert.deepEqual(Object.keys(held).sort(), ["customerType", "items", "notes", "paymentMethod"]);
});

test("holding leaves the checkout payload it was cut from untouched", () => {
  const checkout = { customerType: "walkin", notes: "keep", walletAmount: 50 };
  toHeldBillPayload(checkout);
  assert.equal(checkout.notes, "keep");
  assert.equal(checkout.walletAmount, 50);
});

test("a held bill keeps the remark typed on it", () => {
  assert.equal(toHeldBillPayload({ notes: "deliver after 6" }).notes, "deliver after 6");
});

const batch = (batchId: string, expiryDateIso: string, extra: Partial<{ stockQuantity: number; isExpired: boolean; medicineId: string }> = {}) => ({
  medicineId: "med-1",
  batchId,
  expiryDateIso,
  stockQuantity: 10,
  isExpired: false,
  ...extra,
});

test("picking the earliest-expiring batch is not an override", () => {
  const list = [batch("b1", "2026-11-30"), batch("b2", "2027-03-31")];
  assert.equal(soonerExpiringCount(list, list[0]), 0);
});

test("picking a later batch counts the sellable ones it skips, as the API does", () => {
  const list = [
    batch("b1", "2026-11-30"),
    batch("b2", "2026-12-31", { stockQuantity: 0 }),
    batch("b3", "2027-01-31", { isExpired: true }),
    batch("x1", "2026-10-31", { medicineId: "med-2" }),
    batch("b4", "2027-03-31"),
  ];
  assert.equal(soonerExpiringCount(list, list[4]), 1);
});

test("a batch with no expiry on record is never an override", () => {
  assert.equal(soonerExpiringCount([batch("b1", "2026-11-30")], { medicineId: "med-1", batchId: "b9", expiryDateIso: null }), 0);
});

test("a registered patient may leave a due; a walk-in only when allowed and reachable", () => {
  assert.deepEqual(dueAllowance({ patientId: "p1", phone: "" }, false), { allowed: true });
  const off = dueAllowance({ patientId: null, phone: "9876543210" }, false);
  assert.equal(off.allowed, false);
  const noMobile = dueAllowance({ patientId: null, phone: "98765" }, true);
  assert.equal(noMobile.allowed, false);
  assert.deepEqual(dueAllowance({ patientId: null, phone: "98765-43210" }, true), { allowed: true });
});

test("a line is held to its batch unless the clinic sells beyond stock", () => {
  assert.equal(maxLineQty(12, false), 12);
  assert.equal(maxLineQty(-3, false), 0);
  assert.equal(maxLineQty(0, true), OVERSELL_CEILING);
  assert.equal(shortfallAfterSale(5, 8), 3);
  assert.equal(shortfallAfterSale(10, 8), 0);
  assert.equal(shortfallAfterSale(-2, 1), 1);
});

test("mobile numbers are compared as digits", () => {
  assert.equal(mobileDigits("+91 98765-43210"), "919876543210");
  assert.equal(mobileDigits(null), "");
});

test("a bill can be edited in its own GST month, without returns, paid only with the refund grant", () => {
  const now = new Date(2026, 8, 18, 17, 30);
  const options = { canEditPaid: false, paidHelp: "needs refund", now };
  const bill = { kind: "Sale", hasCreditNotes: false, paymentStatus: "Partial", invoiceDate: "2026-09-02" };

  assert.equal(billEditBlock(bill, options), null);
  assert.equal(billEditBlock({ ...bill, paymentStatus: "Paid" }, options), "needs refund");
  assert.equal(billEditBlock({ ...bill, paymentStatus: "Paid" }, { ...options, canEditPaid: true }), null);
  assert.match(billEditBlock({ ...bill, hasCreditNotes: true }, options) ?? "", /returns/);
  assert.match(billEditBlock({ ...bill, invoiceDate: "2026-08-31" }, options) ?? "", /earlier GST month/);
  assert.match(billEditBlock({ ...bill, kind: "Adjustment" }, options) ?? "", /Only a sale/);
  // Falls back to when the bill was created.
  assert.equal(billEditBlock({ ...bill, invoiceDate: null, createdAt: "2026-09-18T06:00:00.000Z" }, options), null);
});

test("the remark box stops at what Hold and Checkout accept", () => {
  const source = readFileSync(new URL("../components/SalesPOSView.tsx", import.meta.url), "utf8");
  assert.match(source, /id="pos-remark"[\s\S]{0,60}maxLength=\{500\}/);
});

// QA Pharmacy #4: "how do I add a walk-in customer's name?" The Customer name
// box takes any name without a patient record; the hint under it says so.
test("the customer name box says a walk-in's name can just be typed", () => {
  assert.equal(
    customerNameHint({ name: "", isPatientPicked: false }),
    "Walk-in? Type the name (and mobile) - no registration needed.",
  );
  assert.equal(
    customerNameHint({ name: "  ramesh ", isPatientPicked: false }),
    "Bills as walk-in RAMESH - printed on the invoice.",
  );
  assert.equal(customerNameHint({ name: "Ramesh", isPatientPicked: true }), null);
});

test("the hint is shown under the Customer name box", () => {
  const source = readFileSync(new URL("../components/SalesPOSView.tsx", import.meta.url), "utf8");
  assert.match(source, /<Field\s+id="pos-name"\s+label="Customer name"\s+hint=\{customerNameHint\(/);
});
