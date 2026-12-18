import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  SCHEDULE_PRESETS,
  SCHEDULE_TIME_OPTIONS,
  copyDayToWorkingDays,
  countDaySlots,
  formatTime12,
  fromStaffSchedule,
  normaliseTime,
  resolveSlotStep,
  toStaffSchedulePayload,
  validateWeek,
} from "./staff-schedule.helpers.ts";

const [twoSittings, dayShift, clear] = SCHEDULE_PRESETS;

describe("weekly timings", () => {
  test("time picker offers quarter hours in 12-hour labels, without seconds", () => {
    assert.equal(SCHEDULE_TIME_OPTIONS[0].value, "06:00");
    assert.equal(SCHEDULE_TIME_OPTIONS[0].label, "6:00 AM");
    assert.ok(
      SCHEDULE_TIME_OPTIONS.some(
        (item) => item.value === "16:30" && item.label === "4:30 PM",
      ),
    );
    assert.equal(normaliseTime("10:00:00"), "10:00");
    assert.equal(formatTime12("12:00"), "12:00 PM");
  });

  test("slot step is the appointment length plus the gap, hours converted", () => {
    const rules = [
      {
        ruleKey: "default_appointment_length",
        useCustom: true,
        numericValue: "20",
        unit: "minutes",
        textValue: "",
      },
      {
        ruleKey: "gap_between_appointments",
        useCustom: false,
        numericValue: "",
        unit: "",
        textValue: "",
      },
      {
        ruleKey: "patients_per_slot",
        useCustom: true,
        numericValue: "",
        unit: "",
        textValue: "2",
      },
    ];
    const step = resolveSlotStep(rules, {
      gap_between_appointments: {
        numericValue: 5,
        unit: "minutes",
        textValue: null,
        isLocked: false,
      },
    });
    assert.deepEqual(step, {
      appointmentMinutes: 20,
      gapMinutes: 5,
      slotMinutes: 25,
      patientsPerSlot: 2,
    });
    const hourly = resolveSlotStep(
      [{ ...rules[0], numericValue: "1", unit: "hours" }],
      {},
    );
    assert.equal(hourly.slotMinutes, 65);
  });

  test("counts slots the way booking offers them, skipping the break", () => {
    const monday = dayShift.build()[0]; // 9 to 5, lunch 1 to 1:30
    // 8 h at 30-min steps = 16, minus the one slot that would run into lunch.
    assert.equal(countDaySlots(monday, 30), 15);
    assert.equal(countDaySlots(clear.build()[0], 30), 0);
  });

  test("presets fill the week", () => {
    const week = twoSittings.build();
    assert.equal(week.filter((day) => day.isWorking).length, 6);
    assert.equal(week[6].isWorking, false);
    assert.deepEqual(
      week[0].sessions.map((row) => [row.startTime, row.endTime]),
      [
        ["10:00", "14:00"],
        ["16:00", "19:00"],
      ],
    );
  });

  test("names the day and the problem, as the server does", () => {
    const week = twoSittings.build();
    week[0].sessions[1].startTime = "13:00";
    week[1].breaks = [
      {
        key: "b",
        type: "lunch",
        startTime: "14:30",
        endTime: "15:00",
        note: "",
      },
    ];
    week[2].sessions[0].endTime = "09:00";
    const problems = validateWeek(week, 25);
    assert.deepEqual(
      problems.map((item) => `${item.day}: ${item.message}`),
      [
        "Monday: The morning and evening sittings overlap.",
        "Tuesday: The break must sit inside a sitting.",
        "Wednesday: The morning sitting must end after it starts.",
      ],
    );
    assert.deepEqual(validateWeek(twoSittings.build(), 25), []);
  });

  test("copies a day onto the other working days only", () => {
    const week = dayShift.build();
    week[0].sessions[0].endTime = "15:00";
    const copied = copyDayToWorkingDays(week, 0);
    assert.equal(copied[3].sessions[0].endTime, "15:00");
    assert.equal(copied[5].isWorking, false);
    assert.equal(copied[5].sessions.length, 1);
    assert.notEqual(copied[3].sessions[0].key, week[0].sessions[0].key);
  });

  test("round-trips through the API shape", () => {
    const week = dayShift.build();
    const payload = toStaffSchedulePayload(
      { weeklySchedule: week, scheduleBranchId: "branch-1" },
      { slotMinutes: 25, patientsPerSlot: 1 },
    );
    assert.equal(payload.branchId, "branch-1");
    assert.deepEqual(payload.days[0], {
      day: "Monday",
      isWorking: true,
      frequency: "every_week",
      sessions: [{ startTime: "09:00", endTime: "17:00", type: "OPD" }],
      breaks: [
        {
          type: "lunch",
          startTime: "13:00",
          endTime: "13:30",
          note: undefined,
        },
      ],
    });
    assert.deepEqual(payload.days[6].sessions, []);

    const back = fromStaffSchedule(
      {
        branchId: "branch-1",
        slotMinutes: 25,
        patientsPerSlot: 1,
        days: payload.days.map((day) => ({
          ...day,
          breaks: day.breaks.map((row) => ({ ...row, note: null })),
        })),
      },
      clear.build(),
    );
    assert.equal(back[0].isWorking, true);
    assert.equal(back[0].sessions[0].endTime, "17:00");
    assert.equal(back[0].breaks[0].startTime, "13:00");
    assert.equal(back[6].isWorking, false);
  });
});
