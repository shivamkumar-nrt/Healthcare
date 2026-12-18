import { z } from "zod";
import { BLOOD_GROUPS } from "./blood-bank.helpers";
import {
  INTERVAL_UNITS,
  MASTER_TYPES,
  parseNullableNumber,
  reasonClassesFor,
} from "./settings.helpers";

const isBloodGroupName = (value: string) =>
  (BLOOD_GROUPS as readonly string[]).includes(value);

/** Blank means "not configured"; otherwise a number of 0 or more. */
const nullableNonNegative = (label: string, integer = false) =>
  z
    .string()
    .trim()
    .refine((value) => {
      if (value === "") return true;
      const number = Number(value);
      return (
        Number.isFinite(number) &&
        number >= 0 &&
        (!integer || Number.isInteger(number))
      );
    }, `${label} must be ${integer ? "a whole number" : "a number"} of 0 or more, or left blank`);

export const settingsFormSchema = z.object({
  nearExpiryHours: nullableNonNegative("Near-expiry window"),
  criticalStockThreshold: nullableNonNegative("Critical stock threshold", true),
  reservationExpiryHours: nullableNonNegative("Reservation expiry"),
  assessmentValidityHours: nullableNonNegative("Assessment validity"),
  requiredScreeningTestTypes: z.array(z.string()).max(50),
  requiredUnitTestTypes: z.array(z.string()).max(50),
  compatibilityMatrix: z
    .record(z.string(), z.array(z.string()))
    .nullable()
    .superRefine((matrix, ctx) => {
      if (!matrix) return;
      for (const [recipient, donors] of Object.entries(matrix)) {
        if (!isBloodGroupName(recipient) || !donors.every(isBloodGroupName)) {
          ctx.addIssue({
            code: "custom",
            message: `"${recipient}" has an invalid blood group`,
          });
        }
      }
    }),
  disposalRequireDistinctApprover: z.boolean(),
  disposalRequireDistinctDisposer: z.boolean(),
  unitNumberPrefix: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{1,8}$/, "Prefix must be 1-8 characters of A-Z or 0-9"),
});

export type SettingsFormValues = z.infer<typeof settingsFormSchema>;

export interface SettingsFormSource {
  nearExpiryHours: number | null;
  criticalStockThreshold: number | null;
  reservationExpiryHours: number | null;
  assessmentValidityHours: number | null;
  requiredScreeningTestTypes: string[];
  requiredUnitTestTypes: string[];
  compatibilityMatrix: Record<string, string[]> | null;
  disposalRequireDistinctApprover: boolean;
  disposalRequireDistinctDisposer: boolean;
  unitNumberPrefix: string;
}

export function settingsToFormValues(
  settings: SettingsFormSource,
): SettingsFormValues {
  const field = (value: number | null) =>
    typeof value === "number" ? String(value) : "";
  return {
    nearExpiryHours: field(settings.nearExpiryHours),
    criticalStockThreshold: field(settings.criticalStockThreshold),
    reservationExpiryHours: field(settings.reservationExpiryHours),
    assessmentValidityHours: field(settings.assessmentValidityHours),
    requiredScreeningTestTypes: settings.requiredScreeningTestTypes,
    requiredUnitTestTypes: settings.requiredUnitTestTypes,
    compatibilityMatrix: settings.compatibilityMatrix,
    disposalRequireDistinctApprover: settings.disposalRequireDistinctApprover,
    disposalRequireDistinctDisposer: settings.disposalRequireDistinctDisposer,
    unitNumberPrefix: settings.unitNumberPrefix,
  };
}

export function toSettingsPayload(values: SettingsFormValues): SettingsFormSource {
  return {
    nearExpiryHours: parseNullableNumber(values.nearExpiryHours),
    criticalStockThreshold: parseNullableNumber(values.criticalStockThreshold),
    reservationExpiryHours: parseNullableNumber(values.reservationExpiryHours),
    assessmentValidityHours: parseNullableNumber(values.assessmentValidityHours),
    requiredScreeningTestTypes: values.requiredScreeningTestTypes,
    requiredUnitTestTypes: values.requiredUnitTestTypes,
    compatibilityMatrix: values.compatibilityMatrix,
    disposalRequireDistinctApprover: values.disposalRequireDistinctApprover,
    disposalRequireDistinctDisposer: values.disposalRequireDistinctDisposer,
    unitNumberPrefix: values.unitNumberPrefix.trim().toUpperCase(),
  };
}

export const masterFormSchema = z
  .object({
    type: z.enum(MASTER_TYPES),
    name: z
      .string()
      .trim()
      .min(1, "Name is required")
      .max(160, "Name must be at most 160 characters"),
    description: z
      .string()
      .trim()
      .max(1000, "Description must be at most 1000 characters"),
    sortOrder: z
      .string()
      .trim()
      .refine((value) => {
        if (value === "") return true;
        const number = Number(value);
        return Number.isInteger(number) && number >= 0 && number <= 100000;
      }, "Sort order must be a whole number from 0 to 100000"),
    isActive: z.boolean(),
    shelfLifeHours: z.string().trim(),
    reasonClass: z.string(),
  })
  .superRefine((value, ctx) => {
    if (value.type === "COMPONENT" && value.shelfLifeHours !== "") {
      const hours = Number(value.shelfLifeHours);
      if (!Number.isFinite(hours) || hours <= 0) {
        ctx.addIssue({
          code: "custom",
          path: ["shelfLifeHours"],
          message: "Shelf life must be a positive number of hours",
        });
      }
    }
    if (value.reasonClass !== "") {
      if (!reasonClassesFor(value.type).includes(value.reasonClass)) {
        ctx.addIssue({
          code: "custom",
          path: ["reasonClass"],
          message: "Choose a report class that applies to this type",
        });
      }
    }
  });

export type MasterFormValues = z.infer<typeof masterFormSchema>;

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export const donationRuleFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Name is required")
      .max(160, "Name must be at most 160 characters"),
    bloodBankId: z.string(),
    donationType: z.string(),
    intervalValue: z
      .string()
      .trim()
      .refine((value) => {
        const number = Number(value);
        return (
          value !== "" &&
          Number.isInteger(number) &&
          number >= 1 &&
          number <= 100000
        );
      }, "Interval must be a whole number of at least 1"),
    intervalUnit: z.enum(INTERVAL_UNITS),
    effectiveFrom: z
      .string()
      .regex(DATE_ONLY, "Effective from is required"),
    effectiveTo: z
      .string()
      .refine((value) => value === "" || DATE_ONLY.test(value), "Use a valid date"),
    isActive: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (
      value.effectiveTo !== "" &&
      DATE_ONLY.test(value.effectiveFrom) &&
      value.effectiveTo < value.effectiveFrom
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["effectiveTo"],
        message: "Effective to cannot be before effective from",
      });
    }
  });

export type DonationRuleFormValues = z.infer<typeof donationRuleFormSchema>;
