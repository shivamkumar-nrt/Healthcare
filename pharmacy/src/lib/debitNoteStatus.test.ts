import assert from "node:assert/strict";
import test from "node:test";

import { debitNoteStatusLabel } from "./debitNoteStatus";

test("a debit note shows what it means for the money, not 'Sent'", () => {
  assert.equal(debitNoteStatusLabel({ status: "Sent", totalAmount: 157.5, settledAmount: 0 }), "Open");
  assert.equal(debitNoteStatusLabel({ status: "Draft", totalAmount: 157.5, settledAmount: 0 }), "Open");
  assert.equal(debitNoteStatusLabel({ status: "Sent", totalAmount: "60480", settledAmount: "403.2" }), "Partly recovered");
  assert.equal(debitNoteStatusLabel({ status: "Sent", totalAmount: 100, settledAmount: 100 }), "Settled");
  assert.equal(debitNoteStatusLabel({ status: "Settled", totalAmount: 100, settledAmount: 100 }), "Settled");
  assert.equal(debitNoteStatusLabel({ status: "Cancelled", totalAmount: 100, settledAmount: 0 }), "Cancelled");
});
