import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { computeInvoiceTax, invoiceTaxRows } from "./invoice-tax.helpers.ts";

/*
 * GST on every patient bill (04-11-2026): the bill shows each line's GST,
 * worked out exactly as the server charges it.
 */
describe("computeInvoiceTax", () => {
  test("taxes each line at its own rate", () => {
    const result = computeInvoiceTax(
      [
        { amount: 1000, gstPercent: 18, taxTreatment: "taxable" },
        { amount: 500, gstPercent: 0, taxTreatment: "exempt" },
      ],
      0,
    );
    assert.deepEqual(
      result.lines.map((line) => [line.taxableAmount, line.cgstAmount, line.sgstAmount]),
      [
        [1000, 90, 90],
        [500, 0, 0],
      ],
    );
    assert.equal(result.tax, 180);
    assert.equal(result.total, 1680);
  });

  test("takes the discount off before GST, spread by line amount", () => {
    const result = computeInvoiceTax(
      [
        { amount: 2000, gstPercent: 18, taxTreatment: "taxable" },
        { amount: 1000, gstPercent: 5, taxTreatment: "taxable" },
      ],
      300,
    );
    assert.deepEqual(
      result.lines.map((line) => line.taxableAmount),
      [1800, 900],
    );
    assert.equal(result.tax, 369);
    assert.equal(result.total, 3069);
  });

  test("spreads an uneven discount to the paisa", () => {
    const result = computeInvoiceTax(
      [100, 100, 100].map((amount) => ({
        amount,
        gstPercent: 0,
        taxTreatment: "exempt" as const,
      })),
      100,
    );
    assert.deepEqual(
      result.lines.map((line) => line.taxableAmount),
      [66.66, 66.67, 66.67],
    );
  });

  test("caps the discount at the bill's value", () => {
    const result = computeInvoiceTax(
      [{ amount: 100, gstPercent: 18, taxTreatment: "taxable" }],
      500,
    );
    assert.equal(result.discount, 100);
    assert.equal(result.total, 0);
  });

  test("takes the GST out of a GST-inclusive line, to the quoted paisa", () => {
    const result = computeInvoiceTax(
      [{ amount: 1000, gstPercent: 18, taxTreatment: "taxable", priceIncludesGst: true }],
      0,
    );
    assert.equal(result.total, 1000);
    assert.equal(result.subtotal, 847.46);
    assert.equal(result.tax, 152.54);
  });
});

describe("invoiceTaxRows", () => {
  test("shows CGST and SGST from the lines, and an older bill its one tax", () => {
    assert.deepEqual(
      invoiceTaxRows({
        tax: 180,
        items: [{ cgstAmount: 90, sgstAmount: 90 }],
      }),
      [
        { label: "CGST", amount: 90 },
        { label: "SGST", amount: 90 },
      ],
    );
    assert.deepEqual(invoiceTaxRows({ tax: 54, items: [{}] }), [
      { label: "Tax", amount: 54 },
    ]);
    assert.deepEqual(invoiceTaxRows({ tax: 0, items: [] }), []);
  });
});
