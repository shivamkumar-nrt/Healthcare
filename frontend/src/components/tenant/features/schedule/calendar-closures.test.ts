import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  describeLaneClosure,
  findClinicHoliday,
  findDoctorLeave,
} from "./calendar-closures.ts";

const BRANCH = "branch-1";
const OTHER_BRANCH = "branch-2";

const SERVICE_DAY = {
  name: "Laser Equipment Annual Service",
  startDate: "2026-08-30",
  endDate: "2026-08-31",
  isActive: true,
  branchId: BRANCH,
};

const VACATION = {
  doctorId: "doc-neha",
  startDate: "2026-09-05",
  endDate: "2026-09-11",
  leaveType: "Vacation",
  status: "Approved",
};

describe("findClinicHoliday", () => {
  test("matches a closure covering the date at this branch", () => {
    assert.equal(
      findClinicHoliday([SERVICE_DAY], "2026-08-31", BRANCH)?.name,
      "Laser Equipment Annual Service",
    );
    // Inclusive on both ends — the server compares startDate <= d <= endDate.
    assert.notEqual(findClinicHoliday([SERVICE_DAY], "2026-08-30", BRANCH), null);
  });

  test("ignores dates outside the range", () => {
    assert.equal(findClinicHoliday([SERVICE_DAY], "2026-08-29", BRANCH), null);
    assert.equal(findClinicHoliday([SERVICE_DAY], "2026-09-01", BRANCH), null);
  });

  test("ignores a closure belonging to another branch", () => {
    assert.equal(
      findClinicHoliday([SERVICE_DAY], "2026-08-31", OTHER_BRANCH),
      null,
    );
  });

  test("a null branchId closes every branch", () => {
    const tenantWide = { ...SERVICE_DAY, branchId: null };
    assert.notEqual(
      findClinicHoliday([tenantWide], "2026-08-31", OTHER_BRANCH),
      null,
    );
    assert.notEqual(findClinicHoliday([tenantWide], "2026-08-31", null), null);
  });

  test("ignores an inactive closure", () => {
    assert.equal(
      findClinicHoliday([{ ...SERVICE_DAY, isActive: false }], "2026-08-31", BRANCH),
      null,
    );
  });
});

describe("findDoctorLeave", () => {
  test("matches an approved leave covering the date", () => {
    assert.equal(
      findDoctorLeave([VACATION], "doc-neha", "2026-09-07")?.leaveType,
      "Vacation",
    );
  });

  test("blocks on a pending leave too, because the server does", () => {
    assert.notEqual(
      findDoctorLeave(
        [{ ...VACATION, status: "Pending" }],
        "doc-neha",
        "2026-09-07",
      ),
      null,
    );
  });

  test("ignores a rejected leave", () => {
    assert.equal(
      findDoctorLeave(
        [{ ...VACATION, status: "Rejected" }],
        "doc-neha",
        "2026-09-07",
      ),
      null,
    );
  });

  test("does not leak one doctor's leave onto another column", () => {
    assert.equal(findDoctorLeave([VACATION], "doc-kiran", "2026-09-07"), null);
    assert.equal(findDoctorLeave([VACATION], null, "2026-09-07"), null);
  });
});

describe("describeLaneClosure", () => {
  test("reports a branch closure with the holiday name", () => {
    assert.deepEqual(
      describeLaneClosure({
        holidays: [SERVICE_DAY],
        leaves: [],
        dateKey: "2026-08-31",
        branchId: BRANCH,
        doctorId: "doc-haresh",
      }),
      {
        kind: "holiday",
        badge: "Closed",
        reason: "Laser Equipment Annual Service",
      },
    );
  });

  test("reports a leave with its type", () => {
    assert.deepEqual(
      describeLaneClosure({
        holidays: [SERVICE_DAY],
        leaves: [VACATION],
        dateKey: "2026-09-07",
        branchId: BRANCH,
        doctorId: "doc-neha",
      }),
      { kind: "leave", badge: "On leave", reason: "Vacation" },
    );
  });

  test("a branch closure outranks a leave on the same day", () => {
    const overlapping = { ...VACATION, startDate: "2026-08-25", endDate: "2026-09-11" };
    assert.equal(
      describeLaneClosure({
        holidays: [SERVICE_DAY],
        leaves: [overlapping],
        dateKey: "2026-08-31",
        branchId: BRANCH,
        doctorId: "doc-neha",
      })?.kind,
      "holiday",
    );
  });

  test("an open day for an available doctor is not closed", () => {
    assert.equal(
      describeLaneClosure({
        holidays: [SERVICE_DAY],
        leaves: [VACATION],
        dateKey: "2026-09-07",
        branchId: BRANCH,
        doctorId: "doc-haresh",
      }),
      null,
    );
  });
});

/*
 * A holiday that falls on the same date every year is stored once, as its first
 * occurrence, and projected forward by whoever asks whether a day is closed.
 * This matcher is one of the two that answer that — the other is SQL, in
 * `buildHolidayCoversDateSql`. They must agree: a difference shows up as a slot
 * reception can click and the server then refuses, or a slot the grid hides and
 * the API would have taken.
 */
describe("clinic holidays that repeat every year", () => {
  const republicDay = {
    name: "Republic Day",
    startDate: "2027-01-26",
    endDate: "2027-01-26",
    isActive: true,
    branchId: null,
    repeatsAnnually: true,
  };

  const find = (holiday: typeof republicDay, dateKey: string) =>
    findClinicHoliday([holiday], dateKey, "branch-1");

  test("closes the stored year, as a one-off would", () => {
    assert.equal(find(republicDay, "2027-01-26")?.name, "Republic Day");
  });

  test("closes the same date in every later year", () => {
    for (const year of ["2028", "2029", "2035", "2099"]) {
      assert.equal(
        find(republicDay, `${year}-01-26`)?.name,
        "Republic Day",
        year,
      );
    }
  });

  test("leaves the neighbouring days open in those later years", () => {
    assert.equal(find(republicDay, "2029-01-25"), null);
    assert.equal(find(republicDay, "2029-01-27"), null);
  });

  test("does not reach back before the year it was declared", () => {
    // The clinic was open on that date; declaring the holiday in 2027 says
    // nothing about 2026, and a closure cannot retroactively shut a past day.
    assert.equal(find(republicDay, "2026-01-26"), null);
  });

  test("stays a one-off when the flag is absent or false", () => {
    // Every holiday stored before the column existed arrives without it.
    const oneOff = { ...republicDay, repeatsAnnually: false };
    assert.equal(find(oneOff, "2027-01-26")?.name, "Republic Day");
    assert.equal(find(oneOff, "2028-01-26"), null);

    const legacy = {
      name: "Republic Day",
      startDate: "2027-01-26",
      endDate: "2027-01-26",
      isActive: true,
      branchId: null,
    };
    assert.equal(findClinicHoliday([legacy], "2028-01-26", "branch-1"), null);
  });

  test("carries a multi-day closure's length into later years", () => {
    const diwali = {
      ...republicDay,
      name: "Diwali",
      startDate: "2026-11-08",
      endDate: "2026-11-10",
    };

    assert.equal(find(diwali, "2030-11-08")?.name, "Diwali");
    assert.equal(find(diwali, "2030-11-09")?.name, "Diwali");
    assert.equal(find(diwali, "2030-11-10")?.name, "Diwali");
    assert.equal(find(diwali, "2030-11-07"), null);
    assert.equal(find(diwali, "2030-11-11"), null);
  });

  test("keeps a closure that runs across New Year covering January", () => {
    /*
     * Stored in the earlier year, so testing only the year the date falls in
     * would leave the 1st of January open. This is the case the -1 year offset
     * exists for, on both sides.
     */
    const newYear = {
      ...republicDay,
      name: "Year end",
      startDate: "2026-12-30",
      endDate: "2027-01-02",
    };

    assert.equal(find(newYear, "2029-12-30")?.name, "Year end");
    assert.equal(find(newYear, "2029-12-31")?.name, "Year end");
    assert.equal(find(newYear, "2030-01-01")?.name, "Year end");
    assert.equal(find(newYear, "2030-01-02")?.name, "Year end");
    assert.equal(find(newYear, "2030-01-03"), null);
    assert.equal(find(newYear, "2029-12-29"), null);
  });

  test("clamps a 29 February closure to the 28th in common years", () => {
    /*
     * PostgreSQL's interval arithmetic clamps rather than rolling over, so the
     * server reads 2025-02-28. `Date.UTC` would roll to the 1st of March and
     * the two would then disagree about which day is shut.
     */
    const leapDay = {
      ...republicDay,
      name: "Leap day service",
      startDate: "2024-02-29",
      endDate: "2024-02-29",
    };

    assert.equal(find(leapDay, "2028-02-29")?.name, "Leap day service");
    assert.equal(find(leapDay, "2025-02-28")?.name, "Leap day service");
    assert.equal(find(leapDay, "2025-03-01"), null);
  });

  test("still honours the branch and the active flag", () => {
    // Recurrence must not become a way round the two rules that already decide
    // whether a closure applies at all.
    const otherBranch = { ...republicDay, branchId: "branch-2" };
    assert.equal(
      findClinicHoliday([otherBranch], "2030-01-26", "branch-1"),
      null,
    );

    const inactive = { ...republicDay, isActive: false };
    assert.equal(findClinicHoliday([inactive], "2030-01-26", "branch-1"), null);
  });

  test("ignores a malformed or reversed stored range rather than closing forever", () => {
    const reversed = {
      ...republicDay,
      startDate: "2027-01-26",
      endDate: "2027-01-20",
    };
    assert.equal(find(reversed, "2030-01-26"), null);

    const malformed = { ...republicDay, startDate: "not-a-date" };
    assert.equal(find(malformed, "2030-01-26"), null);
  });
});
