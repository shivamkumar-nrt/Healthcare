import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  APPOINTMENT_SEARCH_SCOPES,
  resolveAppointmentSearchRange,
  shouldRunAppointmentSearch,
} from "./appointment-search.helpers.ts";

const TODAY = "2026-08-06";

describe("resolveAppointmentSearchRange", () => {
  test("pins today to a single day", () => {
    assert.deepEqual(resolveAppointmentSearchRange("today", TODAY), {
      dateFrom: TODAY,
      dateTo: TODAY,
    });
  });

  test("excludes today from future and past", () => {
    // Today has its own scope; overlapping them would double-report it.
    assert.deepEqual(resolveAppointmentSearchRange("future", TODAY), {
      dateFrom: "2026-08-07",
    });
    assert.deepEqual(resolveAppointmentSearchRange("past", TODAY), {
      dateTo: "2026-08-05",
    });
  });

  test("bounds the 3-month scope at both ends", () => {
    assert.deepEqual(resolveAppointmentSearchRange("next3months", TODAY), {
      dateFrom: TODAY,
      dateTo: "2026-11-06",
    });
  });

  test("sends no date filter at all for all-time", () => {
    assert.deepEqual(resolveAppointmentSearchRange("all", TODAY), {});
  });

  test("crosses a year boundary correctly", () => {
    assert.deepEqual(resolveAppointmentSearchRange("past", "2026-01-01"), {
      dateTo: "2025-12-31",
    });
  });

  test("every scope resolves without throwing", () => {
    for (const scope of APPOINTMENT_SEARCH_SCOPES) {
      assert.doesNotThrow(() => resolveAppointmentSearchRange(scope, TODAY));
    }
  });
});

describe("shouldRunAppointmentSearch", () => {
  test("waits for two characters before querying on text alone", () => {
    assert.equal(shouldRunAppointmentSearch("a", "all", "all"), false);
    assert.equal(shouldRunAppointmentSearch("  ", "all", "all"), false);
    assert.equal(shouldRunAppointmentSearch("an", "all", "all"), true);
  });

  test("treats a chosen status or scope as a search on its own", () => {
    assert.equal(shouldRunAppointmentSearch("", "Cancelled", "all"), true);
    assert.equal(shouldRunAppointmentSearch("", "all", "today"), true);
  });

  test("does nothing when nothing has been asked for", () => {
    assert.equal(shouldRunAppointmentSearch("", "all", "all"), false);
  });
});
