import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const opdRoot = import.meta.dirname;
const featuresRoot = path.resolve(opdRoot, "..");

const dashboardSource = fs.readFileSync(
  path.join(featuresRoot, "opd/OPDDashboardPage.tsx"),
  "utf8",
);
const wizardSource = fs.readFileSync(
  path.join(featuresRoot, "booking/ReceptionBookingWizard.tsx"),
  "utf8",
);
const calendarSource = fs.readFileSync(
  path.join(featuresRoot, "schedule/ScheduleCalendarPage.tsx"),
  "utf8",
);

/** A window of source around `marker`, so prettier's line breaks cannot drift these apart. */
function sliceAround(source: string, marker: string, after = 0): string {
  const index = source.indexOf(marker);
  assert.ok(index >= 0, `expected to find ${JSON.stringify(marker)}`);
  return source.slice(index, index + marker.length + after);
}

describe("booking from the OPD dashboard lands on the calendar", () => {
  test("the wizard hands the booked visit back to its host", () => {
    assert.match(wizardSource, /onBooked\?: \(result: ReceptionVisitResult\) =>/);

    const body = sliceAround(wizardSource, "const handleSend = useCallback", 700);
    // Captured before the wizard resets itself, otherwise the host is handed null.
    assert.match(body, /const booked = visitResult;/);
    assert.match(body, /onBooked\?\.\(booked\)/);
  });

  test("the dashboard closes the modal and opens the calendar on the booked day", () => {
    const body = sliceAround(dashboardSource, "onBooked={(result)", 700);

    assert.match(body, /setIsBookingOpen\(false\)/);
    assert.match(
      body,
      /result\?\.consult\?\.appointmentDate \?\?\s*result\?\.procedure\?\.scheduledDate/,
    );
    assert.match(body, /navigateTo\(/);
    assert.match(body, /`\/opd\/appointments\?date=\$\{bookedDate\}`/);
    // A visit with neither half dated still reaches the calendar.
    assert.match(body, /"\/opd\/appointments"/);
  });

  test("the calendar opens on the day named by ?date=", () => {
    assert.match(calendarSource, /import \{ useSearchParams \} from "next\/navigation";/);
    assert.match(calendarSource, /import \{ parseCalendarDateParam \}/);

    const body = sliceAround(calendarSource, 'const dateParam = searchParams', 500);
    assert.match(body, /searchParams\?\.get\("date"\)/);
    assert.match(body, /parseCalendarDateParam\(dateParam\)/);
    assert.match(body, /setCurrentDate\(parsed\)/);
    // Applied once per value, so reception's own date navigation is not
    // yanked back to the booked day on every render.
    assert.match(body, /appliedDateParam\.current === dateParam\) return;/);
    assert.match(body, /appliedDateParam\.current = dateParam;/);
  });
});
