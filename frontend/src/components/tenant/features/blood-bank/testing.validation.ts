import { z } from "zod";

export const RECORDABLE_RESULT_STATUSES = [
  "ACCEPTABLE",
  "REACTIVE",
  "REJECTED",
] as const;

export const testResultFormSchema = z.object({
  testType: z.string().trim().min(1, "Select the test").max(60),
  result: z
    .string()
    .trim()
    .min(1, "Result is required")
    .max(2000, "At most 2000 characters"),
  resultStatus: z.enum(RECORDABLE_RESULT_STATUSES, {
    message: "Select the outcome",
  }),
  remarks: z.string().trim().max(2000, "At most 2000 characters"),
  labReference: z.string().trim().max(80, "At most 80 characters"),
});

export type TestResultFormValues = z.infer<typeof testResultFormSchema>;

/** Used for cancelling a result and for rejecting a unit; both need 3-1000 chars. */
export const reasonSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Reason must be at least 3 characters")
    .max(1000, "Reason must be at most 1000 characters"),
});

export type ReasonValues = z.infer<typeof reasonSchema>;
