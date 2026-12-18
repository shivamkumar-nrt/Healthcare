import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { labReportStage, LAB_REPORT_STAGES } from "./lab-stage.ts";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

// 27-10-2026: a sample whose report was delivered still read "Completed", and
// one order read Report Sent, Verified and Completed on the three lab tabs.
test("the report stages are one list, in order", () => {
  assert.deepEqual([...LAB_REPORT_STAGES], ["Report Ready", "Report Sent", "Delivered"]);
  assert.equal(labReportStage("Report Sent"), "Report Sent");
  assert.equal(labReportStage("Processing"), null);
  assert.equal(labReportStage(null), null);
});

test("Lab Orders, Result Entry and Sample Tracking show the report stage alike", () => {
  const orders = read("./LabOrdersPage.tsx");
  assert.match(orders, /\.\.\.LAB_REPORT_STAGE_STYLE,/);

  const entry = read("./ResultEntryPage.tsx");
  assert.match(entry, /\.\.\.LAB_REPORT_STAGE_STYLE,/);
  assert.match(entry, /function resultStatusLabel\(order: LabOrder\): string/);
  assert.match(entry, /const label = resultStatusLabel\(row\.original\);/);

  const samples = read("./SampleTrackingPage.tsx");
  assert.match(samples, /\.\.\.LAB_REPORT_STAGE_STYLE,/);
  assert.match(samples, /"Processing", "Completed", \.\.\.LAB_REPORT_STAGES,/);
  for (const stage of LAB_REPORT_STAGES) {
    assert.match(samples, new RegExp(`<SelectItem value="${stage}">${stage}</SelectItem>`));
  }
  assert.match(samples, /<StatCard label="Delivered" value=\{stats\.delivered\.toString\(\)\}/);
  // Never offered as a hand action: the report stages follow the order.
  assert.doesNotMatch(samples, /mutateSampleStatus\([^)]*"(Report Ready|Report Sent|Delivered)"/);

  const service = read("../../../../services/lab.service.ts");
  assert.match(service, /\| "Report Ready"\r?\n  \| "Report Sent"\r?\n  \| "Delivered"\r?\n  \| "Rejected";/);
});
