import { z } from "zod";
import {
  findPasswordPolicyViolation,
  type PasswordPolicy,
} from "@/lib/password-policy";

/**
 * Validation shared by the staff sign-in screens, kept in step with the
 * backend DTOs (backend/src/modules/auth/dto/auth-dto.constants.ts).
 */
export const MAX_EMAIL_LENGTH = 254;
export const MAX_PASSWORD_LENGTH = 128;
/** The lowest minimum any clinic policy can set; the server enforces the rest. */
export const MIN_POLICY_PASSWORD_LENGTH = 6;

export const otpCodeSchema = z
  .string()
  .regex(/^\d{6}$/, "Enter the 6-digit code.");

export const staffEmailSchema = z
  .string()
  .trim()
  .min(1, "Email is required")
  .max(MAX_EMAIL_LENGTH, `Email must be at most ${MAX_EMAIL_LENGTH} characters`)
  .email("Please enter a valid email address");

/** A password being typed to prove who you are: present and not absurd. */
export const existingPasswordSchema = z
  .string()
  .min(1, "Password is required")
  .max(
    MAX_PASSWORD_LENGTH,
    `Password must be at most ${MAX_PASSWORD_LENGTH} characters`,
  );

/**
 * A new password, held to the clinic's own policy (from
 * `GET auth/password-policy`). Until that has loaded — or if it could not be
 * — only the bounds every policy shares are checked here and the server, which
 * always applies the real policy, has the last word.
 */
export function buildNewPasswordSchema(policy: PasswordPolicy | null) {
  return z
    .string()
    .min(
      policy?.minPasswordLength ?? MIN_POLICY_PASSWORD_LENGTH,
      `Password must be at least ${
        policy?.minPasswordLength ?? MIN_POLICY_PASSWORD_LENGTH
      } characters long.`,
    )
    .max(
      MAX_PASSWORD_LENGTH,
      `Password must be at most ${MAX_PASSWORD_LENGTH} characters`,
    )
    .superRefine((value, ctx) => {
      if (!policy) return;
      const violation = findPasswordPolicyViolation(value, policy);
      if (violation) {
        ctx.addIssue({ code: "custom", message: violation });
      }
    });
}

export type StaffAuthErrorField =
  | "currentPassword"
  | "newPassword"
  | "code"
  | "email";

/**
 * Which field a server error from the staff auth endpoints is about, so it
 * can be shown under that field (`setError`) rather than only in a banner.
 * Null when it is about the request as a whole.
 */
export function resolveStaffAuthErrorField(
  message: string,
): StaffAuthErrorField | null {
  const text = message.toLowerCase();
  if (text.includes("current password")) return "currentPassword";
  if (
    text.startsWith("password must") ||
    text.startsWith("password may") ||
    text.startsWith("password contains") ||
    text.startsWith("newpassword") ||
    text.startsWith("new password") ||
    text.includes("reuse your last") ||
    text.includes("new password must be different")
  ) {
    return "newPassword";
  }
  if (
    text.includes("otp") ||
    text.includes("authenticator code") ||
    text.startsWith("code must")
  ) {
    return "code";
  }
  if (text.startsWith("email must")) return "email";
  return null;
}

const OTP_NOTICE_KEY = "klinivate.staff-otp-notice";

/**
 * The server's own words about where the sign-in code went ("sent by SMS to
 * +91 ******3210", "SMS is not set up, so it was emailed"), carried from the
 * login screen to the code screen. Session storage rather than the URL, so a
 * crafted link cannot put words on the page.
 */
export function saveOtpNotice(message: string | null | undefined): void {
  try {
    if (message) {
      window.sessionStorage.setItem(OTP_NOTICE_KEY, message.slice(0, 300));
    } else {
      window.sessionStorage.removeItem(OTP_NOTICE_KEY);
    }
  } catch {
    // Storage blocked: the code screen falls back to its generic wording.
  }
}

export function readOtpNotice(): string | null {
  try {
    return window.sessionStorage.getItem(OTP_NOTICE_KEY);
  } catch {
    return null;
  }
}
