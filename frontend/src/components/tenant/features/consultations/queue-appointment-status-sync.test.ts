import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { getAppointmentStatusMeta } from "../schedule/appointment-status.helpers.ts";

const source = fs.readFileSync(
  path.join(import.meta.dirname, "ConsultationQueuePage.tsx"),
  "utf8",
);

/*
 * One appointment must read the same on the Appointments calendar and in
 * Queue & Tokens. The queue used to call a booked (scheduled / confirmed)
 * patient "Waiting", which on the calendar means checked in.
 */
test("queue maps API statuses to its keys without calling a booking Waiting", () => {
  const mapper = source.slice(
    source.indexOf("function mapQueueStatus("),
    source.indexOf("function mapQueueType("),
  );
  assert.match(mapper, /case "scheduled":\s*return "Scheduled";/);
  assert.match(mapper, /case "confirmed":\s*return "Confirmed";/);
  assert.match(mapper, /case "checked_in":\s*return "Checked-In";/);
  assert.match(mapper, /default:\s*return "Scheduled";/);
  assert.doesNotMatch(mapper, /"Waiting"/);
});

test("queue badges use the appointment calendar's names and colours", () => {
  assert.match(source, /getAppointmentStatusMeta\(uiStatus\)/);
  const table = source.slice(
    source.indexOf("const QUEUE_TO_APPOINTMENT_STATUS"),
    source.indexOf("const statusConfig"),
  );
  const pairs = Object.fromEntries(
    [...table.matchAll(/"?([A-Za-z-]+)"?: "([A-Za-z ]+)",/g)].map((m) => [
      m[1],
      m[2],
    ]),
  );
  assert.deepEqual(pairs, {
    Scheduled: "Scheduled",
    Confirmed: "Confirmed",
    "Checked-In": "Waiting",
    "In-Progress": "Engaged",
    Completed: "Checked Out",
    Cancelled: "Cancelled",
    "No-Show": "Not Available",
  });
  // Each name is one the calendar knows (an unknown one falls back to Scheduled).
  for (const uiStatus of Object.values(pairs)) {
    assert.equal(getAppointmentStatusMeta(uiStatus).status, uiStatus);
  }
});

test("Check-In is offered only before arrival; the queue counts booked and arrived", () => {
  assert.match(source, /const NOT_ARRIVED_STATUSES = new Set\(\["Scheduled", "Confirmed"\]\)/);
  assert.equal(
    (source.match(/\{onCheckIn && NOT_ARRIVED_STATUSES\.has\(c\.status\) && \(/g) ?? []).length,
    2,
  );
  assert.doesNotMatch(source, /c\.status === "Waiting"/);
  assert.match(source, /IN QUEUE \(\{waitingList\.length\}\)/);
});
