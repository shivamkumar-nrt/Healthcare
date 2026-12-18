import type { PatientIntakeExtraction } from "@/services/patients.service";
import type { PatientIntakeValues } from "./patient-intake.helpers";

/**
 * A paper intake form the AI has read, on its way into the Add Patient form.
 *
 * The file travels with the reading so the scanned form is attached to the new
 * patient's Documents when reception saves — the paper is the source the
 * values came from, and it should sit beside them.
 */
export interface PatientIntakeScan {
  values: PatientIntakeExtraction;
  file: File;
}

/** The registration fields the form keeps in react-hook-form. */
export interface ScannedRegistrationValues {
  name: string;
  email: string;
  phone: string;
  gender: string;
  dateOfBirth: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  bloodGroup: string;
  emergencyContact: string;
  emergencyPhone: string;
  /** The emergency contact's relationship (the form's field name). */
  relationship: string;
}

export function scannedRegistrationValues(
  values: PatientIntakeExtraction,
  formatPhone: (value: string) => string,
): ScannedRegistrationValues {
  return {
    name: values.name,
    email: values.email,
    phone: values.phone ? formatPhone(values.phone) : "",
    gender: values.gender,
    dateOfBirth: values.dateOfBirth,
    address: values.address,
    city: values.city,
    state: values.state,
    pincode: values.pincode,
    bloodGroup: values.bloodGroup,
    emergencyContact: values.emergencyContact,
    emergencyPhone: values.emergencyPhone
      ? formatPhone(values.emergencyPhone)
      : "",
    relationship: values.emergencyRelationship,
  };
}

export function scannedIntakeValues(
  values: PatientIntakeExtraction,
  formatPhone: (value: string) => string,
): PatientIntakeValues {
  return {
    alternatePhone: values.alternatePhone
      ? formatPhone(values.alternatePhone)
      : "",
    occupation: values.occupation,
    referralSource: values.referralSource,
    concernAreas: values.concernAreas,
    concernDetail: values.concernDetail,
    concernDuration: values.concernDuration,
    concernAreaAffected: values.concernAreaAffected,
    medicalHistory: values.medicalHistory,
    allergies: values.allergies,
    currentMedications: values.currentMedications,
    pastTreatments: values.pastTreatments,
    pregnancyStatus: values.pregnancyStatus,
    photoConsentRecord: values.photoConsentRecord,
    photoConsentEducation: values.photoConsentEducation,
    photoConsentMarketing: values.photoConsentMarketing,
    aiAssistConsent: values.aiAssistConsent,
    aiRecordingConsent: values.aiAssistConsent && values.aiRecordingConsent,
    guardianName: values.guardianName,
    guardianRelationship: values.guardianRelationship,
    noKnownConditions: values.noKnownConditions,
    allergiesAnswer: values.allergies
      ? "yes"
      : values.noKnownAllergies
        ? "no"
        : "",
    aiDeclined: values.aiDeclined,
    // A signed declaration on paper is the patient's consent; reception still
    // sees the box ticked and can untick it before saving.
    intakeDeclarationAccepted: values.declarationSigned,
  };
}

/** The paper form's own wording for each field, for the "check these" list. */
const FIELD_LABELS: Record<string, string> = {
  name: "Full name",
  dateOfBirth: "Date of birth",
  age: "Age",
  gender: "Gender",
  phone: "Mobile no.",
  alternatePhone: "Alternate no.",
  email: "Email",
  address: "Residential address",
  city: "City",
  state: "State",
  pincode: "Pin code",
  bloodGroup: "Blood group",
  occupation: "Occupation",
  emergencyContact: "Emergency contact name",
  emergencyPhone: "Emergency contact mobile no.",
  emergencyRelationship: "Emergency contact relationship",
  referralSource: "How did you hear about us?",
  concernAreas: "Main area of concern",
  concernDetail: "Concern description",
  concernDuration: "Since when?",
  concernAreaAffected: "Area(s) affected",
  medicalHistory: "Medical history",
  allergies: "Known allergies",
  currentMedications: "Current medicines",
  pastTreatments: "Past treatments",
  pregnancyStatus: "For women",
  photoConsentRecord: "Photography consent",
  photoConsentEducation: "Photography consent",
  photoConsentMarketing: "Photography consent",
  aiAssistConsent: "AI assistant consent",
  aiRecordingConsent: "AI assistant consent",
  guardianName: "Guardian",
  guardianRelationship: "Guardian",
};

/**
 * What the reviewer should look at first: fields the AI could not read, and
 * required fields it left empty. Labels are de-duplicated (three photo boxes
 * are one line to check).
 */
export function intakeScanFieldsToCheck(
  values: PatientIntakeExtraction,
): string[] {
  const keys = [...values.uncertainFields];
  for (const required of ["name", "phone", "gender", "dateOfBirth"] as const) {
    if (!values[required] && !keys.includes(required)) {
      keys.push(required);
    }
  }
  return [...new Set(keys.map((key) => FIELD_LABELS[key] ?? key))];
}
