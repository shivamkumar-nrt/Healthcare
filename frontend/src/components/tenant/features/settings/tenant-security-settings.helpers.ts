import { z } from "zod";
import type {
  SecuritySettings,
  UpdateSecuritySettingsDto,
} from "@/services/settings.service";

export const securitySettingsSchema = z
  .object({
    minPasswordLength: z.coerce
      .number()
      .int("Enter a whole number")
      .min(6, "Minimum password length must be at least 6")
      .max(32, "Minimum password length cannot exceed 32"),
    requireUppercase: z.boolean(),
    requireLowercase: z.boolean(),
    requireNumbers: z.boolean(),
    requireSpecialChars: z.boolean(),
    allowedSpecialChars: z.string(),
    passwordExpiration: z.enum(["never", "30", "60", "90"]),
    preventPasswordReuse: z.coerce
      .number()
      .int("Enter a whole number")
      .min(0, "Prevent password reuse cannot be negative")
      .max(24, "Prevent password reuse cannot exceed 24"),
    require2FA: z.boolean(),
    allow2FAApp: z.boolean(),
    allow2FASMS: z.boolean(),
    allow2FAEmail: z.boolean(),
    rememberDeviceDuration: z.enum(["7", "14", "30", "60"]),
  })
  .superRefine((values, ctx) => {
    if (values.requireSpecialChars && !values.allowedSpecialChars.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["allowedSpecialChars"],
        message: "Allowed special characters cannot be empty",
      });
    }

    if (
      values.require2FA &&
      !values.allow2FAApp &&
      !values.allow2FASMS &&
      !values.allow2FAEmail
    ) {
      const message = "Enable at least one 2FA method when 2FA is required";
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["allow2FAApp"],
        message,
      });
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["allow2FASMS"],
        message,
      });
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["allow2FAEmail"],
        message,
      });
    }
  });

export type SecuritySettingsFormValues = z.infer<typeof securitySettingsSchema>;
export type SecuritySettingsFormInputValues = z.input<typeof securitySettingsSchema>;

export const emptySecuritySettingsValues: SecuritySettingsFormValues = {
  minPasswordLength: 8,
  requireUppercase: true,
  requireLowercase: true,
  requireNumbers: true,
  requireSpecialChars: true,
  allowedSpecialChars: "!@#$%^&*()_+-=[]{}|;:,.<>?",
  passwordExpiration: "90",
  preventPasswordReuse: 5,
  require2FA: false,
  allow2FAApp: true,
  allow2FASMS: true,
  allow2FAEmail: false,
  rememberDeviceDuration: "30",
};

export function toSecurityFormValues(
  settings: SecuritySettings,
): SecuritySettingsFormValues {
  return {
    minPasswordLength: settings.minPasswordLength,
    requireUppercase: settings.requireUppercase,
    requireLowercase: settings.requireLowercase,
    requireNumbers: settings.requireNumbers,
    requireSpecialChars: settings.requireSpecialChars,
    allowedSpecialChars: settings.allowedSpecialChars,
    passwordExpiration:
      settings.passwordExpirationDays === null
        ? "never"
        : String(settings.passwordExpirationDays) as "30" | "60" | "90",
    preventPasswordReuse: settings.preventPasswordReuseCount,
    require2FA: settings.require2FA,
    allow2FAApp: settings.allow2FAApp,
    allow2FASMS: settings.allow2FASMS,
    allow2FAEmail: settings.allow2FAEmail,
    rememberDeviceDuration: String(
      settings.rememberDeviceDays,
    ) as "7" | "14" | "30" | "60",
  };
}

export function toSecurityUpdatePayload(
  values: SecuritySettingsFormValues,
): UpdateSecuritySettingsDto {
  return {
    minPasswordLength: values.minPasswordLength,
    requireUppercase: values.requireUppercase,
    requireLowercase: values.requireLowercase,
    requireNumbers: values.requireNumbers,
    requireSpecialChars: values.requireSpecialChars,
    allowedSpecialChars: values.allowedSpecialChars,
    passwordExpirationDays:
      values.passwordExpiration === "never"
        ? null
        : Number(values.passwordExpiration),
    preventPasswordReuseCount: values.preventPasswordReuse,
    require2FA: values.require2FA,
    allow2FAApp: values.allow2FAApp,
    allow2FASMS: values.allow2FASMS,
    allow2FAEmail: values.allow2FAEmail,
    rememberDeviceDays: Number(values.rememberDeviceDuration),
  };
}

type SecuritySettingsField =
  | "minPasswordLength"
  | "allowedSpecialChars"
  | "passwordExpiration"
  | "preventPasswordReuse"
  | "require2FA"
  | "allow2FAApp"
  | "allow2FASMS"
  | "allow2FAEmail"
  | "rememberDeviceDuration";

export function getSecurityErrorField(
  message: string,
): SecuritySettingsField | null {
  const lowered = message.toLowerCase();

  if (lowered.includes("minimum password") || lowered.includes("minpassword")) {
    return "minPasswordLength";
  }
  if (
    lowered.includes("allowed special") ||
    lowered.includes("special characters")
  ) {
    return "allowedSpecialChars";
  }
  if (lowered.includes("expiration")) {
    return "passwordExpiration";
  }
  if (lowered.includes("reuse")) {
    return "preventPasswordReuse";
  }
  if (lowered.includes("remember")) {
    return "rememberDeviceDuration";
  }
  if (lowered.includes("2fa")) {
    if (lowered.includes("authenticator") || lowered.includes("app")) {
      return "allow2FAApp";
    }
    if (lowered.includes("sms")) {
      return "allow2FASMS";
    }
    if (lowered.includes("email")) {
      return "allow2FAEmail";
    }
    return "require2FA";
  }

  return null;
}
