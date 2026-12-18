import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import test from "node:test";

const source = readFileSync(
  new URL("./ConsultationLabOrderPanel.tsx", import.meta.url),
  "utf8",
);

test("consultation lab order panel hides pricing and discount controls", () => {
  assert.doesNotMatch(source, /<Label className="mb-2 block">Discount<\/Label>/);
  assert.doesNotMatch(source, />Subtotal</);
  assert.doesNotMatch(source, />Total</);
  assert.doesNotMatch(source, /formatCurrency/);
});

test("a test added from the panel is chosen on its row once it is listed", () => {
  // 26-10-2026: choosing it in the same render as adding it left the row
  // blank, because the list had no option for it yet.
  assert.match(source, /setAddedTests\(\(current\) => \[\.\.\.current, test\]\)/);
  assert.match(source, /pendingChoice\.current = \{ index, testId: test\.id \};/);
  assert.match(source, /if \(!testsCatalog\.some\(\(test\) => test\.id === choice\.testId\)\) return;/);
});

test("a test done before is offered as a retest with its last result", () => {
  assert.match(source, /Retest · last \{formatPatientSidebarDate\(before\.orderDate\)\}/);
  assert.match(source, /Retest — last done/);
  assert.match(source, /"New Lab Order"/);
});
