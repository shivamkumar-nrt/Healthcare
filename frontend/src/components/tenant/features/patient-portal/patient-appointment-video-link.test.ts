import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

test("patient appointment detail joins using generated meeting link only", () => {
  const source = readFileSync(
    path.join(import.meta.dirname, "PatientAppointmentDetailPage.tsx"),
    "utf8",
  );

  assert.match(source, /const meetingJoinUrl = apt\?\.meeting\?\.joinUrl/);
  assert.match(source, /window\.open\(meetingJoinUrl/);
  assert.match(source, /Meeting link is not available yet/);
  assert.match(source, /onClick=\{handleJoinCall\}/);
});
