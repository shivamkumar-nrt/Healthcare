import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  consentRows,
  describeFamilyRelation,
  describeIntakeSignature,
  documentKindLabel,
  formatDocumentSize,
  otherFamilyOnNumber,
  registrationSections,
} from "./patient-record-details.helpers.ts";
import type { PatientDetail } from "../../../../services/patients.service.ts";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

function patient(overrides: Partial<PatientDetail> = {}): PatientDetail {
  return {
    id: "p-1",
    patientNumber: "000123",
    name: "Asha Rao",
    email: "",
    phone: "9876543210",
    gender: "Female",
    dateOfBirth: "1990-04-02",
    age: 36,
    bloodGroup: "",
    lastVisit: null,
    nextAppointment: null,
    totalVisits: 0,
    status: "Active",
    registeredDate: "2026-10-01T10:00:00.000Z",
    primaryDoctor: "",
    branch: "",
    address: "",
    city: "",
    state: "",
    pincode: "",
    emergencyContact: "",
    emergencyPhone: "",
    relationship: "",
    familyRelation: "",
    insuranceProvider: "",
    policyNumber: "",
    insuranceExpiry: "",
    allergies: [],
    medicalHistory: [],
    currentMedications: [],
    notes: "",
    alternatePhone: "",
    occupation: "",
    referralSource: "",
    concernAreas: [],
    concernDetail: "",
    concernDuration: "",
    concernAreaAffected: "",
    pastTreatments: "",
    pregnancyStatus: "",
    photoConsentRecord: false,
    photoConsentEducation: false,
    photoConsentMarketing: false,
    aiAssistConsent: false,
    aiRecordingConsent: false,
    aiDeclined: false,
    intakeDeclarationAccepted: false,
    guardianName: "",
    guardianRelationship: "",
    intakeCapturedAt: "",
    intakeCompletedByName: "",
    visitHistory: [],
    prescriptions: [],
    labReports: [],
    invoices: [],
    vitalsHistory: [],
    ...overrides,
  };
}

test("registration sections list only the answers given", () => {
  const sections = registrationSections(patient());
  assert.deepEqual(
    sections.map((section) => section.title),
    ["Personal", "Contact"],
  );
  const personal = sections[0].rows.map((row) => row.label);
  assert.deepEqual(personal, ["Date of birth", "Gender"]);
  // No section carries a placeholder for an unanswered question.
  for (const section of sections) {
    for (const row of section.rows) {
      assert.notEqual(row.value.trim(), "");
      assert.notEqual(row.value, "N/A");
    }
  }
});

test("every intake answer from registration reaches the sections", () => {
  const sections = registrationSections(
    patient({
      email: "asha@example.com",
      alternatePhone: "9123456780",
      address: "12 MG Road",
      city: "Pune",
      pincode: "411001",
      occupation: "Teacher",
      familyRelation: "Daughter",
      emergencyContact: "Ravi Rao",
      relationship: "Spouse",
      emergencyPhone: "9000000000",
      guardianName: "Meera Rao",
      guardianRelationship: "Mother",
      referralSource: "Google",
      concernAreas: ["Acne", "Hair"],
      concernDetail: "Breakouts on cheeks",
      concernDuration: "6 months",
      concernAreaAffected: "Face",
      medicalHistory: ["Thyroid disorder"],
      currentMedications: ["Thyronorm"],
      pastTreatments: "Chemical peel",
      pregnancyStatus: "Not applicable",
      intakeCapturedAt: "2026-10-01T10:00:00.000Z",
      photoConsentRecord: true,
    }),
    (value) => `+91 ${value}`,
  );
  const byTitle = new Map(
    sections.map((section) => [
      section.title,
      new Map(section.rows.map((row) => [row.label, row.value])),
    ]),
  );
  assert.equal(byTitle.get("Contact")?.get("Address"), "12 MG Road, Pune, 411001");
  assert.equal(byTitle.get("Contact")?.get("Alternate no."), "+91 9123456780");
  assert.equal(byTitle.get("Personal")?.get("Family relation"), "Daughter");
  assert.equal(byTitle.get("Emergency contact")?.get("Guardian"), "Meera Rao · Mother");
  assert.equal(byTitle.get("Intake")?.get("Concern"), "Acne, Hair");
  assert.equal(byTitle.get("Intake")?.get("Past treatments"), "Chemical peel");
  assert.equal(byTitle.get("Intake")?.get("For women"), "Not applicable");
  assert.equal(
    byTitle.get("Consents")?.get("Photos for medical record"),
    "Given",
  );
  assert.equal(
    byTitle.get("Consents")?.get("Photos for marketing"),
    "Not given",
  );
});

test("consents read as not recorded until an intake was taken", () => {
  assert.ok(
    consentRows(patient()).every((row) => row.value === "Not recorded"),
  );
  assert.equal(
    registrationSections(patient()).some((section) => section.title === "Consents"),
    false,
  );
});

test("the intake shows the staff member who completed it, signed electronically", () => {
  const sections = registrationSections(
    patient({
      intakeCapturedAt: "2026-10-26T06:12:00.000Z",
      intakeCompletedByName: "Priya Singh",
      photoConsentRecord: true,
    }),
  );
  const intake = new Map(
    sections
      .find((section) => section.title === "Intake")
      ?.rows.map((row) => [row.label, row.value]),
  );
  assert.equal(intake.get("Completed by"), "Priya Singh");
  assert.match(intake.get("Signature") ?? "", /^Signed electronically, 26 Oct 2026/);

  // Before staff were recorded there is no name, and none is invented.
  assert.equal(
    describeIntakeSignature(patient({ intakeCapturedAt: "2026-10-01T10:00:00.000Z" })),
    "Not recorded",
  );
  const older = registrationSections(
    patient({ intakeCapturedAt: "2026-10-01T10:00:00.000Z" }),
  ).find((section) => section.title === "Intake");
  assert.equal(older?.rows.some((row) => row.label === "Completed by"), false);
});

test("Care at the clinic shows who completed the intake and their signature", () => {
  const profile = read("./PatientProfileModal.tsx");
  assert.match(profile, /label="Intake completed by"/);
  assert.match(profile, /patient\.intakeCompletedByName/);
  assert.match(profile, /describeIntakeSignature\(patient\)/);
});

test("documents are labelled by kind and size", () => {
  assert.equal(documentKindLabel({ documentType: "UPLOADED_DOCUMENT" }), "Uploaded");
  assert.equal(
    documentKindLabel({ documentType: "EXTERNAL_PRESCRIPTION" }),
    "Outside prescription",
  );
  assert.equal(formatDocumentSize(2048), "2 KB");
  assert.equal(formatDocumentSize(3 * 1024 * 1024), "3.0 MB");
  assert.equal(formatDocumentSize(0), "");
});

test("the profile shows the intake, consents, notes and documents", () => {
  const profile = read("./PatientProfileModal.tsx");
  assert.match(profile, /title="Intake"/);
  assert.match(profile, /patient\.concernAreas/);
  assert.match(profile, /patient\.pastTreatments/);
  assert.match(profile, /patient\.pregnancyStatus/);
  assert.match(profile, /title="Consents"/);
  assert.match(profile, /consentRows\(patient\)/);
  assert.match(profile, /title="Notes"/);
  assert.match(profile, /<PatientRecordDocuments patientId=\{patient\.id\} \/>/);
  assert.match(profile, /canViewDocuments \?/);
});

test("the patient record shows registration details and documents", () => {
  const sidebar = read("./journey/JourneySidebar.tsx");
  assert.match(sidebar, /<JourneyRegistrationDetails\s+patientId=\{patientId\}/);
  assert.match(sidebar, /<PatientRecordDocuments patientId=\{patientId\}/);
  const page = read("./journey/PatientJourneyPage.tsx");
  // The routed page offers View Profile too, not only the modal.
  assert.match(page, /View Profile/);
  assert.match(page, /<PatientProfileModal/);
});

test("documents come from the API, behind the documents permission", () => {
  const documents = read("./components/PatientRecordDocuments.tsx");
  assert.match(documents, /listPatientDocuments\(patientId\)/);
  assert.match(documents, /PATIENT_DOCUMENTS_PERMISSION/);
  assert.match(documents, /if \(!canView\) return null;/);
});

test("registration names each uploaded paper", () => {
  const form = read("./CreatePatientPage.tsx");
  assert.match(form, /title: documentTitles\.get\(file\) \|\| undefined/);
  // The AI-read intake scan is filed as the intake form.
  assert.match(form, /\[\[intakeScan\.file, PATIENT_DOCUMENT_TITLES\[0\]\]\]/);
  const field = read("./components/PatientDocumentsField.tsx");
  assert.match(field, /"Patient intake form",\s*"Consent form",/);
});

test("the patient module carries no seeded or hardcoded patient data", () => {
  const quickView = read("./components/QuickViewPatient.tsx");
  assert.doesNotMatch(quickView, /patientAdmissions/);
  assert.throws(() => read("./data/patients.ts"));
});

test("family relation names whose relative the patient is", () => {
  const family = [
    { id: "p-2", patientNumber: "000200", fullName: "Rahul Sharma", familyRelation: "Self" },
    { id: "p-1", patientNumber: "000123", fullName: "Asha Rao", familyRelation: "Spouse" },
    { id: "p-3", patientNumber: "000300", fullName: "Kabir Sharma", familyRelation: "Child" },
  ];
  assert.equal(describeFamilyRelation("p-1", "Spouse", family), "Spouse of Rahul Sharma");
  assert.equal(describeFamilyRelation("p-1", "Other", family), "Related to Rahul Sharma");
  assert.equal(describeFamilyRelation("p-2", "Self", family), "Self (number holder)");
  assert.equal(describeFamilyRelation("p-2", "Self", [family[0]]), "Self");
  // No number holder on record: the bare relation is all there is.
  assert.equal(describeFamilyRelation("p-1", "Spouse", family.slice(1)), "Spouse");
  assert.equal(describeFamilyRelation("p-1", null, family), "");

  assert.deepEqual(
    otherFamilyOnNumber("p-3", family).map((member) => member.fullName),
    ["Rahul Sharma", "Asha Rao"],
  );
  const personal = registrationSections(patient({ familyRelation: "Spouse" }), undefined, family)
    .find((section) => section.title === "Personal");
  assert.equal(
    personal?.rows.find((row) => row.label === "Family relation")?.value,
    "Spouse of Rahul Sharma",
  );
});

test("the record lists the family on the number under Personal", () => {
  const details = read("./journey/JourneyRegistrationDetails.tsx");
  assert.match(details, /Family on this number/);
  assert.match(details, /onOpenRelation\(member\.id\)/);
  const sidebar = read("./journey/JourneySidebar.tsx");
  assert.match(sidebar, /family=\{sidebar\.relations\.map/);
  const profile = read("./PatientProfileModal.tsx");
  assert.match(profile, /describeFamilyRelation\(/);
  assert.match(profile, /Family on this number/);
});
