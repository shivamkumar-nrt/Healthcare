import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";

import {
  prescriptionTemplateMastersService,
  prescriptionTemplatesService,
} from "./prescription-templates.service";

/*
 * Prescription templates (18-11-2026): managed in Medical Masters, selected
 * on the consultation.
 */
describe("prescription templates service", () => {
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
      return new Response(
        JSON.stringify({ data: [], meta: { totalItems: 0, totalPages: 1 } }),
        { status: 200 },
      );
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  test("the consultation reads the appointment doctor's templates", async () => {
    await prescriptionTemplatesService.forAppointment("appt-1");
    await prescriptionTemplatesService.markUsed("appt-1", "t-1");
    assert.deepEqual(
      calls.map((call) => [call.method, call.url]),
      [
        ["GET", "/api/v1/prescription-templates/for-appointment/appt-1"],
        [
          "POST",
          "/api/v1/prescription-templates/for-appointment/appt-1/t-1/used",
        ],
      ],
    );
  });

  test("the master list filters by status, one doctor or all doctors", async () => {
    await prescriptionTemplateMastersService.list({
      search: " acne ",
      status: "Active",
      doctorId: "doc-1",
      page: 2,
      pageSize: 10,
      sort: { field: "name", direction: "ASC" },
    });
    await prescriptionTemplateMastersService.list({
      doctorId: "all-doctors",
      status: "all",
    });

    const first = new URL(calls[0].url, "http://x");
    assert.equal(first.pathname, "/api/v1/medical-masters/prescription-templates");
    assert.equal(first.searchParams.get("search"), "acne");
    assert.equal(first.searchParams.get("filter.isActive"), "$eq:true");
    assert.equal(first.searchParams.get("filter.doctorId"), "$eq:doc-1");
    assert.equal(first.searchParams.get("page"), "2");
    assert.equal(first.searchParams.get("sortBy"), "name:ASC");

    const second = new URL(calls[1].url, "http://x");
    assert.equal(second.searchParams.get("filter.doctorId"), "$null");
    assert.equal(second.searchParams.get("filter.isActive"), null);
  });

  test("the master creates, edits, reads, deletes and lists doctors", async () => {
    const input = {
      name: "Acne",
      doctorId: null,
      isActive: true,
      items: [{ medication: "Doxy 100" }],
      diagnoses: [],
      generalInstructions: null,
    };
    await prescriptionTemplateMastersService.create(input);
    await prescriptionTemplateMastersService.update("t-1", input);
    await prescriptionTemplateMastersService.get("t-1");
    await prescriptionTemplateMastersService.remove("t-1");
    await prescriptionTemplateMastersService.listDoctors();

    const base = "/api/v1/medical-masters/prescription-templates";
    assert.deepEqual(
      calls.map((call) => [call.method, call.url]),
      [
        ["POST", base],
        ["PUT", `${base}/t-1`],
        ["GET", `${base}/t-1`],
        ["DELETE", `${base}/t-1`],
        ["GET", `${base}/meta/doctors`],
      ],
    );
    assert.deepEqual(calls[0].body, input);
  });
});
