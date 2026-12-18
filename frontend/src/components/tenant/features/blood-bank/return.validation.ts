import { z } from "zod";

export const RETURN_OUTCOMES = [
  "AVAILABLE",
  "QUARANTINE",
  "DISPOSAL_PENDING",
] as const;
export type ReturnOutcome = (typeof RETURN_OUTCOMES)[number];

export const returnCreateSchema = z.object({
  issueId: z.string().min(1, "Select an issued unit"),
  reason: z.string().min(1, "Select a return reason"),
  condition: z
    .string()
    .trim()
    .max(2000, "Condition must be 2000 characters or fewer"),
  remarks: z
    .string()
    .trim()
    .max(2000, "Remarks must be 2000 characters or fewer"),
});
export type ReturnCreateValues = z.infer<typeof returnCreateSchema>;

export const returnEvaluateSchema = z
  .object({
    outcome: z.enum(RETURN_OUTCOMES, { message: "Select an outcome" }),
    evaluation: z
      .string()
      .trim()
      .min(3, "Enter the evaluation findings (at least 3 characters)")
      .max(4000, "Evaluation must be 4000 characters or fewer"),
    disposalReasonCode: z.string(),
    disposalCategory: z
      .string()
      .trim()
      .max(60, "Category must be 60 characters or fewer"),
  })
  .superRefine((values, ctx) => {
    if (values.outcome === "DISPOSAL_PENDING" && !values.disposalReasonCode) {
      ctx.addIssue({
        code: "custom",
        path: ["disposalReasonCode"],
        message: "Select a disposal reason",
      });
    }
  });
export type ReturnEvaluateValues = z.infer<typeof returnEvaluateSchema>;
