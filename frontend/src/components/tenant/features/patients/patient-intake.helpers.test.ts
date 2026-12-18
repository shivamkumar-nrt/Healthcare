import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  CONCERN_AREAS,
  EMPTY_INTAKE_VALUES,
  MEDICAL_CONDITIONS,
  PREGNANCY_STATUSES,
  REFERRAL_SOURCES,
  otherMedicalHistory,
  splitIntakeList,
  showGuardianFields,
  toIntakeValues,
  toPatientIntakePayload,
  toggleIntakeSelection,
  type PatientIntakeValues,
} from "./patient-intake.helpers.ts";
import type { PatientDetail } from "../../../../services/patients.service.ts";

function values(overrides: Partial<PatientIntakeValues> = {}) {
  return { ...EMPTY_INTAKE_VALUES, ...overrides };
}

describe("every box on the paper intake form is on the manual form", () => {
  const fields = fs.readFileSync(
    path.join(import.meta.dirname, "PatientIntakeFields.tsx"),
    "utf8",
  );
  const page = fs.readFileSync(
    path.join(import.meta.dirname, "CreatePatientPage.tsx"),
    "utf8",
  );

  test("clinic boxes, age, and the declaration and staff blocks are shown", () => {
    assert.match(page, /Registration No\./);
    assert.match(page, /Assigned when you save/);
    assert.match(page, /Age: \{watchedAge\}/);
    assert.match(page, /staffName=\{staffName\}/);
    assert.match(page, /patientName=\{watchedName\}/);
    assert.match(fields, /None of these/);
    assert.match(fields, /Yes →/);
    assert.match(fields, /id="consent-ai-declined"/);
    assert.match(fields, /Declaration &amp; data privacy/);
    assert.match(fields, /Patient \/ guardian name/);
    assert.match(fields, /Completed with the patient by/);
    assert.match(fields, /label="Staff name"/);
  });

  test("an allergy answer of No clears anything typed", () => {
    const payload = toPatientIntakePayload(
      values({ allergiesAnswer: "no", allergies: "Penicillin" }),
    );
    assert.deepEqual(payload.allergies, []);
    assert.deepEqual(
      toPatientIntakePayload(
        values({ allergiesAnswer: "yes", allergies: "Penicillin, Dust" }),
      ).allergies,
      ["Penicillin", "Dust"],
    );
  });

  test("the declaration is sent as its own consent", () => {
    assert.equal(
      toPatientIntakePayload(values({ intakeDeclarationAccepted: true }))
        .intakeDeclarationAccepted,
      true,
    );
  });

  test("an edit reads 'none' and 'no' back only once an intake was taken", () => {
    const base = {
      medicalHistory: [],
      allergies: [],
      aiAssistConsent: false,
      aiDeclined: false,
      intakeDeclarationAccepted: false,
    } as unknown as PatientDetail;
    const never = toIntakeValues({ ...base, intakeCapturedAt: "" });
    assert.equal(never.noKnownConditions, false);
    assert.equal(never.allergiesAnswer, "");
    assert.equal(never.aiDeclined, false);

    const taken = toIntakeValues({
      ...base,
      intakeCapturedAt: "2026-10-26T06:00:00.000Z",
    });
    assert.equal(taken.noKnownConditions, true);
    assert.equal(taken.allergiesAnswer, "no");
  });

  /*
   * QA (04-11-2026): unticking "Does not wish AI to be used" and saving came
   * back ticked, because the box was inferred from "no AI consent" rather than
   * stored. Neither box ticked is its own answer and must survive a save.
   */
  test("'does not wish AI' reads back exactly as it was saved", () => {
    const base = {
      medicalHistory: [],
      allergies: [],
      aiAssistConsent: false,
      intakeDeclarationAccepted: false,
      intakeCapturedAt: "2026-10-26T06:00:00.000Z",
    } as unknown as PatientDetail;

    assert.equal(
      toIntakeValues({ ...base, aiDeclined: false } as PatientDetail).aiDeclined,
      false,
    );
    assert.equal(
      toIntakeValues({ ...base, aiDeclined: true } as PatientDetail).aiDeclined,
      true,
    );
  });
});

describe("the intake form matches the clinic's paper form", () => {
  test("every option list carries the printed options, in order", () => {
    assert.deepEqual(
      [...REFERRAL_SOURCES],
      ["Google", "Instagram", "Friend / family", "Existing patient", "Walk-in"],
    );
    assert.deepEqual(
      [...CONCERN_AREAS],
      [
        "Skin",
        "Hair",
        "Nails",
        "Acne",
        "Pigmentation / melasma",
        "Anti-ageing / aesthetic",
        "Laser / hair removal",
        "Allergy / rash",
        "Other",
      ],
    );
    assert.deepEqual(
      [...MEDICAL_CONDITIONS],
      [
        "Diabetes",
        "Thyroid disorder",
        "Hypertension",
        "PCOS / PCOD",
        "Asthma / allergy",
        "Heart condition",
        "Kidney / liver disease",
        "Autoimmune disorder",
      ],
    );
    assert.deepEqual(
      [...PREGNANCY_STATUSES],
      ["Pregnant", "Breastfeeding", "Planning pregnancy", "Not applicable"],
    );
  });
});

describe("intake list fields", () => {
  test("splits comma or line separated entries and drops blanks", () => {
    assert.deepEqual(splitIntakeList("Sulfa, Nickel"), ["Sulfa", "Nickel"]);
    assert.deepEqual(splitIntakeList("Sulfa,, \n Nickel "), [
      "Sulfa",
      "Nickel",
    ]);
    assert.deepEqual(splitIntakeList("   "), []);
    // The intake form writes doses with thousands separators and semicolons.
    assert.deepEqual(
      splitIntakeList(
        "THYRONORM 50 MCG ONCE DAILY; VITAMIN D3 60,000 IU WEEKLY",
      ),
      ["THYRONORM 50 MCG ONCE DAILY", "VITAMIN D3 60,000 IU WEEKLY"],
    );
    assert.deepEqual(splitIntakeList("Iron 1,000 mg, Folic acid"), [
      "Iron 1,000 mg",
      "Folic acid",
    ]);
  });

  test("ticking a box adds it and ticking again removes it", () => {
    assert.deepEqual(toggleIntakeSelection([], "Acne"), ["Acne"]);
    assert.deepEqual(toggleIntakeSelection(["Acne", "Hair"], "Acne"), ["Hair"]);
  });

  test("history typed in elsewhere is not one of the tick boxes", () => {
    assert.deepEqual(
      otherMedicalHistory(["Diabetes", "Psoriasis since 2019"]),
      ["Psoriasis since 2019"],
    );
  });
});

describe("turning the intake form into an API payload", () => {
  test("blank text answers are left out rather than sent as empty strings", () => {
    const payload = toPatientIntakePayload(values());

    assert.equal(payload.occupation, undefined);
    assert.equal(payload.referralSource, undefined);
    assert.equal(payload.concernDetail, undefined);
    assert.equal(payload.alternatePhone, undefined);
    assert.equal(payload.pregnancyStatus, undefined);
  });

  test("answered questions are trimmed and sent", () => {
    const payload = toPatientIntakePayload(
      values({
        occupation: "  Teacher ",
        referralSource: "Instagram",
        concernAreas: ["Skin", "Acne"],
        concernDetail: " Breakouts ",
        concernDuration: "3 months",
        concernAreaAffected: "Cheeks",
        allergies: "Sulfa, Nickel",
        currentMedications: "Isotretinoin 20mg",
        pastTreatments: "Peel, 2025",
        pregnancyStatus: "Not applicable",
        medicalHistory: ["PCOS / PCOD"],
      }),
    );

    assert.equal(payload.occupation, "Teacher");
    assert.equal(payload.concernDetail, "Breakouts");
    assert.deepEqual(payload.concernAreas, ["Skin", "Acne"]);
    assert.deepEqual(payload.allergies, ["Sulfa", "Nickel"]);
    assert.deepEqual(payload.currentMedications, ["Isotretinoin 20mg"]);
    assert.deepEqual(payload.medicalHistory, ["PCOS / PCOD"]);
    assert.equal(payload.pregnancyStatus, "Not applicable");
  });

  test("consents always travel, so unticked reads as declined and not as unasked", () => {
    const payload = toPatientIntakePayload(values());

    assert.equal(payload.photoConsentRecord, false);
    assert.equal(payload.photoConsentEducation, false);
    assert.equal(payload.photoConsentMarketing, false);
    assert.equal(payload.aiAssistConsent, false);
    assert.equal(payload.aiRecordingConsent, false);
    // Lists are answers too: clearing every allergy has to reach the API.
    assert.deepEqual(payload.allergies, []);
    assert.deepEqual(payload.concernAreas, []);
  });

  test("'does not wish AI' is sent, and cannot stand beside an AI consent", () => {
    assert.equal(toPatientIntakePayload(values()).aiDeclined, false);
    assert.equal(
      toPatientIntakePayload(values({ aiDeclined: true })).aiDeclined,
      true,
    );
    assert.equal(
      toPatientIntakePayload(values({ aiDeclined: true, aiAssistConsent: true }))
        .aiDeclined,
      false,
    );
  });

  test("recording consent cannot outlive the AI consent it depends on", () => {
    const payload = toPatientIntakePayload(
      values({ aiAssistConsent: false, aiRecordingConsent: true }),
    );

    assert.equal(payload.aiRecordingConsent, false);

    const consented = toPatientIntakePayload(
      values({ aiAssistConsent: true, aiRecordingConsent: true }),
    );
    assert.equal(consented.aiRecordingConsent, true);
  });

  test("the alternate number is normalised the way the caller asks", () => {
    const payload = toPatientIntakePayload(
      values({ alternatePhone: "98110 54321" }),
      { normalizePhone: (value) => `+91${value.replace(/\s/g, "")}` },
    );

    assert.equal(payload.alternatePhone, "+919811054321");
  });
});

describe("the full Add Patient page is where the intake is asked", () => {
  const featuresRoot = path.resolve(import.meta.dirname, "..");
  const readSource = (relativePath: string) =>
    fs.readFileSync(path.join(featuresRoot, relativePath), "utf8");

  const INTAKE_SECTIONS = [
    "PatientIntakeIdentityFields",
    "PatientIntakeConcernFields",
    "PatientIntakeHistoryFields",
    "PatientIntakeConsentFields",
  ] as const;

  const FULL_FORM = "patients/CreatePatientPage.tsx";
  const QUICK_FORM = "booking/reception/QuickAddPatientDialog.tsx";

  test("the full form renders every shared intake section", () => {
    const source = readSource(FULL_FORM);
    for (const section of INTAKE_SECTIONS) {
      assert.match(
        source,
        new RegExp(`<${section}`),
        `${FULL_FORM} does not render ${section}`,
      );
    }
  });

  test("the full form sends the intake through the shared payload builder", () => {
    const source = readSource(FULL_FORM);
    assert.match(
      source,
      /toPatientIntakePayload\(intake, \{/,
      `${FULL_FORM} builds its own intake payload`,
    );
    // The alternate number is validated before the call, like the primary one.
    assert.match(source, /isPhoneValidForCurrency\(\s*intake\.alternatePhone/);
  });

  test("the reception dialog stays a quick form and asks none of it", () => {
    const source = readSource(QUICK_FORM);
    for (const section of INTAKE_SECTIONS) {
      assert.doesNotMatch(
        source,
        new RegExp(`<${section}`),
        `${QUICK_FORM} is meant to stay quick but renders ${section}`,
      );
    }
    assert.doesNotMatch(source, /toPatientIntakePayload/);
  });
});

// QA 04-12 #238: the guardian questions are the paper form's "If the patient
// is a minor" box, so the form asks them for a minor and keeps them hidden for
// an adult — unless the record already holds an answer, which is never hidden.
describe("showGuardianFields", () => {
  const none = { guardianName: "", guardianRelationship: "" };

  test("shows for a minor", () => {
    assert.equal(showGuardianFields(0, none), true);
    assert.equal(showGuardianFields(17, none), true);
  });

  test("hides for an adult with no guardian on record", () => {
    assert.equal(showGuardianFields(18, none), false);
    assert.equal(showGuardianFields(45, none), false);
  });

  test("shows while the age is unknown", () => {
    assert.equal(showGuardianFields(null, none), true);
  });

  test("never hides a guardian already entered", () => {
    assert.equal(showGuardianFields(30, { guardianName: "Suresh", guardianRelationship: "" }), true);
    assert.equal(showGuardianFields(30, { guardianName: " ", guardianRelationship: "Father" }), true);
  });
});
