import assert from "node:assert/strict";
import test from "node:test";

import { money } from "./format";
import { creditBreachMessage, creditFieldText, readCreditField } from "./supplierCredit";

test("a blank credit field leaves a new supplier alone and clears an edited one", () => {
  assert.deepEqual(readCreditField("", null, "amount"), { ok: true, value: undefined });
  assert.deepEqual(readCreditField("  ", "50000.00", "amount"), { ok: true, value: null });
  assert.deepEqual(readCreditField("", 30, "days"), { ok: true, value: null });
});

test("credit fields take non-negative numbers, and days only whole ones", () => {
  assert.deepEqual(readCreditField("50000.456", null, "amount"), { ok: true, value: 50000.46 });
  assert.deepEqual(readCreditField("0", null, "amount"), { ok: true, value: 0 });
  assert.deepEqual(readCreditField("30", null, "days"), { ok: true, value: 30 });
  assert.equal(readCreditField("-1", null, "amount").ok, false);
  assert.equal(readCreditField("abc", null, "amount").ok, false);
  assert.deepEqual(readCreditField("7.5", null, "days"), { ok: false, error: "Credit days must be a whole number." });
});

test("a stored figure shows as the number, and blank when none was set", () => {
  assert.equal(creditFieldText("50000.00"), "50000");
  assert.equal(creditFieldText(30), "30");
  assert.equal(creditFieldText(null), "");
  assert.equal(creditFieldText(undefined), "");
});

test("an order is flagged only when it takes the supplier past an agreed limit", () => {
  const base = { supplierId: "s-1", supplierName: "Skinova", creditLimit: 10000, outstanding: 8000 };
  assert.equal(creditBreachMessage({ ...base, headroom: 2000, wouldBreach: false }), null);
  assert.equal(creditBreachMessage(null), null);
  assert.equal(
    creditBreachMessage({ ...base, creditLimit: null, headroom: null, wouldBreach: false }),
    null,
  );
  assert.equal(
    creditBreachMessage({ ...base, headroom: 2000, wouldBreach: true }),
    `Skinova has a credit limit of ${money(10000)}: ${money(8000)} is already owed, so only ${money(2000)} is left before this order.`,
  );
  assert.match(
    creditBreachMessage({ ...base, outstanding: 12000, headroom: -2000, wouldBreach: true }) ?? "",
    /already at or over their credit limit/,
  );
});
