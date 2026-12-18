export const Routes = {
  // Public
  Login: "/login",
  Register: "/onboarding/register",
  Landing: "/",

  // Auth
  OtpVerification: "/otp-verification",
  AuthenticatorSetup: "/authenticator-setup",
  ForgotPassword: "/forgot-password",
  ResetPassword: "/reset-password",
  ForcePasswordChange: "/force-password-change",

  // Onboarding
  OnboardingVerifyEmail: "/onboarding/verify-email",
  SelectPlan: "/onboarding/select-plan",
  Payment: "/onboarding/payment",
  OnboardingOverview: "/onboarding/overview",
  OnboardingSuccess: "/onboarding/success",

  // Admin Dashboard
  Dashboard: "/dashboard",
  DashboardOverview: "/dashboard/overview",
  SystemSettings: "/settings/system",
  PaymentGatewaySettings: "/settings/payment-gateway",
  AiProviderSettings: "/settings/ai-providers",
  EmailSmtpSettings: "/settings/email",

  // Tenant Dashboard
  TenantDashboardOverview: "/dashboard/overview",
  TenantPendingPayment: "/billing/pending-payment",
  TenantProfile: "/account/profile",
  TenantSettings: "/settings/general",

  // Dynamic Routes
  TenantDashboard: (moduleId: string, tabId: string) => `/${moduleId}/${tabId}`,

  // Resource Routes
  Users: "/users",

  // helper functions
  Create: (resource: string) => `${resource}/create`,
  View: (resource: string, id: string) => `${resource}/${id}`,
  Edit: (resource: string, id: string) => `${resource}/${id}/edit`,
} as const;
