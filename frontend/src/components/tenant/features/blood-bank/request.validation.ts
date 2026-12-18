import { z } from "zod";
import { isBloodGroup } from "./blood-bank.helpers";
import { ENCOUNTER_TYPES } from "./request.helpers";

/** A clock skew allowance so "now" typed a moment ago is not rejected. */
const PAST_TOLERANCE_MS = 60_000;

/** `now` is injectable so the "not in the past" rule is testable. */
export function buildRequestFormSchema(now: () => number = Date.now) {
  return z.object({
    patientId: z.string().min(1, "Select a patient"),
    encounterType: z
      .string()
      .refine(
        (value) =>
          value === "" || (ENCOUNTER_TYPES as readonly string[]).includes(value),
        "Select a valid encounter type",
      ),
    encounterId: z.string().trim().max(64, "At most 64 characters"),
    bloodBankId: z.string(),
    departmentId: z.string(),
    wardName: z.string().trim().max(80, "At most 80 characters"),
    bedLabel: z.string().trim().max(40, "At most 40 characters"),
    doctorUserId: z.string(),
    componentCode: z.string().min(1, "Select a component"),
    bloodGroup: z
      .string()
      .min(1, "Select a blood group")
      .refine((value): boolean => isBloodGroup(value), "Select a valid blood group"),
    quantity: z
      .string()
      .trim()
      .min(1, "Quantity is required")
      .refine((value) => /^\d+$/.test(value), "Quantity must be a whole number")
      .refine((value) => Number(value) >= 1, "Quantity must be at least 1"),
    priority: z.string().min(1, "Select a priority"),
    requiredAt: z
      .string()
      .min(1, "Required date and time is required")
      .refine((value) => !Number.isNaN(new Date(value).getTime()), "Invalid date")
      .refine(
        (value) => new Date(value).getTime() >= now() - PAST_TOLERANCE_MS,
        "Required time cannot be in the past",
      ),
    clinicalIndication: z.string().trim().max(2000, "At most 2000 characters"),
    notes: z.string().trim().max(2000, "At most 2000 characters"),
    submit: z.boolean(),
  });
}

export const requestFormSchema = buildRequestFormSchema();
export type RequestFormValues = z.infer<typeof requestFormSchema>;

/** Cancel, reject and release all take the same 3-1000 character reason. */
export const reasonSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Reason must be at least 3 characters")
    .max(1000, "Reason must be at most 1000 characters"),
});
export type ReasonValues = z.infer<typeof reasonSchema>;

type EncounterType = (typeof ENCOUNTER_TYPES)[number];

function optional(value: string): string | undefined {
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function toEncounterType(value: string): EncounterType | undefined {
  return (ENCOUNTER_TYPES as readonly string[]).includes(value)
    ? (value as EncounterType)
    : undefined;
}

export function toCreateRequestPayload(
  values: RequestFormValues,
  idempotencyKey: string,
) {
  return {
    patientId: values.patientId,
    encounterType: toEncounterType(values.encounterType),
    encounterId: optional(values.encounterId),
    departmentId: optional(values.departmentId),
    bloodBankId: optional(values.bloodBankId),
    wardName: optional(values.wardName),
    bedLabel: optional(values.bedLabel),
    doctorUserId: optional(values.doctorUserId),
    componentCode: values.componentCode,
    bloodGroup: values.bloodGroup,
    quantity: Number(values.quantity),
    priority: values.priority,
    requiredAt: new Date(values.requiredAt).toISOString(),
    clinicalIndication: optional(values.clinicalIndication),
    notes: optional(values.notes),
    submit: values.submit,
    idempotencyKey,
  };
}

/** Patient, submit flag and idempotency key cannot change on a draft. */
export function toUpdateRequestPayload(values: RequestFormValues) {
  return {
    encounterType: toEncounterType(values.encounterType),
    encounterId: values.encounterId,
    departmentId: optional(values.departmentId),
    bloodBankId: optional(values.bloodBankId),
    wardName: values.wardName,
    bedLabel: values.bedLabel,
    doctorUserId: optional(values.doctorUserId),
    componentCode: values.componentCode,
    bloodGroup: values.bloodGroup,
    quantity: Number(values.quantity),
    priority: values.priority,
    requiredAt: new Date(values.requiredAt).toISOString(),
    clinicalIndication: values.clinicalIndication,
    notes: values.notes,
  };
}
