import type { AdmissionFormField } from "../admission-form";

export interface StepDefinition<F extends string> {
  id: string;
  title: string;
  hint: string;
  /** Fields checked before leaving the step; their errors mark the step. */
  fields: readonly F[];
}

/** The New Admission flow, in the order the desk fills it in. */
export const NEW_ADMISSION_STEPS = [
  {
    id: "patient",
    title: "Patient",
    hint: "Who is being admitted",
    fields: ["patientId"],
  },
  {
    id: "admission",
    title: "Admission",
    hint: "Doctor, diagnosis & type",
    fields: [
      "admittedOn",
      "expectedDischarge",
      "admissionType",
      "departmentId",
      "doctorId",
      "provisionalDiagnosis",
      "icdCode",
      "chiefComplaints",
      "referralSource",
      "isMlc",
      "mlcNumber",
      "mlcPoliceStation",
      "mlcInformedOn",
      "mlcOfficerName",
    ],
  },
  {
    id: "bed",
    title: "Bed / Room",
    hint: "Ward, room or bed",
    fields: ["bedId"],
  },
  {
    id: "attendant",
    title: "Attendant",
    hint: "Who stays & emergency contact",
    fields: [
      "attendantName",
      "attendantPhone",
      "attendantRelationship",
      "attendantGender",
      "attendantAge",
      "attendantIdProofType",
      "attendantIdNumber",
      "attendantAddress",
      "emergencyContact",
      "emergencyPhone",
      "relationship",
    ],
  },
  {
    id: "payment",
    title: "Payment & Consent",
    hint: "Billing, deposit & consent",
    fields: [
      "paymentMode",
      "insuranceProvider",
      "policyNumber",
      "advanceDeposit",
      "consentObtained",
      "consentGivenBy",
      "consentSignerName",
      "notes",
    ],
  },
  {
    id: "review",
    title: "Review",
    hint: "Check & admit",
    fields: [],
  },
] as const satisfies readonly StepDefinition<AdmissionFormField>[];

/** The Edit Admission tabs; patient, bed and attendant are not edited here. */
export const EDIT_ADMISSION_STEPS = [
  {
    id: "clinical",
    title: "Clinical",
    hint: "Doctor, diagnosis & MLC",
    fields: [
      "admissionType",
      "expectedDischarge",
      "departmentId",
      "doctorId",
      "provisionalDiagnosis",
      "icdCode",
      "chiefComplaints",
      "referralSource",
      "isMlc",
      "mlcNumber",
      "mlcPoliceStation",
      "mlcInformedOn",
      "mlcOfficerName",
    ],
  },
  {
    id: "payment",
    title: "Payment",
    hint: "Mode, insurance & deposit",
    fields: [
      "paymentMode",
      "insuranceProvider",
      "policyNumber",
      "advanceDeposit",
      "totalCharges",
    ],
  },
  {
    id: "contact",
    title: "Contact & Notes",
    hint: "Emergency contact",
    fields: ["emergencyContact", "emergencyPhone", "relationship", "notes"],
  },
  {
    id: "review",
    title: "Review changes",
    hint: "What will be saved",
    fields: [],
  },
] as const satisfies readonly StepDefinition<string>[];

/** Index of the first step owning one of `errorFields`, or -1. */
export function firstStepWithError<F extends string>(
  steps: readonly StepDefinition<F>[],
  errorFields: readonly string[],
): number {
  return steps.findIndex((step) =>
    step.fields.some((field) => errorFields.includes(field)),
  );
}

/** Which steps currently have at least one error, by index. */
export function stepsWithErrors<F extends string>(
  steps: readonly StepDefinition<F>[],
  errorFields: readonly string[],
): Set<number> {
  const result = new Set<number>();
  steps.forEach((step, index) => {
    if (step.fields.some((field) => errorFields.includes(field))) {
      result.add(index);
    }
  });
  return result;
}

/** "a, b , ,c" → ["a", "b", "c"], the chips a complaints field holds. */
export function splitComplaints(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

/** Adds a complaint once (case-insensitive) and returns the stored string. */
export function addComplaint(value: string, complaint: string): string {
  const items = splitComplaints(value);
  const next = complaint.trim();
  if (!next || items.some((item) => item.toLowerCase() === next.toLowerCase())) {
    return items.join(", ");
  }
  return [...items, next].join(", ");
}

export function removeComplaint(value: string, complaint: string): string {
  return splitComplaints(value)
    .filter((item) => item !== complaint)
    .join(", ");
}

/** A date `days` after the given local datetime input, as YYYY-MM-DD. */
export function addDaysToDate(fromLocalDateTime: string, days: number): string {
  const base = fromLocalDateTime ? new Date(fromLocalDateTime) : new Date();
  const date = Number.isNaN(base.getTime()) ? new Date() : base;
  date.setDate(date.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Calendar days from admission to expected discharge, both counted, the way
 * bed charges count them. Null when there is no valid expected date.
 */
export function expectedStayDays(admittedOn: string, expectedDischarge: string): number | null {
  if (!admittedOn || !expectedDischarge) return null;
  const start = Date.parse(admittedOn.slice(0, 10));
  const end = Date.parse(expectedDischarge);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;
  return Math.round((end - start) / 86_400_000) + 1;
}
