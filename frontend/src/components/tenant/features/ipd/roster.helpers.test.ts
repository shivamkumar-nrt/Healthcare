import assert from "node:assert/strict";
import test from "node:test";
import type {
  NurseShift,
  StationStockLine,
} from "../../../../services/ipd-roster.service.ts";
import {
  SHIFT_WINDOW,
  cellShifts,
  dayLabel,
  gapSummary,
  isUnstaffed,
  lowStockFirst,
  rosterDays,
  rosterGrid,
  shiftWeek,
  stationSummary,
  weekFrom,
} from "./roster.helpers.ts";

const shift = (over: Partial<NurseShift> = {}): NurseShift => ({
  id: "s1",
  wardId: "w1",
  wardName: "General Ward - Male",
  nurseUserId: "n1",
  nurseName: "Priya Menon",
  shiftDate: "2026-12-11",
  shift: "Morning",
  dutyRole: "Staff",
  note: null,
  assignedByName: "Asha Rao",
  ...over,
});

const line = (over: Partial<StationStockLine> = {}): StationStockLine => ({
  medicineId: "m1",
  medicineName: "IV set",
  quantity: 4,
  reorderLevel: 10,
  low: true,
  ...over,
});

test("rosterDays includes both ends", () => {
  assert.deepEqual(rosterDays("2026-12-11", "2026-12-13"), [
    "2026-12-11",
    "2026-12-12",
    "2026-12-13",
  ]);
});

test("rosterDays is empty for an unreadable date rather than looping", () => {
  assert.deepEqual(rosterDays("11-12-2026", "2026-12-13"), []);
  assert.deepEqual(rosterDays("2026-12-11", ""), []);
});

test("rosterDays crosses a month end", () => {
  assert.deepEqual(rosterDays("2026-11-29", "2026-12-01"), [
    "2026-11-29",
    "2026-11-30",
    "2026-12-01",
  ]);
});

test("weekFrom is seven days, counting the first", () => {
  assert.deepEqual(weekFrom("2026-12-11"), {
    from: "2026-12-11",
    to: "2026-12-17",
  });
  assert.equal(rosterDays("2026-12-11", weekFrom("2026-12-11").to).length, 7);
});

test("shiftWeek steps a whole week either way, across a year end", () => {
  assert.equal(shiftWeek("2026-12-11", 1), "2026-12-18");
  assert.equal(shiftWeek("2026-12-11", -1), "2026-12-04");
  assert.equal(shiftWeek("2026-12-28", 1), "2027-01-04");
});

test("rosterGrid puts the in-charge first, then names in order", () => {
  const grid = rosterGrid([
    shift({ id: "a", nurseName: "Zara Khan", dutyRole: "Staff" }),
    shift({ id: "b", nurseName: "Priya Menon", dutyRole: "Staff" }),
    shift({ id: "c", nurseName: "Mira Das", dutyRole: "Incharge" }),
  ]);
  assert.deepEqual(
    cellShifts(grid, "2026-12-11", "Morning").map((s) => s.nurseName),
    ["Mira Das", "Priya Menon", "Zara Khan"],
  );
});

test("rosterGrid keeps a night and the next morning in separate cells", () => {
  const grid = rosterGrid([
    shift({ id: "a", shiftDate: "2026-12-11", shift: "Night" }),
    shift({ id: "b", shiftDate: "2026-12-12", shift: "Morning" }),
  ]);
  assert.equal(cellShifts(grid, "2026-12-11", "Night").length, 1);
  assert.equal(cellShifts(grid, "2026-12-12", "Morning").length, 1);
  assert.equal(cellShifts(grid, "2026-12-11", "Morning").length, 0);
});

test("cellShifts answers with an empty list, never undefined", () => {
  assert.deepEqual(cellShifts(rosterGrid([]), "2026-12-11", "Night"), []);
});

test("isUnstaffed matches on the day and the shift together", () => {
  const gaps = [{ shiftDate: "2026-12-11", shift: "Night" as const }];
  assert.equal(isUnstaffed(gaps, "2026-12-11", "Night"), true);
  assert.equal(isUnstaffed(gaps, "2026-12-11", "Morning"), false);
  assert.equal(isUnstaffed(gaps, "2026-12-12", "Night"), false);
});

test("gapSummary says plainly how short the week is", () => {
  assert.equal(gapSummary([], 7), "All 21 shifts are covered.");
  assert.equal(
    gapSummary([{ shiftDate: "2026-12-11", shift: "Night" }], 7),
    "1 of 21 shifts have nobody on them.",
  );
});

test("gapSummary names an empty roster as empty", () => {
  const gaps = rosterDays("2026-12-11", "2026-12-11").flatMap((day) =>
    (["Morning", "Evening", "Night"] as const).map((s) => ({
      shiftDate: day,
      shift: s,
    })),
  );
  assert.equal(gapSummary(gaps, 1), "No nurse is on any of the 3 shifts.");
});

test("dayLabel reads as a column heading", () => {
  assert.equal(dayLabel("2026-12-11"), "Fri 11 Dec");
  assert.equal(dayLabel("2027-01-01"), "Fri 1 Jan");
});

test("every shift has a window shown to the ward", () => {
  assert.deepEqual(Object.keys(SHIFT_WINDOW), ["Morning", "Evening", "Night"]);
  assert.equal(SHIFT_WINDOW.Night, "21:00 – 07:00");
});

test("lowStockFirst puts what is running out at the top", () => {
  const sorted = lowStockFirst([
    line({ medicineId: "m2", medicineName: "Gloves", low: false }),
    line({ medicineId: "m1", medicineName: "IV set", low: true }),
    line({ medicineId: "m3", medicineName: "Dressing", low: false }),
  ]);
  assert.deepEqual(
    sorted.map((l) => l.medicineName),
    ["IV set", "Dressing", "Gloves"],
  );
});

test("lowStockFirst does not mutate what it was given", () => {
  const lines = [
    line({ medicineId: "m2", medicineName: "Gloves", low: false }),
    line({ medicineId: "m1", medicineName: "IV set", low: true }),
  ];
  lowStockFirst(lines);
  assert.equal(lines[0].medicineName, "Gloves");
});

test("stationSummary distinguishes an empty shelf from a stocked one", () => {
  assert.equal(stationSummary(0, 0), "Nothing is stocked here yet.");
  assert.equal(stationSummary(0, 12), "12 item(s) stocked, none running low.");
  assert.equal(stationSummary(2, 12), "2 of 12 item(s) need topping up.");
});
