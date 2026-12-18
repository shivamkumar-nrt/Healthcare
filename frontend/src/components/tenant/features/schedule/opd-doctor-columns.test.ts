import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const CALENDAR = fs.readFileSync(
  path.join(
    process.cwd(),
    "src/components/tenant/features/schedule/ScheduleCalendarPage.tsx",
  ),
  "utf8",
);

/*
 * The OPD calendar draws a column per doctor, and "doctor" has to mean the
 * same thing here as everywhere else. It did not: the column picker offered a
 * therapist and a front-desk operator, because columns are built from two
 * lists merged — the doctor list, and every schedule the clinic has configured.
 * A therapist legitimately has a rota, so a rota alone cannot earn a column on
 * the OPD calendar.
 */
describe("OPD calendar doctor columns", () => {
  test("a configured rota alone does not earn a column", () => {
    const merge = CALENDAR.slice(
      CALENDAR.indexOf('if (scheduleResult.status === "fulfilled")'),
    ).slice(0, 2000);

    assert.match(merge, /doctorIds/);
    assert.match(merge, /doctorIds\.has\(schedule\.doctor\.id\)/);
  });

  test("a failed doctor fetch degrades rather than emptying the calendar", () => {
    /*
     * The doctor list is fetched with `allSettled` alongside the schedules.
     * Treating a rejected fetch as "nobody is a doctor" would hide every
     * column — worse than showing one person too many.
     */
    const merge = CALENDAR.slice(
      CALENDAR.indexOf('if (scheduleResult.status === "fulfilled")'),
    ).slice(0, 2000);

    assert.match(merge, /doctorsResult\.status === "fulfilled"\s*\?\s*new Set/);
    assert.match(merge, /:\s*null/);
    // The filter must pass everything through when the list is unavailable.
    assert.match(merge, /!doctorIds \|\| doctorIds\.has/);
  });

  test("unscheduled doctors are still offered, which is why both lists are merged", () => {
    // A doctor with no rota yet must remain selectable; they simply render an
    // empty column. Filtering must not quietly undo that.
    assert.match(CALENDAR, /const unscheduled: DoctorSchedule\[\]/);
    assert.match(CALENDAR, /!scheduledDoctorIds\.has\(doctor\.id\)/);
  });
});
