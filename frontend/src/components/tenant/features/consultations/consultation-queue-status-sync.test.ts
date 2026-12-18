import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const queueSource = fs.readFileSync(
  path.join(import.meta.dirname, "ConsultationQueuePage.tsx"),
  "utf8",
);

/*
 * Queue & Tokens and the Appointments board read the same appointment
 * status. Their counters must say the same thing too: the board's seven
 * statuses, counted by the board's own helper, never a queue-only grouping.
 */

test("the queue counts the day with the board's own helper", () => {
  assert.match(queueSource, /countAppointmentsByStatus\(/);
  assert.match(queueSource, /QUEUE_TO_APPOINTMENT_STATUS\[c\.status\]/);
});

test("the queue's counters are the board's seven statuses, in its order", () => {
  const block = queueSource.slice(
    queueSource.indexOf("const BOARD_STATUS_CARDS"),
    queueSource.indexOf(
      "] as const;",
      queueSource.indexOf("const BOARD_STATUS_CARDS"),
    ),
  );
  const labels = [...block.matchAll(/label: "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(labels, [
    "Scheduled",
    "Confirmed",
    "Waiting",
    "Engaged",
    "Checked Out",
    "Cancelled",
    "Not Available",
  ]);
});

test("no queue-only names remain on the counters", () => {
  assert.doesNotMatch(queueSource, /label="In Queue"/);
  assert.doesNotMatch(queueSource, /label="Now Serving"/);
  assert.doesNotMatch(queueSource, /COMPLETED \(/);
  assert.match(queueSource, /CHECKED OUT \(/);
});
