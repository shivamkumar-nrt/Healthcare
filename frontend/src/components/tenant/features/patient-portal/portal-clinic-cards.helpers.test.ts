import assert from "node:assert/strict";
import test from "node:test";
import {
  buildPortalHealthSummary,
  clinicVitalLines,
  mergeDiagnoses,
  mergeMedications,
  pickPortalClinicRecord,
} from "./portal-clinic-cards.helpers.ts";
import {
  emptyPatientPortalData,
  type PatientPortalData,
} from "@/services/patient-portal.service";

test("the clinic's latest vitals read as lines, blanks dropped", () => {
  assert.deepEqual(
    clinicVitalLines({
      recordedAt: "2026-10-26",
      bp: "120/80",
      previousBp: "130/85",
      pulse: 72,
      temp: null,
      weight: "58",
      weightDelta: -1.5,
      height: null,
      respiratoryRate: null,
    }),
    [
      { label: "BP", value: "120/80 (was 130/85)" },
      { label: "Pulse", value: "72 bpm" },
      { label: "Weight", value: "58 kg (-1.5 kg)" },
    ],
  );
  assert.deepEqual(clinicVitalLines(null), []);
});

test("medicines from the clinic and the EMR merge by name, clinic first", () => {
  assert.deepEqual(
    mergeMedications(
      [
        {
          name: "Thyronorm 50 mcg",
          regimen: "Once daily",
          safetyFlags: [],
          monitoringLabs: null,
          daysSinceLastLab: null,
        },
      ],
      [
        { name: "thyronorm 50 mcg", dosage: "1 tab", frequency: "OD" },
        { name: "Vitamin D3", dosage: "", frequency: "Weekly" },
      ],
    ),
    [
      { name: "Thyronorm 50 mcg", regimen: "Once daily" },
      { name: "Vitamin D3", regimen: "Weekly" },
    ],
  );
});

test("diagnoses merge by name, the clinic's severity and grading kept", () => {
  const rows = mergeDiagnoses(
    [
      {
        name: "Melasma",
        code: null,
        severityTier: "MODERATE",
        gradeScale: "MASI",
        gradeTrend: [
          { date: "2026-09-01", grade: 18 },
          { date: "2026-10-01", grade: 12 },
        ],
        gradeDelta: -6,
      },
    ] as never,
    [
      { name: "melasma", status: "Active", severity: "", diagnosedDate: "" },
      { name: "PCOS", status: "Active", severity: "Mild", diagnosedDate: "" },
    ],
  );
  assert.deepEqual(
    rows.map((row) => [row.name, row.status, row.detail]),
    [
      ["Melasma", "Moderate", "MASI 18 → 12"],
      ["PCOS", "Active", "Mild"],
    ],
  );
});

/* ── One health summary for Home's rail and the Profile (A207, A209) ───── */

const medication = (name: string, status = "Active") => ({
  id: name,
  name,
  dosage: "1 tablet",
  frequency: "",
  prescribedBy: "Mohan Ji",
  startDate: "2026-11-14",
  condition: "",
  status,
  refillDate: null,
});

function umesh(): PatientPortalData {
  const data = structuredClone(emptyPatientPortalData);
  // Nothing on the registration record itself...
  data.patient.allergies = [];
  data.patient.currentMedications = [];
  data.patient.medicalHistory = ["Hypertension"];
  // ...everything came from the consultation.
  data.prescriptions = [
    { allergies: ["Dust", "Latex"] } as PatientPortalData["prescriptions"][number],
  ];
  data.emr.medications = [
    medication("Clopidogrel"),
    medication("Aspirin"),
    medication("Cetirizine", "Completed"),
  ];
  data.emr.conditions = [
    {
      id: "c-1",
      name: "Acute bronchitis, unspecified (J20.9)",
      status: "Active",
      diagnosedDate: "2026-11-14",
      doctor: "Mohan Ji",
      severity: "Moderate",
      notes: "",
    },
  ];
  return data;
}

test("the profile's health summary is the one Home shows: consultation allergies and medicines count (A207, A209)", () => {
  const summary = buildPortalHealthSummary(umesh(), null);

  assert.deepEqual(summary.allergies, ["Dust", "Latex"]);
  assert.deepEqual(
    summary.medications.map((row) => row.name),
    ["Clopidogrel", "Aspirin"],
  );
  assert.deepEqual(summary.conditions, [
    "Hypertension",
    "Acute bronchitis, unspecified (J20.9)",
  ]);
});

test("the clinic's own lists lead, and nothing is counted twice", () => {
  const data = umesh();
  data.patient.allergies = ["dust"];
  data.patient.medicalHistory = ["acute bronchitis, unspecified (j20.9)"];
  const summary = buildPortalHealthSummary(data, {
    diagnoses: [],
    medications: [
      {
        name: "Aspirin",
        regimen: "75 mg OD",
        safetyFlags: [],
        monitoringLabs: null,
        daysSinceLastLab: null,
      },
    ],
  });

  assert.deepEqual(summary.allergies, ["dust", "Latex"]);
  assert.deepEqual(
    summary.medications.map((row) => [row.name, row.regimen]),
    [
      ["Aspirin", "75 mg OD"],
      ["Clopidogrel", "1 tablet"],
    ],
  );
  assert.deepEqual(summary.conditions, ["acute bronchitis, unspecified (j20.9)"]);
});

test("the clinic record in view is the preferred clinic's, else the first", () => {
  const records = [{ tenantId: "t-1" }, { tenantId: "t-2" }];
  const clinics = [
    { id: "t-1", slug: "npm" },
    { id: "t-2", slug: "twacha" },
  ];
  assert.equal(pickPortalClinicRecord(records, clinics, "twacha")?.tenantId, "t-2");
  assert.equal(pickPortalClinicRecord(records, clinics, null)?.tenantId, "t-1");
  assert.equal(pickPortalClinicRecord([], clinics, "npm"), null);
});
