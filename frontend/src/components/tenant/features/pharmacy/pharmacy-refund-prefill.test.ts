import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * Refunds due: paying one out pre-fills the method from the credit note.
 *
 * A note keeps how it was settled when it was raised, and a return set off
 * against the bill's due says "Adjust against due" — which pays nothing, so
 * the server refuses it as a later refund's method. The dialog starts on Cash
 * for that note instead of a value its own list does not offer.
 */
const page = fs.readFileSync(
  path.join(import.meta.dirname, "PharmacyReportsPage.tsx"),
  "utf8",
);

test("a refund on a note set off against the due does not pre-fill that as its method", () => {
  assert.match(
    page,
    /setRefundMethod\(\s*row\.refundMethod &&\s*row\.refundMethod !== "Adjust against due"\s*\?\s*row\.refundMethod\s*:\s*"Cash",?\s*\)/,
  );
});
