import type { PatientDetail } from "@/services/patients.service";
import type { PatientDocument } from "@/services/patient-documents.service";

/**
 * What registration recorded about a patient, laid out for reading.
 *
 * The Add Patient form and the intake form ask these questions; the profile and
 * the record's sidebar both show the answers from here, so a field added to the
 * form needs adding in one place to appear on both.
 */

export interface RecordDetailRow {
  label: string;
  value: string;
}

export interface RecordDetailSection {
  title: string;
  rows: RecordDetailRow[];
}

/** The permission the patient documents API checks. */
export const PATIENT_DOCUMENTS_PERMISSION = "tenant:patient.registration:documents";

const DATE_FORMAT: Intl.DateTimeFormatOptions = {
  day: "2-digit",
  month: "short",
  year: "numeric",
};

/** `2026-03-14` or an ISO timestamp → `14 Mar 2026`; blank or invalid → "". */
export function formatRecordDate(value: string | null | undefined): string {
  if (!value) return "";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? new Date(`${value}T00:00:00`)
    : new Date(value);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString("en-IN", DATE_FORMAT);
}

export function joinAddress(patient: Pick<
  PatientDetail,
  "address" | "city" | "state" | "pincode"
>): string {
  return [patient.address, patient.city, patient.state, patient.pincode]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(", ");
}

/**
 * The intake form's consents, worded as the form words them. Before an intake
 * was captured an unticked box is not a "No" — nobody asked — so it reads as
 * not recorded instead.
 */
export function consentRows(
  patient: Pick<
    PatientDetail,
    | "intakeCapturedAt"
    | "photoConsentRecord"
    | "photoConsentEducation"
    | "photoConsentMarketing"
    | "aiAssistConsent"
    | "aiRecordingConsent"
    | "intakeDeclarationAccepted"
  >,
): RecordDetailRow[] {
  const answer = (given: boolean) =>
    given ? "Given" : patient.intakeCapturedAt ? "Not given" : "Not recorded";
  return [
    { label: "Photos for medical record", value: answer(patient.photoConsentRecord) },
    { label: "Photos for education", value: answer(patient.photoConsentEducation) },
    { label: "Photos for marketing", value: answer(patient.photoConsentMarketing) },
    { label: "AI assistant in consultation", value: answer(patient.aiAssistConsent) },
    { label: "Consultation recording", value: answer(patient.aiRecordingConsent) },
    {
      label: "Declaration & data privacy",
      value: answer(patient.intakeDeclarationAccepted),
    },
  ];
}

/**
 * The "Signature" line for the intake's staff member. Saving under their own
 * login is what signs it, so it reads as an electronic signature with the time
 * it was saved. Intakes taken before staff were recorded have none.
 */
export function describeIntakeSignature(
  patient: Pick<PatientDetail, "intakeCompletedByName" | "intakeCapturedAt">,
): string {
  if (!patient.intakeCompletedByName) return "Not recorded";
  const signedAt = patient.intakeCapturedAt
    ? new Date(patient.intakeCapturedAt)
    : null;
  if (!signedAt || Number.isNaN(signedAt.getTime())) {
    return "Signed electronically";
  }
  return `Signed electronically, ${signedAt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

/** Someone registered here on a patient's mobile number, them included. */
export interface FamilyMemberOnNumber {
  id: string;
  patientNumber: string;
  fullName: string;
  familyRelation: string | null;
}

/**
 * "Spouse" alone does not say whose spouse. Relations are recorded against
 * the member the number belongs to (Self), so the row names them: "Spouse of
 * Rahul Sharma". Without a Self on the number the bare relation is all there
 * is to say.
 */
export function describeFamilyRelation(
  patientId: string,
  relation: string | null | undefined,
  family: readonly FamilyMemberOnNumber[],
): string {
  const own = relation?.trim() ?? "";
  if (!own) return "";
  const others = otherFamilyOnNumber(patientId, family);
  if (own === "Self") {
    return others.length ? "Self (number holder)" : "Self";
  }
  const holder = others.find((member) => member.familyRelation === "Self");
  if (!holder) return own;
  return own === "Other"
    ? `Related to ${holder.fullName}`
    : `${own} of ${holder.fullName}`;
}

/** The family on the number without the patient, number holder first. */
export function otherFamilyOnNumber<T extends FamilyMemberOnNumber>(
  patientId: string,
  family: readonly T[],
): T[] {
  return family
    .filter((member) => member.id !== patientId)
    .sort(
      (a, b) =>
        Number(b.familyRelation === "Self") - Number(a.familyRelation === "Self"),
    );
}

/** Drops rows with nothing in them, and sections left empty by that. */
function filled(sections: RecordDetailSection[]): RecordDetailSection[] {
  return sections
    .map((section) => ({
      ...section,
      rows: section.rows.filter((row) => row.value.trim() !== ""),
    }))
    .filter((section) => section.rows.length > 0);
}

/**
 * Every answer registration holds, grouped as the form groups them, with the
 * unanswered ones left out — the record's sidebar has no room for a column of
 * "N/A". The profile shows the full set, blanks included.
 */
export function registrationSections(
  patient: PatientDetail,
  formatPhone: (value: string) => string = (value) => value,
  family: readonly FamilyMemberOnNumber[] = [],
): RecordDetailSection[] {
  const phone = (value: string) => (value ? formatPhone(value) : "");
  const list = (values: string[]) => values.filter(Boolean).join(", ");

  return filled([
    {
      title: "Personal",
      rows: [
        { label: "Date of birth", value: formatRecordDate(patient.dateOfBirth) },
        { label: "Gender", value: patient.gender },
        { label: "Blood group", value: patient.bloodGroup },
        { label: "Occupation", value: patient.occupation },
        {
          label: "Family relation",
          value: describeFamilyRelation(patient.id, patient.familyRelation, family),
        },
      ],
    },
    {
      title: "Contact",
      rows: [
        { label: "Phone", value: phone(patient.phone) },
        { label: "Alternate no.", value: phone(patient.alternatePhone) },
        { label: "Email", value: patient.email },
        { label: "Address", value: joinAddress(patient) },
      ],
    },
    {
      title: "Emergency contact",
      rows: [
        { label: "Name", value: patient.emergencyContact },
        { label: "Relationship", value: patient.relationship },
        { label: "Phone", value: phone(patient.emergencyPhone) },
        {
          label: "Guardian",
          value: [patient.guardianName, patient.guardianRelationship]
            .filter(Boolean)
            .join(" · "),
        },
      ],
    },
    {
      title: "Intake",
      rows: [
        { label: "Heard about us", value: patient.referralSource },
        { label: "Concern", value: list(patient.concernAreas) },
        { label: "Description", value: patient.concernDetail },
        { label: "Since", value: patient.concernDuration },
        { label: "Area affected", value: patient.concernAreaAffected },
        { label: "Medical history", value: list(patient.medicalHistory) },
        { label: "Current medicines", value: list(patient.currentMedications) },
        { label: "Past treatments", value: patient.pastTreatments },
        { label: "For women", value: patient.pregnancyStatus },
        { label: "Intake taken", value: formatRecordDate(patient.intakeCapturedAt) },
        { label: "Completed by", value: patient.intakeCompletedByName },
        {
          label: "Signature",
          value: patient.intakeCompletedByName ? describeIntakeSignature(patient) : "",
        },
      ],
    },
    {
      title: "Insurance",
      rows: [
        { label: "Provider", value: patient.insuranceProvider },
        { label: "Policy no.", value: patient.policyNumber },
        { label: "Valid till", value: formatRecordDate(patient.insuranceExpiry) },
      ],
    },
    // Consents only once an intake was taken: before that every one would
    // read "Not recorded", which says nothing.
    {
      title: "Consents",
      rows: patient.intakeCapturedAt ? consentRows(patient) : [],
    },
  ]);
}

/** What kind of file a document is, for its label in the list. */
export function documentKindLabel(document: Pick<PatientDocument, "documentType">): string {
  switch (document.documentType) {
    case "EDUCATION_CANVAS":
      return "Education canvas";
    case "EXTERNAL_PRESCRIPTION":
      return "Outside prescription";
    case "EXTERNAL_LAB_REPORT":
      return "Outside lab report";
    default:
      return "Uploaded";
  }
}

/**
 * What AI read from an outside lab report, in one line for the doctor —
 * "TSH 2.1 · HbA1c 6.1". Unverified until the lab verifies it into the order.
 */
export function summariseAiReading(
  document: Pick<PatientDocument, "aiExtraction">,
): string {
  return (document.aiExtraction?.tests ?? [])
    .flatMap((test) => test.results)
    .filter((line) => String(line.value ?? "").trim() !== "")
    .map((line) => `${line.paramName} ${line.value}`)
    .join(" · ");
}

export function formatDocumentSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
