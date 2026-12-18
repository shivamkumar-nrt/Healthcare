/**
 * Rules for the consultation's Referral section, kept apart from React so the
 * payload and the checks are tested rather than eyeballed.
 *
 * The section only refers onward - to a doctor in this clinic (Internal) or
 * outside it (External-Out). Who is referred and by whom is the consultation's
 * own, so neither is part of the form; the server reads them.
 */
import { z } from "zod";
import type { CreateConsultationReferralPayload } from "@/services/appointments.service";

const DOCTOR_PHONE_PATTERN = /^[+0-9()\-\s]{6,32}$/;

export const CONSULTATION_REFERRAL_TYPES = ["Internal", "External-Out"] as const;
export const CONSULTATION_REFERRAL_URGENCIES = [
  "Routine",
  "Urgent",
  "Emergency",
] as const;

export function buildConsultationReferralSchema(input: {
  /** The consultation's doctor, who cannot refer the patient to themselves. */
  currentDoctorId: string | null | undefined;
  /** Today, YYYY-MM-DD: the patient cannot be seen in the past. */
  today: string;
}) {
  return z
    .object({
      referralType: z.enum(CONSULTATION_REFERRAL_TYPES),
      urgency: z.enum(CONSULTATION_REFERRAL_URGENCIES),
      targetDoctorId: z.string(),
      targetDoctorName: z.string().trim().max(255, "Name is too long"),
      targetDepartmentName: z.string().trim().max(255, "Department is too long"),
      targetHospitalName: z.string().trim().max(255, "Hospital is too long"),
      targetDoctorEmail: z.string().trim().max(320, "Email is too long"),
      targetDoctorPhone: z.string().trim(),
      targetAppointmentDate: z.string(),
      diagnosis: z.string().trim().max(2000, "Diagnosis is too long"),
      reason: z.string().trim().max(2000, "Reason is too long"),
      notes: z.string().trim().max(4000, "Notes are too long"),
    })
    .superRefine((value, ctx) => {
      if (value.referralType === "Internal") {
        if (!value.targetDoctorId) {
          ctx.addIssue({
            code: "custom",
            path: ["targetDoctorId"],
            message: "Choose the doctor to refer to",
          });
        } else if (value.targetDoctorId === input.currentDoctorId) {
          ctx.addIssue({
            code: "custom",
            path: ["targetDoctorId"],
            message: "Choose a doctor other than the consulting doctor",
          });
        }
      } else {
        if (!value.targetDoctorName) {
          ctx.addIssue({
            code: "custom",
            path: ["targetDoctorName"],
            message: "Enter the doctor's name",
          });
        }
        if (!value.targetDepartmentName) {
          ctx.addIssue({
            code: "custom",
            path: ["targetDepartmentName"],
            message: "Enter the department",
          });
        }
        if (
          value.targetDoctorEmail &&
          !z.string().email().safeParse(value.targetDoctorEmail).success
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["targetDoctorEmail"],
            message: "Enter a valid email address",
          });
        }
        if (
          value.targetDoctorPhone &&
          !DOCTOR_PHONE_PATTERN.test(value.targetDoctorPhone)
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["targetDoctorPhone"],
            message: "Enter a valid phone number",
          });
        }
      }
      if (value.targetAppointmentDate && value.targetAppointmentDate < input.today) {
        ctx.addIssue({
          code: "custom",
          path: ["targetAppointmentDate"],
          message: "The date cannot be in the past",
        });
      }
    });
}

export type ConsultationReferralFormValues = z.infer<
  ReturnType<typeof buildConsultationReferralSchema>
>;

export function emptyConsultationReferral(
  diagnosis = "",
): ConsultationReferralFormValues {
  return {
    referralType: "Internal",
    urgency: "Routine",
    targetDoctorId: "",
    targetDoctorName: "",
    targetDepartmentName: "",
    targetHospitalName: "",
    targetDoctorEmail: "",
    targetDoctorPhone: "",
    targetAppointmentDate: "",
    diagnosis,
    reason: "",
    notes: "",
  };
}

/** The consultation's diagnoses as one line: "Psoriasis (L40.0); Eczema". */
export function formatReferralDiagnosis(
  diagnoses: Array<{ code?: string | null; description?: string | null }>,
): string {
  return diagnoses
    .map((item) => {
      const description = item.description?.trim() ?? "";
      const code = item.code?.trim() ?? "";
      if (description && code && !description.includes(code)) {
        return `${description} (${code})`;
      }
      return description || code;
    })
    .filter(Boolean)
    .join("; ");
}

/**
 * What is sent: only the fields of the chosen type, blanks left out. The
 * target department of an internal referral is the picked doctor's own.
 */
export function buildConsultationReferralPayload(
  values: ConsultationReferralFormValues,
  targetDoctor: { departmentId?: string | null } | null,
): CreateConsultationReferralPayload {
  const optional = (value: string) => value.trim() || undefined;
  return {
    referralType: values.referralType,
    urgency: values.urgency,
    diagnosis: optional(values.diagnosis),
    reason: optional(values.reason),
    notes: optional(values.notes),
    targetAppointmentDate: optional(values.targetAppointmentDate),
    ...(values.referralType === "Internal"
      ? {
          targetDoctorId: values.targetDoctorId,
          targetDepartmentId: targetDoctor?.departmentId || undefined,
        }
      : {
          targetDoctorName: optional(values.targetDoctorName),
          targetDepartmentName: optional(values.targetDepartmentName),
          targetHospitalName: optional(values.targetHospitalName),
          targetDoctorEmail: optional(values.targetDoctorEmail),
          targetDoctorPhone: optional(values.targetDoctorPhone),
        }),
  };
}

/**
 * The form field an API refusal is about, so the message lands under it;
 * null when it is about the referral as a whole.
 */
export function referralErrorField(
  message: string,
): keyof ConsultationReferralFormValues | null {
  const lower = message.toLowerCase();
  if (lower.includes("email")) return "targetDoctorEmail";
  if (lower.includes("phone")) return "targetDoctorPhone";
  if (lower.includes("appointment date") || lower.includes("past")) {
    return "targetAppointmentDate";
  }
  if (lower.includes("must be different") || lower.includes("target doctor")) {
    return "targetDoctorId";
  }
  return null;
}

/** "Dr. Mehta · Cardiology" or "Dr. Nair · Cardiology · Manipal Hospital". */
export function describeReferralTarget(referral: {
  referredTo?: string | null;
  referredToDept?: string | null;
  referredToHospital?: string | null;
}): string {
  return [referral.referredTo, referral.referredToDept, referral.referredToHospital]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join(" · ");
}

/**
 * A warning (not a block) for an internal referral: the referred doctor does
 * not work on the chosen date, or every slot that day is taken. Reads the
 * same availability the booking screens use; `error` is the message when that
 * call was refused. A failed check for any other reason says nothing.
 */
export function describeReferralDoctorAvailability(
  result: { slots: Array<{ isAvailable: boolean }> } | { error: string },
): string | null {
  if ("error" in result) {
    return /no active schedule/i.test(result.error)
      ? "The selected doctor is not scheduled on this date."
      : null;
  }
  if (result.slots.length === 0) {
    return "The selected doctor is not scheduled on this date.";
  }
  return result.slots.some((slot) => slot.isAvailable)
    ? null
    : "The selected doctor has no free slots on this date.";
}
