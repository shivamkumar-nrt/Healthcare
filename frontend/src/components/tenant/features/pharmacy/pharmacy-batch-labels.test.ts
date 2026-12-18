import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  buildBatchLabelSheetHtml,
  CASH_DRAWER_KICK,
  expandBatchLabels,
  formatLabelExpiry,
  MAX_LABEL_COPIES,
  withCashDrawerKick,
} from "./pharmacy-batch-labels";

const label = (over: Partial<Parameters<typeof expandBatchLabels>[0][0]> = {}) => ({
  medicineName: "Acnestar Gel 15g",
  scanCode: "8901234567890",
  batchNo: "CP-2026-A1001",
  expiryDate: "2027-06-30",
  mrp: 245.5,
  copies: 1,
  ...over,
});

describe("formatLabelExpiry", () => {
  test("reads as month and year on a sticker", () => {
    assert.equal(formatLabelExpiry("2027-06-30"), "06/2027");
  });

  test("shows a dash rather than an empty gap", () => {
    assert.equal(formatLabelExpiry(null), "—");
    assert.equal(formatLabelExpiry("not-a-date"), "—");
  });
});

describe("expandBatchLabels", () => {
  test("prints one sticker per copy", () => {
    assert.equal(expandBatchLabels([label({ copies: 4 })]).length, 4);
  });

  // Somebody typing 500 means it; somebody typing 5000 has fat-fingered a
  // zero and would send half a ream through the printer.
  test("caps a runaway copy count", () => {
    assert.equal(
      expandBatchLabels([label({ copies: 99999 })]).length,
      MAX_LABEL_COPIES,
    );
  });

  test("treats a missing or zero count as one sticker", () => {
    assert.equal(expandBatchLabels([label({ copies: 0 })]).length, 1);
  });
});

describe("buildBatchLabelSheetHtml", () => {
  test("prints the expiry and the batch as text as well as bars", () => {
    const html = buildBatchLabelSheetHtml([label()], "a4-24");
    assert.match(html, /EXP 06\/2027/);
    assert.match(html, /CP-2026-A1001/);
    // A label only a scanner can read is useless the moment the scanner is on
    // the other counter — which is when somebody is checking by hand.
    assert.match(html, /8901234567890/);
    assert.match(html, /<svg class="bars"/);
  });

  // A short last sheet shifts every remaining sticker by one die position.
  test("pads the last sheet so the die-cut positions line up", () => {
    const html = buildBatchLabelSheetHtml([label({ copies: 25 })], "a4-24");
    const blanks = html.match(/class="cell blank"/g) ?? [];
    assert.equal(blanks.length, 23);
  });

  test("does not pad a sheet that came out exact", () => {
    const html = buildBatchLabelSheetHtml([label({ copies: 24 })], "a4-24");
    assert.equal((html.match(/class="cell blank"/g) ?? []).length, 0);
  });

  test("escapes a medicine name so a stray angle bracket cannot eat the label", () => {
    const html = buildBatchLabelSheetHtml(
      [label({ medicineName: "Vitamin <D3> 60k" })],
      "a4-12",
    );
    assert.match(html, /Vitamin &lt;D3&gt; 60k/);
  });

  test("omits MRP rather than printing a zero the pharmacy never set", () => {
    const html = buildBatchLabelSheetHtml([label({ mrp: null })], "a4-24");
    assert.doesNotMatch(html, /MRP/);
  });
});

describe("withCashDrawerKick", () => {
  const receipt = "<html><body><p>Receipt</p></body></html>";

  test("sends the pulse on a cash sale", () => {
    const out = withCashDrawerKick(receipt, "Cash");
    assert.ok(out.includes(CASH_DRAWER_KICK));
  });

  // A drawer standing open through a queue with nothing to put in it is worse
  // than one that stays shut.
  test("leaves the drawer shut on card and UPI", () => {
    assert.equal(withCashDrawerKick(receipt, "Card"), receipt);
    assert.equal(withCashDrawerKick(receipt, "UPI"), receipt);
  });

  test("puts the pulse first, so the drawer opens as the receipt starts", () => {
    const out = withCashDrawerKick(receipt, "cash");
    assert.ok(out.indexOf(CASH_DRAWER_KICK) < out.indexOf("Receipt"));
  });

  test("keeps the pulse out of the layout", () => {
    const out = withCashDrawerKick(receipt, "Cash");
    assert.match(out, /font-size:0/);
  });
});
