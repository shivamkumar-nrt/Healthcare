import assert from "node:assert/strict";
import test from "node:test";

import { salesDeliveryApi } from "./salesDeliveryApi";

/**
 * The routes and bodies these screens send, checked against the backend
 * controllers (pharmacy.controller.ts, pharmacy-operations.controller.ts), so
 * a renamed field fails here rather than as a 400 at the counter.
 */

function recordingFetch(data: unknown = {}, status = 200) {
  const calls: Array<{ path: string; method: string; body: unknown }> = [];
  const fetchStub = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input), "http://counter.test");
    calls.push({
      path: url.pathname + url.search,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    return new Response(JSON.stringify({ statusCode: status, message: "x", data }), {
      status,
      headers: { "content-type": "application/json" },
    });
  };
  return { fetchStub, calls };
}

test("the bill list passes its filters and drops blanks", async (t) => {
  const { fetchStub, calls } = recordingFetch([]);
  t.mock.method(globalThis, "fetch", fetchStub);

  const rows = await salesDeliveryApi.listSales({
    dateFrom: "2026-09-01",
    dateTo: "2026-09-24",
    search: "",
    kind: "Sale",
    limit: 500,
  });

  assert.deepEqual(rows, []);
  assert.match(
    calls[0].path,
    /\/api\/v1\/pharmacy\/pos\/sales\?dateFrom=2026-09-01&dateTo=2026-09-24&kind=Sale&limit=500$/,
  );
});

test("sending an invoice names channels only when the counter chose one", async (t) => {
  const { fetchStub, calls } = recordingFetch({ sentChannel: null, attempts: [] });
  t.mock.method(globalThis, "fetch", fetchStub);

  await salesDeliveryApi.sendInvoice("s1");
  await salesDeliveryApi.sendInvoice("s1", ["email"]);

  assert.match(calls[0].path, /\/pharmacy\/pos\/sales\/s1\/invoice\/send$/);
  assert.equal(calls[0].method, "POST");
  assert.deepEqual(calls[0].body, {});
  assert.deepEqual(calls[1].body, { channels: ["email"] });
});

test("closing and reopening a day post to the closure routes", async (t) => {
  const { fetchStub, calls } = recordingFetch({ id: "c1" });
  t.mock.method(globalThis, "fetch", fetchStub);

  await salesDeliveryApi.closeDay({ date: "2026-09-24", countedCash: 4950, cashBanked: 0 });
  await salesDeliveryApi.reopenDay("c1", "Miscounted the 100s");

  assert.match(calls[0].path, /\/pharmacy\/cash-closures$/);
  assert.deepEqual(calls[0].body, { date: "2026-09-24", countedCash: 4950, cashBanked: 0 });
  assert.match(calls[1].path, /\/pharmacy\/cash-closures\/c1\/reopen$/);
  assert.deepEqual(calls[1].body, { reason: "Miscounted the 100s" });
});

test("a delivery status change is a PATCH on its status route", async (t) => {
  const { fetchStub, calls } = recordingFetch({ id: "d1" });
  t.mock.method(globalThis, "fetch", fetchStub);

  await salesDeliveryApi.updateDeliveryStatus("d1", { status: "Failed", failureReason: "Locked" });

  assert.equal(calls[0].method, "PATCH");
  assert.match(calls[0].path, /\/pharmacy\/deliveries\/d1\/status$/);
  assert.deepEqual(calls[0].body, { status: "Failed", failureReason: "Locked" });
});

test("marking a hold paid sends the reference only when there is one", async (t) => {
  const { fetchStub, calls } = recordingFetch({ id: "r1" });
  t.mock.method(globalThis, "fetch", fetchStub);

  await salesDeliveryApi.markReservationPaid("r1");
  await salesDeliveryApi.markReservationPaid("r1", "pay_123");

  assert.match(calls[0].path, /\/pharmacy\/reservations\/r1\/paid$/);
  assert.deepEqual(calls[0].body, {});
  assert.deepEqual(calls[1].body, { reference: "pay_123" });
});

test("a refused read throws, so the screen shows an error and not an empty day", async (t) => {
  const { fetchStub } = recordingFetch(null, 403);
  t.mock.method(globalThis, "fetch", fetchStub);

  await assert.rejects(() => salesDeliveryApi.dayEnd({ date: "2026-09-24" }));
});
