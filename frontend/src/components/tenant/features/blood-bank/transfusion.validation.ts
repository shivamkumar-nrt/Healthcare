import { z } from "zod";

const FUTURE_TOLERANCE_MS = 5 * 60_000;

/** `datetime-local` value (no zone) that is not meaningfully in the future. */
function notInFuture(value: string): boolean {
  const time = new Date(value).getTime();
  return !Number.isNaN(time) && time <= Date.now() + FUTURE_TOLERANCE_MS;
}

const optionalPastDateTime = z
  .string()
  .refine((value) => value === "" || notInFuture(value), {
    message: "Date and time cannot be in the future",
  });

export const transfusionStartSchema = z.object({
  issueId: z.string().min(1, "Select an issued unit"),
  startedAt: optionalPastDateTime,
  remarks: z
    .string()
    .trim()
    .max(2000, "Remarks must be 2000 characters or fewer"),
});
export type TransfusionStartValues = z.infer<typeof transfusionStartSchema>;

const readingField = z
  .string()
  .trim()
  .refine((value) => value === "" || Number.isFinite(Number(value)), {
    message: "Enter a number",
  })
  .refine((value) => value === "" || Number(value) >= 0, {
    message: "Cannot be negative",
  });

/**
 * Free-form vitals. Only the shape is checked (a number is a number); the UI
 * deliberately carries no clinical thresholds, interpretation is the clinician's.
 */
export const observationSchema = z
  .object({
    temperature: readingField,
    pulse: readingField,
    bloodPressure: z
      .string()
      .trim()
      .max(20, "Blood pressure must be 20 characters or fewer"),
    respiratoryRate: readingField,
    spo2: readingField,
    note: z.string().trim().max(1000, "Note must be 1000 characters or fewer"),
    recordedAt: optionalPastDateTime,
  })
  .superRefine((values, ctx) => {
    const hasReading = [
      values.temperature,
      values.pulse,
      values.bloodPressure,
      values.respiratoryRate,
      values.spo2,
      values.note,
    ].some((value) => value.trim() !== "");
    if (!hasReading) {
      ctx.addIssue({
        code: "custom",
        path: ["note"],
        message: "Enter at least one reading or a note",
      });
    }
  });
export type ObservationFormValues = z.infer<typeof observationSchema>;

export const transfusionStopSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Enter a reason of at least 3 characters")
    .max(1000, "Reason must be 1000 characters or fewer"),
});
export type TransfusionStopValues = z.infer<typeof transfusionStopSchema>;
