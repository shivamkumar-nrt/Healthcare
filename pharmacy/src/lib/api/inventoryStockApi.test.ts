import assert from "node:assert/strict";
import test from "node:test";

import { inventoryStockApi } from "./inventoryStockApi";

/**
 * The routes and methods, pinned against a stubbed `fetch`: a path or verb
 * that drifts from the controller fails silently in the browser (the safe
 * reads degrade to empty), so it is caught here instead.
 */

function recordingFetch(data: unknown = null, meta?: unknown) {
  const calls: Array<{ path: string; method: string; body: unknown }> = [];
  const fetchStub = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input), "http://counter.test");
    calls.push({
      path: decodeURIComponent(url.pathname + url.search),
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    return new Response(JSON.stringify({ statusCode: 200, message: "ok", data, ...(meta ? { meta } : {}) }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { fetchStub, calls };
}

test("reads hit the controller's routes with only the params it applies", async (t) => {
  const { fetchStub, calls } = recordingFetch([]);
  t.mock.method(globalThis, "fetch", fetchStub);

  await inventoryStockApi.stockBalances({ locationType: "warehouse" });
  await inventoryStockApi.companyWiseStock("  cipla ");
  await inventoryStockApi.stockTakes("Submitted");
  await inventoryStockApi.stockValuation({ category: "Tablet" });
  await inventoryStockApi.stockValuation({ category: "", warehouseId: "w1" });
  await inventoryStockApi.closingStock("2026-03-31");
  await inventoryStockApi.closingStock("2026-03-31", "b1");

  assert.deepEqual(
    calls.map((call) => call.path.replace(/^.*\/api\/v1/, "")),
    [
      "/pharmacy/stock-balances?locationType=warehouse",
      "/pharmacy/stock/company-wise?search=cipla",
      "/pharmacy/stock-takes?status=Submitted",
      "/pharmacy/reports/stock-valuation?category=Tablet",
      "/pharmacy/reports/stock-valuation?warehouseId=w1",
      "/pharmacy/reports/closing-stock?asOfDate=2026-03-31",
      "/pharmacy/reports/closing-stock?asOfDate=2026-03-31&branchId=b1",
    ],
  );
});

test("the full ledger pages at the API's cap of 100", async (t) => {
  const { fetchStub, calls } = recordingFetch([], {
    itemsPerPage: 100,
    totalItems: 0,
    currentPage: 1,
    totalPages: 1,
  });
  t.mock.method(globalThis, "fetch", fetchStub);

  await inventoryStockApi.ledgerAll({ "filter.medicineId": "$eq:m1" });
  assert.equal(calls.length, 1);
  assert.match(calls[0].path, /stock-transactions\?filter\.medicineId=\$eq:m1&limit=100&page=1$/);
});

test("stock-take writes use the controller's verbs and bodies", async (t) => {
  const { fetchStub, calls } = recordingFetch({ id: "s1" });
  t.mock.method(globalThis, "fetch", fetchStub);

  await inventoryStockApi.startStockTake({ pharmacyId: "c1", rackFilter: "A1" });
  await inventoryStockApi.recordStockTakeCounts("s1", {
    lines: [{ lineId: "l1", countedQty: 4 }],
    submit: true,
  });
  await inventoryStockApi.approveStockTake("s1");
  await inventoryStockApi.cancelStockTake("s1", "  rack relabelled  ");
  await inventoryStockApi.cancelStockTake("s1", "   ");

  assert.deepEqual(
    calls.map((call) => [call.method, call.path.replace(/^.*\/api\/v1/, ""), call.body]),
    [
      ["POST", "/pharmacy/stock-takes", { pharmacyId: "c1", rackFilter: "A1" }],
      ["PUT", "/pharmacy/stock-takes/s1/counts", { lines: [{ lineId: "l1", countedQty: 4 }], submit: true }],
      ["POST", "/pharmacy/stock-takes/s1/approve", {}],
      ["POST", "/pharmacy/stock-takes/s1/cancel", { reason: "rack relabelled" }],
      ["POST", "/pharmacy/stock-takes/s1/cancel", {}],
    ],
  );
});
