import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

test("reports service builds relative analytics params", () => {
  const source = readFileSync(
    path.join(import.meta.dirname, "reports.service.ts"),
    "utf8",
  );
  assert.match(source, /params\.set\("tab", filters\.tab\)/);
  assert.match(source, /params\.set\("report", filters\.report\)/);
  assert.match(source, /params\.set\("period", filters\.period\)/);
  assert.match(source, /params\.set\("dateFrom", filters\.dateFrom\)/);
  assert.match(source, /params\.set\("branchId", filters\.branchId\)/);
  assert.match(source, /params\.set\("doctorId", filters\.doctorId\)/);
  assert.match(source, /params\.set\("patientId", filters\.patientId\)/);
  assert.match(source, /params\.set\("format", filters\.format\)/);
  assert.match(source, /clientApi<ReportCatalogData>\("\/reports\/catalog"/);
  assert.match(source, /catalogInflight/);
  assert.match(source, /REPORTS_CLIENT_CACHE_TTL_MS/);
  assert.match(source, /getCachedAnalytics/);
  assert.match(source, /analyticsInflight/);
  assert.match(source, /detailsInflight/);
  assert.match(
    source,
    /clientApi<ReportsAnalyticsData>\(\s*`\/reports\/analytics/,
  );
  assert.match(source, /clientApi<ReportDetailsData>\(\s*`\/reports\/details/);
  assert.match(
    source,
    /clientApi<AiReportThread\[\]>\("\/reports\/ai\/threads"/,
  );
  assert.match(source, /clientApi<AiReportThread>\("\/reports\/ai\/threads"/);
  assert.match(
    source,
    /clientApi<AiReportMessage>\(`\/reports\/ai\/threads\/\$\{id\}\/messages`/,
  );
  assert.match(
    source,
    /`\/api\/v1\/reports\/export\$\{buildReportsAnalyticsQuery/,
  );
  assert.doesNotMatch(source, /https?:\/\/|auth_token|document\.cookie/);
});
