import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { parseCalendarDateParam } from "./schedule-calendar-date-param.helpers.ts";

describe("the calendar's ?date= hand-off", () => {
  test("a yyyy-MM-dd day opens on that local day", () => {
    const parsed = parseCalendarDateParam("2026-08-14");

    assert.ok(parsed);
    assert.equal(parsed.getFullYear(), 2026);
    assert.equal(parsed.getMonth(), 7);
    assert.equal(parsed.getDate(), 14);
    // Local midnight, not UTC — the grid keys its day off the local date, so a
    // UTC parse would land reception a day early east of Greenwich.
    assert.equal(parsed.getHours(), 0);
  });

  test("a missing or malformed value leaves the grid alone", () => {
    assert.equal(parseCalendarDateParam(null), null);
    assert.equal(parseCalendarDateParam(""), null);
    assert.equal(parseCalendarDateParam("today"), null);
    assert.equal(parseCalendarDateParam("14-08-2026"), null);
    assert.equal(parseCalendarDateParam("2026-8-4"), null);
    assert.equal(parseCalendarDateParam("2026-08-14T10:30:00.000Z"), null);
  });

  test("a day that does not exist is refused rather than rolled over", () => {
    assert.equal(parseCalendarDateParam("2026-02-31"), null);
    assert.equal(parseCalendarDateParam("2026-13-01"), null);
    assert.equal(parseCalendarDateParam("2026-00-10"), null);
  });

  test("a leap day still resolves", () => {
    const parsed = parseCalendarDateParam("2028-02-29");

    assert.ok(parsed);
    assert.equal(parsed.getMonth(), 1);
    assert.equal(parsed.getDate(), 29);
  });
});
