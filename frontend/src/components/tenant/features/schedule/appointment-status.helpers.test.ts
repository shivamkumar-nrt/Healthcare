import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { calculateFollowUpDate } from "../consultations/follow-up-date.helpers.ts";
import {
  APPOINTMENT_UI_STATUSES,
  canTransitionStatus,
  countAppointmentsByStatus,
  describeFollowUpOffset,
  FOLLOW_UP_OFFSET_OPTIONS,
  getAllowedNextStatuses,
  getAppointmentStatusMeta,
  mapApiStatusToUiStatus,
  mapUiStatusToApiStatus,
} from "./appointment-status.helpers.ts";

describe("appointment status mapping", () => {
  test("round-trips every UI status through the wire value", () => {
    for (const status of APPOINTMENT_UI_STATUSES) {
      assert.equal(
        mapApiStatusToUiStatus(mapUiStatusToApiStatus(status)),
        status,
        `${status} did not survive the round trip`,
      );
    }
  });

  test("maps the new Confirmed status both ways", () => {
    assert.equal(mapApiStatusToUiStatus("confirmed"), "Confirmed");
    assert.equal(mapUiStatusToApiStatus("Confirmed"), "confirmed");
  });

  test("falls back to Scheduled on an unknown wire value", () => {
    // The grid must not break if the API ever sends a status we do not know.
    assert.equal(mapApiStatusToUiStatus("rescheduled"), "Scheduled");
    assert.equal(mapApiStatusToUiStatus(""), "Scheduled");
  });

  test("gives every status a distinct accent colour", () => {
    const accents = APPOINTMENT_UI_STATUSES.map(
      (status) => getAppointmentStatusMeta(status).accent,
    );
    assert.equal(new Set(accents).size, accents.length);
  });

  test("treats only live bookings as active", () => {
    assert.equal(getAppointmentStatusMeta("Confirmed").isActive, true);
    assert.equal(getAppointmentStatusMeta("Waiting").isActive, true);
    assert.equal(getAppointmentStatusMeta("Cancelled").isActive, false);
    assert.equal(getAppointmentStatusMeta("Not Available").isActive, false);
    assert.equal(getAppointmentStatusMeta("Checked Out").isActive, false);
  });
});

describe("countAppointmentsByStatus", () => {
  const day = [
    { status: "Scheduled" },
    { status: "Scheduled" },
    { status: "Confirmed" },
    { status: "Waiting" },
    { status: "Engaged" },
    { status: "Checked Out" },
    { status: "Cancelled" },
    { status: "Not Available" },
  ];

  test("tallies each status and the total", () => {
    const counts = countAppointmentsByStatus(day);
    assert.equal(counts.total, 8);
    assert.equal(counts.scheduled, 2);
    assert.equal(counts.confirmed, 1);
    assert.equal(counts.waiting, 1);
    assert.equal(counts.engaged, 1);
    assert.equal(counts.checkedOut, 1);
    assert.equal(counts.cancelled, 1);
    assert.equal(counts.notAvailable, 1);
  });

  test("counts only Scheduled as the not-confirmed call list", () => {
    // Confirming, arriving, cancelling or no-showing all take a patient off the
    // list - otherwise reception would keep calling people they already reached.
    assert.equal(countAppointmentsByStatus(day).notConfirmed, 2);
    assert.equal(
      countAppointmentsByStatus([{ status: "Confirmed" }]).notConfirmed,
      0,
    );
    assert.equal(
      countAppointmentsByStatus([{ status: "Cancelled" }]).notConfirmed,
      0,
    );
  });

  test("returns zeroes for an empty day", () => {
    const counts = countAppointmentsByStatus([]);
    assert.equal(counts.total, 0);
    assert.equal(counts.notConfirmed, 0);
  });

  test("ignores a status it does not recognise", () => {
    const counts = countAppointmentsByStatus([{ status: "Rescheduled" }]);
    assert.equal(counts.total, 1);
    assert.equal(counts.scheduled, 0);
  });
});

describe("status transitions", () => {
  test("offers Confirmed from Scheduled but keeps the direct route to Waiting", () => {
    const next = getAllowedNextStatuses("Scheduled");
    assert.ok(next.includes("Confirmed"));
    assert.ok(next.includes("Waiting"));
  });

  test("lets a confirmed appointment be un-confirmed or cancelled", () => {
    const next = getAllowedNextStatuses("Confirmed");
    assert.ok(next.includes("Scheduled"));
    assert.ok(next.includes("Cancelled"));
    assert.ok(next.includes("Waiting"));
  });

  test("does not offer a move the backend would reject", () => {
    // Mirrors STATUS_TRANSITIONS in appointments.service.ts.
    assert.equal(canTransitionStatus("Waiting", "Confirmed"), false);
    assert.equal(canTransitionStatus("Engaged", "Cancelled"), false);
    assert.equal(canTransitionStatus("Checked Out", "Waiting"), false);
  });

  test("treats terminal statuses as terminal", () => {
    assert.deepEqual(getAllowedNextStatuses("Checked Out"), []);
    assert.deepEqual(getAllowedNextStatuses("Cancelled"), []);
    assert.deepEqual(getAllowedNextStatuses("Not Available"), []);
  });

  test("returns nothing for an unknown status", () => {
    assert.deepEqual(getAllowedNextStatuses("Nonsense"), []);
  });
});

describe("follow-up offsets", () => {
  test("every offer resolves to a real date", () => {
    // 2026-08-06 is a Thursday; a weekly offset must stay a Thursday, and a
    // monthly one must keep the day of the month.
    const resolved = FOLLOW_UP_OFFSET_OPTIONS.map((option) => [
      option.label,
      calculateFollowUpDate("2026-08-06", option.count, option.frequency),
    ]);

    assert.deepEqual(resolved, [
      ["1w", "2026-08-13"],
      ["2w", "2026-08-20"],
      ["4w", "2026-09-03"],
      ["6w", "2026-09-17"],
      ["1m", "2026-09-06"],
      ["3m", "2026-11-06"],
      ["6m", "2027-02-06"],
    ]);
  });

  test("the offers are labelled in both units and never repeat a date", () => {
    assert.deepEqual(
      FOLLOW_UP_OFFSET_OPTIONS.filter((o) => o.frequency === "weekly").map(
        (o) => o.label,
      ),
      ["1w", "2w", "4w", "6w"],
    );
    assert.deepEqual(
      FOLLOW_UP_OFFSET_OPTIONS.filter((o) => o.frequency === "monthly").map(
        (o) => o.label,
      ),
      ["1m", "3m", "6m"],
    );

    const dates = FOLLOW_UP_OFFSET_OPTIONS.map((option) =>
      calculateFollowUpDate("2026-08-06", option.count, option.frequency),
    );
    assert.equal(
      new Set(dates).size,
      dates.length,
      "two buttons landing on the same day would be a pointless choice",
    );
  });

  test("spells the interval out for the tooltip, singular and plural", () => {
    assert.equal(
      describeFollowUpOffset({ label: "1w", count: 1, frequency: "weekly" }),
      "Book a follow-up 1 week on",
    );
    assert.equal(
      describeFollowUpOffset({ label: "6m", count: 6, frequency: "monthly" }),
      "Book a follow-up 6 months on",
    );
  });

  test("crosses a year boundary without drifting", () => {
    // Kept from the helper this replaced, so the coverage did not go with it.
    assert.equal(calculateFollowUpDate("2026-12-24", 2, "weekly"), "2027-01-07");
    assert.equal(calculateFollowUpDate("2028-02-24", 1, "weekly"), "2028-03-02");
  });

  test("an unusable date yields null rather than an invalid date string", () => {
    assert.equal(calculateFollowUpDate("", 2, "weekly"), null);
    assert.equal(calculateFollowUpDate("06-08-2026", 2, "weekly"), null);
  });
});
