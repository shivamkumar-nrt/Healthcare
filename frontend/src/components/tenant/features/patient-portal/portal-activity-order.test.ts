import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildActivityFeed,
  formatActivityTime,
  toClockTime,
} from "./patient-home.helpers.ts";

// 27-10-2026: the portal's record list runs newest first by date AND time,
// and shows the time.
test("times read the same whatever form they come in", () => {
  assert.equal(toClockTime("18:20"), "18:20");
  assert.equal(toClockTime("18:20:00"), "18:20");
  assert.equal(toClockTime("6:20 PM"), "18:20");
  assert.equal(toClockTime("12:05 AM"), "00:05");
  assert.equal(toClockTime(""), null);
  assert.equal(formatActivityTime("18:20:00"), "6:20 PM");
  assert.equal(formatActivityTime(null), "");
});

test("the feed is newest first by date and time", () => {
  const appointment = (id: string, date: string, time: string) => ({
    id,
    date,
    time,
    appointmentType: "Consultation",
    doctorName: "Dr V",
    department: "",
    clinicName: "",
    status: "Completed",
    notes: "",
    type: "",
  });
  const feed = buildActivityFeed(
    {
      appointments: [
        appointment("morning", "2026-10-22", "09:15"),
        appointment("evening", "2026-10-22", "18:20"),
        appointment("next-day", "2026-10-23", "08:00"),
      ],
      prescriptions: [],
      records: [],
      invoices: [],
    } as never,
    { appointments: "/a", invoices: "/i", prescriptions: "/p", records: "/r" },
    (amount) => String(amount),
  );
  assert.deepEqual(
    feed.map((event) => event.id),
    ["appointment-next-day", "appointment-evening", "appointment-morning"],
  );
  assert.equal(feed[1].time, "18:20");
});
