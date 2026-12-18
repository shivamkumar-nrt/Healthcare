import assert from "node:assert/strict";
import test from "node:test";

import { ApiError } from "../http";
import { reportBuilderApi } from "./reportBuilderApi";

/**
 * The report builder's requests against a stubbed `fetch`: the paths and
 * methods the controller serves, and that a refused run throws instead of
 * looking like an empty report.
 */

function recordingFetch(status = 200, data: unknown = {}) {
  const requested: Array<{ method: string; path: string; body: unknown }> = [];
  const fetchStub = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input), "http://counter.test");
    requested.push({
      method: init?.method ?? "GET",
      path: url.pathname + url.search,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    return new Response(
      JSON.stringify({ statusCode: status, message: status === 200 ? "ok" : "Permission denied", data }),
      { status, headers: { "content-type": "application/json" } },
    );
  };
  return { fetchStub, requested };
}

test("preview posts the spec to the builder", async (t) => {
  const { fetchStub, requested } = recordingFetch(200, { rows: [] });
  t.mock.method(globalThis, "fetch", fetchStub);
  const spec = { dataset: "sales_bills", columns: ["bill_no"], dateFrom: "2026-09-01", dateTo: "2026-09-02" };
  await reportBuilderApi.preview(spec);
  assert.equal(requested[0].method, "POST");
  assert.match(requested[0].path, /\/api\/v1\/pharmacy\/report-builder\/preview$/);
  assert.deepEqual(requested[0].body, spec);
});

test("saved-report and schedule routes", async (t) => {
  const { fetchStub, requested } = recordingFetch(200, {});
  t.mock.method(globalThis, "fetch", fetchStub);
  await reportBuilderApi.runReport("r1", { dateFrom: "2026-09-01", dateTo: "2026-09-02" });
  await reportBuilderApi.deleteReport("r1");
  await reportBuilderApi.runScheduleNow("s1");
  await reportBuilderApi.listRuns("s1");
  assert.deepEqual(
    requested.map((entry) => `${entry.method} ${entry.path.replace(/^.*\/api\/v1/, "")}`),
    [
      "POST /pharmacy/report-builder/reports/r1/run",
      "DELETE /pharmacy/report-builder/reports/r1",
      "POST /pharmacy/report-builder/schedules/s1/run-now",
      "GET /pharmacy/report-builder/schedules/s1/runs?page=1&limit=20&sortBy=startedAt%3ADESC",
    ],
  );
});

test("a refused preview throws rather than showing an empty report", async (t) => {
  const { fetchStub } = recordingFetch(403, null);
  t.mock.method(globalThis, "fetch", fetchStub);
  await assert.rejects(
    reportBuilderApi.preview({ dataset: "stock", columns: ["stock_value"], dateFrom: "2026-09-01", dateTo: "2026-09-02" }),
    (error: unknown) => error instanceof ApiError && error.isForbidden,
  );
});
