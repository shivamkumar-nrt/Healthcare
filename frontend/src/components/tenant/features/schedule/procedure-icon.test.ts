import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { describeProcedureIcon } from "./schedule-category.helpers.ts";

const CALENDAR = fs.readFileSync(
  path.join(
    process.cwd(),
    "src/components/tenant/features/schedule/ScheduleCalendarPage.tsx",
  ),
  "utf8",
);

/*
 * The calendar card shows a syringe when the booking involves a procedure, and
 * names them in its tooltip. It used to appear only when the visit *type* was
 * Procedure, which missed the common case — a consultation booking with
 * procedure lines added to it — so reception could not tell those apart from a
 * plain consultation without opening each one.
 */
describe("procedure icon on a calendar card", () => {
  test("names a single procedure without counting it", () => {
    // "1" beside one syringe tells the reader nothing they cannot see.
    const { count, tooltip } = describeProcedureIcon({
      procedures: ["Hair Spa"],
      patientName: "Priya Sharma",
    });

    assert.equal(count, null);
    assert.match(tooltip, /^Procedure: Hair Spa/);
  });

  test("counts and lists them once there is more than one", () => {
    const { count, tooltip } = describeProcedureIcon({
      procedures: ["Hair Spa", "Chemical Peel", "Laser — Full Face"],
      patientName: "Priya Sharma",
    });

    assert.equal(count, 3);
    assert.equal(
      tooltip,
      "3 procedures: Hair Spa, Chemical Peel, Laser — Full Face — open procedure record",
    );
  });

  test("keeps the order the procedures were added in", () => {
    // The tooltip reshuffling between reloads reads like the booking changed.
    const { tooltip } = describeProcedureIcon({
      procedures: ["Zinc Peel", "Acne Facial"],
      patientName: "X",
    });

    assert.ok(tooltip.indexOf("Zinc Peel") < tooltip.indexOf("Acne Facial"));
  });

  test("falls back to the shortcut's own wording when there are none", () => {
    // The icon still shows on a procedure visit whose lines are not added yet,
    // and must not claim procedures it cannot name.
    const { count, tooltip } = describeProcedureIcon({
      procedures: [],
      patientName: "Priya Sharma",
    });

    assert.equal(count, null);
    assert.equal(tooltip, "Open procedure record for Priya Sharma");
  });

  test("ignores blank names rather than counting them", () => {
    const { count, tooltip } = describeProcedureIcon({
      procedures: ["Hair Spa", "", "   "],
      patientName: "X",
    });

    assert.equal(count, null);
    assert.match(tooltip, /^Procedure: Hair Spa/);
  });

  test("the card shows the icon only when procedures are booked with it", () => {
    // Not for a visit merely typed "Procedure" with nothing booked: the mark
    // means "procedures on this booking", and its tooltip names them.
    assert.match(
      CALENDAR,
      /const procedureMark = !hasProcedures \? null : canOpenProcedureRecord \? \(/,
    );
    assert.doesNotMatch(CALENDAR, /\{bookingInvolvesProcedure\(appointment\) \? \(/);
  });

  test("the mark sits in the card's top row, so even a short card shows it", () => {
    const topRowToTime = CALENDAR.slice(
      CALENDAR.indexOf("{appointment.patientName}"),
      CALENDAR.indexOf("{showTimeLabel && !isTimeOnMetaRow ? ("),
    );
    assert.match(topRowToTime, /\{procedureMark\}/);
  });

  test("the day's list carries the same mark, with the names as its tooltip", () => {
    assert.match(CALENDAR, /\.\.\.\(rowProcedures\.hasProcedures\s*\?\s*\[\s*\{\s*key: "procedure",\s*icon: Syringe,/);
    assert.match(CALENDAR, /title: rowProcedures\.summary/);
  });

  test("the appointment popup carries it beside EMR, opening the record here", () => {
    const start = CALENDAR.indexOf("{/* Beside EMR, only when procedures");
    const header = CALENDAR.slice(
      start,
      CALENDAR.indexOf('title="Patient details"', start),
    );
    assert.ok(start > 0, "popup header procedure button not found");
    // Only for a booking with procedures, named in its tooltip.
    assert.match(header, /if \(!headerProcedures\.hasProcedures\) \{\s*return null;/);
    assert.match(header, /headerProcedures\.tooltip/);
    assert.match(header, /<Syringe className="h-3\.5 w-3\.5" \/>/);
    // Opens the procedure record over the calendar, through the same opener
    // as the "Open procedure record" row, not a page away.
    assert.match(header, /onClick=\{openProcedureRecord\}/);
    assert.doesNotMatch(header, /navigateTo\(/);
  });

  test("a visit with a linked sitting gets the same Procedure half as one with a line", () => {
    // Consult + procedure is consult + procedure however it was booked: as a
    // line on the appointment, or as its own sitting in the same visit.
    assert.match(CALENDAR, /linkedSittings: appointment\.linkedSittings \?\? \[\],/);
    assert.match(CALENDAR, /linkedSittingCount: linkedSittings\.length,/);
    // The sitting is listed under Procedure Services, not the consultation's.
    assert.doesNotMatch(
      CALENDAR,
      /\{renderServiceChips\(consultServiceLines\)\}\s*\{renderLinkedSittings\(\)\}/,
    );
    assert.match(
      CALENDAR,
      /renderServiceChips\(procedureServiceLines\)\s*: null\}\s*\{renderLinkedSittings\(\)\}/,
    );
    const block = CALENDAR.slice(
      CALENDAR.indexOf("const renderLinkedSittings = () =>"),
      CALENDAR.indexOf("/** The one entry point into the service picker"),
    );
    assert.match(block, /\{sitting\.name\}/);
    // Its time, with the day named when the sitting is not on the visit day.
    assert.match(block, /\{sittingWhen\(sitting\)\}/);
    assert.match(CALENDAR, /formatBillDate\(sitting\.date\)/);
    assert.match(block, /sitting\.price/);
    assert.doesNotMatch(block, /handleRemoveService/);
    // Coloured by the rule a procedure line uses, and totalled like one, so
    // the same procedure looks the same however it was booked.
    assert.match(block, /resolveServiceLineColor\(\s*\{\s*name: sitting\.name,\s*procedureCatalogId: sitting\.procedureId \?\? null,/);
    assert.match(block, /Total ₹/);
    // Its room is shown from the sitting, not offered as this booking's picker.
    assert.match(CALENDAR, /\{sitting\.roomName \?\? "No room"\}/);
  });

  test("both ways into the procedure record open it the same way", () => {
    const opener = CALENDAR.slice(
      CALENDAR.indexOf("const openProcedureRecord = () => {"),
      CALENDAR.indexOf("const openProcedureRecord = () => {") + 900,
    );
    // Named after the procedure, never after a consultation line.
    assert.match(opener, /procedureServiceLines\[0\]\?\.name \?\?\s*linkedSittings\[0\]\?\.name/);
    assert.doesNotMatch(opener, /apptServices\[0\]/);
    // Tied to the sitting, so the record shows its booking.
    assert.match(opener, /scheduledCaseId: linkedSittings\[0\]\?\.id \?\? null,/);
    assert.equal((CALENDAR.match(/onClick=\{openProcedureRecord\}/g) ?? []).length, 2);
  });

  test("says what the procedures are without the click instruction", () => {
    const result = describeProcedureIcon({
      procedures: ["Hair Spa", "Chemical Peel"],
      patientName: "X",
    });
    assert.equal(result.summary, "2 procedures: Hair Spa, Chemical Peel");
    assert.equal(result.hasProcedures, true);
    const none = describeProcedureIcon({ procedures: [" "], patientName: "X" });
    assert.equal(none.hasProcedures, false);
    assert.equal(none.summary, "");
  });

  test("a plain consultation gets no way into the procedure record", () => {
    // The sidebar card's action and the popup's "Procedure" row used to check
    // only the permission, so every OPD booking offered a procedure record.
    assert.match(
      CALENDAR,
      /canOpenProcedureRecord && bookingInvolvesProcedure\(appt\) \? \[\{\s*key: "procedure"/,
    );
    assert.match(
      CALENDAR,
      /\{canOpenProcedureRecord && hasProcedureHalf \? \(\s*<div className=\{FIELD_ROW\}>\s*<label className=\{FIELD_LABEL\}>Procedure<\/label>/,
    );
  });

  test("the card reads its tooltip and count from the helper", () => {
    assert.match(CALENDAR, /describeProcedureIcon\(\{/);
    assert.match(CALENDAR, /<CalendarTooltip label=\{procedureTooltip\}/);
    assert.match(CALENDAR, /aria-label=\{procedureTooltip\}/);
  });
});
