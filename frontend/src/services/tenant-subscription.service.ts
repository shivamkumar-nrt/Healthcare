import { clientApi } from "../lib/client-api";

export interface TenantSubscriptionCurrent {
  id: string;
  subscriptionId: string;
  planId: string;
  planName: string;
  planColor: string;
  status: string;
  billingCycle: string;
  amount: number;
  currency: string;
  startDate: string;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  nextBillingDate: string;
  trialEndsAt: string | null;
  cancelAtPeriodEnd: boolean;
  totalPaid: number;
  invoiceCount: number;
  usersUsed: number;
  usersLimit: number;
  storageUsed: string;
  storageLimit: string;
  storagePercent: number;
  apiCallsUsed: number;
  apiCallsLimit: number;
}

export interface TenantSubscriptionPlan {
  id: string;
  name: string;
  description: string | null;
  price: number;
  yearlyPrice: number;
  billingCycle: string;
  durationOptions: Array<{
    durationMonths: number;
    pricePerMonth: number;
  }>;
  color: string;
  users: number;
  storage: string;
  apiCalls: string;
  features: string[];
  highlighted: boolean;
}

export interface TenantSubscriptionAddOn {
  id: string;
  slug: string;
  name: string;
  description: string;
  price: number;
  billingCycle: string;
  icon: string;
  category: string;
  enabled: boolean;
  usage: string | null;
  usagePercent: number;
}

export interface TenantSubscriptionPaymentMethod {
  id: string;
  type: string;
  brand: string;
  last4: string | null;
  expMonth: number | null;
  expYear: number | null;
  holderName: string | null;
  isDefault: boolean;
}

export interface TenantSubscriptionInvoiceHistory {
  id: string;
  number: string;
  date: string;
  description: string;
  amount: string;
  status: "paid" | "pending" | "failed" | "refunded" | string;
}

export interface TenantSubscriptionBillingProfile {
  billingEmail: string;
  companyName: string;
  taxId: string | null;
  billingAddress: string | null;
}

export interface TenantSubscriptionManagement {
  currentSubscription: TenantSubscriptionCurrent | null;
  availablePlans: TenantSubscriptionPlan[];
  addOns: TenantSubscriptionAddOn[];
  paymentMethods: TenantSubscriptionPaymentMethod[];
  billingProfile: TenantSubscriptionBillingProfile;
  invoiceHistory: TenantSubscriptionInvoiceHistory[];
  totals: {
    addOnsTotal: number;
    monthlyTotal: number;
  };
}

export interface SubscriptionPaymentOrder {
  orderId: string;
  amountPaise: number;
  currency: string;
  keyId: string;
}

export interface VerifySubscriptionPaymentPayload {
  planId: string;
  durationMonths: number;
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  paymentMethod?: string;
}

export interface VerifyPaymentMethodPayload {
  razorpayOrderId: string;
  razorpayPaymentId: string;
  razorpaySignature: string;
  type?: string;
  brand?: string;
  last4?: string;
  expMonth?: number;
  expYear?: number;
  holderName?: string;
}

export const tenantSubscriptionService = {
  getManagement: () =>
    clientApi<TenantSubscriptionManagement>("/billing/subscription", {
      method: "GET",
    }),

  cancelAtPeriodEnd: () =>
    clientApi<TenantSubscriptionManagement>("/billing/subscription/cancel", {
      method: "PATCH",
    }),

  toggleAddOn: (slug: string, enabled: boolean) =>
    clientApi<TenantSubscriptionManagement>(
      `/billing/subscription/add-ons/${slug}`,
      {
        method: "PATCH",
        body: JSON.stringify({ enabled }),
      },
    ),

  createPlanChangeOrder: (payload: {
    planId: string;
    durationMonths: number;
  }) =>
    clientApi<SubscriptionPaymentOrder>(
      "/billing/subscription/plan-change/create-order",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  verifyPlanChange: (payload: VerifySubscriptionPaymentPayload) =>
    clientApi<TenantSubscriptionManagement>(
      "/billing/subscription/plan-change/verify",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  updateBillingProfile: (payload: TenantSubscriptionBillingProfile) =>
    clientApi<TenantSubscriptionManagement>(
      "/billing/subscription/billing-profile",
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    ),

  createPaymentMethodSetupOrder: () =>
    clientApi<SubscriptionPaymentOrder>(
      "/billing/subscription/payment-methods/setup-order",
      { method: "POST" },
    ),

  verifyPaymentMethod: (payload: VerifyPaymentMethodPayload) =>
    clientApi<TenantSubscriptionManagement>(
      "/billing/subscription/payment-methods/verify",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  setDefaultPaymentMethod: (id: string) =>
    clientApi<TenantSubscriptionManagement>(
      `/billing/subscription/payment-methods/${id}/default`,
      { method: "PATCH" },
    ),

  // Swaps the card for the one just verified in Razorpay's checkout: the new
  // card takes the old one's default flag and the old card is removed.
  replacePaymentMethod: (id: string, payload: VerifyPaymentMethodPayload) =>
    clientApi<TenantSubscriptionManagement>(
      `/billing/subscription/payment-methods/${id}/replace`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    ),

  removePaymentMethod: (id: string) =>
    clientApi<TenantSubscriptionManagement>(
      `/billing/subscription/payment-methods/${id}`,
      { method: "DELETE" },
    ),

  getInvoicePdfUrl: (invoiceId: string) =>
    `/api/v1/billing/subscription/invoices/${invoiceId}/pdf`,
};
