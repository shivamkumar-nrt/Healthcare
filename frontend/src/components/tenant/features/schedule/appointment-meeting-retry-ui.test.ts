import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";

const schedulePageSource = readFileSync(
  path.join(import.meta.dirname, "ScheduleCalendarPage.tsx"),
  "utf8",
);

const editPageSource = readFileSync(
  path.join(import.meta.dirname, "CreateAppointmentPage.tsx"),
  "utf8",
);

test("calendar appointment detail shows meeting join and retry controls", () => {
  assert.match(schedulePageSource, /handleRetryMeeting/);
  assert.match(schedulePageSource, /retryAppointmentMeeting/);
  assert.match(schedulePageSource, /appt\.type === "Teleconsultation"/);
  // The popup shows these inline instead of under a "Video Meeting" heading -
  // the join link when there is one, and a retry when the link failed.
  assert.match(schedulePageSource, /Join call/);
  assert.match(schedulePageSource, /Retry link/);
});

test("edit appointment page shows meeting controls for video appointments", () => {
  assert.match(editPageSource, /showMeetingControls/);
  assert.match(
    editPageSource,
    /appointmentDetail\?\.visitType === "Teleconsultation"/,
  );
  assert.match(editPageSource, /Generate Link/);
  assert.match(editPageSource, /Retry Link/);
  assert.match(editPageSource, /Copy Link/);
  assert.match(editPageSource, /navigator\.clipboard\.writeText\(meetingJoinUrl\)/);
  assert.match(editPageSource, /meetingAutoSynced/);
  assert.match(editPageSource, /void handleRetryMeeting\(\)/);
});
