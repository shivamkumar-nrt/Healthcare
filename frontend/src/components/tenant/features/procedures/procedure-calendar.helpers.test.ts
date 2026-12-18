import assert from "node:assert/strict";
import { test } from "node:test";
import type { ProcedureScheduledCase } from "@/services/procedure-workflow.service";
import {
  buildProcedureCalendarLanes,
  buildProcedureCalendarStaffLanes,
  buildProcedureWeekDates,
  buildProcedureWeekLanes,
  getProcedureCalendarStats,
  getProcedureCalendarTimeBounds,
  getAllowedNextProcedureStatuses,
  getProcedureDurationMinutes,
  isTerminalProcedureStatus,
  procedureTimeToMinutes,
  resolveProcedureCardStyle,
  PROCEDURE_WEEK_DAY_COUNT,
  toProcedureDateKey,
} from "./procedure-calendar.helpers.ts";

function scheduledCase(
  overrides: Partial<ProcedureScheduledCase>,
): ProcedureScheduledCase {
  return {
    id: "case-1",
    patientId: "patient-1",
    patientName: "Anil Kumar",
    patientNumber: "PAT-001",
    doctorId: "doctor-1",
    doctorName: "Dr. Aditya Sen",
    branchId: "branch-1",
    branchName: "Main Branch",
    procedureId: "procedure-1",
    procedureCode: "PROC-001",
    procedureName: "Dressing",
    procedureCategory: "Minor",
    estimatedDurationMinutes: 30,
    departmentName: "Surgery",
    scheduledDate: "2026-06-23",
    scheduledTime: "09:00",
    status: "Scheduled",
    consentStatus: "Pending",
    anesthesiaType: "None",
    plannedEquipment: [],
    assignedEquipment: [],
    plannedConsumables: [],
    actualConsumables: [],
    totalCost: 1200,
    createdAt: "2026-06-23T03:30:00.000Z",
    updatedAt: "2026-06-23T03:30:00.000Z",
    ...overrides,
  } as ProcedureScheduledCase;
}

test("procedure calendar groups scheduled cases by room and sorts by time", () => {
  const lanes = buildProcedureCalendarLanes([
    scheduledCase({
      id: "case-late",
      roomLabel: "OT-1" as never,
      scheduledTime: "11:00",
    }),
    scheduledCase({
      id: "case-early",
      roomLabel: "OT-1" as never,
      scheduledTime: "09:30",
    }),
    scheduledCase({
      id: "case-unassigned",
      roomLabel: undefined,
      scheduledTime: "08:30",
    }),
  ]);

  assert.equal(lanes[0].title, "OT-1");
  assert.deepEqual(
    lanes[0].cases.map((item) => item.id),
    ["case-early", "case-late"],
  );
  assert.equal(lanes[1].title, "Unassigned Room");
});

test("procedure calendar keeps active rooms visible even when empty", () => {
  const lanes = buildProcedureCalendarLanes(
    [
      scheduledCase({
        id: "case-room",
        roomId: "room-2" as never,
        roomLabel: "Minor OT" as never,
        scheduledTime: "10:00",
      }),
    ],
    [
      {
        id: "room-1",
        name: "Major OT",
        code: "OT-1",
        type: "OT",
        isActive: true,
      },
      {
        id: "room-2",
        name: "Minor OT",
        code: "OT-2",
        type: "Minor OT",
        isActive: true,
      },
    ],
  );

  assert.deepEqual(
    lanes.map((lane) => [lane.title, lane.count]),
    [
      ["Major OT", 0],
      ["Minor OT", 1],
    ],
  );
});

test("procedure calendar derives duration, bounds, and status stats", () => {
  const cases = [
    scheduledCase({
      id: "scheduled",
      scheduledTime: "09:15",
      estimatedDurationMinutes: 45,
      status: "Scheduled",
    }),
    scheduledCase({
      id: "checked-out",
      scheduledTime: "13:00",
      estimatedDurationMinutes: 30,
      actualDurationMinutes: 55 as never,
      status: "Checked Out",
    }),
  ];

  assert.equal(procedureTimeToMinutes("09:15"), 555);
  assert.equal(getProcedureDurationMinutes(cases[1]), 55);
  assert.deepEqual(getProcedureCalendarStats(cases), {
    total: 2,
    scheduled: 1,
    preOp: 0,
    engaged: 0,
    cancelled: 0,
    notAvailable: 0,
    checkedOut: 1,
  });
  assert.deepEqual(getProcedureCalendarTimeBounds(cases), {
    startMinute: 510,
    endMinute: 870,
  });
});

/*
 * The week view.
 *
 * The Day/Week toggle on this calendar changed nothing but the date picker's
 * arrow step: it highlighted, and the grid went on drawing one day of room
 * columns. These cover the week it was claiming to draw.
 */

test("buildProcedureWeekDates covers seven consecutive days from the one shown", () => {
  const dates = buildProcedureWeekDates(new Date(2026, 8, 9));

  assert.equal(dates.length, PROCEDURE_WEEK_DAY_COUNT);
  assert.deepEqual(dates.map(toProcedureDateKey), [
    "2026-09-09",
    "2026-09-10",
    "2026-09-11",
    "2026-09-12",
    "2026-09-13",
    "2026-09-14",
    "2026-09-15",
  ]);
});

test("buildProcedureWeekDates steps over a month end", () => {
  // Naively adding to the day number would produce "2026-09-31".
  const dates = buildProcedureWeekDates(new Date(2026, 8, 28), 4);

  assert.deepEqual(dates.map(toProcedureDateKey), [
    "2026-09-28",
    "2026-09-29",
    "2026-09-30",
    "2026-10-01",
  ]);
});

test("buildProcedureWeekLanes makes one lane per day, not one per room", () => {
  // Four rooms across seven days would be twenty-eight columns, of which a
  // handful fit — so a "week" would show a day, which is the thing being fixed.
  const lanes = buildProcedureWeekLanes(
    [
      scheduledCase({ id: "a", scheduledDate: "2026-09-10", scheduledTime: "10:00" }),
      scheduledCase({ id: "b", scheduledDate: "2026-09-10", scheduledTime: "09:00" }),
      scheduledCase({ id: "c", scheduledDate: "2026-09-12", scheduledTime: "11:00" }),
    ],
    buildProcedureWeekDates(new Date(2026, 8, 9)),
  );

  assert.equal(lanes.length, 7);
  assert.deepEqual(
    lanes.map((lane) => lane.count),
    [0, 2, 0, 1, 0, 0, 0],
  );
  assert.equal(lanes.every((lane) => lane.showsAllRooms === true), true);
  assert.deepEqual(lanes.map((lane) => lane.dateKey)[1], "2026-09-10");
});

test("buildProcedureWeekLanes orders a day's sittings by time", () => {
  const [, thursday] = buildProcedureWeekLanes(
    [
      scheduledCase({ id: "late", scheduledDate: "2026-09-10", scheduledTime: "15:30" }),
      scheduledCase({ id: "early", scheduledDate: "2026-09-10", scheduledTime: "08:15" }),
    ],
    buildProcedureWeekDates(new Date(2026, 8, 9)),
  );

  assert.deepEqual(
    thursday.cases.map((item) => item.id),
    ["early", "late"],
  );
});

test("buildProcedureWeekLanes names the first column Today and dates the rest", () => {
  const lanes = buildProcedureWeekLanes([], buildProcedureWeekDates(new Date(2026, 8, 9)));

  assert.equal(lanes[0].title, "Today");
  // Every column carries its full date underneath, so "Today" is never the only
  // thing naming the day somebody is about to book into.
  assert.match(lanes[0].subtitle, /2026/);
  assert.match(lanes[1].title, /Thu/);
});

test("buildProcedureWeekLanes ignores sittings outside the week", () => {
  const lanes = buildProcedureWeekLanes(
    [scheduledCase({ id: "next-month", scheduledDate: "2026-10-20" })],
    buildProcedureWeekDates(new Date(2026, 8, 9)),
  );

  assert.deepEqual(
    lanes.map((lane) => lane.count),
    [0, 0, 0, 0, 0, 0, 0],
  );
});

test("procedure status transitions follow the workflow", () => {
  assert.deepEqual(getAllowedNextProcedureStatuses("Scheduled"), [
    "Pre-Op",
    "Engaged",
    "Cancelled",
    "Not Available",
  ]);
  assert.deepEqual(getAllowedNextProcedureStatuses("Pre-Op"), [
    "Engaged",
    "Cancelled",
    "Not Available",
  ]);
  assert.deepEqual(getAllowedNextProcedureStatuses("Engaged"), ["Checked Out"]);
  for (const status of ["Cancelled", "Not Available", "Checked Out"]) {
    assert.deepEqual(getAllowedNextProcedureStatuses(status), [], status);
    assert.equal(isTerminalProcedureStatus(status), true, status);
  }
  assert.equal(isTerminalProcedureStatus("Engaged"), false);
  assert.deepEqual(getAllowedNextProcedureStatuses("Recovery"), []);
});

test("a sitting's card is the Procedure body with its status strip", () => {
  const style = resolveProcedureCardStyle("Engaged");
  assert.equal(style.borderLeftColor, "var(--cal-status-engaged)");
  assert.match(style.backgroundColor, /var\(--cal-nature-procedure\)/);
  assert.equal(
    resolveProcedureCardStyle("Unknown").borderLeftColor,
    "var(--cal-status-scheduled)",
  );
});

// Rooms are gone from the procedure calendar (02-11-2026): one column per
// Aesthetic Consultant, then per therapist.
test("builds one lane per consultant then therapist, empty ones included", () => {
  const lanes = buildProcedureCalendarStaffLanes(
    [
      scheduledCase({ id: "peel", doctorId: "ravi", scheduledTime: "11:00" }),
      scheduledCase({
        id: "consult",
        doctorId: "ravi",
        consultantId: "asha",
        scheduledTime: "10:00",
      }),
    ],
    [
      { id: "ravi", name: "Ravi", role: "therapist" },
      { id: "meena", name: "Meena", role: "therapist" },
      { id: "asha", name: "Asha", role: "consultant" },
    ],
  );

  assert.deepEqual(
    lanes.map((lane) => [lane.title, lane.subtitle, lane.count]),
    [
      ["Asha", "Aesthetic Consultant", 1],
      ["Meena", "Therapist", 0],
      ["Ravi", "Therapist", 2],
    ],
  );
  // A consultation with a therapist shows in both people's columns.
  assert.deepEqual(
    lanes[2].cases.map((item) => item.id),
    ["consult", "peel"],
  );
  assert.equal(lanes[0].doctorId, "asha");
  assert.equal(lanes[0].roomId, null);
});

test("a consultation without a therapist shows once, in its consultant's column", () => {
  const lanes = buildProcedureCalendarStaffLanes(
    [scheduledCase({ id: "c", doctorId: "asha", consultantId: "asha" })],
    [{ id: "asha", name: "Asha", role: "consultant" }],
  );
  assert.equal(lanes.length, 1);
  assert.equal(lanes[0].count, 1);
});

test("a sitting with someone not on the roster still gets a column", () => {
  const lanes = buildProcedureCalendarStaffLanes(
    [scheduledCase({ doctorId: "doc-9", doctorName: "Dr. Old" })],
    [],
  );
  assert.deepEqual(
    lanes.map((lane) => [lane.title, lane.doctorId]),
    [["Dr. Old", "doc-9"]],
  );
});
