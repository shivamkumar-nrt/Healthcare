import { z } from "zod";
import type { PasswordPolicy } from "@/lib/password-policy";
import {
  buildNewPasswordSchema,
  MAX_PASSWORD_LENGTH,
} from "@/lib/staff-auth-forms";
import type { AuthSession } from "@/services/auth.service";

/**
 * Change-password form, held to the clinic's own policy once it has loaded.
 * Passwords are never trimmed: a space is a character like any other, and
 * trimming made a password with one at either end impossible to use here.
 */
export function buildTenantPasswordSchema(policy: PasswordPolicy | null) {
  return z
    .object({
      currentPassword: z
        .string()
        .min(1, "Current password is required")
        .max(
          MAX_PASSWORD_LENGTH,
          `Password must be at most ${MAX_PASSWORD_LENGTH} characters`,
        ),
      newPassword: buildNewPasswordSchema(policy),
      confirmPassword: z
        .string()
        .min(1, "Confirm password is required")
        .max(MAX_PASSWORD_LENGTH),
    })
    .superRefine((values, ctx) => {
    if (values.newPassword !== values.confirmPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["confirmPassword"],
        message: "New password and confirm password do not match",
      });
    }

    if (values.currentPassword === values.newPassword) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["newPassword"],
        message: "New password must be different from current password",
      });
    }
  });
}

export const tenantPasswordSchema = buildTenantPasswordSchema(null);

export const tenantAuthenticatorSchema = z.object({
  code: z
    .string()
    .trim()
    .length(6, "Enter the 6-digit authenticator code")
    .regex(/^\d{6}$/, "Authenticator code must be 6 digits"),
});

export type TenantPasswordFormValues = z.infer<typeof tenantPasswordSchema>;
export type TenantAuthenticatorFormValues = z.infer<
  typeof tenantAuthenticatorSchema
>;

export function formatProfileDate(value?: string | null) {
  if (!value) return "-";
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function formatProfileDateTime(value?: string | Date | null) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export type ProfileSessionRow = {
  id: string;
  device: string;
  ipAddress: string;
  signedInAt: string;
  lastActive: string;
  current: boolean;
};

/** Live sessions from `GET auth/sessions`, as table rows. */
export function toProfileSessionRows(
  sessions: readonly AuthSession[],
): ProfileSessionRow[] {
  return sessions.map((session) => ({
    id: session.id,
    device: session.deviceLabel || "Unknown device",
    ipAddress: session.ipAddress || "-",
    signedInAt: formatProfileDateTime(session.createdAt),
    lastActive: session.current
      ? "This device"
      : formatProfileDateTime(session.lastSeenAt ?? session.createdAt),
    current: session.current,
  }));
}

export type ProfileActivityRow = {
  id: string;
  timestamp: string;
  sortKey: number;
  action: string;
  status: "success" | "failed" | "warning";
  details: string;
  ipAddress: string;
};

/**
 * Account events this screen actually knows about: sign-ins that are still
 * live, when the password was last set, profile changes and account
 * creation. Nothing is invented to fill the table.
 */
export function buildProfileActivityRows(input: {
  createdAt?: string | Date | null;
  updatedAt?: string | Date | null;
  passwordChangedAt?: string | Date | null;
  sessions: readonly AuthSession[];
}): ProfileActivityRow[] {
  const time = (value?: string | Date | null) =>
    value ? new Date(value).getTime() || 0 : 0;
  const rows: ProfileActivityRow[] = input.sessions.map((session) => ({
    id: `sign-in-${session.id}`,
    timestamp: formatProfileDateTime(session.createdAt),
    sortKey: time(session.createdAt),
    action: "Sign-in",
    status: "success",
    details: `${session.deviceLabel || "Unknown device"}${
      session.current ? " (this device)" : ""
    }`,
    ipAddress: session.ipAddress || "-",
  }));
  if (input.passwordChangedAt) {
    rows.push({
      id: "password-changed",
      timestamp: formatProfileDateTime(input.passwordChangedAt),
      sortKey: time(input.passwordChangedAt),
      action: "Password set",
      status: "success",
      details: "Password last changed or reset",
      ipAddress: "-",
    });
  }
  if (input.updatedAt) {
    rows.push({
      id: "profile-updated",
      timestamp: formatProfileDateTime(input.updatedAt),
      sortKey: time(input.updatedAt),
      action: "Account updated",
      status: "success",
      details: "Most recent change to your account record",
      ipAddress: "-",
    });
  }
  if (input.createdAt) {
    rows.push({
      id: "account-created",
      timestamp: formatProfileDateTime(input.createdAt),
      sortKey: time(input.createdAt),
      action: "Account created",
      status: "success",
      details: "Your account was created",
      ipAddress: "-",
    });
  }
  return rows.sort((left, right) => right.sortKey - left.sortKey);
}
