import assert from "node:assert/strict";
import test from "node:test";

import {
  getAppointmentProgress,
  portalAppointmentStatusLabel,
} from "./patient-appointment-progress.helpers.ts";

test("the tracker follows the OPD's own steps and names", () => {
  const progress = getAppointmentProgress({
    appointmentStatus: "Upcoming",
    clinicStatus: "scheduled",
    invoiceStatus: "Paid",
  });

  assert.deepEqual(
    progress.steps.map((step) => step.label),
    ["Scheduled", "Confirmed", "Waiting", "Engaged", "Checked Out"],
  );
  // Just booked: Scheduled, not already "Confirmed".
  assert.equal(progress.currentIndex, 0);
});

test("each clinic status lands on its own step", () => {
  const at = (clinicStatus: string) =>
    getAppointmentProgress({ appointmentStatus: "Upcoming", clinicStatus })
      .currentIndex;
  assert.equal(at("confirmed"), 1);
  assert.equal(at("checked_in"), 2);
  assert.equal(at("in_consultation"), 3);
  assert.equal(at("completed"), 4);
  assert.equal(at("cancelled"), -1);
  assert.equal(at("no_show"), -1);
});

test("the portal names a status exactly as the OPD board does", () => {
  const label = (clinicStatus: string) =>
    portalAppointmentStatusLabel({ status: "Upcoming", clinicStatus });
  assert.equal(label("scheduled"), "Scheduled");
  assert.equal(label("confirmed"), "Confirmed");
  assert.equal(label("checked_in"), "Waiting");
  assert.equal(label("in_consultation"), "Engaged");
  assert.equal(label("completed"), "Checked Out");
  assert.equal(label("no_show"), "Not Available");
  // Without the clinic status (older data), the portal grouping is shown.
  assert.equal(
    portalAppointmentStatusLabel({ status: "Upcoming" }),
    "Upcoming",
  );
});
