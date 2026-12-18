import assert from "node:assert/strict";
import test from "node:test";

import { accountsApi } from "./accountsApi";
import { ApiError } from "../http";

/**
 * The API validates every query with `forbidNonWhitelisted`, so a key the DTO
 * does not declare is a 400 rather than an ignored parameter. These pin the
 * exact URL each call builds against the DTO it lands on.
 */

function recordingFetch(data: unknown = [], status = 200) {
  const requests: Array<{ path: string; method: string; body: unknown }> = [];
  const stub = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input), "http://counter.test");
    requests.push({
      path: url.pathname + url.search,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    });
    return new Response(JSON.stringify({ statusCode: status, message: "ok", data }), {
      status,
      headers: { "content-type": "application/json" },
    });
  };
  return { stub, requests };
}

test("the books take `from` and `to`, and nothing else", async (t) => {
  const { stub, requests } = recordingFetch({});
  t.mock.method(globalThis, "fetch", stub);

  await accountsApi.cashBankBook({ from: "2026-09-01", to: "2026-09-30" });
  await accountsApi.dayBook({ from: "2026-09-01", to: "2026-09-30" });
  await accountsApi.dutiesAndTaxes({ from: "2026-09-01", to: "2026-09-30" });

  assert.deepEqual(
    requests.map((r) => r.path),
    [
      "/api/v1/pharmacy/accounting/books/cash-bank?from=2026-09-01&to=2026-09-30",
      "/api/v1/pharmacy/accounting/books/day-book?from=2026-09-01&to=2026-09-30",
      "/api/v1/pharmacy/accounting/books/duties-and-taxes?from=2026-09-01&to=2026-09-30",
    ],
  );
});

test("the vouchers list filters by type and period", async (t) => {
  const { stub, requests } = recordingFetch([{ id: "v1" }]);
  t.mock.method(globalThis, "fetch", stub);

  const rows = await accountsApi.vouchers({ from: "2026-09-01", to: "2026-09-30", voucherType: "Debit Note", limit: 2000 });

  assert.equal(rows.length, 1);
  assert.equal(
    requests[0].path,
    "/api/v1/pharmacy/accounting/vouchers?from=2026-09-01&to=2026-09-30&voucherType=Debit+Note&limit=2000",
  );
});

test("a cancel and an ignore carry the reason the API requires", async (t) => {
  const { stub, requests } = recordingFetch({});
  t.mock.method(globalThis, "fetch", stub);

  await accountsApi.cancelVoucher("v1", "Duplicate");
  await accountsApi.ignoreBankLine("l1", "Charge booked by journal");
  await accountsApi.unmatchBankLine("l2");

  assert.deepEqual(requests[0], {
    path: "/api/v1/pharmacy/accounting/vouchers/v1/cancel",
    method: "POST",
    body: { reason: "Duplicate" },
  });
  assert.deepEqual(requests[1].body, { reason: "Charge booked by journal" });
  assert.equal(requests[2].path, "/api/v1/pharmacy/accounting/bank/statement-lines/l2/unmatch");
});

test("GST and payables reads use the `dateFrom`/`dateTo` names", async (t) => {
  const { stub, requests } = recordingFetch({});
  t.mock.method(globalThis, "fetch", stub);

  await accountsApi.purchaseRegister({ dateFrom: "2026-09-01", dateTo: "2026-09-30" });
  await accountsApi.gstr1({ dateFrom: "2026-09-01", dateTo: "2026-09-30", branchId: null });
  await accountsApi.gstr1({ dateFrom: "2026-09-01", dateTo: "2026-09-30", branchId: "b1" });
  await accountsApi.supplierStatement("s1", { dateFrom: "2026-04-01", dateTo: "2026-09-30" });
  await accountsApi.dueSchedule({ withinDays: 30 });

  assert.deepEqual(
    requests.map((r) => r.path),
    [
      "/api/v1/pharmacy/returns/purchase-register?dateFrom=2026-09-01&dateTo=2026-09-30",
      "/api/v1/pharmacy/returns/gstr1?dateFrom=2026-09-01&dateTo=2026-09-30",
      "/api/v1/pharmacy/returns/gstr1?dateFrom=2026-09-01&dateTo=2026-09-30&branchId=b1",
      "/api/v1/pharmacy/suppliers/s1/statement?dateFrom=2026-04-01&dateTo=2026-09-30",
      "/api/v1/pharmacy/payables/due-schedule?withinDays=30",
    ],
  );
});

test("a failed read throws rather than passing for an empty book", async (t) => {
  const { stub } = recordingFetch(null, 403);
  t.mock.method(globalThis, "fetch", stub);

  await assert.rejects(
    () => accountsApi.cashBankBook({ from: "2026-09-01", to: "2026-09-30" }),
    (error: unknown) => error instanceof ApiError && error.isForbidden,
  );
});

test("a list read that comes back without an array is an empty list", async (t) => {
  const { stub } = recordingFetch(null);
  t.mock.method(globalThis, "fetch", stub);

  assert.deepEqual(await accountsApi.creditNotes({}), []);
});
