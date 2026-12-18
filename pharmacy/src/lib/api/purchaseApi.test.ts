import assert from "node:assert/strict";
import test from "node:test";

import { ApiError } from "../http";
import { purchaseDocsApi } from "./purchaseApi";

/**
 * The purchase document client, against a stubbed `fetch` shaped the way the
 * controller answers: the envelope, and for the register one object rather
 * than a paginated list.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function recordingFetch(respond: () => Response) {
  const calls: Array<{ url: URL; init?: RequestInit }> = [];
  const fetchStub = async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: new URL(String(input), "http://counter.test"), init });
    return respond();
  };
  return { fetchStub, calls };
}

test("the GRN register is read as the object the service returns, not as a page", async (t) => {
  const register = {
    rows: [{ id: "g1", code: "GRN-000001" }],
    totalCount: 1,
    truncated: false,
    totals: { receiptCount: 1, totalValue: 500, freeQty: 0 },
    registerBeginsOn: "2026-09-01",
    coverageNote: "…",
  };
  const { fetchStub, calls } = recordingFetch(() =>
    jsonResponse({ statusCode: 200, message: "ok", data: register }),
  );
  t.mock.method(globalThis, "fetch", fetchStub);

  const result = await purchaseDocsApi.listGoodsReceipts({
    supplierId: "sup-1",
    dateFrom: "2026-09-01",
    search: "",
    limit: 500,
  });

  assert.equal(result.rows.length, 1);
  assert.equal(result.registerBeginsOn, "2026-09-01");
  assert.equal(calls[0].url.pathname, "/api/v1/pharmacy/goods-receipts");
  assert.equal(calls[0].url.search, "?supplierId=sup-1&dateFrom=2026-09-01&limit=500");
});

test("outstandingOnly is sent only as true, since the API reads 'false' as true", async (t) => {
  const { fetchStub, calls } = recordingFetch(() => jsonResponse({ statusCode: 200, message: "ok", data: [] }));
  t.mock.method(globalThis, "fetch", fetchStub);

  await purchaseDocsApi.listSupplierBills({ outstandingOnly: false, status: "Unpaid" });
  await purchaseDocsApi.listSupplierBills({ outstandingOnly: true });

  assert.equal(calls[0].url.search, "?status=Unpaid");
  assert.equal(calls[1].url.search, "?outstandingOnly=true");
});

test("a status change sends only the status", async (t) => {
  const { fetchStub, calls } = recordingFetch(() =>
    jsonResponse({ statusCode: 200, message: "ok", data: { id: "po-1" } }),
  );
  t.mock.method(globalThis, "fetch", fetchStub);

  await purchaseDocsApi.setPurchaseOrderStatus("po-1", "Ordered");

  assert.equal(calls[0].url.pathname, "/api/v1/pharmacy/purchase-orders/po-1/status");
  assert.equal(calls[0].init?.method, "PATCH");
  assert.equal(calls[0].init?.body, JSON.stringify({ status: "Ordered" }));
});

test("rate variance unwraps its rows and survives an empty answer", async (t) => {
  const { fetchStub } = recordingFetch(() =>
    jsonResponse({ statusCode: 200, message: "ok", data: { rows: [{ medicineId: "m" }] } }),
  );
  t.mock.method(globalThis, "fetch", fetchStub);
  assert.equal((await purchaseDocsApi.rateVariance()).length, 1);

  t.mock.method(globalThis, "fetch", recordingFetch(() => jsonResponse({ statusCode: 200, message: "ok", data: null })).fetchStub);
  assert.deepEqual(await purchaseDocsApi.rateVariance(), []);
});

test("an import posts the file as multipart with its fields, and lets the browser set the boundary", async (t) => {
  const result = { createdCount: 1, updatedCount: 0, successCount: 3, failureCount: 0, rowErrors: [], receipts: ["GRN-9"] };
  const { fetchStub, calls } = recordingFetch(() => jsonResponse({ statusCode: 201, message: "ok", data: result }));
  t.mock.method(globalThis, "fetch", fetchStub);

  const file = new File(["Item,Batch\nA,B"], "delivery.csv", { type: "text/csv" });
  const answer = await purchaseDocsApi.importGoodsReceipts(file, { supplierId: "sup-1", warehouseId: undefined });

  assert.deepEqual(answer, result);
  assert.equal(calls[0].url.pathname, "/api/v1/pharmacy/goods-receipts/import");
  assert.equal(calls[0].init?.method, "POST");
  assert.equal(calls[0].init?.headers, undefined, "no Content-Type: the boundary is the browser's");
  const form = calls[0].init?.body as FormData;
  assert.ok(form instanceof FormData);
  assert.equal(form.get("supplierId"), "sup-1");
  assert.equal(form.has("warehouseId"), false, "an empty field is left out");
  assert.equal((form.get("file") as File).name, "delivery.csv");
});

test("the item import posts to the medicine importer with its warehouse", async (t) => {
  const result = { createdCount: 1, updatedCount: 0, successCount: 1, failureCount: 0, rowErrors: [], skippedRows: [] };
  const { fetchStub, calls } = recordingFetch(() => jsonResponse({ statusCode: 201, message: "ok", data: result }));
  t.mock.method(globalThis, "fetch", fetchStub);

  const answer = await purchaseDocsApi.importItems(new File(["x"], "STOCK.xlsx"), { warehouseId: "wh-1" });

  assert.deepEqual(answer, result);
  assert.equal(calls[0].url.pathname, "/api/v1/pharmacy/medicines/import");
  const form = calls[0].init?.body as FormData;
  assert.equal(form.get("warehouseId"), "wh-1");
  assert.equal((form.get("file") as File).name, "STOCK.xlsx");
});

test("a refused import reads as the server's own message", async (t) => {
  const { fetchStub } = recordingFetch(() =>
    jsonResponse({ statusCode: 400, message: "Import file is missing a header row.", error: "Bad Request" }, 400),
  );
  t.mock.method(globalThis, "fetch", fetchStub);

  await assert.rejects(
    purchaseDocsApi.importSuppliers(new File(["x"], "suppliers.xlsx")),
    (error: unknown) =>
      error instanceof ApiError &&
      error.status === 400 &&
      error.message === "Import file is missing a header row.",
  );
});
