import type { UseFormSetError } from "react-hook-form";
import { z } from "zod";
import { isPhoneValidForCurrency } from "@/lib/phone-format";
import type { IpdAttendantIdProofType } from "@/services/ipd-admissions.service";

export const emptyForm = {
  patientId: "",
  admittedOn: "",
  expectedDischarge: "",
  admissionType: "",
  departmentId: "",
  doctorId: "",
  ward: "",
  bedId: "",
  provisionalDiagnosis: "",
  icdCode: "",
  chiefComplaints: "",
  referralSource: "",
  isMlc: false,
  mlcNumber: "",
  mlcPoliceStation: "",
  mlcInformedOn: "",
  mlcOfficerName: "",
  paymentMode: "",
  insuranceProvider: "",
  policyNumber: "",
  advanceDeposit: "",
  emergencyContact: "",
  emergencyPhone: "",
  relationship: "",
  notes: "",
  attendantName: "",
  attendantPhone: "",
  attendantRelationship: "",
  attendantGender: "",
  attendantAge: "",
  attendantIdProofType: "",
  attendantIdNumber: "",
  attendantAddress: "",
  consentObtained: false,
  consentGivenBy: "",
  consentSignerName: "",
};

export type AdmissionFormField = keyof typeof emptyForm;
/** The fields a text input or select writes — everything but the two toggles. */
export type AdmissionTextField = Exclude<
  AdmissionFormField,
  "isMlc" | "consentObtained"
>;

/**
 * Each ID document's number format, checked after stripping spaces and hyphens
 * and upper-casing. Mirrors the backend's `attendant-id-proof.ts`.
 */
const ID_NUMBER_PATTERNS: Record<IpdAttendantIdProofType, RegExp> = {
  Aadhaar: /^[2-9][0-9]{11}$/,
  PAN: /^[A-Z]{5}[0-9]{4}[A-Z]$/,
  "Voter ID": /^[A-Z]{3}[0-9]{7}$/,
  "Driving Licence": /^[A-Z0-9]{10,20}$/,
  Passport: /^[A-Z][0-9]{7}$/,
};

const ID_NUMBER_HINTS: Record<IpdAttendantIdProofType, string> = {
  Aadhaar: "Enter the 12-digit Aadhaar number",
  PAN: "Enter a PAN like ABCDE1234F",
  "Voter ID": "Enter a Voter ID like ABC1234567",
  "Driving Licence": "Enter the licence number (10–20 letters and digits)",
  Passport: "Enter a passport number like K1234567",
};

export function isValidIdNumber(type: string, raw: string): boolean {
  const pattern = ID_NUMBER_PATTERNS[type as IpdAttendantIdProofType];
  return !!pattern && pattern.test(raw.replace(/[\s-]/g, "").toUpperCase());
}

/** Mirrors `CreateAdmissionDto`'s rules so most mistakes never reach the API. */
export function createAdmissionSchema(phoneCurrency: string) {
  return z
    .object({
      patientId: z.string().min(1, "Search for and select a patient first"),
      admittedOn: z
        .string()
        .min(1, "Select the admission date and time")
        .refine(
          (value) => !Number.isNaN(new Date(value).getTime()),
          "Enter a valid admission date and time",
        ),
      expectedDischarge: z
        .string()
        .refine(
          (value) => !value || !Number.isNaN(new Date(value).getTime()),
          "Enter a valid date",
        ),
      admissionType: z.string().min(1, "Select an admission type"),
      departmentId: z.string(),
      doctorId: z.string().min(1, "Select the admitting doctor"),
      ward: z.string(),
      bedId: z.string().min(1, "Select a bed"),
      provisionalDiagnosis: z
        .string()
        .trim()
        .min(1, "Enter a provisional diagnosis"),
      icdCode: z.string(),
      chiefComplaints: z.string(),
      referralSource: z.string(),
      isMlc: z.boolean(),
      mlcNumber: z.string(),
      mlcPoliceStation: z.string(),
      mlcInformedOn: z
        .string()
        .refine(
          (value) => !value || !Number.isNaN(new Date(value).getTime()),
          "Enter a valid date and time",
        ),
      mlcOfficerName: z.string(),
      paymentMode: z.string().min(1, "Select a payment mode"),
      insuranceProvider: z.string(),
      policyNumber: z.string(),
      advanceDeposit: z
        .string()
        .refine(
          (value) =>
            !value || (Number.isFinite(Number(value)) && Number(value) >= 0),
          "Enter a valid deposit amount",
        ),
      emergencyContact: z
        .string()
        .trim()
        .min(1, "Enter an emergency contact name"),
      emergencyPhone: z
        .string()
        .refine(
          (value) => isPhoneValidForCurrency(value, phoneCurrency),
          "Enter a valid emergency contact phone number",
        ),
      relationship: z.string(),
      notes: z.string(),
      attendantName: z.string().trim().min(1, "Enter the attendant's name"),
      attendantPhone: z
        .string()
        .refine(
          (value) => isPhoneValidForCurrency(value, phoneCurrency),
          "Enter a valid attendant phone number",
        ),
      attendantRelationship: z.string().min(1, "Select the relationship"),
      attendantGender: z.string().min(1, "Select the gender"),
      attendantAge: z
        .string()
        .min(1, "Enter the age")
        .refine((value) => {
          const age = Number(value);
          return Number.isInteger(age) && age >= 1 && age <= 120;
        }, "Enter an age between 1 and 120"),
      attendantIdProofType: z.string().min(1, "Select an ID proof type"),
      attendantIdNumber: z.string().trim().min(1, "Enter the ID number"),
      attendantAddress: z
        .string()
        .trim()
        .min(1, "Enter the attendant's address"),
      consentObtained: z
        .boolean()
        .refine(Boolean, "General admission consent must be obtained"),
      consentGivenBy: z.string().min(1, "Select who gave consent"),
      consentSignerName: z
        .string()
        .trim()
        .min(1, "Enter the name of the person signing consent"),
    })
    .superRefine((values, ctx) => {
      // Compared as dates: discharge on the day of admission is allowed.
      if (
        values.expectedDischarge &&
        values.admittedOn &&
        values.expectedDischarge < values.admittedOn.slice(0, 10)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["expectedDischarge"],
          message: "Expected discharge can't be before admission",
        });
      }
      if (values.isMlc) {
        if (!values.mlcNumber.trim()) {
          ctx.addIssue({
            code: "custom",
            path: ["mlcNumber"],
            message: "Enter the MLC number",
          });
        }
        if (!values.mlcPoliceStation.trim()) {
          ctx.addIssue({
            code: "custom",
            path: ["mlcPoliceStation"],
            message: "Enter the police station",
          });
        }
      }
      // Only once both are filled — an empty number already has its own message.
      if (
        values.attendantIdProofType &&
        values.attendantIdNumber &&
        !isValidIdNumber(values.attendantIdProofType, values.attendantIdNumber)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["attendantIdNumber"],
          message:
            ID_NUMBER_HINTS[
              values.attendantIdProofType as IpdAttendantIdProofType
            ] ?? "Enter a valid ID number",
        });
      }
    });
}

export type AdmissionFormValues = z.infer<
  ReturnType<typeof createAdmissionSchema>
>;

/**
 * Puts an API rejection on the field it is about. The API answers with a
 * message, not a field map, so the subject of the message decides the field.
 */
export function mapServerError(
  message: string,
  setError: UseFormSetError<AdmissionFormValues>,
): boolean {
  const field = serverErrorField(message);
  if (!field) return false;
  setError(field, { type: "server", message });
  return true;
}

/** The form field an API message is about, or null when it names none. */
export function serverErrorField(message: string): AdmissionFormField | null {
  const lowered = message.toLowerCase().replace(/[\s.]/g, "");
  // Most specific first: attendant messages also name "phone", "relationship"…
  // and the consent-giver message lists "Patient, Attendant".
  const rules: Array<[string, AdmissionFormField]> = [
    ["consentobtained", "consentObtained"],
    ["consentgivenby", "consentGivenBy"],
    ["consentsignername", "consentSignerName"],
    ["mlcnumber", "mlcNumber"],
    ["mlcpolicestation", "mlcPoliceStation"],
    ["mlcinformedon", "mlcInformedOn"],
    ["mlcofficername", "mlcOfficerName"],
    ["attendantidnumber", "attendantIdNumber"],
    ["attendantidprooftype", "attendantIdProofType"],
    ["attendantphone", "attendantPhone"],
    ["attendantrelationship", "attendantRelationship"],
    ["attendantgender", "attendantGender"],
    ["attendantage", "attendantAge"],
    ["attendantaddress", "attendantAddress"],
    ["attendant", "attendantName"],
    ["patient", "patientId"],
    ["bed", "bedId"],
    ["doctor", "doctorId"],
    ["department", "departmentId"],
    ["emergencyphone", "emergencyPhone"],
    ["emergencycontact", "emergencyContact"],
    ["diagnosis", "provisionalDiagnosis"],
    ["admittedon", "admittedOn"],
    ["deposit", "advanceDeposit"],
  ];
  return rules.find(([needle]) => lowered.includes(needle))?.[1] ?? null;
}
