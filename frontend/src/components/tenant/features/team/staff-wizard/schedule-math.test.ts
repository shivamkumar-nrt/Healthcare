import assert from "node:assert/strict";
import test from "node:test";

import {
  describeDay,
  formatClock,
  formatMinutes,
  isBreakInsideAnySession,
  isSessionInvalid,
  previewSlots,
  sessionMinutes,
  tallyDay,
  toMinutes,
  type DaySchedule,
} from "./schedule-math.ts";

const session = (startTime: string, endTime: string) => ({
  key: `${startTime}-${endTime}`,
  startTime,
  endTime,
});

const breakRow = (startTime: string, endTime: string) => ({
  key: `b-${startTime}`,
  type: "lunch",
  startTime,
  endTime,
  note: "",
});

const day = (overrides: Partial<DaySchedule> = {}): DaySchedule => ({
  day: "Monday",
  isWorking: true,
  frequency: "every_week",
  sessions: [session("10:00", "14:00"), session("16:00", "19:00")],
  breaks: [],
  ...overrides,
});

test("toMinutes parses a wall clock and rejects nonsense", () => {
  assert.equal(toMinutes("00:00"), 0);
  assert.equal(toMinutes("10:30"), 630);
  assert.equal(toMinutes("23:59"), 1439);
  assert.equal(toMinutes(""), null);
  assert.equal(toMinutes("24:00"), null);
  assert.equal(toMinutes("10:60"), null);
  assert.equal(toMinutes("abc"), null);
});

test("formatMinutes reads as hours and minutes", () => {
  assert.equal(formatMinutes(45), "45 m");
  assert.equal(formatMinutes(60), "1 h");
  assert.equal(formatMinutes(390), "6 h 30 m");
});

test("formatClock renders a 12-hour label", () => {
  assert.equal(formatClock("10:00"), "10 am");
  assert.equal(formatClock("00:00"), "12 am");
  assert.equal(formatClock("12:00"), "12 pm");
  assert.equal(formatClock("19:30"), "7:30 pm");
});

test("a session ending before it starts contributes no time", () => {
  assert.equal(sessionMinutes(session("10:00", "14:00")), 240);
  assert.equal(sessionMinutes(session("14:00", "10:00")), 0);
  assert.equal(sessionMinutes(session("10:00", "10:00")), 0);
});

test("isSessionInvalid flags a backwards or half-filled sitting", () => {
  assert.equal(isSessionInvalid(session("10:00", "14:00")), false);
  assert.equal(isSessionInvalid(session("14:00", "10:00")), true);
  assert.equal(isSessionInvalid(session("10:00", "")), true);
  // Both blank is an untouched row, not an error.
  assert.equal(isSessionInvalid(session("", "")), false);
});

test("a break counts only when it sits wholly inside one sitting", () => {
  const sessions = [session("10:00", "14:00"), session("16:00", "19:00")];

  assert.equal(isBreakInsideAnySession(breakRow("12:30", "13:00"), sessions), true);
  // Straddling the gap between the two sittings.
  assert.equal(isBreakInsideAnySession(breakRow("13:30", "16:30"), sessions), false);
  // Running past the end of the evening sitting.
  assert.equal(isBreakInsideAnySession(breakRow("18:30", "19:30"), sessions), false);
  // Backwards.
  assert.equal(isBreakInsideAnySession(breakRow("13:00", "12:30"), sessions), false);
});

test("tallyDay subtracts breaks from the bookable total", () => {
  const result = tallyDay(day({ breaks: [breakRow("12:30", "13:00")] }));

  assert.equal(result.sessionMinutes, 420);
  assert.equal(result.breakMinutes, 30);
  assert.equal(result.bookableMinutes, 390);
  assert.equal(result.invalidBreaks, 0);
});

test("a break outside the sittings is counted as invalid, not subtracted", () => {
  const result = tallyDay(day({ breaks: [breakRow("15:00", "15:30")] }));

  assert.equal(result.breakMinutes, 0);
  assert.equal(result.bookableMinutes, 420);
  assert.equal(result.invalidBreaks, 1);
});

test("a day marked off contributes nothing", () => {
  const result = tallyDay(day({ isWorking: false }));

  assert.equal(result.sessionMinutes, 0);
  assert.equal(result.bookableMinutes, 0);
});

test("describeDay lists the sittings, or says the day is off", () => {
  assert.equal(describeDay(day()), "10 am – 2 pm · 4 pm – 7 pm");
  assert.equal(describeDay(day({ isWorking: false })), "Off");
  assert.equal(describeDay(day({ sessions: [] })), "No sitting set");
});

test("previewSlots derives the cadence a patient would actually see", () => {
  const preview = previewSlots(15, 5, 1, "10:00");

  assert.equal(preview.patientsPerHour, 3);
  assert.deepEqual(preview.firstSlots, ["10:00", "10:20", "10:40"]);
});

test("previewSlots doubles throughput when two patients share a slot", () => {
  assert.equal(previewSlots(15, 5, 2, "10:00").patientsPerHour, 6);
});

test("previewSlots survives a zero-length appointment without dividing by zero", () => {
  const preview = previewSlots(0, 0, 1, "10:00");

  assert.ok(Number.isFinite(preview.patientsPerHour));
  assert.equal(preview.firstSlots.length, 3);
});
