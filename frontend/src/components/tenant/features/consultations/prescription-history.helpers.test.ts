import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  describeMedicationSchedule,
  extractPrescriptionNotes,
  pickNewMedications,
  groupPrescriptionsByDay,
  resolvePrescriptionDay,
} from "./prescription-history.helpers.ts";

const prescription = (overrides: Record<string, unknown>) =>
  ({
    id: "rx-1",
    appointmentId: "appt-1",
    prescribedAt: null,
    visitDate: null,
    isSigned: false,
    diagnosis: [],
    advice: null,
    additionalNotes: null,
    doctorName: "Dr. Tapesh",
    exercises: [],
    medications: [],
    ...overrides,
  }) as never;

describe("prescription history", () => {
  test("a prescription is dated by its visit, else by the day it was signed", () => {
    assert.equal(
      resolvePrescriptionDay(
        prescription({
          visitDate: "2026-10-08",
          prescribedAt: "2026-10-09T05:00:00.000Z",
        }),
      ),
      "2026-10-08",
    );
    // A timestamp is cut to its day — the formatter reads YYYY-MM-DD and
    // printed the raw ISO string when handed the timestamp.
    assert.equal(
      resolvePrescriptionDay(
        prescription({ prescribedAt: "2026-10-09T05:00:00.000Z" }),
      ),
      "2026-10-09",
    );
    assert.equal(resolvePrescriptionDay(prescription({})), null);
  });

  test("groups by day, newest first, with undated last", () => {
    const days = groupPrescriptionsByDay([
      prescription({ id: "a", visitDate: "2026-09-01", isSigned: true }),
      prescription({ id: "b" }),
      prescription({
        id: "c",
        visitDate: "2026-10-08",
        isSigned: true,
        medications: [{}, {}],
      }),
      prescription({
        id: "d",
        visitDate: "2026-10-08",
        doctorName: "Dr. Richa",
        medications: [{}],
      }),
    ]);

    assert.deepEqual(
      days.map((day) => day.key),
      ["2026-10-08", "2026-09-01", "undated"],
    );
    const [latest] = days;
    assert.equal(latest.prescriptions.length, 2);
    assert.equal(latest.medicationCount, 3);
    assert.deepEqual(latest.doctorNames, ["Dr. Tapesh", "Dr. Richa"]);
    // One draft in the day marks the whole day.
    assert.equal(latest.hasDraft, true);
    assert.equal(days[1].hasDraft, false);
  });

  test("a row repeated across pages is counted once", () => {
    const row = prescription({ id: "a", visitDate: "2026-10-08" });
    const [day] = groupPrescriptionsByDay([row, row]);
    assert.equal(day.prescriptions.length, 1);
  });

  test("a medicine's schedule reads dose, frequency, duration, route", () => {
    assert.deepEqual(
      describeMedicationSchedule({
        dosage: "500 mg",
        frequency: "BD",
        duration: " 5 days ",
        route: "",
      }),
      ["500 mg", "BD", "5 days"],
    );
  });

  test("keeps only the prescription's own notes and follow-up", () => {
    const stored = [
      "Consult type: New consultation • Review in two weeks",
      "",
      "[START_CONSULTATION_SYMPTOMS]",
      "Acne marks (Location: Abdomen; Duration: 1 to 2 weeks)",
      "",
      "[START_CONSULTATION_ALLERGIES]",
      "Dust",
      "",
      "[START_CONSULTATION_FOLLOW_UP_NOTES]",
      "Come fasting",
      "",
      "[START_CONSULTATION_EXAMINATION]",
      "BP 120/80",
    ].join("\n");
    assert.deepEqual(extractPrescriptionNotes(stored), {
      notes: "Review in two weeks",
      followUp: "Come fasting",
    });
    // The booking line alone is not a note.
    assert.deepEqual(
      extractPrescriptionNotes("Consult type: New consultation"),
      { notes: "", followUp: "" },
    );
    assert.deepEqual(extractPrescriptionNotes(null), {
      notes: "",
      followUp: "",
    });
  });

  test("copying from history skips medicines already prescribed", () => {
    const { added, skipped } = pickNewMedications(
      ["AZR TAB", null],
      [
        { medication: "azr  tab" },
        { medication: "AZIFAST 500MG" },
        { medication: "Azifast 500mg" },
        { medication: "" },
      ],
    );
    assert.deepEqual(added, [{ medication: "AZIFAST 500MG" }]);
    assert.equal(skipped, 3);
  });
});
