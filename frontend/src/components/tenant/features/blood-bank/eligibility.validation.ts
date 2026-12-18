import { z } from "zod";
import { todayLocalDate } from "./blood-bank.helpers";

export const ASSESSMENT_STATUSES = [
  "ELIGIBLE",
  "TEMPORARILY_DEFERRED",
  "PERMANENTLY_DEFERRED",
  "PENDING_REVIEW",
] as const;
export type AssessmentStatus = (typeof ASSESSMENT_STATUSES)[number];

export function isDeferral(status: string): boolean {
  return status === "TEMPORARILY_DEFERRED" || status === "PERMANENTLY_DEFERRED";
}

/** `today` is injectable so the rule is testable without a clock. */
export function createAssessmentSchema(today: () => string = todayLocalDate) {
  return z
    .object({
      donorId: z.string().min(1, "Donor is required"),
      bloodBankId: z.string().min(1, "Blood bank is required"),
      donationType: z.string(),
      status: z.enum(ASSESSMENT_STATUSES, { message: "Select a status" }),
      reason: z
        .string()
        .trim()
        .max(2000, "Reason must be 2000 characters or fewer"),
      deferredUntil: z.string(),
      screeningIds: z.array(z.string()).max(50, "Select at most 50 screenings"),
      notes: z.string().trim().max(2000, "Notes must be 2000 characters or fewer"),
    })
    .superRefine((values, ctx) => {
      if (isDeferral(values.status) && values.reason === "") {
        ctx.addIssue({
          code: "custom",
          path: ["reason"],
          message: "A reason is required for a deferral",
        });
      }
      if (values.status === "TEMPORARILY_DEFERRED") {
        if (!values.deferredUntil) {
          ctx.addIssue({
            code: "custom",
            path: ["deferredUntil"],
            message: "Deferred-until date is required for a temporary deferral",
          });
        } else if (values.deferredUntil <= today()) {
          ctx.addIssue({
            code: "custom",
            path: ["deferredUntil"],
            message: "Deferred-until date must be in the future",
          });
        }
      }
    });
}

export const assessmentFormSchema = createAssessmentSchema();
export type AssessmentFormValues = z.infer<typeof assessmentFormSchema>;

export const emptyAssessmentFormValues: AssessmentFormValues = {
  donorId: "",
  bloodBankId: "",
  donationType: "",
  status: "PENDING_REVIEW",
  reason: "",
  deferredUntil: "",
  screeningIds: [],
  notes: "",
};

export function toAssessmentPayload(values: AssessmentFormValues) {
  return {
    donorId: values.donorId,
    bloodBankId: values.bloodBankId,
    status: values.status,
    ...(values.donationType ? { donationType: values.donationType } : {}),
    ...(values.reason.trim() ? { reason: values.reason.trim() } : {}),
    ...(values.notes.trim() ? { notes: values.notes.trim() } : {}),
    ...(values.status === "TEMPORARILY_DEFERRED" && values.deferredUntil
      ? { deferredUntil: values.deferredUntil }
      : {}),
    ...(values.screeningIds.length > 0
      ? { screeningIds: values.screeningIds }
      : {}),
  };
}
