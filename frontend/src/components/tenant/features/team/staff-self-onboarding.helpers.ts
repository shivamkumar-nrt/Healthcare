import { z } from "zod";
import {
  findPasswordPolicyViolation,
  type PasswordPolicy,
} from "@/lib/password-policy";
import {
  toStaffOnboardingPayload,
  type StaffWizardValues,
} from "./staff-onboarding.schema";

/**
 * The password a member sets on their own onboarding page, checked against
 * the clinic's own policy (sent with the session) — the same rule the server
 * applies on submit. Without a policy only the length limits apply.
 *
 * `optional` is for a member resubmitting after a correction: they already
 * set a password, so leaving both boxes empty keeps it, and anything typed is
 * held to the same rules as a first password.
 */
export function buildSelfOnboardingPasswordSchema(
  policy?: PasswordPolicy | null,
  options: { optional?: boolean } = {},
) {
  return z
    .object({
      password: z.string().superRefine((value, ctx) => {
        if (options.optional && value === "") return;
        const violation =
          value.length < 8
            ? "Use at least 8 characters"
            : value.length > 72
              ? "Use at most 72 characters"
              : policy
                ? findPasswordPolicyViolation(value, policy)
                : null;
        if (violation) {
          ctx.addIssue({ code: z.ZodIssueCode.custom, message: violation });
        }
      }),
      confirmPassword: z.string(),
    })
    .refine((values) => values.password === values.confirmPassword, {
      path: ["confirmPassword"],
      message: "The passwords do not match",
    });
}

export const selfOnboardingPasswordSchema = buildSelfOnboardingPasswordSchema();

export type SelfOnboardingPasswordValues = z.infer<
  typeof selfOnboardingPasswordSchema
>;

/**
 * The request a member's form sends: only what they may set about themselves.
 * Role, designation, branches, email and account status belong to the clinic
 * and are left out here as well as being refused by the server. The status is
 * the server's to decide, so it is not sent either.
 */
export function toSelfOnboardingPayload(
  values: StaffWizardValues,
  /** The doctor's weekly timings, sent only for patient-facing staff. */
  schedule?: Record<string, unknown>,
) {
  const staffOnboarding: Partial<ReturnType<typeof toStaffOnboardingPayload>> =
    toStaffOnboardingPayload(values.onboarding);
  delete staffOnboarding.onboardingStatus;
  delete staffOnboarding.reportsToUserId;
  delete staffOnboarding.employeeCode;
  // When someone joined is the clinic's record, set by an administrator.
  delete staffOnboarding.dateOfJoining;

  return {
    fullName: values.fullName.trim(),
    phoneNumber: values.phoneNumber?.trim() || undefined,
    departmentId: values.departmentId || undefined,
    specialization: values.specialization?.trim() || undefined,
    emergencyContactName: values.emergencyContactName?.trim() || undefined,
    emergencyContactPhone: values.emergencyContactPhone?.trim() || undefined,
    emergencyContactRelation:
      values.emergencyContactRelation?.trim() || undefined,
    staffOnboarding: {
      ...(staffOnboarding as Record<string, unknown>),
      ...(schedule ? { schedule } : {}),
    },
  };
}

/** The token from the onboarding link, or null when there is none. */
export function readOnboardingToken(
  search: { get(name: string): string | null } | null,
): string | null {
  const token = search?.get("token")?.trim();
  return token && token.length >= 20 ? token : null;
}
