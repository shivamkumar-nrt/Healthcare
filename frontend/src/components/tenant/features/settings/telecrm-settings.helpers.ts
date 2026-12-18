import { z } from "zod";

export const MASKED_TELECRM_TOKEN = "********";

export const DEFAULT_TELECRM_DATA_SCOPES = {
  appointments: false,
  patientBookings: false,
  procedureBookings: false,
  websiteFormData: true,
};

const fieldApiNameSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z][A-Za-z0-9_]*$/, "Enter a valid TeleCRM field API name");

export const telecrmSettingsSchema = z
  .object({
    enabled: z.boolean(),
    dataScopes: z
      .object({
        appointments: z.boolean(),
        patientBookings: z.boolean(),
        procedureBookings: z.boolean(),
        websiteFormData: z.boolean(),
      })
      .default(DEFAULT_TELECRM_DATA_SCOPES),
    enterpriseId: z.string().trim().max(120).optional(),
    asyncAccessToken: z.string().trim().max(1000).optional(),
    leadIdentifierApiName: fieldApiNameSchema.default("phone"),
    sourceFieldApiName: z
      .union([fieldApiNameSchema, z.literal("")])
      .optional()
      .default("contact_source"),
    sourceFieldValue: z.string().trim().max(200).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.enabled) {
      return;
    }
    if (!value.enterpriseId?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["enterpriseId"],
        message: "Enterprise ID is required when TeleCRM is enabled.",
      });
    }
    if (!value.asyncAccessToken?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["asyncAccessToken"],
        message: "Async token is required when TeleCRM is enabled.",
      });
    }
  });

export type TelecrmSettingsFormValues = z.input<typeof telecrmSettingsSchema>;

export function normalizeTelecrmTokenForApi(
  value?: string,
): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed || trimmed === MASKED_TELECRM_TOKEN) {
    return undefined;
  }
  return trimmed;
}

export function mapTelecrmSettingsServerError(message: string): {
  field: keyof TelecrmSettingsFormValues | "root";
  message: string;
} {
  const normalized = message.toLowerCase();
  if (normalized.includes("enterprise")) {
    return { field: "enterpriseId", message };
  }
  if (normalized.includes("token")) {
    return { field: "asyncAccessToken", message };
  }
  if (normalized.includes("identifier")) {
    return { field: "leadIdentifierApiName", message };
  }
  if (normalized.includes("field api")) {
    return { field: "sourceFieldApiName", message };
  }
  return { field: "root", message };
}
