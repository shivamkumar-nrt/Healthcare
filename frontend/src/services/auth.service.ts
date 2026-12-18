import { ApiEndpoints } from "@/config/api";
import { clientApi, clientPaginatedApi } from "@/lib/client-api";
import type { PaginatedData } from "@/types/api";
import type { PasswordPolicy } from "@/lib/password-policy";
import type {
  ApiOperationData,
  ApiOperationRequest,
} from "@/types/openapi.helpers";

type AuthUserProfileBase = ApiOperationData<"AuthController_getProfile">;
export type AuthUserProfile = Omit<
  AuthUserProfileBase,
  "branchSlug" | "parentTenantSlug" | "tenantStatus"
> & {
  permissionSlugs?: string[];
  planFeatureSlugs?: string[];
  subscriptionActive?: boolean;
  subscriptionReadOnlyMode?: boolean;
  tenantStatus?: string | null;
  branchSlug?: string | null;
  parentTenantSlug?: string | null;
  requiresPaymentGate?: boolean;
  /** When the password was last set; null when not recorded. */
  passwordChangedAt?: string | null;
  lastLoginAt?: string | null;
  tenant?:
    | (AuthUserProfileBase["tenant"] & {
        status?: string | null;
      })
    | null;
};
type AuthLoginResponseBase = ApiOperationData<"AuthController_login">;
export type AuthLoginResponse = Omit<
  AuthLoginResponseBase,
  "branchSlug" | "challengeType" | "parentTenantSlug" | "tenantStatus"
> & {
  challengeType:
    | AuthLoginResponseBase["challengeType"]
    | "SMS_OTP_CHALLENGE"
    | "PASSWORD_CHANGE_REQUIRED"
    | "ONBOARDING_REQUIRED";
  branchSlug?: string | null;
  parentTenantSlug?: string | null;
  tenantStatus?: string | null;
  requiresPaymentGate?: boolean;
  user?: AuthLoginResponseBase["user"] & {
    tenantStatus?: string | null;
  };
};
export type AuthVerifyOtpRequest =
  ApiOperationRequest<"AuthController_verifyOtp">;
export interface AuthResendOtpRequest {
  userId: string;
  channel?: "email" | "sms";
}

export interface AuthResendOtpResponse {
  /** Where the code really went: an SMS request is emailed when SMS is not set up. */
  channel: "email" | "sms";
  message: string;
}

export interface AuthPasswordPolicy extends PasswordPolicy {
  preventPasswordReuseCount: number;
}

/** One of the signed-in person's live sessions (`GET auth/sessions`). */
export interface AuthSession {
  id: string;
  createdAt: string;
  lastSeenAt: string | null;
  expiresAt: string;
  ipAddress: string | null;
  deviceLabel: string;
  current: boolean;
  updatedAt: string;
}

export interface AuthSessionRevokeResult {
  revokedCount: number;
}
export type AuthVerifyAuthenticatorRequest =
  ApiOperationRequest<"AuthController_verifyAuthenticator">;
export type AuthStartEnrollmentRequest =
  ApiOperationRequest<"AuthController_startAuthenticatorEnrollment">;
export type AuthVerifyEnrollmentRequest =
  ApiOperationRequest<"AuthController_verifyAuthenticatorEnrollment">;
export type AuthForgotPasswordRequest =
  ApiOperationRequest<"AuthController_forgotPassword">;
export type AuthResetPasswordRequest =
  ApiOperationRequest<"AuthController_resetPassword">;
export type AuthChangePasswordRequest =
  ApiOperationRequest<"AuthController_changePassword">;
export type AuthUpdateProfileRequest =
  ApiOperationRequest<"AuthController_updateProfile">;

export interface CompleteInitialPasswordChangeRequest {
  challengeToken: string;
  currentPassword: string;
  newPassword: string;
}

export const authService = {
  login: async (payload: { data: string }): Promise<AuthLoginResponse> => {
    return clientApi<AuthLoginResponse>(ApiEndpoints.Auth.Login, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  verifyOtp: async (
    payload: AuthVerifyOtpRequest,
  ): Promise<AuthLoginResponse> => {
    return clientApi<AuthLoginResponse>(ApiEndpoints.Auth.VerifyOtp, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  resendOtp: async (
    payload: AuthResendOtpRequest,
  ): Promise<AuthResendOtpResponse> => {
    return clientApi<AuthResendOtpResponse>(ApiEndpoints.Auth.ResendOtp, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  verifyAuthenticator: async (
    payload: AuthVerifyAuthenticatorRequest,
  ): Promise<AuthLoginResponse> => {
    return clientApi<AuthLoginResponse>(ApiEndpoints.Auth.VerifyAuthenticator, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  startAuthenticatorEnrollment: async (
    payload: AuthStartEnrollmentRequest,
  ): Promise<
    ApiOperationData<"AuthController_startAuthenticatorEnrollment">
  > => {
    return clientApi<
      ApiOperationData<"AuthController_startAuthenticatorEnrollment">
    >(ApiEndpoints.Auth.StartAuthenticatorEnrollment, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  verifyAuthenticatorEnrollment: async (
    payload: AuthVerifyEnrollmentRequest,
  ): Promise<AuthLoginResponse> => {
    return clientApi<AuthLoginResponse>(
      ApiEndpoints.Auth.VerifyAuthenticatorEnrollment,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  getAuthenticatorStatus: async (): Promise<
    ApiOperationData<"AuthController_getAuthenticatorStatus">
  > => {
    return clientApi<ApiOperationData<"AuthController_getAuthenticatorStatus">>(
      ApiEndpoints.Auth.AuthenticatorStatus,
    );
  },

  startAuthenticatorChange: async (): Promise<
    ApiOperationData<"AuthController_startAuthenticatorChange">
  > => {
    return clientApi<
      ApiOperationData<"AuthController_startAuthenticatorChange">
    >(ApiEndpoints.Auth.StartAuthenticatorChange, {
      method: "POST",
    });
  },

  verifyAuthenticatorChange: async (
    payload: ApiOperationRequest<"AuthController_verifyAuthenticatorChange">,
  ): Promise<ApiOperationData<"AuthController_verifyAuthenticatorChange">> => {
    return clientApi<
      ApiOperationData<"AuthController_verifyAuthenticatorChange">
    >(ApiEndpoints.Auth.VerifyAuthenticatorChange, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  disableAuthenticator: async (): Promise<
    ApiOperationData<"AuthController_disableAuthenticator">
  > => {
    return clientApi<ApiOperationData<"AuthController_disableAuthenticator">>(
      ApiEndpoints.Auth.DisableAuthenticator,
      {
        method: "POST",
      },
    );
  },

  forgotPassword: async (
    payload: AuthForgotPasswordRequest,
  ): Promise<ApiOperationData<"AuthController_forgotPassword">> => {
    return clientApi<ApiOperationData<"AuthController_forgotPassword">>(
      ApiEndpoints.Auth.ForgotPassword,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  resetPassword: async (
    payload: AuthResetPasswordRequest,
  ): Promise<ApiOperationData<"AuthController_resetPassword">> => {
    return clientApi<ApiOperationData<"AuthController_resetPassword">>(
      ApiEndpoints.Auth.ResetPassword,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  /** Sets the password from the account setup link sent on tenant creation. */
  setupPassword: async (payload: {
    token: string;
    newPassword: string;
  }): Promise<{ email: string }> => {
    return clientApi<{ email: string }>(ApiEndpoints.Auth.SetupPassword, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  logout: async (): Promise<ApiOperationData<"AuthController_logout">> => {
    return clientApi<ApiOperationData<"AuthController_logout">>(
      ApiEndpoints.Auth.Logout,
      {
        method: "POST",
      },
    );
  },

  changePassword: async (
    payload: AuthChangePasswordRequest,
  ): Promise<ApiOperationData<"AuthController_changePassword">> => {
    return clientApi<ApiOperationData<"AuthController_changePassword">>(
      ApiEndpoints.Auth.ChangePassword,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  completeInitialPasswordChange: async (
    payload: CompleteInitialPasswordChangeRequest,
  ): Promise<AuthLoginResponse> => {
    return clientApi<AuthLoginResponse>(
      ApiEndpoints.Auth.CompleteInitialPasswordChange,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  /** The password rules of the clinic at this address (public). */
  getPasswordPolicy: async (): Promise<AuthPasswordPolicy> => {
    return clientApi<AuthPasswordPolicy>(ApiEndpoints.Auth.PasswordPolicy, {
      cache: "no-store",
    });
  },

  listMySessions: async (
    page = 1,
    limit = 20,
  ): Promise<PaginatedData<AuthSession>> => {
    return clientPaginatedApi<AuthSession>(
      `${ApiEndpoints.Auth.Sessions}?page=${page}&limit=${limit}&sortBy=createdAt:DESC`,
      { cache: "no-store" },
    );
  },

  revokeMySession: async (
    sessionId: string,
  ): Promise<AuthSessionRevokeResult> => {
    return clientApi<AuthSessionRevokeResult>(
      `${ApiEndpoints.Auth.Sessions}/${encodeURIComponent(sessionId)}`,
      { method: "DELETE" },
    );
  },

  revokeMyOtherSessions: async (): Promise<AuthSessionRevokeResult> => {
    return clientApi<AuthSessionRevokeResult>(
      ApiEndpoints.Auth.RevokeOtherSessions,
      { method: "POST" },
    );
  },

  getProfile: async (): Promise<AuthUserProfile> => {
    return clientApi<AuthUserProfile>("auth/me", { cache: "no-store" });
  },

  updateProfile: async (
    payload: AuthUpdateProfileRequest,
  ): Promise<AuthUserProfile> => {
    return clientApi<AuthUserProfile>("auth/profile", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
};
