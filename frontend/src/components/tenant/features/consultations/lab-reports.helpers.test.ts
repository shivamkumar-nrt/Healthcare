import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { resolveLabFlagTone, summarizeLabOrder } from "./lab-reports.helpers.ts";

describe("lab reports", () => {
  test("a flag reads as normal, abnormal or critical", () => {
    assert.equal(resolveLabFlagTone("Normal"), "normal");
    assert.equal(resolveLabFlagTone("High"), "abnormal");
    assert.equal(resolveLabFlagTone("Low"), "abnormal");
    assert.equal(resolveLabFlagTone("Critical"), "critical");
    assert.equal(resolveLabFlagTone(""), "unset");
  });

  test("an order's fold counts what is out of range and what is awaited", () => {
    const overview = summarizeLabOrder({
      reportFile: { url: "/public/uploads/lab-reports/a.pdf", name: "a.pdf", uploadedAt: null },
      tests: [
        {
          testName: "Lipid profile",
          results: [
            { paramName: "LDL", flag: "High" },
            { paramName: "HDL", flag: "Normal" },
            { paramName: "TG", flag: "Critical" },
          ],
        },
        { testName: "HbA1c", results: [] },
      ],
    } as never);

    assert.deepEqual(overview, {
      testNames: ["Lipid profile", "HbA1c"],
      resultCount: 3,
      abnormalCount: 2,
      criticalCount: 1,
      awaitingTests: ["HbA1c"],
      hasReportFile: true,
    });
  });
});
