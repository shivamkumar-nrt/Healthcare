import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  createInitialState,
  receptionBookingReducer,
} from "./booking-reducer.ts";
import {
  CONSULT_TYPES,
  DEFAULT_CONSULT_TYPE,
} from "./reception-booking.helpers.ts";

describe("the patient search does not fight the person typing in it", () => {
  const WIZARD = fs.readFileSync(
    path.join(import.meta.dirname, "../ReceptionBookingWizard.tsx"),
    "utf8",
  );

  test("the empty-result row is not gated on the in-flight search", () => {
    /*
     * The reported flicker. `isSearching` turns true on EVERY keystroke, and
     * the "No patient found" row was rendered only when it was false — so the
     * row unmounted and remounted for each character, and the dialog collapsed
     * and grew back with it. Deciding from a settled search keeps the row still
     * while the next one runs.
     */
    const row = WIZARD.slice(
      WIZARD.indexOf("{!selectedPatient &&"),
      WIZARD.indexOf("{selectedPatient ? ("),
    );

    assert.doesNotMatch(
      row,
      /isSearching/,
      "the empty-result row must not depend on the in-flight flag",
    );
    assert.match(row, /settledQuery\.length >= 2/);
  });

  test("the row names the query that was searched, not the one being typed", () => {
    // Otherwise it reports a result for text nobody has looked up yet.
    const row = WIZARD.slice(
      WIZARD.indexOf("No patient found for"),
      WIZARD.indexOf("No patient found for") + 200,
    );
    assert.match(row, /\{settledQuery\}/);
    assert.doesNotMatch(row, /\{query\.trim\(\)\}/);
  });

  test("there is one way to add a patient, not two", () => {
    /*
     * "Add Patient" and "Add this patient" both called
     * `setIsAddPatientOpen(true)` and nothing else — two controls opening the
     * same dialog, one of them implying it would carry the typed name across,
     * which it never did.
     */
    const opens = WIZARD.match(/setIsAddPatientOpen\(true\)/g) ?? [];
    assert.equal(
      opens.length,
      1,
      `expected a single entry point into Add Patient, found ${opens.length}`,
    );

    // Checked against code only: the comment above the row names the label it
    // replaced, and a test that trips over its own explanation is noise.
    const code = WIZARD.split("\n")
      .filter((line) => {
        const trimmed = line.trim();
        return (
          !trimmed.startsWith("*") &&
          !trimmed.startsWith("//") &&
          !trimmed.startsWith("/*") &&
          !trimmed.startsWith("{/*")
        );
      })
      .join("\n");
    assert.doesNotMatch(code, /Add this patient/);
  });
});

describe("what a new booking starts as", () => {
  /*
   * Reported from the desk: the consult type picker opened on "Follow-up".
   *
   * Two faults, one cause. The field started empty and the picker displayed
   * `CONSULT_TYPES[0]` in its place, so the array's DISPLAY order was silently
   * also the default — and that array happens to list Follow-up first. Meanwhile
   * the payload sent `consultType || undefined`, so a booking nobody touched
   * showed "Follow-up" on screen and sent no consult type at all. The screen and
   * the request disagreed, and both were wrong.
   */
  test("a consultation is a new consultation until told otherwise", () => {
    const state = createInitialState("b1", "2026-09-16");
    assert.equal(state.consult.consultType, "New consultation");
  });

  test("the default is stated, not inherited from the list's order", () => {
    // The whole point: reordering the picker must not change what a booking
    // defaults to. If these two are ever the same by coincidence, this still
    // passes for the right reason - the default is named.
    assert.equal(DEFAULT_CONSULT_TYPE, "New consultation");
    assert.ok(
      CONSULT_TYPES.includes(DEFAULT_CONSULT_TYPE),
      "the default has to be one of the offered types",
    );
  });

  test("the field is never empty, so the screen and the payload agree", () => {
    /*
     * The wizard sends `consultType || undefined`. An empty field therefore
     * sends nothing while the picker shows something, which is how a booking
     * came to be created without the type the desk could see on it.
     */
    const state = createInitialState("b1", "2026-09-16");
    assert.notEqual(state.consult.consultType, "");
  });
});

describe("reception booking reducer", () => {
  test("toggling procedure off clears its time and keeps consult", () => {
    let current = createInitialState("b1", "2026-07-14");
    current = {
      ...current,
      includeProcedure: true,
      procedure: { ...current.procedure, selectedTime: "12:30" },
    };
    current = receptionBookingReducer(current, { type: "TOGGLE_PROCEDURE" });
    assert.equal(current.includeProcedure, false);
    assert.equal(current.procedure.selectedTime, "");
  });

  test("cannot turn off the last remaining appointment type", () => {
    let current = createInitialState("b1", "2026-07-14"); // consult on, procedure off
    current = receptionBookingReducer(current, { type: "TOGGLE_CONSULT" });
    assert.equal(current.includeConsult, true);
  });

  test("patching the date clears the panel's selected time", () => {
    let current = createInitialState("b1", "2026-07-14");
    current = receptionBookingReducer(current, {
      type: "PATCH_CONSULT",
      patch: { selectedTime: "11:00" },
    });
    assert.equal(current.consult.selectedTime, "11:00");
    current = receptionBookingReducer(current, {
      type: "PATCH_CONSULT",
      patch: { date: "2026-07-15" },
    });
    assert.equal(current.consult.selectedTime, "");
    assert.equal(current.consult.date, "2026-07-15");
  });

  test("patching the time directly does not clear it", () => {
    let current = createInitialState("b1", "2026-07-14");
    current = receptionBookingReducer(current, {
      type: "PATCH_PROCEDURE",
      patch: { roomId: "r1", selectedTime: "12:30" },
    });
    assert.equal(current.procedure.selectedTime, "12:30");
  });

  test("a calendar slot prefill keeps its time when doctor and date arrive together", () => {
    // The OPD calendar seeds the wizard from a clicked empty slot in one patch;
    // if the time were split out it would be wiped by the doctor/date change.
    let current = createInitialState("b1", "2026-07-14");
    current = receptionBookingReducer(current, {
      type: "PATCH_CONSULT",
      patch: {
        branchId: "b2",
        doctorId: "doc-1",
        date: "2026-08-08",
        selectedTime: "12:15",
      },
    });
    assert.equal(current.consult.branchId, "b2");
    assert.equal(current.consult.doctorId, "doc-1");
    assert.equal(current.consult.date, "2026-08-08");
    assert.equal(current.consult.selectedTime, "12:15");
  });

  test("changing patient drops the package, its pre-paid lines and the slot", () => {
    let current = createInitialState("b1", "2026-07-14");
    current = receptionBookingReducer(current, {
      type: "PATCH_PROCEDURE",
      patch: {
        packageId: "pkg-1",
        selectedTime: "12:30",
        services: [
          {
            key: "pkg-1-proc-1-0",
            kind: "procedure",
            id: "proc-1",
            name: "Laser",
            price: 0,
            color: "#B58A3C",
            prepaid: true,
          },
          {
            key: "extra",
            kind: "service",
            id: "svc-1",
            name: "Numbing cream",
            price: 400,
            color: "#4E5D82",
          },
        ],
      },
    });

    current = receptionBookingReducer(current, { type: "CLEAR_PACKAGE" });

    assert.equal(current.procedure.packageId, "");
    // Only what the package put there goes; a charged extra reception added is
    // its own decision and stays.
    assert.deepEqual(
      current.procedure.services.map((service) => service.key),
      ["extra"],
    );
    // The sitting it was pinned to is no longer this patient's, so the time goes.
    assert.equal(current.procedure.selectedTime, "");
  });

  test("clearing a package that was never chosen keeps the slot", () => {
    let current = createInitialState("b1", "2026-07-14");
    current = receptionBookingReducer(current, {
      type: "PATCH_PROCEDURE",
      patch: { roomId: "r1", selectedTime: "12:30" },
    });

    current = receptionBookingReducer(current, { type: "CLEAR_PACKAGE" });

    assert.equal(current.procedure.selectedTime, "12:30");
  });

  test("GOTO_STEP advances furthestStep and never lowers it", () => {
    let current = createInitialState("b1", "2026-07-14");
    current = receptionBookingReducer(current, { type: "GOTO_STEP", step: 3 });
    assert.equal(current.step, 3);
    assert.equal(current.furthestStep, 3);
    current = receptionBookingReducer(current, { type: "GOTO_STEP", step: 2 });
    assert.equal(current.furthestStep, 3);
  });
});
