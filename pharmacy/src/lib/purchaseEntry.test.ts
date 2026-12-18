import assert from "node:assert/strict";
import test from "node:test";

import {
  clampPercent,
  landedUnitPrice,
  lineFigures,
  packRate,
  formatExpiryTyping,
  parseExpiryInput,
  purchaseTotals,
  round2,
  zeroRateNames,
  zeroRateWarning,
} from "./purchaseEntry";

/**
 * The purchase grid has to agree with the supplier's bill to the paisa, and
 * the batch has to be booked at what was actually paid: the rate after the
 * trade discount, which the API has no separate field for.
 */

test("a line is qty × rate less the discount, with GST on the discounted value", () => {
  assert.deepEqual(lineFigures({ qty: 10, rate: 50, discountPercent: 10, gstPercent: 12 }), {
    gross: 500,
    discount: 50,
    scheme: 0,
    cash: 0,
    taxable: 450,
    gst: 54,
  });
});

test("a line with no discount and no GST is just qty × rate", () => {
  assert.deepEqual(lineFigures({ qty: 3, rate: 19.99, discountPercent: 0, gstPercent: 0 }), {
    gross: 59.97,
    discount: 0,
    scheme: 0,
    cash: 0,
    taxable: 59.97,
    gst: 0,
  });
});

test("line figures are rounded to paise, the way the bill prints them", () => {
  const line = lineFigures({ qty: 7, rate: 13.33, discountPercent: 7.5, gstPercent: 5 });
  // 7 × 13.33 = 93.31; less 7.5% = 86.31175 → 86.31; GST 5% = 4.3155 → 4.32
  assert.equal(line.gross, 93.31);
  assert.equal(line.taxable, 86.31);
  assert.equal(line.discount, 7);
  assert.equal(line.gst, 4.32);
});

test("a discount outside 0-100% is held to it", () => {
  assert.equal(clampPercent(-5), 0);
  assert.equal(clampPercent(150), 100);
  assert.equal(clampPercent(Number.NaN), 0);
  assert.equal(lineFigures({ qty: 2, rate: 10, discountPercent: 120, gstPercent: 12 }).taxable, 0);
});

test("the booked unit price carries the discount, rounded to paise", () => {
  assert.equal(landedUnitPrice(50, 10), 45);
  assert.equal(landedUnitPrice(10.33, 7), 9.61);
  assert.equal(landedUnitPrice(12.5, 0), 12.5);
  assert.equal(landedUnitPrice(12.5, 100), 0);
});

test("the footer adds up what the grid shows", () => {
  const totals = purchaseTotals([
    { qty: 10, freeQty: 1, rate: 50, discountPercent: 10, gstPercent: 12 },
    { qty: 4, freeQty: 0, rate: 25.5, discountPercent: 0, gstPercent: 5 },
  ]);
  assert.deepEqual(totals, {
    gross: 602,
    discount: 50,
    scheme: 0,
    cash: 0,
    taxable: 552,
    gst: 59.1,
    net: 611.1,
    roundOff: -0.1,
    payable: 611,
    freeUnits: 1,
    units: 15,
    lines: 2,
  });
});

test("an empty bill is all zeros", () => {
  assert.deepEqual(purchaseTotals([]), {
    gross: 0,
    discount: 0,
    scheme: 0,
    cash: 0,
    taxable: 0,
    gst: 0,
    net: 0,
    roundOff: 0,
    payable: 0,
    freeUnits: 0,
    units: 0,
    lines: 0,
  });
});

test("sums do not carry floating-point noise", () => {
  const totals = purchaseTotals([
    { qty: 1, rate: 0.1, discountPercent: 0, gstPercent: 0 },
    { qty: 1, rate: 0.2, discountPercent: 0, gstPercent: 0 },
  ]);
  assert.equal(totals.net, 0.3);
  assert.equal(round2(1.005), 1.01);
  assert.equal(round2(Number.NaN), 0);
});

test("the pack rate is the per-unit cost times the units in a pack", () => {
  assert.equal(packRate(2, 15), 30);
  assert.equal(packRate(12.5, 1), 12.5);
  assert.equal(packRate(undefined, 10), 0);
  assert.equal(packRate(3.333, 0), 3.33);
});

test("a month-only expiry is the last day of that month", () => {
  assert.equal(parseExpiryInput("03/27"), "2027-03-31");
  assert.equal(parseExpiryInput("3/27"), "2027-03-31");
  assert.equal(parseExpiryInput("02/28"), "2028-02-29");
  assert.equal(parseExpiryInput("02/27"), "2027-02-28");
  assert.equal(parseExpiryInput("11-2026"), "2026-11-30");
  assert.equal(parseExpiryInput("0427"), "2027-04-30");
  assert.equal(parseExpiryInput(" 12.29 "), "2029-12-31");
});

test("a full date is taken as that day", () => {
  assert.equal(parseExpiryInput("2027-03-15"), "2027-03-15");
  assert.equal(parseExpiryInput("15/03/2027"), "2027-03-15");
  assert.equal(parseExpiryInput("5-3-27"), "2027-03-05");
});

test("an expiry that is not a real month or day is refused", () => {
  assert.equal(parseExpiryInput(""), null);
  assert.equal(parseExpiryInput(null), null);
  assert.equal(parseExpiryInput("13/27"), null);
  assert.equal(parseExpiryInput("00/27"), null);
  assert.equal(parseExpiryInput("1327"), null);
  assert.equal(parseExpiryInput("31/02/2027"), null);
  assert.equal(parseExpiryInput("2027-02-30"), null);
  assert.equal(parseExpiryInput("March 2027"), null);
  assert.equal(parseExpiryInput("3/2/1/27"), null);
  assert.equal(parseExpiryInput("032027"), null);
});

test("a zero rate (the no-cost prefill) is caught before it is booked", () => {
  const lines = [
    { medicineName: "Paracetamol", rate: 30, discountPercent: 0 },
    { medicineName: "Cetirizine", rate: 0, discountPercent: 0 },
    // 100% discount lands at 0 as well.
    { medicineName: "Sample strip", rate: 12, discountPercent: 100 },
  ];
  const names = zeroRateNames(lines, (line) => landedUnitPrice(line.rate, line.discountPercent));
  assert.deepEqual(names, ["Cetirizine", "Sample strip"]);
  assert.match(zeroRateWarning(names) ?? "", /^Cetirizine, Sample strip have a rate of 0/);
  assert.match(zeroRateWarning(["A"]) ?? "", /^A has a rate of 0, so it would/);
  assert.match(zeroRateWarning(["A", "B", "C", "D", "E"]) ?? "", /^A, B, C and 2 more have/);
  assert.equal(zeroRateWarning([]), null);
  // A PO line's rate is text; blank and "0" are both zero.
  assert.deepEqual(zeroRateNames([{ medicineName: "X", unitPrice: "" }, { medicineName: "Y", unitPrice: "4.5" }], (line) => line.unitPrice), ["X"]);
});

test("the expiry box puts the slash in as the month is typed", () => {
  assert.equal(formatExpiryTyping("1"), "1");
  assert.equal(formatExpiryTyping("12", "1"), "12/");
  assert.equal(formatExpiryTyping("3"), "03/");
  assert.equal(formatExpiryTyping("1224"), "12/24");
  assert.equal(formatExpiryTyping("122027"), "12/2027");
  // Each result still reads as the same expiry.
  assert.equal(parseExpiryInput(formatExpiryTyping("1224")), "2024-12-31");
});

test("the expiry box leaves deletions, separators and non-months alone", () => {
  assert.equal(formatExpiryTyping("12", "12/"), "12");
  assert.equal(formatExpiryTyping("31/12/26", "31/12/2"), "31/12/26");
  assert.equal(formatExpiryTyping("2027-03-15", "2027-03-1"), "2027-03-15");
  assert.equal(formatExpiryTyping("2027", "202"), "2027");
  assert.equal(formatExpiryTyping("0", ""), "0");
});

/*
 * Real supplier bills (10-10-2026), so the totals are checked against what
 * the distributor actually printed.
 */

test("Essen: scheme 23.08% and trade 3% on each line, as the bill prints it", () => {
  const essen = purchaseTotals([
    { qty: 20, rate: 382.86, discountPercent: 3, schemePercent: 23.08, gstPercent: 5 },
    { qty: 20, rate: 467.05, discountPercent: 3, schemePercent: 23.08, gstPercent: 5 },
    { qty: 10, rate: 778.67, discountPercent: 3, schemePercent: 23.08, gstPercent: 5 },
  ]);
  assert.equal(lineFigures({ qty: 20, rate: 382.86, discountPercent: 3, schemePercent: 23.08, gstPercent: 5 }).taxable, 5713.22);
  assert.equal(essen.gross, 24784.9);
  assert.equal(essen.scheme, 5720.35);
  assert.equal(essen.discount, 571.94);
  assert.equal(essen.taxable, 18492.61);
  assert.equal(essen.payable, 19417);
});

test("Gautam: a 36% scheme alone", () => {
  const gautam = purchaseTotals([{ qty: 10, rate: 246.32, discountPercent: 0, schemePercent: 36, gstPercent: 5 }]);
  assert.equal(gautam.scheme, 886.75);
  assert.equal(gautam.taxable, 1576.45);
  assert.equal(gautam.payable, 1655);
});

test("Kaavil: a 10% cash discount on the bill after the 19% line discount", () => {
  const kaavil = purchaseTotals([{ qty: 10, rate: 432.14, discountPercent: 19, gstPercent: 18 }], 10);
  assert.equal(kaavil.discount, 821.07);
  assert.equal(kaavil.cash, 350.03);
  assert.equal(kaavil.taxable, 3150.3);
  assert.equal(kaavil.payable, 3717);
  // The batch is booked at what was paid: every discount comes off the rate.
  assert.equal(landedUnitPrice(432.14, 19, 0, 10), 315.03);
});

test("Wealth Care: a free-only line (0+4) adds stock and nothing to the bill", () => {
  const line = { qty: 0, freeQty: 4, rate: 199.29, discountPercent: 0, gstPercent: 5 };
  assert.equal(lineFigures(line).taxable, 0);
  assert.equal(purchaseTotals([line]).units, 4);
});
