import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";

test("reports page keeps analytics visible when live reports detail endpoints are missing", () => {
  const source = readFileSync(
    path.join(import.meta.dirname, "ReportsPage.tsx"),
    "utf8",
  );

  assert.match(source, /function isLiveReportsCompatibilityError/);
  assert.equal(
    source.includes(
      "Cannot (GET|POST|PUT|PATCH|DELETE) \\/api\\/v1\\/reports\\/",
    ),
    true,
  );
  assert.match(source, /should not exist/);
  assert.match(source, /function buildLegacyAnalyticsFilters/);
  assert.match(source, /const shouldLoadDetails = useMemo/);
  assert.match(source, /function ReportsAnalyticsShimmer/);
  assert.match(source, /const shouldShowAnalyticsShimmer =/);
  assert.match(source, /<Skeleton className=/);
  assert.match(
    source,
    /reportsService\.getCachedAnalytics\(baseReportFilters\)/,
  );
  assert.match(
    source,
    /return reportsService\.getAnalytics\(\s*buildLegacyAnalyticsFilters\(baseReportFilters\),\s*\)/,
  );
  assert.match(source, /if \(!shouldLoadDetails\)/);
  // The panel still auto-opens the latest thread — except when Quick Search
  // sent the person here with `?chat=new`, which asks for a blank one.
  assert.match(source, /loadThreads\(\{ selectFirst: !startsOnNewChat \}\)/);
  assert.match(source, /get\("chat"\) === "new"/);
  assert.match(
    source,
    /setActiveThreadId\(\(current\) => current \?\? data\[0\]\.id\)/,
  );
  assert.match(source, /form\.reset\(\{ question: "" \}\)/);
  assert.match(source, /return null;/);
  assert.match(
    source,
    /setAnalytics\(normalizeReportsAnalyticsData\(analyticsData\)\)/,
  );
});
