import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import { taxRatesService } from "./tax-rates.service.ts";

/*
 * GST & Taxes (04-11-2026): the calls the General Settings section and every
 * tax dropdown make.
 */
describe("tax rates service", () => {
  const originalFetch = globalThis.fetch;
  let calls: Array<{ url: string; method: string; body: unknown }>;

  beforeEach(() => {
    calls = [];
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      calls.push({
        url: String(url),
        method: (init.method ?? "GET").toUpperCase(),
        body: init.body ? JSON.parse(String(init.body)) : undefined,
      });
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("lists the clinic's taxes", async () => {
    await taxRatesService.list();
    assert.deepEqual(calls, [
      { url: "/api/v1/settings/tax-rates", method: "GET", body: undefined },
    ]);
  });

  test("adds, edits and deletes a tax", async () => {
    await taxRatesService.create({ name: "GST 18%", ratePercent: 18 });
    await taxRatesService.update("tax-1", { ratePercent: 12 });
    await taxRatesService.remove("tax-1");

    assert.deepEqual(calls, [
      {
        url: "/api/v1/settings/tax-rates",
        method: "POST",
        body: { name: "GST 18%", ratePercent: 18 },
      },
      {
        url: "/api/v1/settings/tax-rates/tax-1",
        method: "PATCH",
        body: { ratePercent: 12 },
      },
      {
        url: "/api/v1/settings/tax-rates/tax-1",
        method: "DELETE",
        body: undefined,
      },
    ]);
  });

  test("shows the server's reason when a tax in use cannot be deleted", async () => {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ message: '"GST 18%" is used by 3 services.' }),
        { status: 400 },
      )) as typeof fetch;

    await assert.rejects(taxRatesService.remove("tax-1"), {
      message: '"GST 18%" is used by 3 services.',
    });
  });
});
