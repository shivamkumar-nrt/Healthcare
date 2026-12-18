import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  humanizeServiceType,
  resolveInvoiceState,
  resolveSittingTone,
} from "./procedure-invoice-history.helpers.ts";

describe("procedure and invoice history", () => {
  test("a sitting reads as done, upcoming or dropped", () => {
    assert.equal(resolveSittingTone("Checked Out"), "done");
    assert.equal(resolveSittingTone("Pre-Op"), "upcoming");
    assert.equal(resolveSittingTone("Not Available"), "dropped");
    assert.equal(resolveSittingTone("Something new"), "neutral");
  });

  test("an invoice says when it is overdue, which it does not store", () => {
    const base = { status: "pending", amountDue: 500, dueDate: null, waived: false };
    assert.deepEqual(resolveInvoiceState(base, "2026-10-10"), {
      label: "Due",
      tone: "attention",
    });
    assert.deepEqual(
      resolveInvoiceState({ ...base, dueDate: "2026-10-01" }, "2026-10-10"),
      { label: "Overdue", tone: "attention" },
    );
    assert.deepEqual(
      resolveInvoiceState({ ...base, status: "partial" }, "2026-10-10"),
      { label: "Partly paid", tone: "attention" },
    );
    assert.deepEqual(
      resolveInvoiceState({ ...base, status: "paid", amountDue: 0 }, "2026-10-10"),
      { label: "Paid", tone: "done" },
    );
    assert.equal(
      resolveInvoiceState({ ...base, waived: true }, "2026-10-10").label,
      "Waived",
    );
  });

  test("service types read as words", () => {
    assert.equal(humanizeServiceType("consultation_fee"), "Consultation fee");
    assert.equal(humanizeServiceType("other"), null);
  });
});
