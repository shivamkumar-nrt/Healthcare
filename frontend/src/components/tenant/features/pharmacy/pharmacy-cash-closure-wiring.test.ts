import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * The day-end panel has always told somebody to "count the drawer against cash
 * expected" and given them nowhere to write the answer.
 *
 * That was the whole gap in daily cash closure: an expected figure every
 * evening, and no record of what was actually there — which is why a shortfall
 * is normally found weeks later by an accountant rather than the same night by
 * the person who was at the counter. `expectedCash` existed in four places in
 * the backend; `countedCash` existed nowhere at all.
 */

const dir = import.meta.dirname;
const read = (...parts: string[]) =>
  fs.readFileSync(path.join(dir, ...parts), "utf8");

const page = read("PharmacyReportsPage.tsx");
const ui = read("pharmacy-cash-closure-ui.tsx");
const service = read("..", "..", "..", "..", "services", "pharmacy.service.ts");

test("the count is recorded where the expected figure is read", () => {
  // Sending somebody to another screen to write the answer is what left the
  // count unrecorded for as long as it was.
  assert.match(page, /<CashClosurePanel/);
  assert.match(page, /pharmacyService\.getCashClosurePreview\(/);
  assert.match(ui, /pharmacyService\.recordCashClosure\(/);

  for (const method of [
    "getCashClosurePreview",
    "recordCashClosure",
    "reopenCashClosure",
    "listCashClosures",
  ]) {
    assert.match(
      service,
      new RegExp(`async ${method}\\(`),
      `${method} is missing from the service`,
    );
  }
});

test("the client never sends its own variance", () => {
  // A client that can submit a variance can submit zero. The server works it
  // out from figures it froze itself.
  assert.doesNotMatch(ui, /varianceAmount:/);
  assert.doesNotMatch(ui, /expectedCash:\s*expected/);
  assert.match(service, /async recordCashClosure\(payload: \{/);
  assert.doesNotMatch(
    service.slice(service.indexOf("async recordCashClosure(")).slice(0, 900),
    /varianceAmount/,
  );
});

test("a difference past the tolerance cannot be filed without a reason", () => {
  assert.match(ui, /const needsReason =/);
  assert.match(ui, /preview\.varianceTolerance/);
  assert.match(ui, /\(!needsReason \|\| reason\.trim\(\)\.length > 0\)/);
  assert.match(ui, /What happened\?/);
});

test("counting by note is offered, and impossible counts are ignored", () => {
  // ₹4,500 keyed as ₹5,400 is plausible on a screen; nine five-hundreds
  // adding to ₹5,400 is not.
  assert.match(ui, /PHARMACY_CASH_DENOMINATIONS/);
  assert.match(ui, /Math\.max\(0, Math\.trunc\(pieces\)\)/);
  assert.match(service, /PHARMACY_CASH_DENOMINATIONS = \[/);
});

test("an assumed opening float is said out loud", () => {
  /*
   * A chain that has never started and one that ended at nothing are different
   * situations. Silently using zero hides the day somebody skipped — and makes
   * every following evening read as over by the change tin.
   */
  assert.match(ui, /preview\.openingFloatIsAssumed \? \(/);
  assert.match(service, /openingFloatIsAssumed: boolean;/);
});

test("a closed day shows its result rather than offering to be closed again", () => {
  assert.match(ui, /if \(preview\.existing\) \{/);
  // Reopening is possible but never silent.
  assert.match(ui, /Reopen this day — say why/);
  assert.match(ui, /disabled=\{!reason\.trim\(\) \|\| reopening\}/);
});

test("reading the drawer and signing it off are separate rights", () => {
  assert.match(page, /canClose=\{hasPermissionSlug\(/);
  assert.match(ui, /You can read this closure but not record one\./);
});
