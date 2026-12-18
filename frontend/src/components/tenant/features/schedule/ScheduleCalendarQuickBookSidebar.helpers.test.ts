import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  buildDoctorTimelineEntries,
  formatDateInputValue,
  getDiscreteSessionSlots,
  getAvailableQuickBookSlots,
  getDoctorDaySlots,
  quickBookSchema,
  sessionRunsOnDate,
} from "./ScheduleCalendarQuickBookSidebar.helpers.ts";

describe("schedule quick book helpers", () => {
  test("builds available slots for the selected doctor and date", () => {
    const slots = getAvailableQuickBookSlots(
      [
        {
          doctorId: "doc-1",
          doctorName: "Dr. A",
          department: "Cardiology",
          specialization: "Heart",
          color: "#915287",
          sessions: [
            {
              day: "Friday",
              startTime: "09:00",
              endTime: "10:00",
              slotDuration: 30,
              type: "OPD",
              status: "active",
            },
          ],
        },
      ],
      "doc-1",
      "2026-03-20",
    );

    assert.deepEqual(slots, [
      { time: "09:00", endTime: "09:30", type: "OPD", label: "9:00 AM" },
      { time: "09:30", endTime: "10:00", type: "OPD", label: "9:30 AM" },
    ]);
  });

  test("generates discrete session slots for uneven session lengths", () => {
    const slots = getDiscreteSessionSlots({
      day: "Friday",
      startTime: "09:00",
      endTime: "10:10",
      slotDuration: 20,
      type: "OPD",
      status: "active",
    });

    assert.deepEqual(slots, [
      { time: "09:00", endTime: "09:20", type: "OPD", label: "9:00 AM" },
      { time: "09:20", endTime: "09:40", type: "OPD", label: "9:20 AM" },
      { time: "09:40", endTime: "10:00", type: "OPD", label: "9:40 AM" },
    ]);
  });

  test("supports 45 minute slot generation", () => {
    const slots = getDiscreteSessionSlots({
      day: "Friday",
      startTime: "14:00",
      endTime: "16:15",
      slotDuration: 45,
      type: "Procedure",
      status: "active",
    });

    assert.deepEqual(slots, [
      { time: "14:00", endTime: "14:45", type: "Procedure", label: "2:00 PM" },
      { time: "14:45", endTime: "15:30", type: "Procedure", label: "2:45 PM" },
      { time: "15:30", endTime: "16:15", type: "Procedure", label: "3:30 PM" },
    ]);
  });

  test("builds slots across multiple active sessions and skips inactive ones", () => {
    const slots = getAvailableQuickBookSlots(
      [
        {
          doctorId: "doc-1",
          doctorName: "Dr. A",
          department: "Cardiology",
          specialization: "Heart",
          color: "#915287",
          sessions: [
            {
              day: "Friday",
              startTime: "09:00",
              endTime: "09:30",
              slotDuration: 15,
              type: "OPD",
              status: "active",
            },
            {
              day: "Friday",
              startTime: "10:00",
              endTime: "11:00",
              slotDuration: 30,
              type: "Teleconsultation",
              status: "active",
            },
            {
              day: "Friday",
              startTime: "13:00",
              endTime: "14:00",
              slotDuration: 15,
              type: "OPD",
              status: "inactive",
            },
          ],
        },
      ],
      "doc-1",
      "2026-03-20",
    );

    assert.deepEqual(slots, [
      { time: "09:00", endTime: "09:15", type: "OPD", label: "9:00 AM" },
      { time: "09:15", endTime: "09:30", type: "OPD", label: "9:15 AM" },
      { time: "10:00", endTime: "10:30", type: "Teleconsultation", label: "10:00 AM" },
      { time: "10:30", endTime: "11:00", type: "Teleconsultation", label: "10:30 AM" },
    ]);
  });

  test("merges generated slots with booked appointments", () => {
    const entries = buildDoctorTimelineEntries(
      [
        {
          doctorId: "doc-1",
          doctorName: "Dr. A",
          department: "Cardiology",
          specialization: "Heart",
          color: "#915287",
          sessions: [
            {
              day: "Friday",
              startTime: "09:00",
              endTime: "10:00",
              slotDuration: 30,
              type: "OPD",
              status: "active",
            },
          ],
        },
      ],
      "doc-1",
      "2026-03-20",
      [
        {
          id: "apt-1",
          doctorId: "doc-1",
          time: "09:30",
          endTime: "10:00",
        },
      ],
    );

    assert.equal(entries.length, 2);
    assert.equal(entries[0].isBooked, false);
    assert.deepEqual(entries[0].appointments, []);
    assert.equal(entries[0].appointment, null);
    assert.equal(entries[1].isBooked, true);
    assert.equal(entries[1].appointments.length, 1);
    assert.equal(entries[1].appointment?.id, "apt-1");
    assert.equal(entries[1].endTime, "10:00");
  });

  test("a booking that does not start on a slot still shows, in the slot that holds it", () => {
    const schedule = [
      {
        doctorId: "doc-1",
        doctorName: "Dr. A",
        department: "Derm",
        specialization: "Skin",
        color: "#915287",
        sessions: [
          {
            day: "Friday",
            startTime: "12:00",
            endTime: "13:00",
            slotDuration: 20,
            type: "OPD",
            status: "active",
          },
        ],
      },
    ];
    const entries = buildDoctorTimelineEntries(schedule, "doc-1", "2026-03-20", [
      { id: "on-grid", doctorId: "doc-1", time: "12:40", endTime: "13:00" },
      { id: "off-grid", doctorId: "doc-1", time: "12:30", endTime: "12:45" },
      { id: "after-hours", doctorId: "doc-1", time: "15:00", endTime: "15:15" },
    ]);

    const ids = entries.flatMap((entry) =>
      entry.appointments.map((appointment) => appointment.id),
    );
    assert.deepEqual(ids.sort(), ["after-hours", "off-grid", "on-grid"]);
    const holder = entries.find((entry) => entry.time === "12:20");
    assert.equal(holder?.isBooked, true);
    assert.equal(holder?.appointment?.id, "off-grid");
    const extra = entries.find((entry) => entry.time === "15:00");
    assert.equal(extra?.isBooked, true);
    assert.equal(extra?.label, "3:00 PM");
  });

  test("keeps multiple appointments that share the same slot time", () => {
    const entries = buildDoctorTimelineEntries(
      [
        {
          doctorId: "doc-1",
          doctorName: "Dr. A",
          department: "Cardiology",
          specialization: "Heart",
          color: "#915287",
          sessions: [
            {
              day: "Friday",
              startTime: "09:00",
              endTime: "09:30",
              slotDuration: 30,
              type: "OPD",
              status: "active",
            },
          ],
        },
      ],
      "doc-1",
      "2026-03-20",
      [
        {
          id: "apt-1",
          doctorId: "doc-1",
          time: "09:00",
          endTime: "09:30",
        },
        {
          id: "apt-2",
          doctorId: "doc-1",
          time: "09:00",
          endTime: "09:30",
        },
      ],
    );

    assert.equal(entries.length, 1);
    assert.equal(entries[0].isBooked, true);
    assert.deepEqual(
      entries[0].appointments.map((appointment) => appointment.id),
      ["apt-1", "apt-2"],
    );
  });

  test("validates required quick book fields", () => {
    const result = quickBookSchema.safeParse({
      patientName: "",
      patientPhone: "",
      patientEmail: "",
      appointmentType: "In-Person Visit",
      doctorId: "",
      date: "",
      time: "",
      notes: "",
    });

    assert.equal(result.success, false);
    if (!result.success) {
      assert.equal(result.error.issues.some((issue) => issue.path[0] === "patientName"), true);
      assert.equal(result.error.issues.some((issue) => issue.path[0] === "doctorId"), true);
      assert.equal(result.error.issues.some((issue) => issue.path[0] === "time"), true);
    }
  });

  test("formats date input values with zero padding", () => {
    assert.equal(formatDateInputValue(new Date("2026-03-05T00:00:00")), "2026-03-05");
  });
});

describe("getDoctorDaySlots with overlapping sessions", () => {
  const overlappingSchedules = [
    {
      doctorId: "doc-1",
      doctorName: "Dr Derm",
      departmentId: "dept-1",
      sessions: [
        {
          id: "s-opd",
          day: "Thursday",
          startTime: "10:00",
          endTime: "10:30",
          type: "OPD",
          slotDuration: 15,
          maxPatientsPerSlot: 2,
          status: "active",
        },
        {
          id: "s-proc",
          day: "Thursday",
          startTime: "10:00",
          endTime: "10:30",
          type: "Procedure",
          slotDuration: 15,
          maxPatientsPerSlot: 1,
          status: "active",
        },
      ],
    },
  ];

  test("offers each clock time once even when two sessions overlap", () => {
    // 2026-08-06 is a Thursday. Both sessions cover 10:00 and 10:15; the picker
    // stores only a time, so offering each twice is meaningless and it also
    // duplicated React keys.
    const slots = getDoctorDaySlots(
      overlappingSchedules as never,
      "doc-1",
      "2026-08-06",
    );
    const times = slots.map((slot) => slot.time);
    assert.deepEqual(times, ["10:00", "10:15"]);
    assert.equal(new Set(times).size, times.length);
  });

  test("still returns the slots of a single session unchanged", () => {
    const slots = getDoctorDaySlots(
      [
        {
          ...overlappingSchedules[0],
          sessions: [overlappingSchedules[0].sessions[0]],
        },
      ] as never,
      "doc-1",
      "2026-08-06",
    );
    assert.deepEqual(
      slots.map((slot) => slot.time),
      ["10:00", "10:15"],
    );
  });
});

describe("calendar slots follow the booking rules", () => {
  const doctor = (session: Record<string, unknown>, anchorDate?: string) => [
    {
      doctorId: "doc-1",
      doctorName: "Dr. A",
      department: "General",
      specialization: "",
      color: "#000",
      anchorDate,
      sessions: [
        {
          day: "Monday",
          startTime: "09:00",
          endTime: "11:00",
          slotDuration: 30,
          type: "OPD",
          status: "active",
          ...session,
        },
      ],
    },
  ];

  test("a break inside a sitting takes no slots", () => {
    const slots = getDoctorDaySlots(
      doctor({ breaks: [{ startTime: "10:00", endTime: "10:30" }] }),
      "doc-1",
      "2037-01-05",
    );
    assert.deepEqual(
      slots.map((slot) => slot.time),
      ["09:00", "09:30", "10:30"],
    );
  });

  test("a 1st & 3rd sitting has no slots on the 2nd Monday", () => {
    const schedules = doctor({ frequency: "first_third" });
    assert.equal(getDoctorDaySlots(schedules, "doc-1", "2037-01-05").length, 4);
    assert.equal(getDoctorDaySlots(schedules, "doc-1", "2037-01-12").length, 0);
  });

  test("alternate weeks count from the schedule's start", () => {
    assert.equal(sessionRunsOnDate("alternate", "2037-01-19", "2037-01-05"), true);
    assert.equal(sessionRunsOnDate("alternate", "2037-01-12", "2037-01-05"), false);
    assert.equal(sessionRunsOnDate("second_fourth", "2037-01-12"), true);
  });
});
