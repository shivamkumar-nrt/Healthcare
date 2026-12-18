import assert from "node:assert/strict";
import test from "node:test";

import { changeLabel, changePercent, dailySeries, lastDays, returnedNote, shares, stockStatusParts } from "./dashboardMetrics";

test("day-on-day change, and none when yesterday was nothing", () => {
  assert.equal(changePercent(112.5, 100), 12.5);
  assert.equal(changePercent(90, 100), -10);
  assert.equal(changePercent(50, 0), null);
  assert.equal(changeLabel(12.5), "↑ 12.5%");
  assert.equal(changeLabel(-3), "↓ 3.0%");
  assert.equal(changeLabel(0.01), "0.0%");
  assert.equal(changeLabel(null), "");
});

test("shares drop empty parts and add up to 100", () => {
  const out = shares([
    { label: "Cash", value: 39 },
    { label: "UPI", value: 61 },
    { label: "Card", value: 0 },
    { label: "Refund", value: -5 },
  ]);
  assert.deepEqual(out.map((s) => s.label), ["UPI", "Cash"]);
  assert.equal(out.reduce((sum, s) => sum + s.percent, 0), 100);
  assert.deepEqual(shares([{ label: "Cash", value: 0 }]), []);
});

test("stock status: one part per status, expired with expiring", () => {
  const parts = stockStatusParts({ inStock: 812, lowStock: 236, outOfStock: 108, nearExpiry: 90, expired: 10 });
  assert.deepEqual(parts.map((p) => p.value), [812, 236, 108, 100]);
  assert.equal(stockStatusParts({ inStock: -1, lowStock: 0, outOfStock: 0, nearExpiry: 0 })[0].value, 0);
});

test("a seven-day series fills days with no sales", () => {
  const days = lastDays(7, new Date(2026, 10, 23));
  assert.equal(days.length, 7);
  assert.equal(days[0], "2026-11-17");
  assert.equal(days[6], "2026-11-23");
  const series = dailySeries(
    [
      { date: "2026-11-23T00:00:00.000Z", netSales: 100 },
      { date: "2026-11-20", netSales: 40 },
    ],
    days,
  );
  assert.deepEqual(series.map((p) => p.value), [0, 0, 0, 40, 0, 0, 100]);
});

test("the last days cross a month end", () => {
  assert.deepEqual(lastDays(3, new Date(2026, 11, 1)), ["2026-11-29", "2026-11-30", "2026-12-01"]);
});

// QA Pharmacy #22: a ₹1,000 return on a ₹4,000 sale left the dashboard's
// sales at ₹4,000. Sales are net of returns; the card says what came back.
test("the sales card says what was sold and what came back, when anything did", () => {
  const rupees = (value: number) => `₹${value}`;
  assert.equal(
    returnedNote({ grossSales: 4000, adjustmentTotal: 0, returnTotal: 1000 }, rupees),
    "Sold ₹4000 · Returned ₹1000",
  );
  // An edit's adjustment is already off what was sold, so Sold − Returned is the net shown.
  assert.equal(
    returnedNote({ grossSales: 4000, adjustmentTotal: 200, returnTotal: 1000 }, rupees),
    "Sold ₹3800 · Returned ₹1000",
  );
  assert.equal(returnedNote({ grossSales: 4000, adjustmentTotal: 0, returnTotal: 0 }, rupees), null);
  assert.equal(returnedNote({ grossSales: 4000, adjustmentTotal: 0 }, rupees), null);
});
