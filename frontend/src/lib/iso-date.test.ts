import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { getTodayIsoDate, isNotFutureIsoDate } from "./iso-date.ts";

/**
 * Date-of-birth fields were letting people be born in the future.
 *
 * The staff wizard's picker offered years through 2030 and its schema accepted
 * whatever came back, so a member could be saved with a birth date ahead of
 * today — which reads as a negative age wherever one is derived from it.
 *
 * Two of the three screens that needed this had already written the same helper
 * out by hand, and they did not agree: one built the date from the LOCAL
 * calendar, the other from `toISOString()`, which converts to UTC first. For
 * anyone east of Greenwich those differ for the first hours of every day — in
 * IST, any time before 05:30 — so the UTC one capped its picker at yesterday
 * and would have refused a baby born this morning. One definition now, and it
 * is the local one, because it is the calendar the picker itself is showing.
 */

describe("today, as a date input speaks it", () => {
  test("is the local calendar date, not the UTC one", () => {
    const now = new Date();
    const expected = `${now.getFullYear()}-${`${now.getMonth() + 1}`.padStart(
      2,
      "0",
    )}-${`${now.getDate()}`.padStart(2, "0")}`;

    assert.equal(getTodayIsoDate(), expected);
  });

  test("is shaped so a date input accepts it and strings sort by date", () => {
    // `YYYY-MM-DD` compares lexicographically in date order, which is what lets
    // the checks below be plain string comparisons.
    assert.match(getTodayIsoDate(), /^\d{4}-\d{2}-\d{2}$/);
    assert.ok("2025-12-31" < "2026-01-01");
  });
});

describe("whether a date is in the future", () => {
  const shift = (days: number) => {
    const date = new Date();
    date.setDate(date.getDate() + days);
    return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(
      2,
      "0",
    )}-${`${date.getDate()}`.padStart(2, "0")}`;
  };

  test("today is allowed", () => {
    // Someone born this morning is a real patient.
    assert.equal(isNotFutureIsoDate(getTodayIsoDate()), true);
  });

  test("yesterday and long ago are allowed", () => {
    assert.equal(isNotFutureIsoDate(shift(-1)), true);
    assert.equal(isNotFutureIsoDate("1948-02-29"), true);
  });

  test("tomorrow is refused", () => {
    assert.equal(isNotFutureIsoDate(shift(1)), false);
  });

  test("a date years out is refused", () => {
    // The reported case: the picker was offering 2027 through 2030.
    assert.equal(isNotFutureIsoDate("2030-01-01"), false);
  });

  test("an empty value is not treated as a future date", () => {
    /*
     * Whether a date is REQUIRED is a different question. Answering both here
     * would force every optional date field to either demand a value or write
     * its own check; callers add `.min(1, ...)` when they need one.
     */
    assert.equal(isNotFutureIsoDate(""), true);
    assert.equal(isNotFutureIsoDate("   "), true);
  });

  test("surrounding whitespace does not smuggle a future date past it", () => {
    assert.equal(isNotFutureIsoDate(`  ${shift(1)}  `), false);
  });
});
