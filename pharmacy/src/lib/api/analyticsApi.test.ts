import assert from "node:assert/strict";
import test from "node:test";

import { ApiError } from "../http";
import { analyticsApi } from "./analyticsApi";

/**
 * The URLs these reads build, against a stubbed `fetch`.
 *
 * The API refuses query fields its DTO does not declare, so a `branchId` sent
 * to a route that does not take one is a 400 and an empty panel. And these
 * reads must throw rather than hand back an empty report: an alert list that
 * swallows a 403 says "nothing needs attention".
 */

function recordingFetch(status = 200, data: unknown = {}) {
  const requested: string[] = [];
  const fetchStub = async (input: string | URL | Request) => {
    const url = new URL(String(input), "http://counter.test");
    requested.push(url.pathname + url.search);
    return new Response(JSON.stringify({ statusCode: status, message: status === 200 ? "ok" : "Permission denied", data }), {
      status,
      headers: { "content-type": "application/json" },
    });
  };
  return { fetchStub, requested };
}

test("the sales report sends its grouping, period and branch", async (t) => {
  const { fetchStub, requested } = recordingFetch();
  t.mock.method(globalThis, "fetch", fetchStub);

  await analyticsApi.sales({ dateFrom: "2026-09-01", dateTo: "2026-09-24", groupBy: "tender", branchId: "b1" });

  const url = new URL(requested[0], "http://counter.test");
  assert.match(url.pathname, /\/api\/v1\/pharmacy\/reports\/sales$/);
  assert.equal(url.searchParams.get("groupBy"), "tender");
  assert.equal(url.searchParams.get("dateFrom"), "2026-09-01");
  assert.equal(url.searchParams.get("branchId"), "b1");
});

test("an unset branch is left off the query rather than sent empty", async (t) => {
  const { fetchStub, requested } = recordingFetch();
  t.mock.method(globalThis, "fetch", fetchStub);

  await analyticsApi.opsKpi({ dateFrom: "2026-09-01", dateTo: "2026-09-24", branchId: undefined });

  assert.equal(new URL(requested[0], "http://counter.test").searchParams.has("branchId"), false);
});

test("inventory ageing reads the as-of day from dateTo, and the ledger check its scope", async (t) => {
  const { fetchStub, requested } = recordingFetch();
  t.mock.method(globalThis, "fetch", fetchStub);

  await analyticsApi.inventoryAgeing({ dateTo: "2026-09-24" });
  await analyticsApi.verifyLedger("ActivityLog");

  assert.match(requested[0], /\/pharmacy\/reports\/inventory-ageing\?dateTo=2026-09-24$/);
  assert.match(requested[1], /\/pharmacy\/ledger-seals\/verify\?scope=ActivityLog$/);
});

test("the low-stock list filters on status server-side, lowest stock first", async (t) => {
  const { fetchStub, requested } = recordingFetch(200, []);
  t.mock.method(globalThis, "fetch", fetchStub);

  await analyticsApi.medicinesInStatus(["Out of Stock", "Low Stock"]);

  const url = new URL(requested[0], "http://counter.test");
  assert.equal(url.searchParams.get("filter.status"), "$in:Out of Stock,Low Stock");
  assert.equal(url.searchParams.get("sortBy"), "stockQty:ASC");
  assert.equal(url.searchParams.get("limit"), "100");
});

test("a refused read throws instead of looking like an empty report", async (t) => {
  const { fetchStub } = recordingFetch(403);
  t.mock.method(globalThis, "fetch", fetchStub);

  await assert.rejects(
    () => analyticsApi.margin({ dateFrom: "2026-09-01", dateTo: "2026-09-24" }),
    (error: unknown) => error instanceof ApiError && error.isForbidden,
  );
});

test("margin takes a branch and inventory ageing a warehouse", async (t) => {
  const { fetchStub, requested } = recordingFetch();
  t.mock.method(globalThis, "fetch", fetchStub);

  await analyticsApi.margin({ dateFrom: "2026-09-01", dateTo: "2026-09-24", branchId: "b1" });
  await analyticsApi.inventoryAgeing({ dateTo: "2026-09-24", warehouseId: "w1" });

  assert.equal(new URL(requested[0], "http://counter.test").searchParams.get("branchId"), "b1");
  assert.match(requested[1], /\/pharmacy\/reports\/inventory-ageing\?dateTo=2026-09-24&warehouseId=w1$/);
});
