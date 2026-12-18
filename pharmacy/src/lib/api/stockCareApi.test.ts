import assert from "node:assert/strict";
import test from "node:test";

import { stockCareApi } from "./stockCareApi";

/**
 * The query strings these screens send have to be ones the API accepts: each
 * endpoint whitelists its parameters and refuses an unknown one with a 400,
 * which would show as an error on a screen that did nothing wrong.
 */

function recordingFetch(data: unknown = []) {
  const calls: Array<{ path: string; method: string; body: string | null }> = [];
  const fetchStub = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input), "http://counter.test");
    calls.push({
      path: url.pathname.replace(/^.*\/api\/v1/, "") + url.search,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? init.body : null,
    });
    return new Response(JSON.stringify({ statusCode: 200, message: "ok", data }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { calls, fetchStub };
}

test("the picking sheet asks for its window and counter only", async (t) => {
  const { calls, fetchStub } = recordingFetch({ rows: [] });
  t.mock.method(globalThis, "fetch", fetchStub);
  await stockCareApi.pickingSheet({ withinDays: 60, pharmacyId: undefined });
  assert.equal(calls[0].path, "/pharmacy/picking-sheet?withinDays=60");
});

test("the quarantine run is a POST with an empty body", async (t) => {
  const { calls, fetchStub } = recordingFetch({ quarantined: 0, batches: [] });
  t.mock.method(globalThis, "fetch", fetchStub);
  const result = await stockCareApi.quarantineRun();
  assert.deepEqual(calls[0], { path: "/pharmacy/expiry/quarantine-run", method: "POST", body: "{}" });
  assert.deepEqual(result, { quarantined: 0, batches: [] });
});

test("a write-off request sends the DTO's fields", async (t) => {
  const { calls, fetchStub } = recordingFetch({});
  t.mock.method(globalThis, "fetch", fetchStub);
  await stockCareApi.requestWriteOff({ batchId: "b1", quantity: 3, reason: "Expired" });
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].path, "/pharmacy/write-offs");
  assert.deepEqual(JSON.parse(calls[0].body ?? "{}"), { batchId: "b1", quantity: 3, reason: "Expired" });
});

test("reports send windowDays and dateTo, nothing else", async (t) => {
  const { calls, fetchStub } = recordingFetch({});
  t.mock.method(globalThis, "fetch", fetchStub);
  await stockCareApi.movement({ windowDays: 180 });
  await stockCareApi.inventoryAgeing({ dateTo: "2026-09-24" });
  assert.equal(calls[0].path, "/pharmacy/reports/movement?windowDays=180");
  assert.equal(calls[1].path, "/pharmacy/reports/inventory-ageing?dateTo=2026-09-24");
});

test("includeInactive is sent only when true, as the string the API validates", async (t) => {
  const { calls, fetchStub } = recordingFetch([]);
  t.mock.method(globalThis, "fetch", fetchStub);
  await stockCareApi.substitutions({ includeInactive: false });
  await stockCareApi.substitutions({ includeInactive: true, prescribedMedicineId: "m1" });
  assert.equal(calls[0].path, "/pharmacy/substitutions");
  assert.equal(calls[1].path, "/pharmacy/substitutions?prescribedMedicineId=m1&includeInactive=true");
});

test("substitute lookup, approval and withdrawal hit their routes", async (t) => {
  const { calls, fetchStub } = recordingFetch([]);
  t.mock.method(globalThis, "fetch", fetchStub);
  await stockCareApi.substituteOptions("m1");
  await stockCareApi.createSubstitution({ prescribedMedicineId: "a", substituteMedicineId: "b", isBidirectional: true });
  await stockCareApi.withdrawSubstitution("r1");
  assert.equal(calls[0].path, "/pharmacy/substitutions/options?prescribedMedicineId=m1");
  assert.deepEqual([calls[1].method, calls[1].path], ["POST", "/pharmacy/substitutions"]);
  assert.deepEqual([calls[2].method, calls[2].path], ["DELETE", "/pharmacy/substitutions/r1"]);
});

test("a failed read throws rather than looking like an empty list", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    new Response(JSON.stringify({ statusCode: 403, message: "Permission denied" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    }),
  );
  await assert.rejects(() => stockCareApi.writeOffs({}), /Permission denied/);
});
