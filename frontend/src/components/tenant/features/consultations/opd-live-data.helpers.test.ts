import assert from "node:assert/strict";
import test from "node:test";
import {
  derivePreviousVitalsFromHistory,
  mapLabOrdersToSummaryRows,
  mapPrescriptionDetailToSummaryRows,
} from "./opd-live-data.helpers.ts";

test("derivePreviousVitalsFromHistory returns latest previous visit vitals", () => {
  const result = derivePreviousVitalsFromHistory(
    {
      patient: {} as never,
      timeline: [
        {
          kind: "visit",
          appointmentId: "current",
          appointmentDate: "2026-05-12",
          vitals: {
            bp: "130/84",
            pulse: 80,
            temp: 98.4,
            spo2: 98,
            weight: 70,
            height: 170,
            respiratoryRate: 16,
            painScore: 1,
            recordedBy: "Nurse A",
          },
        } as never,
        {
          kind: "visit",
          appointmentId: "previous",
          appointmentDate: "2026-05-01",
          vitals: {
            bp: "124/80",
            pulse: 76,
            temp: 98.2,
            spo2: 99,
            weight: 69,
            height: 170,
            respiratoryRate: 15,
            painScore: 0,
            recordedBy: "Nurse B",
          },
        } as never,
      ],
    },
    "current",
  );

  assert.equal(result?.bp, "124/80");
  assert.equal(result?.recordedBy, "Nurse B");
});

test("summary mappers return rows from live prescription and lab payloads", () => {
  const prescriptions = mapPrescriptionDetailToSummaryRows({
    items: [
      {
        id: "rx-1",
        medication: "Paracetamol",
        dosage: "650 mg",
        frequency: "TDS",
        duration: "5 days",
        instructions: "After food",
        type: "Tablet",
      },
    ],
  } as never);
  const labs = mapLabOrdersToSummaryRows([
    {
      id: "lab-1",
      priority: "Routine",
      sampleId: "Blood",
      collectedBy: "Main Lab",
      tests: [
        {
          testId: "cbc",
          testName: "CBC",
          shortName: "CBC",
          status: "Completed",
          results: [{ paramName: "Hb", value: "13.5" }],
        },
      ],
    } as never,
  ]);

  assert.equal(prescriptions[0]?.medication, "Paracetamol");
  assert.equal(labs[0]?.testName, "CBC");
  assert.equal(labs[0]?.result, "Hb: 13.5");
});
