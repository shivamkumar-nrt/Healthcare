import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * The time a booking is at must be readable in the popup that edits it.
 *
 * It was not. Both the start-time select and the end-time box were pinned to
 * `w-[104px]`, a pixel literal inside a layout whose type scales with the
 * clinic's `--font-size` — 17.3px at the shipped default, which puts `text-sm`
 * at 15.1px. Measured in Chrome at that size, "11:30 AM" is 63px wide, so:
 *
 *   select : 63 + px-3 twice (26) + gap-2 (9) + the chevron (17) = 115px
 *   end box: 63 + px-3 twice (26) + gap (4) + "5m" (18)          = 111px
 *
 * Both past 104, so the start time was clipped mid-"AM" — the desk saw
 * "11:30 A" — and the end time wrapped onto a second line and pushed the row
 * out of the field rhythm. Raising the appearance font size made it worse.
 *
 * These read the source rather than render the dialog because the defect is a
 * class, not behaviour, and because opening this popup needs a calendar, a
 * tenant and a booking behind it. What is pinned is the *mechanism* — a width
 * that follows the font setting instead of a literal that fights it — so a
 * future edit that reaches for another px number fails here rather than in a
 * clinic.
 */

const dir = import.meta.dirname;
const CALENDAR_PAGE = fs.readFileSync(
  path.join(dir, "ScheduleCalendarPage.tsx"),
  "utf8",
);
const PROCEDURE_MODAL = fs.readFileSync(
  path.join(dir, "..", "procedures", "ProcedureBookingModal.tsx"),
  "utf8",
);

/** The `Date & Time` row of the appointment popup, markup only. */
const dateTimeRow = (() => {
  const start = CALENDAR_PAGE.indexOf(': "Date & Time"}');
  assert.notEqual(start, -1, "the popup no longer has a Date & Time row");
  // The row ends where the procedure's own Date & Time row begins; the
  // derived end time is the shared `SlotEndTime`, rendered inside it.
  const end = CALENDAR_PAGE.indexOf("{/* The procedure's own day and time", start);
  assert.notEqual(end, -1, "the row's end marker moved");
  assert.match(
    CALENDAR_PAGE.slice(start, end),
    /<SlotEndTime/,
    "the row no longer carries the derived end time",
  );
  return CALENDAR_PAGE.slice(start, end);
})();

describe("the appointment popup's time fields fit the time", () => {
  test("their width is a rem minimum that grows, not a pixel cap", () => {
    const declaration = CALENDAR_PAGE.match(
      /const TIME_FIELD = "([^"]+)";/,
    )?.[1];
    assert.ok(declaration, "TIME_FIELD is gone; the widths have drifted apart");

    // `w-auto` over the minimum: a wider font, or a three-digit duration, must
    // grow the field rather than be cut off by it.
    assert.match(declaration, /\bw-auto\b/);
    const minimum = declaration.match(/min-w-\[([\d.]+)rem\]/);
    assert.ok(
      minimum,
      `the minimum must be in rem so it follows --font-size, got "${declaration}"`,
    );

    // 115px is what the select needs at the 17.3px root the product ships with.
    assert.ok(
      Number(minimum[1]) * 17.3 >= 115,
      `min-w-[${minimum[1]}rem] is ${(Number(minimum[1]) * 17.3).toFixed(0)}px — under the 115px "11:30 AM" needs`,
    );
  });

  test("the start time and the end time share that one width", () => {
    // Two literals drift; the field beside the select must match it.
    const uses = dateTimeRow.match(/\$\{TIME_FIELD\}/g) ?? [];
    assert.equal(uses.length, 2, "both time fields must use TIME_FIELD");
  });

  test("no pixel literal is left sizing a field in the row", () => {
    assert.doesNotMatch(
      dateTimeRow,
      /w-\[\d+px\]/,
      "a px width here does not scale with the clinic's font size",
    );
  });

  test("the row wraps rather than crushing the date input", () => {
    // The dialog is ~384px wide on a phone, where these four controls do not
    // fit on one line and the date input used to absorb the whole shortfall.
    assert.match(dateTimeRow, /className="flex flex-wrap items-center gap-2"/);
    assert.match(dateTimeRow, /min-w-\[[\d.]+rem\] flex-1/);
  });
});

describe("the procedure booking modal sizes its date and time the same way", () => {
  const SHARED = fs.readFileSync(path.join(dir, "SlotTimeSelect.tsx"), "utf8");
  const row = PROCEDURE_MODAL.slice(
    PROCEDURE_MODAL.indexOf('<Row label="Date & Time">'),
    PROCEDURE_MODAL.indexOf('<Row label="Status">'),
  );

  test("it uses the shared slot select and end time, not native time input", () => {
    assert.ok(row.length > 0, "the procedure modal lost its Date & Time row");
    assert.doesNotMatch(row, /type="time"/);
    assert.match(row, /<SlotTimeSelect/);
    assert.match(row, /<SlotEndTime/);
  });

  test("both time fields carry the same width as the appointment popup's", () => {
    const shared = SHARED.match(/export const SLOT_TIME_FIELD = "([^"]+)";/)?.[1];
    const appointment = CALENDAR_PAGE.match(/const TIME_FIELD = "([^"]+)";/)?.[1];
    assert.ok(shared, "SLOT_TIME_FIELD is gone");
    assert.equal(shared, appointment, "the two popups' time widths drifted apart");
    assert.equal((row.match(/\$\{SLOT_TIME_FIELD\}/g) ?? []).length, 2);
    assert.doesNotMatch(row, /w-\[\d+px\]/);
  });

  test("the row wraps rather than crushing the date input", () => {
    assert.match(row, /className="flex flex-wrap items-center gap-2"/);
    assert.match(row, /min-w-\[[\d.]+rem\] flex-1/);
  });
});
