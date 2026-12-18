import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { isPaidVisit } from "./appointment-paid.helpers.ts";

/*
 * QA (04-11-2026): the OPD calendar's day list showed no "Paid" on a patient
 * whose payment was complete. The Queue & Tokens card already had it (#121).
 */
test("a fully paid bill with money taken is paid", () => {
  assert.equal(isPaidVisit({ paymentStatus: "Paid", fee: 1500 }), true);
});

test("a free visit is settled, not paid: nothing was collected", () => {
  assert.equal(isPaidVisit({ paymentStatus: "Paid", fee: 0 }), false);
});

test("anything short of paid in full is not paid", () => {
  for (const paymentStatus of ["Pending", "Partial", "Refunded", "Refund Pending", null]) {
    assert.equal(isPaidVisit({ paymentStatus, fee: 1500 }), false, String(paymentStatus));
  }
});

test("the day list card shows it", () => {
  const page = fs.readFileSync(
    path.join(import.meta.dirname, "ScheduleCalendarPage.tsx"),
    "utf8",
  );
  assert.match(page, /isPaidVisit\(appt\)\s*\?\s*\[\s*\{\s*key: "paid",\s*label: "Paid"/);
});
