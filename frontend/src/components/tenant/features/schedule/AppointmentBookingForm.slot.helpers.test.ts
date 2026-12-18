import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  filterElapsedScheduleSlots,
  getAppointmentTimeSlotPickerState,
  groupAppointmentSlotsByPeriod,
  getSelectedAvailableSlot,
  normalizeSlotTime,
  resolveAvailableAppointmentSlots,
} from "./AppointmentBookingForm.slot.helpers.ts";

describe("appointment booking slot helpers", () => {
  test("reports missing doctor state before any slot can be selected", () => {
    const result = getAppointmentTimeSlotPickerState("", []);

    assert.deepEqual(result, {
      kind: "missing-doctor",
      fieldMessage: "Select doctor first",
      submitErrorMessage: "Select doctor first to see available slots",
    });
  });

  test("reports no-slots state for a selected doctor without availability", () => {
    const result = getAppointmentTimeSlotPickerState("doc-1", []);

    assert.deepEqual(result, {
      kind: "no-slots",
      fieldMessage: "No slots",
      submitErrorMessage: "No slots available for the selected date",
    });
  });

  test("reports ready state when the doctor has available slots", () => {
    const result = getAppointmentTimeSlotPickerState("doc-1", [
      { time: "09:00", endTime: "09:30", type: "OPD", label: "9:00 AM" },
    ]);

    assert.deepEqual(result, {
      kind: "ready",
      fieldMessage: null,
      submitErrorMessage: "Select an available slot",
    });
  });

  test("finds only currently available slots by start time", () => {
    const slots = [
      { time: "09:00", endTime: "09:30", type: "OPD", label: "9:00 AM" },
      { time: "09:30", endTime: "10:00", type: "OPD", label: "9:30 AM" },
    ];

    assert.deepEqual(getSelectedAvailableSlot(slots, "09:30"), slots[1]);
    assert.equal(getSelectedAvailableSlot(slots, "10:00"), null);
    assert.equal(getSelectedAvailableSlot(slots, ""), null);
  });

  test("matches selected slots when backend returns seconds", () => {
    const slots = [
      { time: "10:15", endTime: "10:30", type: "OPD", label: "10:15 AM" },
    ];

    assert.deepEqual(getSelectedAvailableSlot(slots, "10:15:00"), slots[0]);
    assert.equal(normalizeSlotTime("9:05:00"), "09:05");
  });

  test("groups available slots into morning and evening sections", () => {
    const slots = [
      { time: "09:00", endTime: "09:30", type: "OPD", label: "9:00 AM" },
      { time: "11:30", endTime: "12:00", type: "OPD", label: "11:30 AM" },
      { time: "12:00", endTime: "12:30", type: "OPD", label: "12:00 PM" },
      { time: "18:00", endTime: "18:30", type: "OPD", label: "6:00 PM" },
    ];

    assert.deepEqual(groupAppointmentSlotsByPeriod(slots), {
      morning: [slots[0], slots[1]],
      evening: [slots[2], slots[3]],
    });
  });

  test("removes full availability slots from the picker", () => {
    const slots = resolveAvailableAppointmentSlots({
      scheduleSlots: [
        { time: "09:00", endTime: "09:15", type: "OPD", label: "9:00 AM" },
        { time: "09:15", endTime: "09:30", type: "OPD", label: "9:15 AM" },
      ],
      availabilitySlots: [
        {
          startTime: "09:00",
          endTime: "09:15",
          visitType: "OPD",
          availableCount: 0,
          isAvailable: false,
        },
        {
          startTime: "09:15",
          endTime: "09:30",
          visitType: "OPD",
          availableCount: 1,
          isAvailable: true,
        },
      ],
    });

    assert.deepEqual(slots, [
      { time: "09:15", endTime: "09:30", type: "OPD", label: "9:15 AM" },
    ]);
  });

  test("preserves the current edit slot even when availability marks it full", () => {
    const slots = resolveAvailableAppointmentSlots({
      scheduleSlots: [
        { time: "09:00", endTime: "09:15", type: "OPD", label: "9:00 AM" },
        { time: "09:15", endTime: "09:30", type: "OPD", label: "9:15 AM" },
      ],
      availabilitySlots: [
        {
          startTime: "09:00",
          endTime: "09:15",
          visitType: "OPD",
          availableCount: 0,
          isAvailable: false,
        },
        {
          startTime: "09:15",
          endTime: "09:30",
          visitType: "OPD",
          availableCount: 1,
          isAvailable: true,
        },
      ],
      preservedTime: "09:00",
    });

    assert.deepEqual(slots, [
      { time: "09:00", endTime: "09:15", type: "OPD", label: "9:00 AM" },
      { time: "09:15", endTime: "09:30", type: "OPD", label: "9:15 AM" },
    ]);
  });

  test("preserves the current edit slot when availability returns seconds", () => {
    const slots = resolveAvailableAppointmentSlots({
      scheduleSlots: [
        { time: "10:15", endTime: "10:30", type: "OPD", label: "10:15 AM" },
      ],
      availabilitySlots: [
        {
          startTime: "10:15:00",
          endTime: "10:30:00",
          visitType: "OPD",
          availableCount: 0,
          isAvailable: false,
        },
      ],
      preservedTime: "10:15:00",
    });

    assert.deepEqual(slots, [
      { time: "10:15", endTime: "10:30", type: "OPD", label: "10:15 AM" },
    ]);
  });
});

describe("elapsed schedule slot fallback filter", () => {
  // Local-time literal (no trailing Z) so the fixture reads 13:44 on any machine.
  const reference = new Date("2026-07-17T13:44:00");

  const scheduleSlots = [
    { time: "09:00", endTime: "09:30", type: "OPD", label: "9:00 AM" },
    { time: "13:30", endTime: "14:00", type: "OPD", label: "1:30 PM" },
    { time: "15:00", endTime: "15:30", type: "OPD", label: "3:00 PM" },
  ];

  test("hides slots that already finished today", () => {
    const result = filterElapsedScheduleSlots({
      scheduleSlots,
      appointmentDate: "2026-07-17",
      reference,
    });

    assert.deepEqual(
      result.map((slot) => slot.time),
      ["13:30", "15:00"],
    );
  });

  test("keeps the in-progress slot so a walk-in can still be booked", () => {
    const result = filterElapsedScheduleSlots({
      scheduleSlots,
      appointmentDate: "2026-07-17",
      reference,
    });

    assert.ok(result.some((slot) => slot.time === "13:30"));
  });

  test("leaves a future date untouched", () => {
    const result = filterElapsedScheduleSlots({
      scheduleSlots,
      appointmentDate: "2026-07-18",
      reference,
    });

    assert.equal(result.length, 3);
  });

  test("keeps the preserved time so an edited booking keeps its selection", () => {
    const result = filterElapsedScheduleSlots({
      scheduleSlots,
      appointmentDate: "2026-07-17",
      preservedTime: "09:00",
      reference,
    });

    assert.deepEqual(
      result.map((slot) => slot.time),
      ["09:00", "13:30", "15:00"],
    );
  });

  test("leaves slots untouched when no date is selected", () => {
    const result = filterElapsedScheduleSlots({
      scheduleSlots,
      appointmentDate: null,
      reference,
    });

    assert.equal(result.length, 3);
  });
});
