import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { billingService } from "./billing.service.ts";

/*
 * A198 follow-up: the invoice export holds exactly the bills the list shows
 * under its filters (date, doctor, search, status, branch). The list works
 * those out on the rows it loaded, so the export sends those rows' ids, in the
 * list's order, rather than a second copy of the filter rules.
 */
describe("billing service invoice export", () => {
  const originalFetch = globalThis.fetch;
  const originalDocument = (globalThis as { document?: unknown }).document;
  let calls: Array<{ url: string; method: string; body: unknown }>;

  beforeEach(() => {
    calls = [];
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      calls.push({
        url: String(url),
        method: (init.method ?? "GET").toUpperCase(),
        body: init.body ? JSON.parse(String(init.body)) : undefined,
      });
      return new Response(
        JSON.stringify({
          statusCode: 200,
          message: "ok",
          data: { fileName: "x.csv", contentType: "text/csv", base64: "" },
        }),
        { status: 200 },
      );
    }) as typeof fetch;
    // The download link the export clicks.
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({ click() {}, remove() {} }),
      body: { appendChild() {} },
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    (globalThis as { document?: unknown }).document = originalDocument;
  });

  test("sends the listed bills' ids, in the list's order", async () => {
    await billingService.exportInvoices(["invoice-2", "invoice-1"]);

    assert.deepEqual(calls, [
      {
        url: "/api/v1/billing/invoices/export",
        method: "POST",
        body: { invoiceIds: ["invoice-2", "invoice-1"] },
      },
    ]);
  });
});
