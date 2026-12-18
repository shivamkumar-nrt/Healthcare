import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  collectScheduleFormErrors,
  collectScheduleIssueMessages,
  normalizeTimeValue,
  scheduleFormSchema,
} from "./schedule-form.ts";

describe("normalizeTimeValue", () => {
  test("drops the seconds a time picker can emit", () => {
    assert.equal(normalizeTimeValue("19:00:00"), "19:00");
    assert.equal(normalizeTimeValue("09:30:45"), "09:30");
  });

  test("pads a single-digit hour", () => {
    assert.equal(normalizeTimeValue("9:05"), "09:05");
    assert.equal(normalizeTimeValue("9:05:00"), "09:05");
  });

  test("leaves an already-normal value alone", () => {
    assert.equal(normalizeTimeValue("19:00"), "19:00");
    assert.equal(normalizeTimeValue("00:00"), "00:00");
  });

  test("returns unrecognisable input untouched so it still fails validation", () => {
    assert.equal(normalizeTimeValue("7:00 PM"), "7:00 PM");
    assert.equal(normalizeTimeValue(""), "");
    assert.equal(normalizeTimeValue("nonsense"), "nonsense");
  });
});

describe("scheduleFormSchema time handling", () => {
  const buildValues = (endTime: string) => ({
    doctorId: "019e96c9-4e09-7142-b951-7e4c6c200922",
    departmentId: "019efdaa-6bdf-7286-90ab-f92cd4a55980",
    branchId: "019e96c9-4e09-7142-b951-7e4c6c200923",
    sessions: [
      {
        day: "Monday" as const,
        startTime: "09:00",
        endTime,
        type: "OPD" as const,
        slotDuration: 15,
        maxPatientsPerSlot: 1,
        status: "active" as const,
      },
    ],
  });

  test("accepts a session whose end time arrives with seconds", () => {
    // The exact shape that made Save Schedule fail: an untouched 09:00 default plus
    // a picked 7:00 PM that came back as 19:00:00.
    const result = scheduleFormSchema.safeParse(buildValues("19:00:00"));

    assert.equal(result.success, true);
    assert.equal(result.data?.sessions[0].endTime, "19:00");
  });

  test("still rejects a genuinely malformed time", () => {
    const result = scheduleFormSchema.safeParse(buildValues("7:00 PM"));

    assert.equal(result.success, false);
  });

  test("still rejects an end time that is not after the start time", () => {
    const result = scheduleFormSchema.safeParse(buildValues("08:00:00"));

    assert.equal(result.success, false);
  });
});

describe("collectScheduleFormErrors", () => {
  test("returns nothing when the form is valid", () => {
    assert.deepEqual(collectScheduleFormErrors({}, []), []);
  });

  test("makes the branch failure actionable because the page has no branch input", () => {
    const messages = collectScheduleFormErrors(
      { branchId: { message: "Branch is required" } },
      [],
    );

    assert.deepEqual(messages, [
      "Select a branch from the top navbar before saving",
    ]);
  });

  test("reports doctor and department failures verbatim", () => {
    const messages = collectScheduleFormErrors(
      {
        departmentId: { message: "Department is required" },
        doctorId: { message: "Doctor is required" },
      },
      [],
    );

    assert.deepEqual(messages, ["Department is required", "Doctor is required"]);
  });

  test("surfaces the array-level empty-sessions message", () => {
    const messages = collectScheduleFormErrors(
      { sessions: { message: "Add at least one session" } },
      [],
    );

    assert.deepEqual(messages, ["Add at least one session"]);
  });

  test("names the session behind a slot-duration failure", () => {
    // The dialog only blocks a zero-slot session, so 09:00-13:00 with a 45-minute
    // slot reaches the form and fails the divisibility refine.
    const messages = collectScheduleFormErrors(
      {
        sessions: [
          undefined,
          { slotDuration: { message: "Slot duration must divide the session length" } },
        ],
      },
      [
        { day: "Monday", startTime: "09:00" },
        { day: "Tuesday", startTime: "09:00" },
      ],
    );

    assert.deepEqual(messages, [
      "Tuesday 09:00: Slot duration must divide the session length",
    ]);
  });

  test("reports every failing session, ordered start, end, then duration", () => {
    const messages = collectScheduleFormErrors(
      {
        sessions: [
          {
            startTime: { message: "Overlaps another Monday session" },
            endTime: { message: "End time must be after start time" },
          },
          { slotDuration: { message: "Slot duration must divide the session length" } },
        ],
      },
      [
        { day: "Monday", startTime: "09:00" },
        { day: "Friday", startTime: "14:00" },
      ],
    );

    assert.deepEqual(messages, [
      "Monday 09:00: Overlaps another Monday session",
      "Monday 09:00: End time must be after start time",
      "Friday 14:00: Slot duration must divide the session length",
    ]);
  });

  test("falls back to a positional label when the session is unknown", () => {
    const messages = collectScheduleFormErrors(
      { sessions: [{ endTime: { message: "End time must be after start time" } }] },
      [],
    );

    assert.deepEqual(messages, [
      "Session 1: End time must be after start time",
    ]);
  });

  test("collects top-level and session failures together", () => {
    const messages = collectScheduleFormErrors(
      {
        branchId: { message: "Branch is required" },
        sessions: [{ slotDuration: { message: "Slot duration must divide the session length" } }],
      },
      [{ day: "Sunday", startTime: "10:00" }],
    );

    assert.deepEqual(messages, [
      "Select a branch from the top navbar before saving",
      "Sunday 10:00: Slot duration must divide the session length",
    ]);
  });
});

describe("collectScheduleIssueMessages", () => {
  const sessions = [
    { day: "Monday", startTime: "09:00" },
    { day: "Tuesday", startTime: "14:00" },
  ];

  test("names the session behind a failure", () => {
    assert.deepEqual(
      collectScheduleIssueMessages(
        [
          {
            path: ["sessions", 1, "slotDuration"],
            message: "Slot duration must divide the session length",
          },
        ],
        sessions,
      ),
      ["Tuesday 14:00: Slot duration must divide the session length"],
    );
  });

  test("falls back to a positional label when the session is unknown", () => {
    assert.deepEqual(
      collectScheduleIssueMessages(
        [{ path: ["sessions", 4, "endTime"], message: "End time must be after start time" }],
        sessions,
      ),
      ["Session 5: End time must be after start time"],
    );
  });

  test("makes the branch failure actionable, since the page has no branch input", () => {
    assert.deepEqual(
      collectScheduleIssueMessages([{ path: ["branchId"], message: "Branch is required" }]),
      ["This schedule has no branch. Ask an administrator to set one."],
    );
  });

  test("passes top-level failures through verbatim", () => {
    assert.deepEqual(
      collectScheduleIssueMessages([
        { path: ["sessions"], message: "Add at least one session" },
        { path: ["departmentId"], message: "Department is required" },
      ]),
      ["Add at least one session", "Department is required"],
    );
  });

  test("reads the real issues a schema failure produces", () => {
    const result = scheduleFormSchema.safeParse({
      doctorId: "019e96c9-4e09-7142-b951-7e4c6c200922",
      departmentId: "019efdaa-6bdf-7286-90ab-f92cd4a55980",
      branchId: "019e96c9-4e09-7142-b951-7e4c6c200923",
      sessions: [],
    });

    assert.equal(result.success, false);
    assert.deepEqual(
      collectScheduleIssueMessages(result.error!.issues, []),
      ["Add at least one session"],
    );
  });
});
