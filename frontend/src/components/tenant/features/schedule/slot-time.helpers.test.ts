import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  addMinutesToTime,
  buildFreeSlotTimes,
  buildIntervalSlotTimes,
  formatTime12,
  getNowMinutes,
  minutesToTime,
  timeToMinutes,
  toSlotTime,
} from "./slot-time.helpers.ts";

/**
 * The arithmetic shared by the appointment popup and the procedure popup's
 * "Date & Time" row: the slot list, its labels and the derived end time.
 */

describe("time arithmetic", () => {
  test("converts both ways and wraps past midnight", () => {
    assert.equal(timeToMinutes("11:30"), 690);
    assert.equal(timeToMinutes("08:00:00"), 480);
    assert.equal(minutesToTime(690), "11:30");
    assert.equal(minutesToTime(1440 + 15), "00:15");
    assert.equal(minutesToTime(-15), "23:45");
  });

  test("the end time is the start plus the duration", () => {
    assert.equal(addMinutesToTime("11:30", 75), "12:45");
    assert.equal(addMinutesToTime("08:00", 30), "08:30");
    assert.equal(addMinutesToTime("23:45", 30), "00:15");
  });

  test("labels are 12-hour, as the appointment popup prints them", () => {
    assert.equal(formatTime12("00:05"), "12:05 AM");
    assert.equal(formatTime12("11:30"), "11:30 AM");
    assert.equal(formatTime12("12:00"), "12:00 PM");
    assert.equal(formatTime12("14:45:00"), "2:45 PM");
  });

  test("an API time loses its seconds — no more 08:00:00", () => {
    assert.equal(toSlotTime("08:00:00"), "08:00");
    assert.equal(toSlotTime(null), "");
  });

  test("now is minutes since local midnight", () => {
    assert.equal(getNowMinutes(new Date(2026, 9, 15, 11, 42)), 702);
  });
});

describe("a room's free start times", () => {
  const slots = [
    { startTime: "12:00:00", isAvailable: true },
    { startTime: "11:30:00", isAvailable: true },
    { startTime: "11:45:00", isAvailable: false },
    { startTime: "09:00:00", isAvailable: true },
    { startTime: "12:00:00", isAvailable: true },
  ];

  test("only free ones, sorted, without repeats", () => {
    assert.deepEqual(
      buildFreeSlotTimes(slots, {
        date: "2026-10-16",
        today: "2026-10-15",
        nowMinutes: 600,
      }),
      ["09:00", "11:30", "12:00"],
    );
  });

  test("on today, past times are left out", () => {
    assert.deepEqual(
      buildFreeSlotTimes(slots, {
        date: "2026-10-15",
        today: "2026-10-15",
        nowMinutes: timeToMinutes("11:30"),
      }),
      ["12:00"],
    );
  });

  test("a malformed time is not offered", () => {
    assert.deepEqual(
      buildFreeSlotTimes([{ startTime: "", isAvailable: true }], {
        date: "2026-10-16",
        today: "2026-10-15",
        nowMinutes: 0,
      }),
      [],
    );
  });
});

describe("a day at a fixed step, for a sitting with no room", () => {
  test("from start to end inclusive", () => {
    assert.deepEqual(
      buildIntervalSlotTimes({
        start: "09:00",
        end: "10:00",
        stepMinutes: 15,
        date: "2026-10-16",
        today: "2026-10-15",
        nowMinutes: 0,
      }),
      ["09:00", "09:15", "09:30", "09:45", "10:00"],
    );
  });

  test("past times on today are dropped", () => {
    assert.deepEqual(
      buildIntervalSlotTimes({
        start: "09:00",
        end: "10:00",
        stepMinutes: 30,
        date: "2026-10-15",
        today: "2026-10-15",
        nowMinutes: timeToMinutes("09:10"),
      }),
      ["09:30", "10:00"],
    );
  });
});
