// Canonical consultation accordion sections. Keep the ids in sync with the
// backend `CONSULTATION_LAYOUT_SECTIONS`
// (backend/src/modules/settings/consultation-layout-settings.defaults.ts).
export const CONSULTATION_SECTION_DEFINITIONS = [
  { id: "chiefComplaint", label: "Chief Complaint" },
  { id: "symptoms", label: "Symptoms" },
  { id: "notes", label: "Observations" },
  { id: "diagnosis", label: "Diagnosis" },
  { id: "diagnosisGrading", label: "Diagnosis Grading" },
  { id: "prescriptions", label: "Prescriptions" },
  { id: "allergies", label: "Allergies" },
  { id: "followUp", label: "Follow-Up" },
  // Refers the patient onward; each referral is saved on its own "Refer".
  { id: "referral", label: "Referral" },
  { id: "clinicalNotes", label: "Clinical Notes & Examination" },
  // The doctor's own private note. Never shown to the patient — see
  // `appointment_doctor_notes` on the backend.
  { id: "doctorNote", label: "Doctor Note" },
  { id: "labOrders", label: "Lab Orders" },
  { id: "procedures", label: "Procedures" },
] as const;

/**
 * Sections the printed consultation summary carries, each of which a clinic
 * can leave off the print (17-11-2026). Kept in step with the API's
 * `CONSULTATION_PRINTABLE_SECTIONS`. Observations, Referral and the private
 * Doctor Note never print.
 */
export const CONSULTATION_PRINTABLE_SECTION_IDS: readonly string[] = [
  "chiefComplaint",
  "symptoms",
  "diagnosis",
  "diagnosisGrading",
  "prescriptions",
  "allergies",
  "followUp",
  "clinicalNotes",
  "labOrders",
  "procedures",
];

export type ConsultationSectionId =
  (typeof CONSULTATION_SECTION_DEFINITIONS)[number]["id"];

export type ConsultationSectionState = {
  enabled: boolean;
  defaultOpen: boolean;
  // Clinic-wide display order (0-based). Optional on read for backward compat
  // with records saved before ordering existed.
  order?: number;
};
