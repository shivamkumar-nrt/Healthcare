import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  FOLLOW_UP_DOCTOR_UNAVAILABLE_MESSAGE,
  calculateFollowUpDate,
  followUpAvailabilityError,
  formatFollowUpDateLabel,
  formatFollowUpInterval,
  todayDateKey,
} from "./follow-up-date.helpers.ts";

describe("follow-up date", () => {
  test("3 daily is three days ahead", () => {
    assert.equal(calculateFollowUpDate("2026-08-06", 3, "daily"), "2026-08-09");
  });

  test("daily rolls into the next month", () => {
    assert.equal(calculateFollowUpDate("2026-08-30", 5, "daily"), "2026-09-04");
  });

  test("2 weekly is two weeks ahead, not two visits", () => {
    // 2026-08-06 is a Thursday; two weeks on is still a Thursday.
    const result = calculateFollowUpDate("2026-08-06", 2, "weekly");
    assert.equal(result, "2026-08-20");
    assert.equal(new Date(`${result}T00:00:00Z`).getUTCDay(), 4);
  });

  test("1 weekly is a week ahead", () => {
    assert.equal(calculateFollowUpDate("2026-08-06", 1, "weekly"), "2026-08-13");
  });

  test("crosses a month boundary on weeks", () => {
    assert.equal(calculateFollowUpDate("2026-08-27", 1, "weekly"), "2026-09-03");
  });

  test("monthly keeps the day of month", () => {
    assert.equal(
      calculateFollowUpDate("2026-08-06", 3, "monthly"),
      "2026-11-06",
    );
  });

  test("monthly clamps to a shorter month instead of overflowing", () => {
    // A naive setMonth turns 31 Jan + 1 month into 3 March. It must not.
    assert.equal(
      calculateFollowUpDate("2026-01-31", 1, "monthly"),
      "2026-02-28",
    );
  });

  test("monthly clamps to 29 February in a leap year", () => {
    assert.equal(
      calculateFollowUpDate("2028-01-31", 1, "monthly"),
      "2028-02-29",
    );
  });

  test("monthly rolls the year over", () => {
    assert.equal(
      calculateFollowUpDate("2026-11-15", 3, "monthly"),
      "2027-02-15",
    );
  });

  test("weekly survives a DST-style boundary without slipping a day", () => {
    assert.equal(calculateFollowUpDate("2026-03-26", 2, "weekly"), "2026-04-09");
  });

  test("accepts the count as the string the input gives us", () => {
    assert.equal(
      calculateFollowUpDate("2026-08-06", "2", "weekly"),
      "2026-08-20",
    );
  });

  test("returns null for a half-filled form rather than a bad date", () => {
    assert.equal(calculateFollowUpDate("2026-08-06", "", "weekly"), null);
    assert.equal(calculateFollowUpDate("2026-08-06", 2, ""), null);
    assert.equal(calculateFollowUpDate("2026-08-06", 0, "weekly"), null);
    assert.equal(calculateFollowUpDate("not-a-date", 2, "weekly"), null);
  });

  test("todayDateKey reads the local calendar date", () => {
    assert.equal(todayDateKey(new Date(2026, 7, 6)), "2026-08-06");
  });

  test("labels the date in words, and nothing for an empty one", () => {
    // Exact punctuation is the locale's business; what matters is that the
    // weekday, day, month and year are all there and the date is not shifted.
    const label = formatFollowUpDateLabel("2026-08-20");
    for (const part of ["Thu", "20", "Aug", "2026"]) {
      assert.ok(label.includes(part), `expected "${part}" in "${label}"`);
    }
    assert.equal(formatFollowUpDateLabel(null), "");
    assert.equal(formatFollowUpDateLabel("nonsense"), "");
  });

  test("states the interval in the unit picked, singular at one", () => {
    assert.equal(formatFollowUpInterval(3, "daily"), "3 days");
    assert.equal(formatFollowUpInterval(1, "daily"), "1 day");
    assert.equal(formatFollowUpInterval("2", "weekly"), "2 weeks");
    assert.equal(formatFollowUpInterval(1, "monthly"), "1 month");
  });

  test("says nothing while either half of the interval is missing", () => {
    assert.equal(formatFollowUpInterval(2, ""), "");
    assert.equal(formatFollowUpInterval("", "weekly"), "");
    assert.equal(formatFollowUpInterval(0, "weekly"), "");
  });
});

// A212: the doctor's availability is checked as soon as a follow-up date is
// picked, by the same rule completing the consultation applies, instead of
// only failing once the whole EMR has been filled in.
describe("follow-up date availability (A212)", () => {
  const slot = (startTime: string, isAvailable: boolean) => ({
    startTime,
    isAvailable,
  });

  test("a day with no sitting (Sunday, leave, closure) is refused", () => {
    assert.equal(
      followUpAvailabilityError([]),
      "Doctor is not available on this date. Please select another date.",
    );
  });

  test("a day whose slots are all taken is refused", () => {
    assert.equal(
      followUpAvailabilityError([slot("10:00", false), slot("10:20", false)]),
      FOLLOW_UP_DOCTOR_UNAVAILABLE_MESSAGE,
    );
  });

  test("any free slot will do when no time was fixed", () => {
    assert.equal(
      followUpAvailabilityError([slot("10:00", false), slot("10:20", true)]),
      null,
    );
  });

  test("a fixed follow-up time needs that slot free", () => {
    const slots = [slot("10:00", false), slot("10:20", true)];
    assert.equal(followUpAvailabilityError(slots, "10:20"), null);
    assert.equal(followUpAvailabilityError(slots, "10:20:00"), null);
    assert.match(
      followUpAvailabilityError(slots, "10:00") ?? "",
      /10:00 is not available on this date/,
    );
  });

  test("the EMR checks the date when it is picked and shows the error by the field", async () => {
    const { readFileSync } = await import("node:fs");
    const page = readFileSync(
      new URL("./StartConsultationPage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(page, /appointmentsService\s*\.getAvailability\(\{/);
    assert.match(page, /followUpAvailabilityError\(/);
    assert.match(page, /aria-invalid=\{Boolean\(followUpDateError\)\}/);
    assert.match(page, /aria-describedby=\{\s*followUpDateError \? "follow-up-date-error" : undefined\s*\}/);
    assert.match(page, /id="follow-up-date-error"/);
  });
});
