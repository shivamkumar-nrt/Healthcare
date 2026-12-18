import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDoctorDateLaneKeys,
  buildDoctorDateLaneLabel,
  formatDoctorChipName,
} from "./ScheduleCalendarDoctorDateLanes.helpers.ts";

test("buildDoctorDateLaneKeys returns current date plus upcoming dates", () => {
  const result = buildDoctorDateLaneKeys(new Date("2026-04-02T00:00:00.000Z"), 4);

  assert.deepEqual(result, [
    "2026-04-02",
    "2026-04-03",
    "2026-04-04",
    "2026-04-05",
  ]);
});

test("buildDoctorDateLaneLabel returns Today for first lane", () => {
  const result = buildDoctorDateLaneLabel(
    new Date("2026-04-02T00:00:00.000Z"),
    0,
  );

  assert.equal(result.title, "Today");
  assert.equal(Boolean(result.subtitle), true);
});

test("buildDoctorDateLaneLabel returns formatted date title for non-first lanes", () => {
  const result = buildDoctorDateLaneLabel(
    new Date("2026-04-03T00:00:00.000Z"),
    1,
  );

  assert.equal(result.title.includes("Apr"), true);
  assert.equal(Boolean(result.subtitle), true);
});


/*
 * The chip that names a booking's doctor in the week view, where the column is
 * a day and cannot say whose the booking is.
 */

test("formatDoctorChipName drops the honorific and keeps the given name", () => {
  // "Dr." is the same on everyone, so it distinguishes nobody.
  assert.equal(formatDoctorChipName("Dr. Richa Sharma"), "Richa");
  assert.equal(formatDoctorChipName("Dr Divakar Kumar"), "Divakar");
  assert.equal(formatDoctorChipName("doctor aditya rao"), "aditya");
  assert.equal(formatDoctorChipName("Prof. Meera Iyer"), "Meera");
});

test("formatDoctorChipName leaves a name that has no honorific alone", () => {
  assert.equal(formatDoctorChipName("Abhisekh"), "Abhisekh");
  assert.equal(formatDoctorChipName("Meera Iyer"), "Meera");
});

test("formatDoctorChipName does not eat a name that merely starts with those letters", () => {
  // "Draco" is not "Dr. aco" — the honorific has to be its own word.
  assert.equal(formatDoctorChipName("Draco Malfoy"), "Draco");
  assert.equal(formatDoctorChipName("Mridula Sen"), "Mridula");
});

test("formatDoctorChipName never returns an empty chip", () => {
  // An honorific with nothing after it, or stray whitespace, must still leave
  // something on the card rather than a bare border.
  assert.equal(formatDoctorChipName("Dr."), "Dr.");
  assert.equal(formatDoctorChipName("  Dr.   Richa  "), "Richa");
  assert.equal(formatDoctorChipName(""), "");
});
