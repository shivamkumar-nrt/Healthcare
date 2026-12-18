import { z } from "zod";

export const RECORDABLE_SCREENING_RESULTS = [
  "ACCEPTABLE",
  "REACTIVE",
  "REJECTED",
] as const;

export const screeningFormSchema = z.object({
  donorId: z.string().min(1, "Donor is required"),
  bloodBankId: z.string().min(1, "Blood bank is required"),
  testType: z.string().min(1, "Test type is required"),
  sampleId: z.string().trim().max(80, "Sample id must be 80 characters or fewer"),
  screenedAt: z
    .string()
    .refine(
      (value) =>
        value === "" ||
        (!Number.isNaN(new Date(value).getTime()) &&
          new Date(value).getTime() <= Date.now() + 60_000),
      "Screened at cannot be in the future",
    ),
  remarks: z.string().trim().max(2000, "Remarks must be 2000 characters or fewer"),
});
export type ScreeningFormValues = z.infer<typeof screeningFormSchema>;

export const emptyScreeningFormValues: ScreeningFormValues = {
  donorId: "",
  bloodBankId: "",
  testType: "",
  sampleId: "",
  screenedAt: "",
  remarks: "",
};

export const SCREENING_REPORT_MAX_BYTES = 10 * 1024 * 1024;
export const SCREENING_REPORT_TYPES = [
  "application/pdf",
  "image/png",
  "image/jpeg",
] as const;

/** A `File` as the browser hands it over; kept by reference so it can be uploaded. */
function isFileLike(value: unknown): value is File {
  const candidate = value as Partial<File> | null;
  return (
    typeof candidate === "object" &&
    candidate !== null &&
    typeof candidate.name === "string" &&
    typeof candidate.size === "number" &&
    typeof candidate.type === "string"
  );
}

export const screeningResultSchema = z
  .object({
    resultStatus: z.enum(RECORDABLE_SCREENING_RESULTS, {
      message: "Select a result",
    }),
    result: z.string().trim().max(2000, "Result must be 2000 characters or fewer"),
    reportFile: z.custom<File>(isFileLike).nullable().optional(),
  })
  .superRefine((values, ctx) => {
    if (values.resultStatus !== "ACCEPTABLE" && values.result === "") {
      ctx.addIssue({
        code: "custom",
        path: ["result"],
        message: "Describe the finding for a reactive or rejected result",
      });
    }
    const file = values.reportFile;
    if (file) {
      if (
        !SCREENING_REPORT_TYPES.includes(
          file.type as (typeof SCREENING_REPORT_TYPES)[number],
        )
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["reportFile"],
          message: "Upload a PDF, PNG, or JPEG",
        });
      } else if (file.size === 0) {
        ctx.addIssue({
          code: "custom",
          path: ["reportFile"],
          message: "The selected file is empty",
        });
      } else if (file.size > SCREENING_REPORT_MAX_BYTES) {
        ctx.addIssue({
          code: "custom",
          path: ["reportFile"],
          message: "File is too large. Maximum size is 10 MB",
        });
      }
    }
  });
export type ScreeningResultValues = z.infer<typeof screeningResultSchema>;

export const screeningCancelSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, "Reason is required")
    .max(2000, "Reason must be 2000 characters or fewer"),
});
export type ScreeningCancelValues = z.infer<typeof screeningCancelSchema>;

/** A screening is only editable while open; verified and cancelled ones are immutable. */
export function screeningActions(screening: {
  resultStatus: string;
  verified: boolean;
}): { canRecordResult: boolean; canVerify: boolean; canCancel: boolean } {
  const locked = screening.verified || screening.resultStatus === "CANCELLED";
  return {
    canRecordResult: !locked,
    canVerify: !locked && screening.resultStatus !== "PENDING",
    canCancel: !locked,
  };
}

/** `datetime-local` value (local time) to an ISO instant, or undefined when blank. */
export function toIsoInstant(localValue: string): string | undefined {
  if (!localValue) return undefined;
  const date = new Date(localValue);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}
