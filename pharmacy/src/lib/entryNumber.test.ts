import assert from "node:assert/strict";
import test from "node:test";

import { entryNumberPreview, entryPrefixError, financialYearOf } from "./entryNumber";

const draft = { grnPrefix: "GRN-", grnStartNumber: 1, grnYearlySeries: false, grnBranchSeries: false };

test("the defaults preview the number as it always was", () => {
  assert.equal(entryNumberPreview(draft, "2026-11-30"), "GRN-000001");
});

test("branch, year and start number show when set", () => {
  assert.equal(
    entryNumberPreview(
      { grnPrefix: "PUR/", grnStartNumber: 1501, grnYearlySeries: true, grnBranchSeries: true },
      "2026-11-30",
      "main",
    ),
    "PUR/MAIN/2026-27/001501",
  );
});

test("the financial year turns over in April", () => {
  assert.equal(financialYearOf("2027-03-31"), "2026-27");
  assert.equal(financialYearOf("2027-04-01"), "2027-28");
});

test("a prefix takes letters, digits, / and -", () => {
  assert.equal(entryPrefixError("PUR/"), null);
  assert.notEqual(entryPrefixError("PUR #"), null);
  assert.notEqual(entryPrefixError(""), null);
});
