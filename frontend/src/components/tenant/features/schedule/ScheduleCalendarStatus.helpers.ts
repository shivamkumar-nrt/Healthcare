import { z } from "zod";

export const unpaidStartReasonOptions = [
  "Emergency clinical priority",
  "Doctor authorization to proceed",
  "Patient requested immediate consultation",
  "Payment gateway or billing issue",
  "Insurance or TPA approval pending",
  "other",
] as const;

export const unpaidStartReasonFormSchema = z
  .object({
    reasonOption: z.string().trim().min(1, "Please select a reason."),
    reasonOther: z.string().optional().default(""),
  })
  .superRefine((values, ctx) => {
    if (
      values.reasonOption === "other" &&
      values.reasonOther.trim().length === 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reasonOther"],
        message: "Reason is required to proceed without payment.",
      });
    }
  });

export type UnpaidStartReasonFormValues = z.input<
  typeof unpaidStartReasonFormSchema
>;

function hasPermissionSlug(
  permissionSlugs: Set<string>,
  requiredPermission: string,
): boolean {
  if (permissionSlugs.has(requiredPermission)) {
    return true;
  }

  for (const slug of permissionSlugs) {
    if (slug.endsWith(`:${requiredPermission}`)) {
      return true;
    }
  }

  return false;
}

export function canOverrideUnpaidConsultationStart(
  permissionSlugs: Set<string>,
): boolean {
  return (
    hasPermissionSlug(permissionSlugs, "tenant:finance.billing:payment") ||
    hasPermissionSlug(permissionSlugs, "tenant:opd.appointment:booking") ||
    hasPermissionSlug(permissionSlugs, "tenant:opd.consultation:emr")
  );
}

export function isUnpaidConsultationGateError(
  nextStatus: string,
  errorMessage: string,
): boolean {
  const normalizedMessage = errorMessage.toLowerCase();

  return (
    nextStatus === "Engaged" &&
    normalizedMessage.includes("invoice") &&
    normalizedMessage.includes("paid or waived")
  );
}

/**
 * Preset reasons offered when an appointment is dropped.
 *
 * Cancelling and no-showing are different events and the useful reasons differ,
 * so each gets its own list rather than one vague shared set. Both end in
 * "other" for the case the presets do not cover.
 */
export const appointmentCancellationReasonOptions = [
  "Patient requested cancellation",
  "Patient unwell / emergency",
  "Doctor unavailable",
  "Clinic closure",
  "Rescheduled to another date",
  "Duplicate booking",
  "other",
] as const;

export const appointmentNoShowReasonOptions = [
  "Patient did not arrive",
  "Patient unreachable on phone",
  "Patient arrived too late for the slot",
  "other",
] as const;

export type AppointmentDropStatus = "Cancelled" | "Not Available";

export function getAppointmentDropReasonOptions(
  status: AppointmentDropStatus,
): readonly string[] {
  return status === "Not Available"
    ? appointmentNoShowReasonOptions
    : appointmentCancellationReasonOptions;
}

export const appointmentDropReasonFormSchema = z
  .object({
    reasonOption: z.string().trim().min(1, "Please select a reason."),
    reasonOther: z.string().optional().default(""),
  })
  .superRefine((values, ctx) => {
    if (
      values.reasonOption === "other" &&
      values.reasonOther.trim().length === 0
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reasonOther"],
        message: "Reason is required.",
      });
    }
  });

export type AppointmentDropReasonFormValues = z.input<
  typeof appointmentDropReasonFormSchema
>;

/**
 * Turns the picked option plus any free text into the single string stored on
 * the appointment. Returns null when there is nothing usable, so a caller can
 * never send a blank reason the API would reject.
 */
export function resolveAppointmentDropReason(
  reasonOption: string,
  reasonOther: string | undefined,
): string | null {
  const option = reasonOption.trim();
  if (!option) {
    return null;
  }
  if (option !== "other") {
    return option;
  }
  const custom = (reasonOther ?? "").trim();
  return custom.length > 0 ? custom : null;
}
