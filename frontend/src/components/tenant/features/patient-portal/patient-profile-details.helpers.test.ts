import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  countPortalVisits,
  formatPortalAge,
  portalDetailSections,
  portalDocuments,
  portalPrimaryDoctor,
} from "./patient-profile-details.helpers.ts";
import {
  EMPTY_PORTAL_PATIENT_DETAILS,
  type PatientPortalData,
  type PatientPortalRecord,
} from "@/services/patient-portal.service";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

function patient(
  overrides: Partial<PatientPortalData["patient"]> = {},
): PatientPortalData["patient"] {
  return {
    id: "p-1",
    patientNumber: "001030",
    name: "Ananya Sharma",
    email: "",
    phone: "",
    gender: "Female",
    dateOfBirth: "1992-03-14",
    age: 34,
    bloodGroup: "A+",
    address: "",
    city: "",
    state: "",
    pincode: "",
    emergencyContact: "",
    emergencyPhone: "",
    relationship: "",
    insuranceProvider: "",
    policyNumber: "",
    insuranceExpiry: "",
    allergies: [],
    medicalHistory: [],
    currentMedications: [],
    avatar: "AS",
    avatarUrl: "",
    ...EMPTY_PORTAL_PATIENT_DETAILS,
    ...overrides,
  };
}

const visit = (date: string, clinicStatus: string, doctorName = "Dr. Rao") => ({
  date,
  clinicStatus,
  status: clinicStatus,
  doctorName,
});

test("visits are counted the way the clinic counts them", () => {
  assert.equal(
    countPortalVisits([
      visit("2026-10-01", "completed"),
      visit("2026-10-05", "in_consultation"),
      visit("2026-10-07", "cancelled"),
      visit("2026-11-01", "scheduled"),
    ]),
    2,
  );
});

test("the primary doctor is the recorded one, else the latest seen", () => {
  assert.equal(
    portalPrimaryDoctor({ primaryDoctor: "Dr. Mehta" }, [
      visit("2026-10-01", "completed"),
    ]),
    "Dr. Mehta",
  );
  assert.equal(
    portalPrimaryDoctor({ primaryDoctor: "" }, [
      visit("2026-09-01", "completed", "Dr. Old"),
      visit("2026-10-01", "completed", "Dr. New"),
      visit("2026-11-01", "scheduled", "Dr. Future"),
    ]),
    "Dr. New",
  );
});

test("the portal shows what the clinic recorded: clinic, intake, consents", () => {
  const sections = portalDetailSections(
    patient({
      branch: "Twacha Clinic",
      registeredDate: "2026-10-26T06:00:00.000Z",
      intakeCompletedByName: "Priya Singh",
      intakeCapturedAt: "2026-10-26T06:12:00.000Z",
      referralSource: "Instagram",
      concernAreas: ["Pigmentation / melasma"],
      concernDetail: "Dark patches",
      pastTreatments: "Chemical peel",
      photoConsentRecord: true,
      intakeDeclarationAccepted: true,
    }),
    { clinics: [{ name: "Twacha Skin Clinic" }], appointments: [] },
  );
  const byTitle = new Map(
    sections.map((section) => [
      section.title,
      new Map(section.fields.map((field) => [field.label, field])),
    ]),
  );
  assert.deepEqual([...byTitle.keys()], ["Your Clinic", "Intake", "Consents"]);
  const clinic = byTitle.get("Your Clinic");
  assert.equal(clinic?.get("Clinic")?.value, "Twacha Skin Clinic");
  assert.equal(clinic?.get("Branch")?.value, "Twacha Clinic");
  assert.equal(clinic?.get("Intake completed by")?.value, "Priya Singh");
  assert.match(clinic?.get("Signature")?.value ?? "", /^Signed electronically/);
  assert.deepEqual(byTitle.get("Intake")?.get("Main area of concern")?.items, [
    "Pigmentation / melasma",
  ]);
  assert.equal(byTitle.get("Intake")?.get("Past treatments")?.value, "Chemical peel");
  assert.equal(
    byTitle.get("Consents")?.get("Photos for medical record")?.value,
    "Given",
  );
  assert.equal(
    byTitle.get("Consents")?.get("Declaration & data privacy")?.value,
    "Given",
  );
});

test("only files are listed as documents", () => {
  const record = (overrides: Partial<PatientPortalRecord>): PatientPortalRecord => ({
    id: "r",
    title: "",
    type: "Document",
    date: "2026-10-26",
    clinicName: "",
    doctorName: "",
    result: "",
    status: "",
    fileType: "PDF",
    fileUrl: "/files/a.pdf",
    ...overrides,
  });
  const documents = portalDocuments([
    record({ id: "1", title: "Patient intake form" }),
    record({ id: "2", type: "Consultation", fileUrl: null }),
    record({ id: "3", type: "Education Canvas", title: "Skin layers" }),
  ]);
  assert.deepEqual(
    documents.map((document) => document.id),
    ["1", "3"],
  );
});

test("the portal profile renders the clinic's sections and documents", () => {
  const page = read("./PatientProfilePage.tsx");
  assert.match(page, /portalDetailSections\(patient,/);
  assert.match(page, /portalDocuments\(portalData\.records\)/);
  assert.match(page, /label: "Alternate No\.", value: patient\.alternatePhone/);
  assert.match(page, /label: "Occupation", value: patient\.occupation/);
  assert.match(page, /label: "Guardian"/);
  // Clinic-recorded fields are shown, never turned into inputs.
  assert.match(page, /editing && !field\.readOnly \?/);
});

test("age is worked out from the date of birth, a newborn included (A206)", () => {
  const today = new Date(2026, 10, 25);
  assert.equal(formatPortalAge("1992-03-14", today), "34 years");
  assert.equal(formatPortalAge("1992-11-26", today), "33 years");
  assert.equal(formatPortalAge("2025-11-25", today), "1 year");
  // Born this year: 0 used to read "Not added".
  assert.equal(formatPortalAge("2026-08-05", today), "0 years");
  assert.equal(formatPortalAge("", today), "");
  assert.equal(formatPortalAge("not a date", today), "");
  assert.equal(formatPortalAge("2027-01-01", today), "");
});
