import assert from "node:assert/strict";
import test from "node:test";
import {
  formatPatientSidebarClock,
  formatPatientSidebarDate,
  formatPatientSidebarTimeRange,
  groupPatientSidebarTimeline,
  mapPatientSidebarPaymentLabel,
  mapPatientSidebarStatusLabel,
} from "./start-consultation-patient-sidebar.helpers.ts";

test("groupPatientSidebarTimeline splits upcoming bookings and past visits", () => {
  const grouped = groupPatientSidebarTimeline([
    { appointmentId: "upcoming-1", kind: "upcoming_booking" } as never,
    { appointmentId: "visit-1", kind: "visit" } as never,
    { appointmentId: "visit-2", kind: "visit" } as never,
  ]);

  assert.deepEqual(
    grouped.upcomingBookings.map((item) => item.appointmentId),
    ["upcoming-1"],
  );
  assert.deepEqual(
    grouped.pastVisits.map((item) => item.appointmentId),
    ["visit-1", "visit-2"],
  );
});

test("maps sidebar statuses to consultation-friendly labels", () => {
  assert.equal(mapPatientSidebarStatusLabel("scheduled"), "Waiting");
  assert.equal(mapPatientSidebarStatusLabel("checked_in"), "Checked-In");
  assert.equal(mapPatientSidebarStatusLabel("in_consultation"), "In-Progress");
  assert.equal(mapPatientSidebarStatusLabel("completed"), "Completed");
  assert.equal(mapPatientSidebarStatusLabel("cancelled"), "Cancelled");
  assert.equal(mapPatientSidebarStatusLabel("no_show"), "No-Show");
});

test("formats dates and time ranges for sidebar display", () => {
  assert.equal(formatPatientSidebarDate("2026-04-13"), "13 Apr 2026");
  assert.equal(formatPatientSidebarClock("13:05"), "01:05 PM");
  assert.equal(
    formatPatientSidebarTimeRange("09:00", "09:15"),
    "09:00 AM - 09:15 AM",
  );
  assert.equal(formatPatientSidebarTimeRange(null, null), "Time not recorded");
});

test("maps payment states into readable labels", () => {
  assert.equal(mapPatientSidebarPaymentLabel("paid"), "Paid");
  assert.equal(mapPatientSidebarPaymentLabel("partial"), "Partial");
  assert.equal(mapPatientSidebarPaymentLabel("pending"), "Pending");
  assert.equal(
    mapPatientSidebarPaymentLabel("refunded_pending"),
    "Refund Pending",
  );
  assert.equal(mapPatientSidebarPaymentLabel(null), null);
});
