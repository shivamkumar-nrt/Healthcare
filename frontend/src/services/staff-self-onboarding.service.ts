import { clientApi } from "@/lib/client-api";
import type { UserItem } from "@/services/users.service";
import type { PasswordPolicy } from "@/lib/password-policy";

/**
 * The staff member's own onboarding page, opened from the emailed link with
 * no session. The link's token goes in each request body, never in the API
 * URL.
 */
export interface SelfOnboardingSession {
  staff: UserItem;
  clinicName: string;
  departments: { id: string; name: string }[];
  expiresAt: string;
  /** The clinic's password rules; the form checks what submit will. */
  passwordPolicy?: PasswordPolicy;
  /**
   * The member set a password on an earlier submit (the form came back for
   * corrections), so a new one is optional.
   */
  passwordSet?: boolean;
}

/** What a member may send about themselves; the server ignores anything else. */
export interface SelfOnboardingPayload {
  fullName?: string;
  phoneNumber?: string;
  departmentId?: string;
  specialization?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelation?: string;
  staffOnboarding?: Record<string, unknown>;
}

export const staffSelfOnboardingService = {
  getSession: (token: string) =>
    clientApi<SelfOnboardingSession>("/staff-onboarding/session", {
      method: "POST",
      body: JSON.stringify({ token }),
      cache: "no-store",
    }),

  saveProgress: (token: string, payload: SelfOnboardingPayload) =>
    clientApi<UserItem>("/staff-onboarding/save", {
      method: "POST",
      body: JSON.stringify({ ...payload, token }),
    }),

  /** A blank password is left out, which keeps one set on an earlier submit. */
  submit: (token: string, payload: SelfOnboardingPayload, password?: string) =>
    clientApi<{ status: "submitted" }>("/staff-onboarding/submit", {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        token,
        ...(password ? { password } : {}),
      }),
    }),
};
