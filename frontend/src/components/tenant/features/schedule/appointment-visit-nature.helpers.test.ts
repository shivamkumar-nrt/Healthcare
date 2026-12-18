import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  bookingInvolvesProcedure,
  buildProcedureRecordHref,
  getVisitNatureShortLabel,
  resolveAppointmentVisitNature,
} from "./appointment-visit-nature.helpers.ts";

describe("appointment visit nature", () => {
  test("a later visit in a repeating course is a follow-up", () => {
    assert.equal(
      resolveAppointmentVisitNature({ type: "OPD", seriesIndex: 3 }),
      "Follow-up",
    );
  });

  test("the first visit of a course is still a new consultation", () => {
    assert.equal(
      resolveAppointmentVisitNature({ type: "OPD", seriesIndex: 1 }),
      "New Consultation",
    );
  });

  test("a booking created as another consultation's follow-up is a follow-up", () => {
    assert.equal(
      resolveAppointmentVisitNature({ type: "OPD", isFollowUpBooking: true }),
      "Follow-up",
    );
  });

  test("a procedure or surgery booking reads as a procedure", () => {
    assert.equal(
      resolveAppointmentVisitNature({ type: "Procedure" }),
      "Procedure",
    );
    assert.equal(
      resolveAppointmentVisitNature({ type: "Surgery" }),
      "Procedure",
    );
  });

  test("a plain OPD booking is a new consultation", () => {
    assert.equal(resolveAppointmentVisitNature({ type: "OPD" }), "New Consultation");
    assert.equal(
      resolveAppointmentVisitNature({ type: "Teleconsultation" }),
      "New Consultation",
    );
  });

  test("a real signal beats the text, so a follow-up procedure reads as a follow-up", () => {
    // seriesIndex is the strongest signal and must win over the category.
    assert.equal(
      resolveAppointmentVisitNature({ type: "Procedure", seriesIndex: 2 }),
      "Follow-up",
    );
  });

  test("text is a last resort, not the first guess", () => {
    assert.equal(
      resolveAppointmentVisitNature({ type: "OPD", reason: "Follow up on rash" }),
      "Follow-up",
    );
    // But it must never override a real procedure booking.
    assert.equal(
      resolveAppointmentVisitNature({
        type: "Procedure",
        reason: "follow up laser session",
      }),
      "Procedure",
    );
  });

  test("handles missing fields without throwing", () => {
    assert.equal(resolveAppointmentVisitNature({}), "New Consultation");
    assert.equal(
      resolveAppointmentVisitNature({ type: null, reason: null, notes: null }),
      "New Consultation",
    );
  });

  test("procedure record link carries the booking context", () => {
    const href = buildProcedureRecordHref({
      patientId: "p1",
      patientName: "Aditya Chopra",
      doctorId: "d1",
      date: "2026-08-07",
      type: "OPD",
    });

    assert.ok(href.startsWith("/procedures/record?"));
    const params = new URLSearchParams(href.split("?")[1]);
    assert.equal(params.get("patientId"), "p1");
    assert.equal(params.get("patientName"), "Aditya Chopra");
    assert.equal(params.get("doctorId"), "d1");
    assert.equal(params.get("date"), "2026-08-07");
    // An OPD visit must not seed a procedure name into a clinical record.
    assert.equal(params.get("procedureName"), null);
    // Arriving from a booking lands on the record, not on the step-01 history.
    assert.equal(params.get("step"), "record");
  });

  test("the booking's service is what names the procedure", () => {
    const params = new URLSearchParams(
      buildProcedureRecordHref({
        patientId: "p1",
        patientName: "A",
        doctorId: "d1",
        date: "2026-08-07",
        type: "Procedure",
        serviceName: "Chemical Peel — Glycolic 20%",
      }).split("?")[1],
    );
    assert.equal(params.get("procedureName"), "Chemical Peel — Glycolic 20%");
  });

  test("the bare booking category never becomes the procedure name", () => {
    // "Procedure" is a booking category, not something a clinician would ever
    // write as the procedure performed — better to leave the record's own
    // default than to put that word in a clinical record.
    for (const type of ["Procedure", "Surgery"]) {
      const params = new URLSearchParams(
        buildProcedureRecordHref({
          patientId: "p1",
          patientName: "A",
          doctorId: "d1",
          date: "2026-08-07",
          type,
        }).split("?")[1],
      );
      assert.equal(params.get("procedureName"), null);
    }
  });

  test("a blank service name is treated as no name at all", () => {
    const params = new URLSearchParams(
      buildProcedureRecordHref({
        patientId: "p1",
        patientName: "A",
        doctorId: "d1",
        date: "2026-08-07",
        serviceName: "   ",
      }).split("?")[1],
    );
    assert.equal(params.get("procedureName"), null);
  });

  test("short labels fit the card", () => {
    assert.equal(getVisitNatureShortLabel("Follow-up"), "F/U");
    assert.equal(getVisitNatureShortLabel("Procedure"), "Proc");
    assert.equal(getVisitNatureShortLabel("New Consultation"), "New");
  });
});

describe("whether a booking offers the procedure record", () => {
  test("a plain consultation does not", () => {
    assert.equal(bookingInvolvesProcedure({ type: "OPD", procedures: [] }), false);
    assert.equal(bookingInvolvesProcedure({ type: "OPD" }), false);
    assert.equal(
      bookingInvolvesProcedure({ type: "Teleconsultation", procedures: ["", "  "] }),
      false,
    );
  });

  test("a consultation with a procedure line added does", () => {
    assert.equal(
      bookingInvolvesProcedure({ type: "OPD", procedures: ["Chemical Peel"] }),
      true,
    );
  });

  test("a procedure or surgery booking does, even before its lines are added", () => {
    assert.equal(bookingInvolvesProcedure({ type: "Procedure", procedures: [] }), true);
    assert.equal(bookingInvolvesProcedure({ type: "Surgery" }), true);
  });
});
