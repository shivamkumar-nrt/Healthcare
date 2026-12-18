import assert from "node:assert/strict";
import test from "node:test";

import { defaultReturnCondition } from "./posReturn";

test("a line past its expiry starts as Expired", () => {
  assert.equal(defaultReturnCondition("2026-11-01", "2026-11-28"), "Expired");
  assert.equal(defaultReturnCondition("2026-11-28T00:00:00.000Z", "2026-11-28"), "Expired");
});

test("an in-date line, or one with no expiry, starts as Saleable", () => {
  assert.equal(defaultReturnCondition("2027-06-30", "2026-11-28"), "Saleable");
  assert.equal(defaultReturnCondition(null, "2026-11-28"), "Saleable");
  assert.equal(defaultReturnCondition("not a date", "2026-11-28"), "Saleable");
});
