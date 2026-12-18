import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  CALENDAR_CARD_STRIP_WIDTH,
  buildCalendarCardStyle,
  resolveAppointmentCardStyle,
} from "./calendar-card-color.helpers.ts";
import { calendarCardBackground } from "@/lib/appearance";

/**
 * A booking card's body is its visit type, deepened so white text reads; its
 * left strip is the status colour, wide enough to see on the calendar.
 */

describe("the booking card style", () => {
  test("fills the body with the deepened visit-type colour", () => {
    const style = buildCalendarCardStyle(
      "var(--cal-status-waiting)",
      "var(--cal-nature-new)",
    );
    assert.equal(
      style.backgroundColor,
      calendarCardBackground("var(--cal-nature-new)"),
    );
  });

  test("draws the status as a wide strip in its own colour, not a wash", () => {
    const style = buildCalendarCardStyle(
      "var(--cal-status-waiting)",
      "var(--cal-nature-new)",
    );
    assert.equal(CALENDAR_CARD_STRIP_WIDTH, 8);
    assert.equal(style.borderLeftWidth, 8);
    assert.equal(style.borderLeftStyle, "solid");
    assert.equal(style.borderLeftColor, "var(--cal-status-waiting)");
  });

  test("separates the strip from the body with a 1px light line", () => {
    const { backgroundImage } = buildCalendarCardStyle("#111111", "#222222");
    assert.match(backgroundImage, /rgba\(255,255,255,0\.55\) 0 1px, transparent 1px/);
  });
});

describe("an OPD booking's card", () => {
  test("reads its status and visit nature from the shared variables", () => {
    const style = resolveAppointmentCardStyle("Waiting", "New Consultation");
    assert.equal(style.borderLeftColor, "var(--cal-status-waiting)");
    assert.match(style.backgroundColor, /var\(--cal-nature-new\)/);
  });

  test("marks a patient who did not turn up as Not Available", () => {
    const style = resolveAppointmentCardStyle("Not Available", "Follow-up");
    assert.equal(style.borderLeftColor, "var(--cal-status-not-available)");
    assert.match(style.backgroundColor, /var\(--cal-nature-follow-up\)/);
  });

  test("an unrecognised status falls back to Scheduled, as the grid does", () => {
    const style = resolveAppointmentCardStyle("Rescheduled", "Procedure");
    assert.equal(style.borderLeftColor, "var(--cal-status-scheduled)");
    assert.match(style.backgroundColor, /var\(--cal-nature-procedure\)/);
  });
});
