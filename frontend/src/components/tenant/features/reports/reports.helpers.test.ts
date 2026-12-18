import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { normalizeReportsAnalyticsData } from "./reports.helpers.ts";

test("reports normalizer returns fully shaped empty data", () => {
  const normalized = normalizeReportsAnalyticsData();

  assert.deepEqual(normalized.monthlyRevenue, []);
  assert.deepEqual(normalized.stats.overview, []);
  assert.deepEqual(normalized.appointmentData, []);
  assert.deepEqual(normalized.labCategoryBreakdown, []);
});

test("reports page has no active mock data dependency", () => {
  const source = readFileSync(
    path.join(import.meta.dirname, "ReportsPage.tsx"),
    "utf8",
  );

  assert.doesNotMatch(
    source,
    /Mock Data|const monthlyRevenue = \[|const patientTrends = \[/,
  );
  assert.match(source, /reportsService\s*\.\s*getAnalytics/);
  assert.match(source, /ReportsAnalyticsContext/);
});
