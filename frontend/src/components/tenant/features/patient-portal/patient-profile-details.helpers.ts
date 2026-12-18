import type {
  PatientPortalAppointment,
  PatientPortalClinic,
  PatientPortalData,
  PatientPortalRecord,
} from "@/services/patient-portal.service";
import {
  consentRows,
  describeIntakeSignature,
  formatRecordDate,
} from "@/components/tenant/features/patients/patient-record-details.helpers";

/**
 * The read-only half of the portal profile: what the clinic recorded at
 * registration and on the intake form, shown to the patient the way the
 * clinic's own View Profile shows it. Nothing here is editable by the patient;
 * the editable fields stay in the profile's own sections.
 */

export interface PortalDetailField {
  label: string;
  value: string;
  /** A list rendered as chips rather than one line. */
  items?: string[];
}

export interface PortalDetailSection {
  title: string;
  fields: PortalDetailField[];
}

type PortalPatient = PatientPortalData["patient"];

/**
 * The patient's age in years from a `YYYY-MM-DD` date of birth, worked out as
 * the clinic's registration form does ("Age: 34 years"); empty when there is
 * no usable date. A baby under one reads "0 years" - the profile used to test
 * `age` for truthiness, so a newborn showed "Not added".
 */
export function formatPortalAge(
  dateOfBirth: string | null | undefined,
  today: Date = new Date(),
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateOfBirth?.trim() ?? "");
  if (!match) return "";
  const [year, month, day] = match.slice(1).map(Number);
  let age = today.getFullYear() - year;
  const beforeBirthday =
    today.getMonth() + 1 < month ||
    (today.getMonth() + 1 === month && today.getDate() < day);
  if (beforeBirthday) age -= 1;
  if (!Number.isFinite(age) || age < 0) return "";
  return `${age} ${age === 1 ? "year" : "years"}`;
}

/** The clinic's statuses that count as a visit, as the clinic counts them. */
const COUNTED_VISIT_STATUSES = new Set(["in_consultation", "completed"]);

export function countPortalVisits(
  appointments: Pick<PatientPortalAppointment, "clinicStatus" | "status">[],
): number {
  return appointments.filter((appointment) =>
    COUNTED_VISIT_STATUSES.has(
      (appointment.clinicStatus ?? appointment.status ?? "").toLowerCase(),
    ),
  ).length;
}

/**
 * The doctor the clinic shows as primary: the one recorded on the patient,
 * otherwise whoever saw them most recently.
 */
export function portalPrimaryDoctor(
  patient: Pick<PortalPatient, "primaryDoctor">,
  appointments: Pick<
    PatientPortalAppointment,
    "doctorName" | "date" | "clinicStatus" | "status"
  >[],
): string {
  if (patient.primaryDoctor.trim()) return patient.primaryDoctor.trim();
  const seen = appointments
    .filter((appointment) =>
      COUNTED_VISIT_STATUSES.has(
        (appointment.clinicStatus ?? appointment.status ?? "").toLowerCase(),
      ),
    )
    .sort((left, right) => right.date.localeCompare(left.date));
  return seen[0]?.doctorName?.trim() ?? "";
}

export function portalDetailSections(
  patient: PortalPatient,
  context: {
    clinics: Pick<PatientPortalClinic, "name">[];
    appointments: Pick<
      PatientPortalAppointment,
      "doctorName" | "date" | "clinicStatus" | "status"
    >[];
  },
): PortalDetailSection[] {
  const clinicNames = context.clinics
    .map((clinic) => clinic.name.trim())
    .filter(Boolean)
    .join(", ");

  return [
    {
      title: "Your Clinic",
      fields: [
        { label: "Clinic", value: clinicNames },
        { label: "Branch", value: patient.branch },
        { label: "Registered on", value: formatRecordDate(patient.registeredDate) },
        {
          label: "Primary doctor",
          value: portalPrimaryDoctor(patient, context.appointments),
        },
        {
          label: "Total visits",
          value: String(countPortalVisits(context.appointments)),
        },
        { label: "Intake completed by", value: patient.intakeCompletedByName },
        {
          label: "Signature",
          value: patient.intakeCompletedByName
            ? describeIntakeSignature(patient)
            : "",
        },
      ],
    },
    {
      title: "Intake",
      fields: [
        { label: "Heard about us", value: patient.referralSource },
        {
          label: "Main area of concern",
          value: patient.concernAreas.join(", "),
          items: patient.concernAreas,
        },
        { label: "Description", value: patient.concernDetail },
        { label: "Since", value: patient.concernDuration },
        { label: "Area affected", value: patient.concernAreaAffected },
        { label: "Past treatments", value: patient.pastTreatments },
        { label: "For women", value: patient.pregnancyStatus },
        { label: "Intake taken", value: formatRecordDate(patient.intakeCapturedAt) },
      ],
    },
    {
      title: "Consents",
      fields: consentRows(patient).map((row) => ({
        label: row.label,
        value: row.value,
      })),
    },
  ];
}

/** The files on the patient's record, from the portal's records list. */
export function portalDocuments(
  records: PatientPortalRecord[],
): PatientPortalRecord[] {
  return records.filter(
    (record) =>
      (record.type === "Document" || record.type === "Education Canvas") &&
      Boolean(record.fileUrl),
  );
}
