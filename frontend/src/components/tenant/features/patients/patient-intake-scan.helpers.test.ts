import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import type { PatientIntakeExtraction } from "../../../../services/patients.service.ts";
import {
  CONCERN_AREAS,
  GUARDIAN_RELATIONSHIPS,
  MEDICAL_CONDITIONS,
  PREGNANCY_STATUSES,
  REFERRAL_SOURCES,
} from "./patient-intake.helpers.ts";
import {
  intakeScanFieldsToCheck,
  scannedIntakeValues,
  scannedRegistrationValues,
} from "./patient-intake-scan.helpers.ts";

const here = path.dirname(
  new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1"),
);

function reading(
  overrides: Partial<PatientIntakeExtraction> = {},
): PatientIntakeExtraction {
  return {
    name: "Asha Rao",
    dateOfBirth: "1990-04-12",
    age: "36",
    gender: "Female",
    phone: "9876543210",
    alternatePhone: "",
    email: "asha@example.com",
    address: "Flat 4, Sector 12a",
    city: "New Delhi",
    state: "Delhi",
    pincode: "110075",
    bloodGroup: "B+",
    occupation: "Teacher",
    emergencyContact: "Raj Rao",
    emergencyPhone: "9811122334",
    emergencyRelationship: "Spouse",
    referralSource: "Google",
    concernAreas: ["Acne"],
    concernDetail: "Pimples",
    concernDuration: "6 months",
    concernAreaAffected: "Face",
    medicalHistory: ["Thyroid disorder"],
    allergies: "",
    currentMedications: "",
    pastTreatments: "",
    pregnancyStatus: "Not applicable",
    photoConsentRecord: true,
    photoConsentEducation: false,
    photoConsentMarketing: false,
    aiAssistConsent: false,
    aiRecordingConsent: true,
    guardianName: "",
    guardianRelationship: "",
    noKnownConditions: false,
    noKnownAllergies: false,
    aiDeclined: false,
    declarationSigned: false,
    uncertainFields: [],
    ...overrides,
  };
}

const formatPhone = (value: string) => `fmt:${value}`;

describe("a read intake form pre-fills the Add Patient form", () => {
  test("the form's tick boxes and the signed declaration carry over", () => {
    const intake = scannedIntakeValues(
      reading({
        medicalHistory: [],
        noKnownConditions: true,
        noKnownAllergies: true,
        aiDeclined: true,
        declarationSigned: true,
      }),
      formatPhone,
    );
    assert.equal(intake.noKnownConditions, true);
    assert.equal(intake.allergiesAnswer, "no");
    assert.equal(intake.aiDeclined, true);
    assert.equal(intake.intakeDeclarationAccepted, true);

    // An allergy written after "Yes →" answers yes.
    assert.equal(
      scannedIntakeValues(reading({ allergies: "Penicillin" }), formatPhone)
        .allergiesAnswer,
      "yes",
    );
  });

  test("registration fields land in the form, phone formatted for the input", () => {
    const values = scannedRegistrationValues(reading(), formatPhone);
    assert.equal(values.name, "Asha Rao");
    assert.equal(values.phone, "fmt:9876543210");
    assert.equal(values.dateOfBirth, "1990-04-12");
    assert.equal(values.pincode, "110075");
  });

  test("an empty phone stays empty rather than formatted", () => {
    assert.equal(
      scannedRegistrationValues(reading({ phone: "" }), formatPhone).phone,
      "",
    );
    assert.equal(
      scannedRegistrationValues(reading({ emergencyPhone: "" }), formatPhone)
        .emergencyPhone,
      "",
    );
  });

  // 30-11-2026: the paper form gained these; the AI now reads them.
  test("state, blood group and emergency contact land in the form", () => {
    const values = scannedRegistrationValues(reading(), formatPhone);
    assert.equal(values.state, "Delhi");
    assert.equal(values.bloodGroup, "B+");
    assert.equal(values.emergencyContact, "Raj Rao");
    assert.equal(values.emergencyPhone, "fmt:9811122334");
    // The form's own field name for the emergency contact's relationship.
    assert.equal(values.relationship, "Spouse");
  });

  test("an unreadable blood group or emergency number is named for checking", () => {
    assert.deepEqual(
      intakeScanFieldsToCheck(
        reading({ uncertainFields: ["bloodGroup", "emergencyPhone", "state"] }),
      ),
      ["Blood group", "Emergency contact mobile no.", "State"],
    );
  });

  test("recording consent never travels without the AI consent", () => {
    const intake = scannedIntakeValues(reading(), formatPhone);
    assert.equal(intake.aiAssistConsent, false);
    assert.equal(intake.aiRecordingConsent, false);
  });

  test("the reviewer is pointed at unreadable and missing required fields", () => {
    const fields = intakeScanFieldsToCheck(
      reading({
        phone: "",
        uncertainFields: [
          "photoConsentRecord",
          "photoConsentMarketing",
          "email",
        ],
      }),
    );
    assert.deepEqual(fields, ["Photography consent", "Email", "Mobile no."]);
  });
});

// The AI is told where each answer is by the paper form's own wording.
test("the paper form still carries the labels the AI is told to read", () => {
  const form = fs.readFileSync(
    path.resolve(
      here,
      "../../../../../scripts/patient-intake-form/patient-intake-form.html",
    ),
    "utf8",
  );
  for (const label of [
    "Blood group",
    "Don't know",
    ">State<",
    ">Pin code<",
    "EMERGENCY CONTACT",
    "IF THE PATIENT IS A MINOR",
    "Guardian name",
    "Relationship of guardian",
    "Patient / guardian name",
    "COMPLETED WITH THE PATIENT BY",
    "REGISTRATION NO.",
  ]) {
    assert.ok(form.includes(label), `intake form source is missing "${label}"`);
  }
  // Sections 1-5, which the AI's instructions refer to by number.
  for (const number of [1, 2, 3, 4, 5]) {
    assert.ok(form.includes(`<div class="num">${number}</div>`));
  }
});

test("the backend reads the form into the same tick boxes the form shows", () => {
  const backend = fs.readFileSync(
    path.resolve(
      here,
      "../../../../../../backend/src/modules-tenant/patients/intake/patient-intake-extraction.normalize.ts",
    ),
    "utf8",
  );
  for (const option of [
    ...REFERRAL_SOURCES,
    ...CONCERN_AREAS,
    ...MEDICAL_CONDITIONS,
    ...PREGNANCY_STATUSES,
    ...GUARDIAN_RELATIONSHIPS,
  ]) {
    assert.ok(
      backend.includes(`'${option}'`),
      `backend option list is missing "${option}"`,
    );
  }

  // The Add Patient form's own lists, which the scan's values land in.
  const form = fs.readFileSync(path.resolve(here, "CreatePatientPage.tsx"), "utf8");
  for (const listName of ["BLOOD_GROUPS", "RELATIONSHIPS"]) {
    const literal = form.match(
      new RegExp(`const ${listName} = \\[([\\s\\S]*?)\\];`),
    )?.[1];
    assert.ok(literal, `${listName} not found in CreatePatientPage.tsx`);
    const options = [...literal.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    assert.ok(options.length > 0);
    for (const option of options) {
      assert.ok(
        backend.includes(`'${option}'`),
        `backend ${listName} is missing "${option}"`,
      );
    }
  }
});
