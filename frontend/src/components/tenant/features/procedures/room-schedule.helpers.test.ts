import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildRoomScheduleRooms,
  getRoomScheduleDaySummary,
  getRoomScheduleNowPosition,
  getRoomScheduleTimelineMeta,
  normalizeRoomScheduleBookingStatus,
} from "./room-schedule.helpers.ts";

test("normalizeRoomScheduleBookingStatus shows the workflow status as it is", () => {
  assert.equal(normalizeRoomScheduleBookingStatus("Engaged"), "Engaged");
  assert.equal(normalizeRoomScheduleBookingStatus("Checked Out"), "Checked Out");
  assert.equal(
    normalizeRoomScheduleBookingStatus("Not Available"),
    "Not Available",
  );
});

test("buildRoomScheduleRooms normalizes and sorts room bookings", () => {
  const rooms = buildRoomScheduleRooms([
    {
      id: "room-1",
      name: "OT-1",
      code: "OT-1",
      type: "OT",
      status: "Available",
      floor: "2nd Floor",
      building: "Main Block",
      wardName: null,
      operatingHours: { start: "07:00", end: "22:00" },
      bookings: [
        {
          id: "booking-2",
          roomId: "room-1",
          roomLabel: "OT-1",
          procedureId: "procedure-2",
          procedureName: "Appendectomy",
          patientId: "patient-2",
          patientName: "Patient 2",
          doctorId: "doctor-2",
          doctorName: "Doctor 2",
          date: "2026-04-23",
          startTime: "11:30",
          endTime: "12:30",
          status: "Checked Out",
        },
        {
          id: "booking-1",
          roomId: "room-1",
          roomLabel: "OT-1",
          procedureId: "procedure-1",
          procedureName: "Angioplasty",
          patientId: "patient-1",
          patientName: "Patient 1",
          doctorId: "doctor-1",
          doctorName: "Doctor 1",
          date: "2026-04-23",
          startTime: "09:00",
          endTime: "10:30",
          status: "Engaged",
        },
      ],
    },
  ]);

  assert.equal(rooms[0].bookings[0].id, "booking-1");
  assert.equal(rooms[0].bookings[0].displayStatus, "Engaged");
  assert.equal(rooms[0].bookings[1].displayStatus, "Checked Out");
});

test("getRoomScheduleTimelineMeta derives hours from live room operating windows", () => {
  const meta = getRoomScheduleTimelineMeta([
    {
      id: "room-1",
      name: "OT-1",
      code: "OT-1",
      type: "OT",
      status: "Available",
      floor: "2nd Floor",
      building: "Main Block",
      wardName: null,
      operatingHours: { start: "06:00", end: "21:00" },
      bookings: [],
    },
    {
      id: "room-2",
      name: "Cath Lab",
      code: "CL-1",
      type: "Cath Lab",
      status: "Reserved",
      floor: "2nd Floor",
      building: "Main Block",
      wardName: null,
      operatingHours: { start: "08:00", end: "23:00" },
      bookings: [],
    },
  ]);

  assert.equal(meta.globalStart, 6);
  assert.equal(meta.globalEnd, 23);
  assert.deepEqual(meta.timeSlotLabels.slice(0, 3), [
    "06:00",
    "07:00",
    "08:00",
  ]);
});

test("getRoomScheduleDaySummary counts live bookings by UI status", () => {
  const summary = getRoomScheduleDaySummary([
    {
      id: "room-1",
      name: "OT-1",
      code: "OT-1",
      type: "OT",
      status: "Available",
      floor: "2nd Floor",
      building: "Main Block",
      wardName: null,
      operatingHours: { start: "07:00", end: "22:00" },
      bookings: [
        {
          id: "booking-1",
          roomId: "room-1",
          roomLabel: "OT-1",
          procedureId: "procedure-1",
          procedureName: "Angioplasty",
          patientId: "patient-1",
          patientName: "Patient 1",
          doctorId: "doctor-1",
          doctorName: "Doctor 1",
          date: "2026-04-23",
          startTime: "09:00",
          endTime: "10:30",
          status: "Engaged",
          displayStatus: "Engaged",
        },
        {
          id: "booking-2",
          roomId: "room-1",
          roomLabel: "OT-1",
          procedureId: "procedure-2",
          procedureName: "Appendectomy",
          patientId: "patient-2",
          patientName: "Patient 2",
          doctorId: "doctor-2",
          doctorName: "Doctor 2",
          date: "2026-04-23",
          startTime: "11:30",
          endTime: "12:30",
          status: "Checked Out",
          displayStatus: "Checked Out",
        },
      ],
    },
  ]);

  assert.deepEqual(summary, {
    totalBookings: 2,
    engaged: 1,
    checkedOut: 1,
  });
});

test("getRoomScheduleNowPosition returns the expected timeline marker percentage", () => {
  const position = getRoomScheduleNowPosition(
    8,
    12,
    new Date("2026-04-23T10:30:00"),
  );

  assert.equal(position, 62.5);
  assert.equal(
    getRoomScheduleNowPosition(8, 12, new Date("2026-04-23T07:30:00")),
    null,
  );
});
