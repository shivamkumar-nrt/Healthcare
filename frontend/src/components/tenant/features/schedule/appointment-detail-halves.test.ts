import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  isProcedureCategory,
  resolveAppointmentHalves,
  sumLinkedSittings,
} from "./appointment-detail-halves.helpers.ts";

/**
 * The appointment popup shows a consultation half, a procedure half, or both.
 *
 * This is checked here rather than by opening the dialog because every booking
 * in the tenant is OPD: the procedure branch cannot be reached on screen, so
 * without this it would ship on the strength of having been typed correctly.
 */

const line = (source: string | null) => ({ source });

describe("which halves a booking has", () => {
  test("an OPD booking is a consultation and nothing else", () => {
    const halves = resolveAppointmentHalves({ type: "OPD", serviceLines: [] });
    assert.equal(halves.hasConsultHalf, true);
    assert.equal(halves.hasProcedureHalf, false);
  });

  test("a teleconsultation is a consultation too", () => {
    // It is a consult held over video, not a different kind of booking — so it
    // keeps the practitioner and the services and gains no room.
    const halves = resolveAppointmentHalves({
      type: "Teleconsultation",
      serviceLines: [],
    });
    assert.equal(halves.hasConsultHalf, true);
    assert.equal(halves.hasProcedureHalf, false);
  });

  for (const type of ["Procedure", "Surgery"]) {
    test(`a ${type} booking is a procedure and drops the consultation half`, () => {
      const halves = resolveAppointmentHalves({ type, serviceLines: [] });
      assert.equal(halves.hasProcedureHalf, true);
      assert.equal(
        halves.hasConsultHalf,
        false,
        "a sitting must not carry an empty consultation service list",
      );
    });
  }

  test("a consultation carrying a procedure line shows both", () => {
    /*
     * The case that makes this worth a helper. A visit can put a procedure on a
     * consultation booking; it arrives as a service line whose source is
     * `procedure` rather than as a change of category, so reading the category
     * alone would hide the procedure half on exactly the bookings that have
     * one.
     */
    const halves = resolveAppointmentHalves({
      type: "OPD",
      serviceLines: [line("catalog"), line("procedure")],
    });
    assert.equal(halves.hasConsultHalf, true);
    assert.equal(halves.hasProcedureHalf, true);
  });

  test("an unknown category keeps the consultation half rather than nothing", () => {
    // Losing the practitioner and the fee off a booking because its type did
    // not parse is worse than showing a half that turns out to be thin.
    for (const type of [null, undefined, "", "Something New"]) {
      const halves = resolveAppointmentHalves({ type, serviceLines: [] });
      assert.equal(halves.hasConsultHalf, true, String(type));
    }
  });

  test("the category test ignores surrounding whitespace", () => {
    assert.equal(isProcedureCategory("  Procedure  "), true);
    assert.equal(isProcedureCategory("OPD"), false);
  });
});

describe("how the halves are laid out", () => {
  test("one half takes the whole width", () => {
    // Otherwise it lands in one column of the dialog's grid and leaves the
    // other empty, which reads as a missing panel.
    assert.equal(
      resolveAppointmentHalves({ type: "OPD", serviceLines: [] }).halfSpan,
      "lg:col-span-2",
    );
    assert.equal(
      resolveAppointmentHalves({ type: "Procedure", serviceLines: [] })
        .halfSpan,
      "lg:col-span-2",
    );
  });

  test("two halves take a column each, so they sit side by side", () => {
    assert.equal(
      resolveAppointmentHalves({
        type: "OPD",
        serviceLines: [line("procedure")],
      }).halfSpan,
      "",
    );
  });
});

describe("what the popup does with them", () => {
  const SOURCE = fs.readFileSync(
    path.join(import.meta.dirname, "ScheduleCalendarPage.tsx"),
    "utf8",
  );

  test("the popup asks the helper rather than testing the category itself", () => {
    assert.match(SOURCE, /resolveAppointmentHalves\(\{/);
    // No second opinion left in the component.
    assert.doesNotMatch(SOURCE, /appt\.type === "Surgery"/);
  });

  test("Category is now called Appointment Type", () => {
    // The desk asks "what type of appointment is this"; "category" said nothing
    // about the answer being OPD or a procedure.
    assert.match(SOURCE, /<label className=\{FIELD_LABEL\}>Appointment Type<\/label>/);
    assert.doesNotMatch(SOURCE, /<label className=\{FIELD_LABEL\}>Category<\/label>/);
  });

  test("each half shows only the rows that belong to it", () => {
    assert.match(SOURCE, /\{hasConsultHalf \? \(/);
    assert.match(SOURCE, /\{hasProcedureHalf \? \(/);
    // The room belongs to the procedure half; it used to sit on every booking.
    const procedureHalf = SOURCE.slice(
      SOURCE.indexOf("{hasProcedureHalf ? ("),
      SOURCE.indexOf("{/* Straight into this patient's procedure record."),
    );
    assert.match(procedureHalf, /Procedure Services/);
    assert.match(procedureHalf, />Room</);
  });

  test("the practitioner is shown once, whichever halves are present", () => {
    /*
     * A booking carries one `doctorId`. When both halves are on screen the
     * consultation half owns it, because showing the same person twice under
     * "Practitioner" and "Procedure Practitioner" reads as two people.
     */
    assert.match(SOURCE, /\{hasConsultHalf \? null : \(/);
    assert.equal(
      (SOURCE.match(/>Procedure Practitioner</g) ?? []).length,
      1,
      "the procedure practitioner label belongs to one place only",
    );
  });

  test("the status is shown once, where it can be changed", () => {
    /*
     * The header band used to repeat it as a pill. That pill said the same
     * thing as the editable Status row two lines below and said it in something
     * that looks pressable and is not — so the one place the status *can* be
     * set was the one that read as decoration.
     */
    const band = SOURCE.slice(
      SOURCE.indexOf("bg-[linear-gradient(135deg,var(--procedure),var(--consult))]"),
    ).slice(0, 2200);
    assert.doesNotMatch(band, /\{appt\.status\}/);
    // And the editable one is still there.
    assert.match(SOURCE, /\? "Consultation Status" : "Status"\}/);
    // A visit with a procedure sitting shows that sitting's own status too.
    assert.match(SOURCE, /<label className=\{FIELD_LABEL\}>Procedure Status<\/label>/);
  });

  test("a half that owns the width lays its own rows across it", () => {
    /*
     * Wide is not the same as usable. A single-half booking — which is most of
     * them — otherwise put one narrow label column beside a control stretched
     * across a thousand pixels, with the other half of the dialog empty below.
     */
    assert.match(
      SOURCE,
      /const halfLayout = halfSpan\s*\n?\s*\? "grid gap-x-8 gap-y-3 lg:grid-cols-2"\s*\n?\s*: "flex flex-col gap-3";/,
    );
  });

  test("the procedure record opens over the calendar, not away from it", () => {
    /*
     * It used to navigate, which threw away the day on screen, the filters and
     * the popup the desk was working in — for something that is a form, not a
     * destination. It is the same `ProcedureRecordPage` the procedures screen
     * opens in its modal layout, so the record cannot drift between the two
     * ways in.
     */
    assert.match(SOURCE, /<ProcedureRecordPage\s+layoutMode="modal"/);
    assert.match(SOURCE, /setRecordEntry\(\{/);
    // The popup stays open underneath, so closing the record goes back to it
    // rather than to the calendar.
    assert.match(SOURCE, /const openProcedureRecord = \(\) => \{\s*setRecordEntry\(\{/);
    // And the grid behind is refreshed on the way out: a record can change a
    // sitting's state.
    assert.match(
      SOURCE,
      /setRecordEntry\(null\);[\s\S]{0,200}void loadAppointments\(\);/,
    );
  });
});

describe("a procedure booked as its own sitting in the same visit", () => {
  /*
   * The reception wizard books a consultation and a procedure as two bookings
   * in one visit, so the appointment carries no procedure line. It is still a
   * consultation + procedure visit, and the popup must lay it out exactly like
   * one whose procedure is a line — or two such visits read differently.
   */
  test("opens the procedure half beside the consultation", () => {
    assert.deepEqual(
      resolveAppointmentHalves({
        type: "OPD",
        serviceLines: [{ source: "consultation" }],
        linkedSittingCount: 1,
      }),
      { hasConsultHalf: true, hasProcedureHalf: true, halfSpan: "" },
    );
  });

  test("lays out the same as a procedure line on the appointment", () => {
    const viaLine = resolveAppointmentHalves({
      type: "OPD",
      serviceLines: [{ source: "consultation" }, { source: "procedure" }],
    });
    const viaSitting = resolveAppointmentHalves({
      type: "OPD",
      serviceLines: [{ source: "consultation" }],
      linkedSittingCount: 1,
    });
    assert.deepEqual(viaSitting, viaLine);
  });

  test("leaves a plain consultation alone", () => {
    assert.equal(
      resolveAppointmentHalves({
        type: "OPD",
        serviceLines: [{ source: "consultation" }],
        linkedSittingCount: 0,
      }).hasProcedureHalf,
      false,
    );
  });
});

describe("sittings booked with a visit", () => {
  test("a second procedure on the sitting counts toward the total", () => {
    // Two procedures picked at booking: the first is the sitting, the second
    // rides on it as an extra. Totalling only the sitting quoted one of them.
    assert.equal(
      sumLinkedSittings([
        {
          price: 18000,
          additionalServices: [{ amount: 2500 }],
        },
      ]),
      20500,
    );
  });

  test("a sitting without extras is just its price", () => {
    assert.equal(sumLinkedSittings([{ price: 1500 }, { price: 500 }]), 2000);
  });
});

const CALENDAR = fs.readFileSync(
  path.join(
    process.cwd(),
    "src/components/tenant/features/schedule/ScheduleCalendarPage.tsx",
  ),
  "utf8",
);

describe("appointment popup save button", () => {
  test("adding or removing a service counts as an edit", () => {
    // Lines are written when picked, but Save stayed disabled after a
    // services-only change, so the desk could not finish the edit.
    assert.match(
      CALENDAR,
      /addAppointmentService\([\s\S]*?setServicesChangedApptId\(selectedAppt\.id\)/,
    );
    assert.match(
      CALENDAR,
      /removeAppointmentService\([\s\S]*?setServicesChangedApptId\(selectedAppt\.id\)/,
    );
    assert.match(
      CALENDAR,
      /\(!isApptDirty &&\s*!isSittingDirty &&\s*!isServicesDirty\) \|\|\s*isSavingAppt/,
    );
  });
});
