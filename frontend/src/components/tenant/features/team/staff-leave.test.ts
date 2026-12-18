import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  emptyStaffLeaveForm,
  formatLeaveRange,
  leaveDayCount,
  sortLeavesNewestFirst,
  staffLeaveFormSchema,
  summariseLeaves,
} from "./staff-leave.helpers.ts";

describe("staff leave", () => {
  test("counts both ends of a leave", () => {
    assert.equal(leaveDayCount("2026-10-20", "2026-10-22"), 3);
    assert.equal(leaveDayCount("2026-10-20", "2026-10-20"), 1);
    assert.equal(leaveDayCount("2026-10-22", "2026-10-20"), 0);
  });

  test("formats ranges compactly", () => {
    assert.equal(formatLeaveRange("2026-10-20", "2026-10-20"), "20 Oct 2026");
    assert.equal(formatLeaveRange("2026-10-20", "2026-10-22"), "20–22 Oct 2026");
    assert.equal(
      formatLeaveRange("2026-10-30", "2026-11-02"),
      "30 Oct – 2 Nov 2026",
    );
  });

  test("lists newest first and sums pending and this year's approved days", () => {
    const leaves = [
      { startDate: "2026-08-12", endDate: "2026-08-14", status: "Approved" },
      { startDate: "2026-10-20", endDate: "2026-10-22", status: "Pending" },
      { startDate: "2025-12-30", endDate: "2026-01-02", status: "Approved" },
      { startDate: "2026-09-05", endDate: "2026-09-05", status: "Rejected" },
    ];
    assert.deepEqual(
      sortLeavesNewestFirst(leaves).map((leave) => leave.startDate),
      ["2026-10-20", "2026-09-05", "2026-08-12", "2025-12-30"],
    );
    // 3 days in August plus the 2 of the New Year leave that fall in 2026.
    assert.deepEqual(summariseLeaves(leaves, "2026-10-13"), {
      pendingDays: 3,
      approvedThisYear: 5,
    });
  });

  test("the form needs dates in order and a reason", () => {
    const valid = {
      ...emptyStaffLeaveForm(),
      startDate: "2026-10-20",
      endDate: "2026-10-22",
      reason: "Family function",
    };
    assert.equal(staffLeaveFormSchema.safeParse(valid).success, true);

    const backwards = staffLeaveFormSchema.safeParse({
      ...valid,
      endDate: "2026-10-19",
    });
    assert.equal(backwards.success, false);
    assert.equal(
      backwards.success ? "" : backwards.error.issues[0].message,
      "The last day cannot be before the first",
    );
    assert.equal(
      staffLeaveFormSchema.safeParse({ ...valid, reason: " " }).success,
      false,
    );
  });
});
