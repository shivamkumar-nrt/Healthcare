import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { buildClinicalSnapshot } from "./clinical-snapshot.helpers.ts";

const empty = {
  prescriptions: [],
  notes: [],
  labOrders: [],
  procedures: [],
  procedureNotes: [],
  importantNotes: null,
  today: "2026-10-27",
};

const med = (medication: string, extra: Record<string, unknown> = {}) => ({
  medication,
  type: "Tablet",
  dosage: null,
  frequency: null,
  duration: null,
  route: null,
  instructions: null,
  ...extra,
});

// The AI Summary tab's sections, as the user set them (27-10-2026):
// allergies, important notes (Observations), symptoms, diagnoses, the latest
// prescription, recent visits up to today, lab reports, procedures advised.
describe("clinical snapshot", () => {
  test("nothing on record is empty", () => {
    assert.equal(buildClinicalSnapshot(empty as never).isEmpty, true);
  });

  test("allergies, observations, symptoms, diagnoses and lab reports", () => {
    const snapshot = buildClinicalSnapshot({
      ...empty,
      importantNotes: " Diabetic Patient ",
      notes: [
        {
          appointmentId: "a1",
          appointmentDate: "2026-10-09",
          doctorName: "Dr. T",
          chiefComplaint: "Abdominal pain",
          allergies: ["Dust", "NSAIDs"],
          symptoms: ["Rash (Location: Arms)", " "],
          diagnosis: ["Acanthosis nigricans (L83)"],
        },
        {
          appointmentId: "a2",
          appointmentDate: "2026-10-08",
          doctorName: "Dr. T",
          chiefComplaint: null,
          allergies: ["dust"],
          symptoms: ["rash (location: arms)"],
          diagnosis: ["Acanthosis nigricans (L83)"],
        },
      ],
      labOrders: [
        {
          orderDate: "2026-10-07T00:00:00Z",
          status: "Report Sent",
          tests: [
            {
              testName: "Lipid profile",
              results: [
                { paramName: "LDL", value: "190", unit: "mg/dL", flag: "High" },
                { paramName: "HDL", value: "50", unit: "mg/dL", flag: "Normal" },
              ],
            },
          ],
        },
      ],
    } as never);

    assert.deepEqual(snapshot.allergies, ["Dust", "NSAIDs"]);
    assert.equal(snapshot.importantNotes, "Diabetic Patient");
    assert.deepEqual(snapshot.symptoms, ["Rash (Location: Arms)"]);
    assert.deepEqual(snapshot.conditions, [
      { name: "Acanthosis nigricans (L83)", visits: 2, lastSeen: "2026-10-09" },
    ]);
    assert.deepEqual(snapshot.labReports, [
      { date: "2026-10-07", tests: ["Lipid profile"], status: "Report Sent", abnormal: 1 },
    ]);
    assert.equal(snapshot.recentVisits[0].complaint, "Abdominal pain");
  });

  test("recent visits stop at today", () => {
    const snapshot = buildClinicalSnapshot({
      ...empty,
      notes: [
        { appointmentId: "future", appointmentDate: "2026-11-03", doctorName: "Dr. V" },
        { appointmentId: "today", appointmentDate: "2026-10-27", doctorName: "Dr. V" },
        { appointmentId: "past", appointmentDate: "2026-10-20", doctorName: "Dr. V" },
      ],
    } as never);
    assert.deepEqual(
      snapshot.recentVisits.map((visit) => visit.date),
      ["2026-10-27", "2026-10-20"],
    );
  });

  test("procedures are those a doctor advised in a consultation", () => {
    const snapshot = buildClinicalSnapshot({
      ...empty,
      procedures: [{ displayName: "Booked sitting", bookingType: "catalog", scheduledCases: [] }],
      procedureNotes: [
        {
          appointmentId: "a1",
          consultationDate: "2026-10-24",
          doctorName: "Dr. Mohan",
          plannedProcedures: ["Chemical peel"],
          procedureInstructions: null,
        },
      ],
    } as never);
    assert.deepEqual(snapshot.procedures, [
      { name: "Chemical peel", status: "Advised by Dr. Mohan", date: "2026-10-24" },
    ]);
  });

  test("the latest prescription is the latest day that prescribed something", () => {
    const snapshot = buildClinicalSnapshot({
      ...empty,
      prescriptions: [
        {
          id: "r1",
          appointmentId: "a1",
          visitDate: "2026-10-09",
          isSigned: false,
          doctorName: "Dr. T",
          medications: [],
        },
        {
          id: "r2",
          appointmentId: "a2",
          visitDate: "2026-10-08",
          isSigned: true,
          doctorName: "Dr. T",
          medications: [
            med("AZR TAB", { dosage: "500 mg", frequency: "OD" }),
            med("azr tab"),
          ],
        },
      ],
    } as never);

    assert.equal(snapshot.latestPrescription?.date, "2026-10-08");
    assert.equal(snapshot.latestPrescription?.isSigned, true);
    assert.deepEqual(snapshot.latestPrescription?.medications, [
      { name: "AZR TAB", schedule: ["500 mg", "OD"] },
    ]);
  });
});
