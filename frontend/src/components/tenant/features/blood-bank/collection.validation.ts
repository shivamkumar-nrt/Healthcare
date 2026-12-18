import { z } from "zod";

const FUTURE_TOLERANCE_MS = 5 * 60_000;

export const collectionFormSchema = z.object({
  donorId: z.string().min(1, "Select a donor"),
  bloodBankId: z.string().min(1, "Select a blood bank"),
  assessmentId: z.string().min(1, "Select an eligibility assessment"),
  donationType: z.string().trim().max(60),
  collectionType: z.string().trim().max(60),
  volumeMl: z
    .string()
    .trim()
    .min(1, "Volume is required")
    .refine((value) => /^\d+$/.test(value), "Volume must be a whole number")
    .refine((value) => Number(value) >= 1, "Volume must be greater than 0")
    .refine((value) => Number(value) <= 5000, "Volume cannot exceed 5000 mL"),
  collectedAt: z
    .string()
    .min(1, "Collection time is required")
    .refine((value) => !Number.isNaN(new Date(value).getTime()), "Invalid date")
    .refine(
      (value) => new Date(value).getTime() <= Date.now() + FUTURE_TOLERANCE_MS,
      "Collection time cannot be in the future",
    ),
  equipmentReference: z.string().trim().max(120, "At most 120 characters"),
  notes: z.string().trim().max(2000, "At most 2000 characters"),
});

export type CollectionFormValues = z.infer<typeof collectionFormSchema>;

export const abortReasonSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Reason must be at least 3 characters")
    .max(1000, "Reason must be at most 1000 characters"),
});

export type AbortReasonValues = z.infer<typeof abortReasonSchema>;

export const collectionStepFields: Record<
  0 | 1 | 2,
  ReadonlyArray<keyof CollectionFormValues>
> = {
  0: ["donorId", "bloodBankId"],
  1: ["assessmentId"],
  2: [
    "donationType",
    "collectionType",
    "volumeMl",
    "collectedAt",
    "equipmentReference",
    "notes",
  ],
};

export function toCreateCollectionPayload(
  values: CollectionFormValues,
  collectorUserId?: string,
) {
  return {
    donorId: values.donorId,
    bloodBankId: values.bloodBankId,
    assessmentId: values.assessmentId,
    volumeMl: Number(values.volumeMl),
    collectedAt: new Date(values.collectedAt).toISOString(),
    ...(values.donationType ? { donationType: values.donationType } : {}),
    ...(values.collectionType ? { collectionType: values.collectionType } : {}),
    ...(collectorUserId ? { collectorUserId } : {}),
    ...(values.equipmentReference
      ? { equipmentReference: values.equipmentReference }
      : {}),
    ...(values.notes ? { notes: values.notes } : {}),
  };
}
