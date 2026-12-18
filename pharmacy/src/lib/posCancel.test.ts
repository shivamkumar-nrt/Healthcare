import assert from "node:assert/strict";
import test from "node:test";

import { billCancelBlock, cancelMoney } from "./posCounter";

test("a sale can be cancelled by someone allowed to refund", () => {
  assert.equal(billCancelBlock({ kind: "Sale", cancelledAt: null }, { canCancel: true }), null);
});

test("cancel says why it is not available", () => {
  assert.equal(
    billCancelBlock({ kind: "Sale", cancelledAt: "2026-11-28T10:00:00Z" }, { canCancel: true }),
    "This bill is already cancelled.",
  );
  assert.equal(billCancelBlock({ kind: "Correction" }, { canCancel: true }), "Only a sale can be cancelled.");
  assert.match(billCancelBlock({ kind: "Sale" }, { canCancel: false }) ?? "", /Refund/);
});

test("cancelling refunds what was paid and clears what was owed", () => {
  assert.deepEqual(cancelMoney({ totalAmount: 300, dueAmount: 0 }), { refund: 300, dueCleared: 0 });
  assert.deepEqual(cancelMoney({ totalAmount: 300, dueAmount: 200 }), { refund: 100, dueCleared: 200 });
  assert.deepEqual(cancelMoney({ totalAmount: 300, dueAmount: 300 }), { refund: 0, dueCleared: 300 });
});

test("after a return the amounts are left to the credit note", () => {
  assert.equal(cancelMoney({ totalAmount: 300, dueAmount: 0, hasCreditNotes: true }), null);
});
