import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * The pharmacy dashboard used to invent half of what it showed.
 *
 * "Today Dispensed" was the literal 63. "Today Revenue" was the literal
 * ₹18.5k. The seven-day trend was a fixed array dated 12–18 March. The
 * category pie and the top-selling bars listed medicines this clinic does not
 * stock — Paracetamol, Amoxicillin, Metformin. And the stock tile carried a
 * hard-coded "+5%" whatever had actually happened.
 *
 * None of it was flagged as a placeholder. It sat beside the tiles that were
 * real, in the same type, on the first screen anybody opens in the morning —
 * which is precisely what made it dangerous, because an owner reads a revenue
 * figure and makes a decision on it.
 *
 * Found by opening the app rather than by reading it: the day-end report said
 * ₹0 for today while the dashboard said ₹18.5k, and the database agreed with
 * the day-end.
 */

const source = fs.readFileSync(
  path.join(import.meta.dirname, "PharmacyDashboardPage.tsx"),
  "utf8",
);

/** Comments describe the old fiction; only real code should be searched. */
const code = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|\{\/\*[\s\S]*?\*\/\}/g, "");

test("the figures on the tiles come from the API", () => {
  assert.match(code, /todayDispensed/);
  assert.match(code, /todayRevenue/);
  assert.match(code, /pharmacyService\.buildSalesReport\(/);

  // The exact literals that used to be printed as fact.
  assert.doesNotMatch(code, />63</);
  assert.doesNotMatch(code, /₹18\.5k/);
});

test("no medicine is named in the source", () => {
  /*
   * A dashboard that can name a drug without asking the API is a dashboard
   * showing somebody else's pharmacy. These six were in the top-selling chart
   * of a clinic that stocks none of them.
   */
  for (const invented of [
    "Paracetamol",
    "Amoxicillin",
    "Omeprazole",
    "Metformin",
    "Azithromycin",
    "Atorvastatin",
  ]) {
    assert.doesNotMatch(
      code,
      new RegExp(invented),
      `${invented} is written into the dashboard rather than read from stock`,
    );
  }
});

test("the trend is dated from today, not from a fixed month", () => {
  // "12 Mar" … "18 Mar" was still on screen in August.
  assert.doesNotMatch(code, /"1[2-8] Mar"/);
  assert.match(code, /dispensingTrend = \(\(\) => \{/);
  assert.match(code, /groupBy: "day"/);
});

test("a day with no sales stays on the chart as a zero", () => {
  // The API returns only days that traded; without filling the gaps a quiet
  // Sunday would close up and make the week look busier than it was.
  assert.match(code, /for \(let i = 0; i < 7; i \+= 1\)/);
  assert.match(code, /bills: row\?\.billCount \?\? 0/);
});

test("the month-on-month figure is computed, and absent when it cannot be", () => {
  /*
   * A percentage against a zero base is not a number. The tile printed "+5%"
   * unconditionally, including for a clinic that had never traded.
   */
  assert.doesNotMatch(code, /\+5%/);
  assert.match(code, /revenueTrendPercent/);
  assert.match(code, /if \(previous <= 0\) return null;/);
  assert.match(code, /revenueTrendPercent !== null \? \(/);
});

test("the category split is measured in units, not in invented shares", () => {
  assert.match(code, /const categoryStock = \(\(\) => \{/);
  assert.match(code, /medicine\.totalStockQty \?\? medicine\.stockQty \?\? 0/);
  // The legend used to suffix a hard-coded share with "%".
  assert.doesNotMatch(code, /\{d\.value\}%/);
});
