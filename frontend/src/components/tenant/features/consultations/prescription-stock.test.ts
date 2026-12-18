import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { describeMedicineStock } from "./prescription-stock.helpers.ts";

/**
 * The stock figure on the medicine the prescriber is picking.
 *
 * The suggestion row carried the word "Low Stock" and nothing more, and only
 * for the two worst states — so a medicine either said something vaguely
 * alarming or said nothing at all. Neither answers what is actually being asked
 * while the list is open: can this be filled downstairs today, and for how many.
 */

describe("what the stock chip says", () => {
  test("a stocked medicine shows its count", () => {
    assert.deepEqual(describeMedicineStock({ stockQty: 300, status: "In Stock" }), {
      label: "300 in stock",
      tone: "ok",
      srLabel: "300 in stock",
    });
  });

  test("a low medicine says 'left', so colour is not the only warning", () => {
    // Amber against grey is one of the pairings colour blindness takes away.
    const stock = describeMedicineStock({ stockQty: 12, status: "Low Stock" });
    assert.equal(stock?.tone, "low");
    assert.equal(stock?.label, "12 left");
    assert.match(stock?.srLabel ?? "", /low stock/i);
  });

  test("zero reads as out of stock, not as the number nought", () => {
    assert.deepEqual(describeMedicineStock({ stockQty: 0, status: "In Stock" }), {
      label: "Out of stock",
      tone: "empty",
      srLabel: "Out of stock",
    });
  });

  test("a count of zero wins over a status that disagrees", () => {
    /*
     * `status` is a stored column rather than something derived at read time,
     * so it drifts from the count: the live catalogue holds a medicine at 199
     * units against a reorder level of 200, still labelled "In Stock". The
     * quantity is counted and the label is only remembered, so the quantity
     * decides.
     */
    assert.equal(
      describeMedicineStock({ stockQty: 0, status: "Low Stock" })?.tone,
      "empty",
    );
  });

  test("a drifted status still shows the true count", () => {
    // 199 against a reorder level of 200, mislabelled "In Stock". The colour may
    // be wrong; the number must not be.
    assert.equal(
      describeMedicineStock({ stockQty: 199, status: "In Stock" })?.label,
      "199 in stock",
    );
  });

  test("an unknown quantity shows nothing rather than a wrong zero", () => {
    /*
     * "We do not know" and "we have none" are different answers. Rendering the
     * first as the second would steer a prescriber away from a drug the
     * pharmacy may well hold.
     */
    assert.equal(describeMedicineStock({ status: "In Stock" }), null);
    assert.equal(describeMedicineStock({ stockQty: null }), null);
    assert.equal(describeMedicineStock({ stockQty: Number.NaN }), null);
  });

  test("an unknown quantity still reports an explicit out-of-stock status", () => {
    // The one case where the label is the only thing that knows.
    assert.equal(
      describeMedicineStock({ status: "Out of Stock" })?.label,
      "Out of stock",
    );
  });

  test("expiry states keep their count and stay neutral", () => {
    /*
     * Expiry belongs to a BATCH, not to the shelf total. Dressing the whole
     * quantity in a warning colour would claim every unit is affected.
     */
    for (const status of ["Near Expiry", "Expired"] as const) {
      const stock = describeMedicineStock({ stockQty: 40, status });
      assert.equal(stock?.tone, "ok", status);
      assert.equal(stock?.label, "40 in stock", status);
    }
  });

  test("a negative or fractional count is not shown raw", () => {
    // Stock arithmetic can land below zero after a correction; a prescriber
    // should see "out of stock", not "-3 in stock".
    assert.equal(describeMedicineStock({ stockQty: -3 })?.label, "Out of stock");
    assert.equal(describeMedicineStock({ stockQty: 12.7 })?.label, "12 in stock");
  });
});

describe("how the suggestion row uses it", () => {
  const PAGE = fs.readFileSync(
    path.join(import.meta.dirname, "StartConsultationPage.tsx"),
    "utf8",
  );

  test("the row renders the chip", () => {
    assert.match(PAGE, /const stock = describeMedicineStock\(med\);/);
  });

  test("the quantity survives a long medicine name", () => {
    // The name truncates; the stock must not, which is what moving it out of
    // the truncating meta line is for.
    const chip = PAGE.slice(PAGE.indexOf("const stock = describeMedicineStock"));
    assert.match(chip.slice(0, 900), /shrink-0/);
  });

  test("the status word no longer doubles up in the meta line", () => {
    /*
     * It used to end the line that truncates, so on exactly the long names
     * where stock mattered it was the first thing cut off. The chip says the
     * same thing with a number attached.
     */
    assert.doesNotMatch(PAGE, /\? ` · \$\{med\.status\}`/);
  });
});
