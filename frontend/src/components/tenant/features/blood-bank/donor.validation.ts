import { z } from "zod";
import { BLOOD_GROUPS, todayLocalDate } from "./blood-bank.helpers";

export const DONOR_GENDERS = ["Male", "Female", "Other"] as const;

const MIN_BIRTH_DATE = "1900-01-01";
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value: string): boolean {
  if (!DATE_ONLY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

/** `today` is injectable so the rule is testable without a clock. */
export function validateDateOfBirth(
  value: string,
  today: string = todayLocalDate(),
): string | null {
  if (!value) return "Date of birth is required";
  if (!isRealDate(value)) return "Enter a valid date of birth";
  if (value >= today) return "Date of birth must be in the past";
  if (value < MIN_BIRTH_DATE) return "Date of birth is not plausible";
  return null;
}

export const donorFormSchema = z
  .object({
    patientId: z.string(),
    fullName: z
      .string()
      .trim()
      .min(1, "Full name is required")
      .max(160, "Full name must be 160 characters or fewer"),
    dateOfBirth: z.string(),
    gender: z.string().min(1, "Gender is required"),
    bloodGroup: z.string(),
    contactNumber: z
      .string()
      .trim()
      .max(30, "Contact number must be 30 characters or fewer")
      .refine(
        (value) => value === "" || /^[+\d][\d\s\-()]{5,}$/.test(value),
        "Enter a valid contact number",
      ),
    address: z
      .string()
      .trim()
      .max(1000, "Address must be 1000 characters or fewer"),
    notes: z.string().trim().max(2000, "Notes must be 2000 characters or fewer"),
  })
  .superRefine((values, ctx) => {
    const dobError = validateDateOfBirth(values.dateOfBirth);
    if (dobError) {
      ctx.addIssue({ code: "custom", path: ["dateOfBirth"], message: dobError });
    }
    if (!(BLOOD_GROUPS as readonly string[]).includes(values.bloodGroup)) {
      ctx.addIssue({
        code: "custom",
        path: ["bloodGroup"],
        message: "Blood group is required",
      });
    }
  });

export type DonorFormValues = z.infer<typeof donorFormSchema>;

export const emptyDonorFormValues: DonorFormValues = {
  patientId: "",
  fullName: "",
  dateOfBirth: "",
  gender: "",
  bloodGroup: "",
  contactNumber: "",
  address: "",
  notes: "",
};

export const DONOR_FORM_FIELDS = [
  "fullName",
  "dateOfBirth",
  "gender",
  "bloodGroup",
  "contactNumber",
  "address",
  "notes",
] as const;

type DonorPayloadBase = {
  fullName: string;
  dateOfBirth: string;
  gender: string;
  bloodGroup: (typeof BLOOD_GROUPS)[number];
  contactNumber: string | null;
  address: string | null;
  notes: string | null;
};

/** Empty optional text is sent as null so edits can clear a value. */
export function toDonorPayload(
  values: DonorFormValues,
): DonorPayloadBase & { patientId?: string } {
  return {
    ...(values.patientId ? { patientId: values.patientId } : {}),
    fullName: values.fullName.trim(),
    dateOfBirth: values.dateOfBirth,
    gender: values.gender,
    bloodGroup: values.bloodGroup as DonorPayloadBase["bloodGroup"],
    contactNumber: values.contactNumber.trim() || null,
    address: values.address.trim() || null,
    notes: values.notes.trim() || null,
  };
}

export interface PatientPrefillSource {
  id: string;
  name: string;
  dateOfBirth: string;
  gender: string;
  bloodGroup: string;
}

/** Maps a patient onto donor form fields; unknown gender or blood group stays blank for the user to choose. */
export function donorValuesFromPatient(
  patient: PatientPrefillSource,
): Pick<
  DonorFormValues,
  "patientId" | "fullName" | "dateOfBirth" | "gender" | "bloodGroup"
> {
  const gender = DONOR_GENDERS.find(
    (candidate) =>
      candidate.toLowerCase() === (patient.gender ?? "").trim().toLowerCase(),
  );
  const group = (patient.bloodGroup ?? "").trim().toUpperCase();
  return {
    patientId: patient.id,
    fullName: patient.name ?? "",
    dateOfBirth: /^\d{4}-\d{2}-\d{2}/.test(patient.dateOfBirth ?? "")
      ? patient.dateOfBirth.slice(0, 10)
      : "",
    gender: gender ?? "",
    bloodGroup: (BLOOD_GROUPS as readonly string[]).includes(group) ? group : "",
  };
}
