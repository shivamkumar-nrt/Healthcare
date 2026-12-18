import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("schedule calendar keeps grouped slot appointments and renders each booking card", () => {
  const filePath = path.join(import.meta.dirname, "ScheduleCalendarPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /const bookedAppointments =\s+entry\.appointments\.length > 0/);
  assert.match(source, /visibleAppointments\.map\(\(appointment\)/);
  assert.match(source, /MAX_VISIBLE_BOOKINGS_PER_SLOT = 2/);
  assert.match(source, /renderMoreAppointmentsCard/);
  // The frames themselves are laid out by the shared calendar geometry now, so
  // what this page still owns is the claim each slot makes on vertical space —
  // one row per rendered card, including the "+N more" card.
  assert.match(source, /const slotFrameStarts = useMemo\(/);
  assert.match(source, /buildCalendarSlotFrameStarts\(smallestSlotDuration\)/);
  assert.match(source, /const \{ slotFrameHeights, slotFrameTops, dynamicTotalHeight \} = useMemo/);
  assert.match(source, /layoutCalendarSlotFrames\(\{/);
  assert.match(source, /height: minSlotHeight \* renderedCardCount/);
  assert.match(source, /const appointmentsByTime = new Map<string, Appointment\[]>\(\)/);
});
