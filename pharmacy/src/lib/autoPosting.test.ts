import assert from "node:assert/strict";
import test from "node:test";

import { autoPostingSummary, financialYearStartIso, runSummary } from "./autoPosting";
import type { AutoPostingRunResult, AutoPostingStatus } from "./api/autoPostingApi";

function status(overrides: Partial<AutoPostingStatus> = {}): AutoPostingStatus {
  return {
    from: "2026-04-01",
    to: "2026-09-24",
    chartReady: true,
    sources: [],
    totalDocuments: 10,
    totalMissing: 0,
    ...overrides,
  };
}

function result(overrides: Partial<AutoPostingRunResult> = {}): AutoPostingRunResult {
  return {
    dryRun: false,
    from: "2026-04-01",
    to: "2026-09-24",
    documentsChecked: 3,
    vouchersPosted: 5,
    failedCount: 0,
    byType: [],
    failures: [],
    moreRemaining: false,
    ...overrides,
  };
}

test("financial year starts on 1 April", () => {
  assert.equal(financialYearStartIso("2026-09-24"), "2026-04-01");
  assert.equal(financialYearStartIso("2027-03-31"), "2026-04-01");
  assert.equal(financialYearStartIso("2026-04-01"), "2026-04-01");
});

test("status line: unknown, not set up, missing, complete", () => {
  assert.match(autoPostingSummary(null), /post to the books automatically/);
  assert.match(autoPostingSummary(status({ chartReady: false })), /not been set up/);
  assert.equal(
    autoPostingSummary(status({ totalMissing: 1 })),
    "1 document since 2026-04-01 is not in the books yet.",
  );
  assert.equal(
    autoPostingSummary(status({ totalMissing: 12 })),
    "12 documents since 2026-04-01 are not in the books yet.",
  );
  assert.match(autoPostingSummary(status()), /^Every POS bill/);
});

test("run summary distinguishes a preview, a run, failures and more to come", () => {
  assert.equal(
    runSummary(result({ dryRun: true })),
    "3 documents checked, would post 5 vouchers.",
  );
  assert.equal(runSummary(result()), "3 documents checked, posted 5 vouchers.");
  assert.equal(
    runSummary(result({ vouchersPosted: 0, documentsChecked: 0 })),
    "Nothing was missing: no vouchers posted.",
  );
  assert.equal(
    runSummary(result({ failedCount: 1, moreRemaining: true })),
    "3 documents checked, posted 5 vouchers. 1 document could not be posted. More are waiting — run again to continue.",
  );
});

