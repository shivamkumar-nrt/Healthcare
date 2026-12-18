import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * The storefront's delivery charge is now part of what the patient pays: the
 * payment link is raised for goods + delivery and the bill carries it. The
 * order-placed panel used to say delivery was "payable on delivery" and offer
 * to "Pay <goods subtotal> now", which no longer matches the link.
 */

const page = fs.readFileSync(
  path.join(import.meta.dirname, "PatientPharmacyPage.tsx"),
  "utf8",
);

test("delivery is no longer described as payable on delivery", () => {
  assert.doesNotMatch(page, /payable on delivery/i);
  assert.match(page, /Includes \$\{money\(order\.deliveryCharge\)\} delivery\./);
});

test("the pay button states the order total the link asks for", () => {
  assert.match(page, /Pay\{" "\}\s*\{money\(order\.totalAmount\)\} now/);
  assert.doesNotMatch(page, /\{money\(order\.subtotal\)\} now/);
});
