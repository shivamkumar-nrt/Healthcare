import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import type { ProcedureScheduledCase } from "@/services/procedure-workflow.service";
import {
  PROCEDURE_VISIBLE_STAFF_STORAGE_KEY_PREFIX,
  buildProcedureCalendarStaffLanes,
  filterProcedureCasesByStaff,
  selectVisibleProcedureStaffLanes,
  type ProcedureCalendarStaff,
} from "./procedure-calendar.helpers.ts";
import { buildCalendarVisibleLanesStorageKey } from "../calendar/visible-lanes/calendar-visible-lanes.helpers.ts";

/**
 * A221 — "Select visible staff" on the procedure calendar.
 *
 * The corner of the grid was a button that did nothing, then a plain label.
 * It is a real control now: the OPD calendar's "Select visible doctors" dialog,
 * for the procedure calendar's people, remembered per branch and per user under
 * a key of its own, with the grid showing only the columns that were chosen.
 */

const dir = import.meta.dirname;
const CALENDAR = fs.readFileSync(
  path.join(dir, "ProcedureScheduleCalendar.tsx"),
  "utf8",
);
const OPD = fs.readFileSync(
  path.join(dir, "../schedule/ScheduleCalendarPage.tsx"),
  "utf8",
);

function sitting(
  overrides: Partial<ProcedureScheduledCase>,
): ProcedureScheduledCase {
  return {
    id: "case-1",
    patientId: "patient-1",
    patientName: "Anil Kumar",
    doctorId: "t-1",
    doctorName: "Rajesh Tiwari",
    scheduledDate: "2026-11-14",
    scheduledTime: "09:00",
    status: "Scheduled",
    ...overrides,
  } as ProcedureScheduledCase;
}

const STAFF: ProcedureCalendarStaff[] = [
  { id: "c-1", name: "Lakshmi Kaushik", role: "consultant" },
  { id: "t-1", name: "Rajesh Tiwari", role: "therapist" },
  { id: "t-2", name: "Meera Shah", role: "therapist" },
];

const laneIds = (lanes: { doctorId: string | null }[]) =>
  lanes.map((lane) => lane.doctorId);

describe("the grid shows only the staff somebody chose", () => {
  const lanes = buildProcedureCalendarStaffLanes([], STAFF);

  test("no pick shows every column, as the calendar always has", () => {
    assert.deepEqual(laneIds(selectVisibleProcedureStaffLanes(lanes, [])), [
      "c-1",
      "t-2",
      "t-1",
    ]);
  });

  test("a pick narrows the columns, kept in roster order", () => {
    assert.deepEqual(
      laneIds(selectVisibleProcedureStaffLanes(lanes, ["t-1", "c-1"])),
      ["c-1", "t-1"],
    );
  });

  test("a pick of nobody still here falls back to everyone, not to an empty grid", () => {
    assert.deepEqual(
      laneIds(selectVisibleProcedureStaffLanes(lanes, ["gone"])),
      ["c-1", "t-2", "t-1"],
    );
  });

  test("the week narrows the sittings instead, by performer or consultant", () => {
    const items = [
      sitting({ id: "a", doctorId: "t-1" }),
      sitting({ id: "b", doctorId: "t-2" }),
      sitting({ id: "c", doctorId: "t-2", consultantId: "c-1" }),
    ];
    assert.deepEqual(
      filterProcedureCasesByStaff(items, ["c-1"]).map((item) => item.id),
      ["c"],
    );
    assert.deepEqual(
      filterProcedureCasesByStaff(items, ["t-1"]).map((item) => item.id),
      ["a"],
    );
    // Nobody chosen: the whole week, as before.
    assert.equal(filterProcedureCasesByStaff(items, []), items);
  });
});

describe("the choice is remembered per branch and per user, apart from OPD's", () => {
  test("the procedure key has its own prefix", () => {
    const opdPrefix = /const VISIBLE_DOCTOR_STORAGE_KEY_PREFIX = "([^"]+)"/.exec(
      OPD,
    )?.[1];
    assert.ok(opdPrefix, "OPD's storage prefix was not found");
    assert.notEqual(PROCEDURE_VISIBLE_STAFF_STORAGE_KEY_PREFIX, opdPrefix);
    // Same user and branch: two keys, so neither calendar overwrites the other.
    assert.notEqual(
      buildCalendarVisibleLanesStorageKey(
        PROCEDURE_VISIBLE_STAFF_STORAGE_KEY_PREFIX,
        "b1",
        "u1",
      ),
      `${opdPrefix}:u1:b1`,
    );
    assert.equal(
      buildCalendarVisibleLanesStorageKey(
        PROCEDURE_VISIBLE_STAFF_STORAGE_KEY_PREFIX,
        "b1",
        "u1",
      ),
      `${PROCEDURE_VISIBLE_STAFF_STORAGE_KEY_PREFIX}:u1:b1`,
    );
  });

  test("the calendar builds it from the calendar's branch and the signed-in user", () => {
    assert.match(
      CALENDAR,
      /buildCalendarVisibleLanesStorageKey\(\s*PROCEDURE_VISIBLE_STAFF_STORAGE_KEY_PREFIX,\s*calendarBranchId \?\? activeBranch\?\.id \?\? null,\s*user\?\.id \?\? null,?\s*\)/,
    );
    assert.match(
      CALENDAR,
      /useCalendarVisibleLaneSelection\(visibleStaffStorageKey\)/,
    );
  });
});

describe("the corner opens the dialog", () => {
  // Up to the element's own closing "/>", on a line of its own.
  const corner =
    /<CalendarGridCorner[\s\S]*?\n\s*\/>/.exec(CALENDAR)?.[0] ?? "";

  test("it is a button now, named for what it does", () => {
    assert.match(corner, /onClick=\{\(\) => setIsVisibleStaffDialogOpen\(true\)\}/);
    assert.match(corner, /title="Select visible staff"/);
    assert.match(corner, /srLabel="Select visible staff"/);
    // Disabled only when there is nobody to choose from, as on OPD.
    assert.match(corner, /disabled=\{staffLanes\.length === 0\}/);
    assert.match(
      corner,
      /badgeCount=\{\s*staffLanes\.length > 0 \? visibleStaffLanes\.length : null\s*\}/,
    );
  });

  test("the dialog is OPD's, with the procedure calendar's wording", () => {
    const dialog = CALENDAR.slice(
      CALENDAR.indexOf("<CalendarVisibleLanesDialog"),
    );
    assert.ok(dialog.length > 0, "the shared dialog is not rendered");
    assert.match(dialog, /open=\{isVisibleStaffDialogOpen\}/);
    assert.match(dialog, /onOpenChange=\{setIsVisibleStaffDialogOpen\}/);
    assert.match(dialog, /title="Select visible staff"/);
    assert.match(dialog, /searchPlaceholder="Search staff\.\.\."/);
    assert.match(dialog, /noun="staff"/);
    assert.match(dialog, /options=\{staffVisibilityOptions\}/);
    assert.match(dialog, /visibleIds=\{visibleStaffIds\}/);
    assert.match(dialog, /defaultIds=\{staffLaneIds\}/);
    assert.match(dialog, /onApply=\{handleApplyVisibleStaff\}/);
  });

  test("the day's columns and the week's sittings both follow the pick", () => {
    assert.match(
      CALENDAR,
      /buildProcedureWeekLanes\(visibleWeekItems, weekDates\)\s*:\s*visibleStaffLanes/,
    );
    assert.match(
      CALENDAR,
      /filterProcedureCasesByStaff\(items, explicitVisibleStaffIds\)/,
    );
  });

  test("applying everyone stores no pick, so new staff are not hidden later", () => {
    const apply = CALENDAR.slice(
      CALENDAR.indexOf("const handleApplyVisibleStaff"),
      CALENDAR.indexOf("const handleApplyVisibleStaff") + 600,
    );
    assert.match(apply, /isSameLaneIdSet\(ids, staffLaneIds\) \? \[\] : ids/);
  });
});
