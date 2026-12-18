import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import { money } from "./format";
import {
  clampReturnQty,
  dueAdjustment,
  paidBackText,
  refundMethodsFor,
  returnableQty,
  returnTotals,
  unitReturnValue,
} from "./posReturn";

/**
 * A return is credited at the price the customer paid (net of discount, with
 * GST), and only for what earlier returns have not already taken back.
 */

const line = { id: "l1", qty: 10, totalAmount: 1343.2, taxableValue: 1199.29, returnedQty: 3 };

test("only what earlier returns left can be returned", () => {
  assert.equal(returnableQty(line), 7);
  assert.equal(returnableQty({ ...line, returnedQty: undefined }), 10);
  assert.equal(returnableQty({ ...line, returnedQty: 12 }), 0);
});

test("a typed quantity is held to whole units within what is returnable", () => {
  assert.equal(clampReturnQty(line, "4"), 4);
  assert.equal(clampReturnQty(line, 9), 7);
  assert.equal(clampReturnQty(line, 2.7), 2);
  assert.equal(clampReturnQty(line, -1), 0);
  assert.equal(clampReturnQty(line, "abc"), 0);
});

test("the credit is the paid line total shared by quantity, not MRP", () => {
  assert.equal(unitReturnValue(line), 134.32);
  const totals = returnTotals([line, { id: "l2", qty: 2, totalAmount: 99.99, taxableValue: 89.28 }], {
    l1: 2,
    l2: 1,
  });
  assert.deepEqual(totals, { units: 3, lines: 2, total: 318.64, taxable: 284.5 });
});

test("lines without a taxable figure still total, without a taxable part", () => {
  const totals = returnTotals([{ id: "x", qty: 3, totalAmount: 30 }], { x: 1 });
  assert.equal(totals.total, 10);
  assert.equal(totals.taxable, null);
});

test("adjust-against-due is offered only while the bill owes, wallet only to a patient", () => {
  assert.deepEqual(refundMethodsFor({ dueAmount: 0, patientId: null }), ["Cash", "UPI", "Card"]);
  assert.deepEqual(refundMethodsFor({ dueAmount: 120, patientId: "p1" }), [
    "Adjust against due",
    "Cash",
    "UPI",
    "Card",
    "Wallet",
  ]);
});

test("a credit first clears what the bill owes, the rest goes back", () => {
  assert.deepEqual(dueAdjustment(300, 120), { adjusted: 120, remainder: 180 });
  assert.deepEqual(dueAdjustment(80, 120), { adjusted: 80, remainder: 0 });
  assert.deepEqual(dueAdjustment(50, 0), { adjusted: 0, remainder: 50 });
});

// QA P10: a return set off against the bill's due with the rest paid back by
// UPI read "₹Y paid back" in the register, without the UPI.
test("the register says how the money paid back went when the method line does not", () => {
  assert.equal(
    paidBackText({ refundedAmount: 200, refundMethod: "Adjust against due", paidBackMethods: ["UPI"] }),
    `${money(200)} paid back by UPI`,
  );
  // The method line already says Cash.
  assert.equal(paidBackText({ refundedAmount: 80, refundMethod: "Cash", paidBackMethods: ["Cash"] }), `${money(80)} paid back`);
  // Paid in two goes, two ways.
  assert.equal(
    paidBackText({ refundedAmount: 80, refundMethod: "UPI", paidBackMethods: ["Cash", "UPI"] }),
    `${money(80)} paid back by Cash + UPI`,
  );
  // An older note with no payout methods listed.
  assert.equal(paidBackText({ refundedAmount: 50, refundMethod: "Adjust against due" }), `${money(50)} paid back`);
  // Nothing handed back.
  assert.equal(paidBackText({ refundedAmount: 0, refundMethod: "Adjust against due", paidBackMethods: [] }), null);
});

// QA Pharmacy #19: Sale Register's "Raise a return" opens the counter's Sales
// Return on that bill - invoice, customer and mobile filled in - rather than
// an empty search the operator types into.
test("Raise a return hands the bill to the Sales Return, which opens it", () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  for (const page of ["../app/(app)/reports/page.tsx", "../app/(app)/sales/invoices/page.tsx"]) {
    assert.match(read(page), /\/pos\?tab=RETURN&bill=\$\{encodeURIComponent\(/);
  }
  assert.match(read("../app/(app)/pos/page.tsx"), /returnBill: tab === 'RETURN' \? searchParams\.get\('bill'\) : null/);
  assert.match(read("../components/SalesPOSView.tsx"), /<PosSalesReturn key=\{returnSearch\} initialSearch=\{returnSearch\}/);
  const panel = read("../components/PosSalesReturn.tsx");
  assert.match(panel, /if \(initialSearch\) await find\(initialSearch\)/);
  // The opened bill shows its number, customer and mobile.
  assert.match(panel, /\{sale\.invoiceNumber \|\| sale\.code\} &bull; \{sale\.customerName\}/);
  assert.match(panel, /sale\.customerMobile \?/);
});
