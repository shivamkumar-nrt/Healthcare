import { ApiEndpoints } from "@/config/api";
import { clientApi } from "@/lib/client-api";

export interface InitiateOnboardingRegistrationPayload {
  facilityName: string;
  slug: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  password: string;
}

export interface InitiateOnboardingRegistrationResponse {
  verificationToken: string;
  email: string;
  expiresAt: string;
  /** When another code may be requested. */
  resendAvailableAt: string;
}

export interface ResendOnboardingCodeResponse {
  email: string;
  expiresAt: string;
  resendAvailableAt: string;
}

export interface VerifyOnboardingEmailPayload {
  verificationToken: string;
  code: string;
}

export interface VerifyOnboardingEmailResponse {
  onboardingToken: string;
  tenantSlug: string;
}

export interface OnboardingRegistrationSessionPayload {
  verificationToken: string;
}

export interface OnboardingSelectPlanPayload {
  onboardingToken: string;
  planId: string;
  durationMonths: number;
}

export interface OnboardingSelectPlanResponse {
  tenantId: string;
  tenantSlug: string;
  planId: string;
  planName: string;
  status: string;
  durationMonths: number;
  totalAmount: number;
  currency: string;
}

export interface OnboardingResumePayload {
  onboardingToken: string;
}

export interface OnboardingResumeRegistration {
  facilityName: string;
  slug: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

export interface OnboardingRegistrationSessionResponse {
  verificationToken: string;
  tenantSlug: string;
  expiresAt: string;
  /** When another code may be requested. */
  resendAvailableAt: string;
  emailVerified: boolean;
  onboardingToken: string | null;
  registration: OnboardingResumeRegistration;
}

export interface OnboardingResumePlan {
  planId: string;
  name: string;
  description: string | null;
  durationMonths: number;
  pricePerMonth: number;
  subtotalAmount: number;
  taxAmount: number;
  totalAmount: number;
  currency: string;
}

export interface OnboardingResumeResponse {
  tenantId: string | null;
  tenantSlug: string;
  tenantStatus: string | null;
  currentStep: number;
  registration: OnboardingResumeRegistration;
  selectedPlan: OnboardingResumePlan | null;
  payment: OnboardingPaymentStatusResponse;
}

export interface OnboardingCreatePaymentOrderPayload {
  onboardingToken: string;
  planId?: string;
  durationMonths?: number;
}

export interface OnboardingRazorpayOrderResponse {
  requiresPayment: true;
  keyId: string;
  orderId: string;
  amount: number;
  currency: string;
  tenantName: string;
  description: string;
  prefill: {
    name: string;
    email: string;
    contact: string;
  };
}

/** A free plan is activated by the server; there is nothing to pay. */
export interface OnboardingFreePlanActivationResponse {
  requiresPayment: false;
  activated: true;
  tenantId: string;
  tenantSlug: string;
  subscriptionId: string;
}

export type OnboardingCreatePaymentOrderResponse =
  | OnboardingRazorpayOrderResponse
  | OnboardingFreePlanActivationResponse;

export interface TenantSessionCreatePaymentOrderPayload {
  planId?: string;
  durationMonths?: number;
}

export interface OnboardingVerifyPaymentPayload {
  onboardingToken: string;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  paymentMethod?: string;
}

export interface OnboardingVerifyPaymentResponse {
  activated: boolean;
  tenantId: string;
  tenantSlug: string;
  subscriptionId: string;
  paymentMethod: string;
}

export interface OnboardingPaymentStatusPayload {
  onboardingToken: string;
}

export interface OnboardingCheckoutStatePayload {
  onboardingToken: string;
  status: "cancelled" | "failed";
  reason?: string;
}

export interface OnboardingPaymentStatusResponse {
  tenantId: string | null;
  tenantSlug: string;
  tenantStatus: string | null;
  paymentStatus: string;
  paymentRecoveryStatus: string;
  canRetryPayment: boolean;
  canAccessTenant: boolean;
  subscriptionActive: boolean;
  orderId: string | null;
  amountPaise: number | null;
  currency: string | null;
  failureReason: string | null;
  paymentMethod: string | null;
  selectedPlanId?: string | null;
  selectedDurationMonths?: number | null;
}

export interface OnboardingCompletePaymentPayload {
  onboardingToken: string;
  paymentMethod: string;
}

export interface OnboardingCompletePaymentResponse {
  activated: boolean;
  tenantId: string;
  tenantSlug: string;
  paymentMethod: string;
}

export interface TenantSessionVerifyPaymentPayload {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  paymentMethod?: string;
}

export const onboardingService = {
  initiateRegistration: async (
    payload: InitiateOnboardingRegistrationPayload,
  ): Promise<InitiateOnboardingRegistrationResponse> => {
    return clientApi<InitiateOnboardingRegistrationResponse>(
      ApiEndpoints.Onboarding.InitiateRegistration,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  resendVerificationCode: async (
    payload: OnboardingRegistrationSessionPayload,
  ): Promise<ResendOnboardingCodeResponse> => {
    return clientApi<ResendOnboardingCodeResponse>(
      ApiEndpoints.Onboarding.ResendCode,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  verifyEmail: async (
    payload: VerifyOnboardingEmailPayload,
  ): Promise<VerifyOnboardingEmailResponse> => {
    return clientApi<VerifyOnboardingEmailResponse>(
      ApiEndpoints.Onboarding.VerifyEmail,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  getRegistrationSession: async (
    payload: OnboardingRegistrationSessionPayload,
  ): Promise<OnboardingRegistrationSessionResponse> => {
    return clientApi<OnboardingRegistrationSessionResponse>(
      ApiEndpoints.Onboarding.RegisterSession,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  resume: async (
    payload: OnboardingResumePayload,
  ): Promise<OnboardingResumeResponse> => {
    return clientApi<OnboardingResumeResponse>(ApiEndpoints.Onboarding.Resume, {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  selectPlan: async (
    payload: OnboardingSelectPlanPayload,
  ): Promise<OnboardingSelectPlanResponse> => {
    return clientApi<OnboardingSelectPlanResponse>(
      ApiEndpoints.Onboarding.SelectPlan,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  completePayment: async (
    payload: OnboardingCompletePaymentPayload,
  ): Promise<OnboardingCompletePaymentResponse> => {
    return clientApi<OnboardingCompletePaymentResponse>(
      ApiEndpoints.Onboarding.CompletePayment,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  createPaymentOrder: async (
    payload: OnboardingCreatePaymentOrderPayload,
  ): Promise<OnboardingCreatePaymentOrderResponse> => {
    return clientApi<OnboardingCreatePaymentOrderResponse>(
      ApiEndpoints.Onboarding.CreatePaymentOrder,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  verifyPayment: async (
    payload: OnboardingVerifyPaymentPayload,
  ): Promise<OnboardingVerifyPaymentResponse> => {
    return clientApi<OnboardingVerifyPaymentResponse>(
      ApiEndpoints.Onboarding.VerifyPayment,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  getPaymentStatus: async (
    payload: OnboardingPaymentStatusPayload,
  ): Promise<OnboardingPaymentStatusResponse> => {
    return clientApi<OnboardingPaymentStatusResponse>(
      ApiEndpoints.Onboarding.PaymentStatus,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  recordCheckoutState: async (
    payload: OnboardingCheckoutStatePayload,
  ): Promise<OnboardingPaymentStatusResponse> => {
    return clientApi<OnboardingPaymentStatusResponse>(
      ApiEndpoints.Onboarding.CheckoutState,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  getTenantPaymentStatus:
    async (): Promise<OnboardingPaymentStatusResponse> => {
      return clientApi<OnboardingPaymentStatusResponse>(
        ApiEndpoints.Onboarding.SessionPaymentStatus,
        {
          cache: "no-store",
        },
      );
    },

  createTenantPaymentOrder: async (
    payload: TenantSessionCreatePaymentOrderPayload = {},
  ): Promise<OnboardingCreatePaymentOrderResponse> => {
    return clientApi<OnboardingCreatePaymentOrderResponse>(
      ApiEndpoints.Onboarding.SessionCreatePaymentOrder,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  verifyTenantPayment: async (
    payload: TenantSessionVerifyPaymentPayload,
  ): Promise<OnboardingVerifyPaymentResponse> => {
    return clientApi<OnboardingVerifyPaymentResponse>(
      ApiEndpoints.Onboarding.SessionVerifyPayment,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  reconcileTenantPayment:
    async (): Promise<OnboardingPaymentStatusResponse> => {
      return clientApi<OnboardingPaymentStatusResponse>(
        ApiEndpoints.Onboarding.SessionReconcilePayment,
        {
          method: "POST",
        },
      );
    },
};
