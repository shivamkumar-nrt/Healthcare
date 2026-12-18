import type { PatientDetail, PatientFormInput } from "@/services/patients.service";

/**
 * The clinic's paper Patient Intake Form, as data.
 *
 * The full Add Patient page builds its form from these lists and turns it into
 * an API payload with `toPatientIntakePayload`, so every screen that asks the
 * intake asks the same questions and stores the answers the same way. The
 * reception wizard's dialog is deliberately a quick form — name, phone, gender,
 * date of birth and an optional email — and leaves the intake for later.
 */

/** Section 1 — "How did you hear about us?" */
export const REFERRAL_SOURCES = [
  "Google",
  "Instagram",
  "Friend / family",
  "Existing patient",
  "Walk-in",
] as const;

/** Section 2 — "Main area of concern", ticked as many as apply. */
export const CONCERN_AREAS = [
  "Skin",
  "Hair",
  "Nails",
  "Acne",
  "Pigmentation / melasma",
  "Anti-ageing / aesthetic",
  "Laser / hair removal",
  "Allergy / rash",
  "Other",
] as const;

/**
 * Section 3 — "Do you have, or have you had, any of the following?"
 *
 * These are stored in the patient's existing `medicalHistory`, not a column of
 * their own: the same list is what the consultation screen and the journey
 * sidebar already read as history, and a second store would mean a patient with
 * two different histories.
 */
export const MEDICAL_CONDITIONS = [
  "Diabetes",
  "Thyroid disorder",
  "Hypertension",
  "PCOS / PCOD",
  "Asthma / allergy",
  "Heart condition",
  "Kidney / liver disease",
  "Autoimmune disorder",
] as const;

/** Section 3 — "For women". */
export const PREGNANCY_STATUSES = [
  "Pregnant",
  "Breastfeeding",
  "Planning pregnancy",
  "Not applicable",
] as const;

export const GUARDIAN_RELATIONSHIPS = [
  "Mother",
  "Father",
  "Spouse",
  "Sibling",
  "Guardian",
  "Other",
] as const;

/**
 * The form's shape, shared by both screens. Every field is a string or a list
 * of strings so it maps straight onto controlled inputs; the API mapping below
 * is the only place that knows about trimming and empty values.
 */
export interface PatientIntakeValues {
  alternatePhone: string;
  occupation: string;
  referralSource: string;
  concernAreas: string[];
  concernDetail: string;
  concernDuration: string;
  concernAreaAffected: string;
  /** Ticked conditions plus anything already on the record, as free text lines. */
  medicalHistory: string[];
  /** Empty means the patient answered "No known allergies". */
  allergies: string;
  currentMedications: string;
  pastTreatments: string;
  pregnancyStatus: string;
  photoConsentRecord: boolean;
  photoConsentEducation: boolean;
  photoConsentMarketing: boolean;
  /** False means the "I do not wish AI to be used" box on the paper form. */
  aiAssistConsent: boolean;
  aiRecordingConsent: boolean;
  guardianName: string;
  guardianRelationship: string;
  /**
   * The paper form's "None of these" under the conditions. Not stored: an
   * empty history already means none; the box only shows it was asked.
   */
  noKnownConditions: boolean;
  /** "Known allergies": "no", "yes" (then the list), or "" when not asked. */
  allergiesAnswer: "" | "no" | "yes";
  /** "I do not wish AI to be used" — an explicit no, clears both AI consents. */
  aiDeclined: boolean;
  /** Section 5's declaration & data privacy consent (DPDP Act, 2023). */
  intakeDeclarationAccepted: boolean;
}

export const EMPTY_INTAKE_VALUES: PatientIntakeValues = {
  alternatePhone: "",
  occupation: "",
  referralSource: "",
  concernAreas: [],
  concernDetail: "",
  concernDuration: "",
  concernAreaAffected: "",
  medicalHistory: [],
  allergies: "",
  currentMedications: "",
  pastTreatments: "",
  pregnancyStatus: "",
  photoConsentRecord: false,
  photoConsentEducation: false,
  photoConsentMarketing: false,
  aiAssistConsent: false,
  aiRecordingConsent: false,
  guardianName: "",
  guardianRelationship: "",
  noKnownConditions: false,
  allergiesAnswer: "",
  aiDeclined: false,
  intakeDeclarationAccepted: false,
};

/**
 * Comma-, semicolon- or line-separated free text → the API's string list,
 * blanks dropped. A comma inside a number ("Vitamin D3 60,000 IU") is part of
 * the number, not a separator — splitting there turned one medicine into two.
 */
export function splitIntakeList(value: string): string[] {
  return value
    .split(/[;\n]|,(?!\d)/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** Below this age the paper form's "If the patient is a minor" box applies. */
export const ADULT_AGE = 18;

/**
 * Whether the form asks for a guardian: for a minor, and while the age is not
 * known yet. A guardian already on the record always stays visible, so an
 * answer is never hidden where nobody can see or correct it.
 */
export function showGuardianFields(
  age: number | null,
  values: Pick<PatientIntakeValues, "guardianName" | "guardianRelationship">,
): boolean {
  if (values.guardianName.trim() || values.guardianRelationship.trim()) {
    return true;
  }
  return age === null || age < ADULT_AGE;
}

export function joinIntakeList(values: string[] | undefined): string {
  return (values ?? []).join(", ");
}

export function toggleIntakeSelection(
  selected: string[],
  value: string,
): string[] {
  return selected.includes(value)
    ? selected.filter((entry) => entry !== value)
    : [...selected, value];
}

/**
 * Whether the medical-history list holds anything the tick boxes do not cover —
 * a condition typed in by a previous edit, which must survive this form.
 */
export function otherMedicalHistory(history: string[]): string[] {
  const known = new Set<string>(MEDICAL_CONDITIONS);
  return history.filter((entry) => !known.has(entry));
}

export function toIntakeValues(patient: PatientDetail): PatientIntakeValues {
  // Before an intake was taken an empty list was never an answer; after it, an
  // empty list is the patient's "none" / "no" / "do not wish".
  const asked = Boolean(patient.intakeCapturedAt);
  const history = patient.medicalHistory ?? [];
  const allergies = patient.allergies ?? [];
  return {
    noKnownConditions: asked && history.length === 0,
    allergiesAnswer: allergies.length > 0 ? "yes" : asked ? "no" : "",
    // Stored, not inferred (04-11-2026): with neither AI box ticked the
    // answer is "not answered", which an inference from the consent read back
    // as "does not wish".
    aiDeclined: patient.aiDeclined === true,
    intakeDeclarationAccepted: patient.intakeDeclarationAccepted,
    alternatePhone: patient.alternatePhone,
    occupation: patient.occupation,
    referralSource: patient.referralSource,
    concernAreas: patient.concernAreas ?? [],
    concernDetail: patient.concernDetail,
    concernDuration: patient.concernDuration,
    concernAreaAffected: patient.concernAreaAffected,
    medicalHistory: patient.medicalHistory ?? [],
    allergies: joinIntakeList(patient.allergies),
    currentMedications: joinIntakeList(patient.currentMedications),
    pastTreatments: patient.pastTreatments,
    pregnancyStatus: patient.pregnancyStatus,
    photoConsentRecord: patient.photoConsentRecord,
    photoConsentEducation: patient.photoConsentEducation,
    photoConsentMarketing: patient.photoConsentMarketing,
    aiAssistConsent: patient.aiAssistConsent,
    aiRecordingConsent: patient.aiRecordingConsent,
    guardianName: patient.guardianName,
    guardianRelationship: patient.guardianRelationship,
  };
}

/**
 * Form values → the create/update payload.
 *
 * Text fields collapse to `undefined` when blank so an untouched question is
 * never sent as an empty string, but the consent booleans and the three list
 * fields are always sent: they are answers in their own right, and leaving them
 * out would make "unticked" indistinguishable from "not asked" on an update.
 */
export function toPatientIntakePayload(
  values: PatientIntakeValues,
  options: { normalizePhone?: (value: string) => string } = {},
): Partial<PatientFormInput> {
  const text = (value: string) => value.trim() || undefined;
  const alternatePhone = values.alternatePhone.trim();

  return {
    alternatePhone: alternatePhone
      ? (options.normalizePhone?.(alternatePhone) ?? alternatePhone)
      : undefined,
    occupation: text(values.occupation),
    referralSource: text(values.referralSource),
    concernAreas: values.concernAreas,
    concernDetail: text(values.concernDetail),
    concernDuration: text(values.concernDuration),
    concernAreaAffected: text(values.concernAreaAffected),
    medicalHistory: values.medicalHistory,
    // "No" is an answer: it clears anything typed before it was chosen.
    allergies:
      values.allergiesAnswer === "no" ? [] : splitIntakeList(values.allergies),
    currentMedications: splitIntakeList(values.currentMedications),
    pastTreatments: text(values.pastTreatments),
    pregnancyStatus: text(values.pregnancyStatus),
    photoConsentRecord: values.photoConsentRecord,
    photoConsentEducation: values.photoConsentEducation,
    photoConsentMarketing: values.photoConsentMarketing,
    aiAssistConsent: values.aiAssistConsent,
    // Recording only travels with the consent it depends on — the paper form
    // makes it a sub-question of "may an AI assistant be used".
    aiRecordingConsent: values.aiAssistConsent && values.aiRecordingConsent,
    // An explicit no; it cannot stand beside a yes.
    aiDeclined: values.aiDeclined && !values.aiAssistConsent,
    intakeDeclarationAccepted: values.intakeDeclarationAccepted,
    guardianName: text(values.guardianName),
    guardianRelationship: text(values.guardianRelationship),
  };
}
